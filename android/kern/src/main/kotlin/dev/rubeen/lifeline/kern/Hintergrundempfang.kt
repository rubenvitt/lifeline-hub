package dev.rubeen.lifeline.kern

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

/*
 * Meldungen bei geschlossener App (LLH-2633, ADR-0197): ein Dauerdienst (`remoteMessaging`) hält
 * je Server mit Schalter „Auch bei geschlossener App“ eine Verbindung zu
 * `GET /api/android-push/live` offen und zeigt neue Benachrichtigungen als Systemmeldung. Hier
 * steht, was sich ohne Android entscheiden lässt: Ablage, Strom lesen, Neuverbinden, Text, Ziel.
 */

/**
 * Anmeldung eines Servers für den Dauerdienst. [geheimnis] ist verschlüsselt (Keystore der App,
 * [iv] dazu); die App legt es nie im Klartext ab. [seit] ist die jüngste Benachrichtigung, die das
 * Gerät von diesem Server kennt; der Strom reicht offene jüngere nach.
 */
@Serializable
data class Hintergrundeintrag(
    val serverId: String,
    val adresse: String,
    val kennung: String,
    val iv: String,
    val geheimnis: String,
    val aktiv: Boolean = false,
    val seit: Long? = null,
)

/** Alle Anmeldungen des Geräts, je Server höchstens eine. Reiner Wert; speichern tut die App. */
@Serializable
data class Hintergrundliste(val eintraege: List<Hintergrundeintrag> = emptyList()) {
    fun fuer(serverId: String): Hintergrundeintrag? = eintraege.firstOrNull { it.serverId == serverId }

    val aktive: List<Hintergrundeintrag> get() = eintraege.filter { it.aktiv }

    /** Setzt den Eintrag des Servers (neu oder ersetzt). */
    fun mit(eintrag: Hintergrundeintrag): Hintergrundliste =
        Hintergrundliste(eintraege.filterNot { it.serverId == eintrag.serverId } + eintrag)

    fun ohne(serverId: String): Hintergrundliste = Hintergrundliste(eintraege.filterNot { it.serverId == serverId })

    fun aktiv(serverId: String, an: Boolean): Hintergrundliste = aendern(serverId) { it.copy(aktiv = an) }

    /** Rückt [Hintergrundeintrag.seit] vor, nie zurück. */
    fun seit(serverId: String, bis: Long): Hintergrundliste =
        aendern(serverId) { e -> if ((e.seit ?: Long.MIN_VALUE) >= bis) e else e.copy(seit = bis) }

    private fun aendern(serverId: String, wie: (Hintergrundeintrag) -> Hintergrundeintrag) =
        Hintergrundliste(eintraege.map { if (it.serverId == serverId) wie(it) else it })

    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        fun lesen(text: String?): Hintergrundliste =
            if (text.isNullOrBlank()) {
                Hintergrundliste()
            } else {
                try {
                    json.decodeFromString(serializer(), text)
                } catch (_: IllegalArgumentException) {
                    Hintergrundliste()
                }
            }

        fun schreiben(liste: Hintergrundliste): String = json.encodeToString(serializer(), liste)
    }
}

/** Antwort von `background_register`: Kennung und Geheimnis für `PUT /api/android-push/registration`. */
data class Hintergrundzugang(val kennung: String, val geheimnis: String) {
    fun json(): String = buildJsonObject {
        put("registration_id", kennung)
        put("secret", geheimnis)
    }.toString()
}

/** Antwort von `background_state`. */
data class Hintergrundstand(
    val freigabe: Meldungsfreigabe,
    val kennung: String?,
    val aktiv: Boolean,
    val akkuOptimiert: Boolean,
) {
    fun json(): String = buildJsonObject {
        put(
            "permission",
            when (freigabe) {
                Meldungsfreigabe.ERLAUBT -> "granted"
                Meldungsfreigabe.VERWEIGERT -> "denied"
                Meldungsfreigabe.OFFEN -> "undetermined"
            },
        )
        kennung?.let { put("registration_id", it) }
        put("active", aktiv)
        put("battery_optimized", akkuOptimiert)
    }.toString()
}

/** Was der Strom `GET /api/android-push/live` sagt (`src/routes/android_push.rs`). */
sealed interface Meldungsereignis {
    /** `benachrichtigung`: der Klartext wie bei iOS-Push (`ios_push::inhalt::Klartext`). */
    data class Neu(
        val id: Long,
        val einsatz: Long?,
        val alarm: Boolean,
        val server: String,
        val titel: String,
        val detail: String?,
        val pfad: String,
        val absender: String?,
        val wortlaut: String?,
    ) : Meldungsereignis

    /** `quittiert`: erledigt [id]; mit [bis] alle dieses Einsatzes bis dahin („Alle gelesen“). */
    data class Quittiert(val id: Long, val einsatz: Long?, val bis: Long?) : Meldungsereignis

    /** `stand`: die jüngste Benachrichtigung des Kontos beim Verbinden. */
    data class Stand(val bis: Long) : Meldungsereignis

    data object Lebenszeichen : Meldungsereignis

    /** Anderes oder Kaputtes: übergehen. */
    data object Unbekannt : Meldungsereignis
}

/**
 * Liest den Strom Zeile für Zeile (Server-Sent Events, wie `SseLeser` der Helfer-App): ein Rahmen
 * endet mit einer Leerzeile, `data`-Zeilen werden mit Zeilenumbruch verbunden, `\r` am Ende fällt
 * weg, Kommentare und Rahmen ohne `event` und `data` ergeben nichts.
 */
class Meldungsleser {
    private var event: String? = null
    private val daten = StringBuilder()
    private var hatDaten = false

    fun zeile(z: String): Meldungsereignis? {
        val zeile = z.removeSuffix("\r")
        if (zeile.isEmpty()) return rahmenEnde()
        if (zeile.startsWith(":")) return null
        val doppelpunkt = zeile.indexOf(':')
        val feld = if (doppelpunkt < 0) zeile else zeile.substring(0, doppelpunkt)
        val wert = if (doppelpunkt < 0) "" else zeile.substring(doppelpunkt + 1).removePrefix(" ")
        when (feld) {
            "event" -> event = wert
            "data" -> {
                if (hatDaten) daten.append('\n')
                daten.append(wert)
                hatDaten = true
            }
            else -> Unit
        }
        return null
    }

    /** Ein ganzer Text: jede mit `\n` beendete Zeile geht an [zeile]. */
    fun text(t: String): List<Meldungsereignis> = t.split('\n').dropLast(1).mapNotNull(::zeile)

    fun zuruecksetzen() {
        event = null
        daten.setLength(0)
        hatDaten = false
    }

    private fun rahmenEnde(): Meldungsereignis? {
        val name = event
        val inhalt = daten.toString()
        val mitDaten = hatDaten
        zuruecksetzen()
        if (name == null && !mitDaten) return null
        val objekt = try {
            json.parseToJsonElement(inhalt) as? JsonObject
        } catch (_: IllegalArgumentException) {
            null
        }
        return when (name) {
            "heartbeat" -> Meldungsereignis.Lebenszeichen
            "benachrichtigung" -> objekt?.let(::neu)
            "quittiert" -> objekt?.let { o -> zahl(o, "b")?.let { Meldungsereignis.Quittiert(it, zahl(o, "e"), zahl(o, "bis")) } }
            "stand" -> objekt?.let { o -> zahl(o, "bis")?.let { Meldungsereignis.Stand(it) } }
            else -> null
        } ?: Meldungsereignis.Unbekannt
    }

    private fun neu(o: JsonObject): Meldungsereignis.Neu? {
        val id = zahl(o, "b") ?: return null
        val titel = text(o, "titel") ?: return null
        return Meldungsereignis.Neu(
            id = id,
            einsatz = zahl(o, "e"),
            alarm = text(o, "stufe") == "alarm",
            server = text(o, "s") ?: "",
            titel = titel,
            detail = text(o, "detail"),
            pfad = text(o, "pfad") ?: "/",
            absender = text(o, "absender"),
            wortlaut = text(o, "wortlaut"),
        )
    }

    private fun zahl(o: JsonObject, feld: String): Long? = (o[feld] as? JsonPrimitive)?.takeUnless { it.isString }?.longOrNull

    private fun text(o: JsonObject, feld: String): String? = (o[feld] as? JsonPrimitive)?.takeIf { it.isString }?.content

    private companion object {
        val json = Json
    }
}

/** Was der Dienst aus einer neuen Benachrichtigung macht. */
object Meldungsanzeige {
    /** Höchstlänge des Texts einer Systemmeldung; der Rest steht in der App. */
    private const val TEXT_MAX = 600

    /** Text unter dem Titel: Detail, dann Absender und Wortlaut, wo die Wahl sie mitgibt. */
    fun text(n: Meldungsereignis.Neu): String? {
        val wortlaut = n.wortlaut?.let { w -> n.absender?.let { "$it: $w" } ?: w }
        val text = listOfNotNull(n.detail, wortlaut).filter { it.isNotBlank() }.joinToString("\n")
        return text.takeIf { it.isNotEmpty() }?.let { if (it.length > TEXT_MAX) it.take(TEXT_MAX - 1) + "…" else it }
    }

    /**
     * Zeigt der Dienst sie? Nicht, wenn das Gerät sie schon kennt ([seit]), und nicht, wenn die
     * App mit genau diesem Server vorn steht: dann meldet die Oberfläche selbst.
     */
    fun zeigen(n: Meldungsereignis.Neu, seit: Long?, vorn: Boolean): Boolean = (seit == null || n.id > seit) && !vorn

    /**
     * Die Adresse, die ein Tipp öffnet: [pfad] am Server, nur ein Pfad dieses Servers (`/…`, nicht
     * `//…`); sonst die Startseite.
     */
    fun ziel(adresse: String, pfad: String?): String {
        val basis = adresse.trimEnd('/')
        val p = pfad?.takeIf { it.startsWith("/") && !it.startsWith("//") && !it.contains('\\') } ?: return adresse
        return basis + p
    }

    /** Kennwort einer Systemmeldung: Server, Einsatz, Benachrichtigung; [lesen] zerlegt es. */
    fun tag(serverId: String, einsatz: Long?, id: Long): String = "m|$serverId|${einsatz ?: "-"}|$id"

    data class Tag(val serverId: String, val einsatz: Long?, val id: Long)

    fun lesen(tag: String?): Tag? {
        val teile = tag?.split('|') ?: return null
        if (teile.size != 4 || teile[0] != "m") return null
        val id = teile[3].toLongOrNull() ?: return null
        return Tag(teile[1], teile[2].toLongOrNull(), id)
    }

    /** Welche Meldungen eine Quittung räumt. */
    fun raeumt(q: Meldungsereignis.Quittiert, serverId: String, t: Tag): Boolean {
        if (t.serverId != serverId) return false
        if (t.id == q.id) return true
        val bis = q.bis ?: return false
        return t.einsatz == q.einsatz && t.id <= bis
    }
}

/**
 * Wann der Dienst neu verbindet: nach einem Abbruch erst kurz, dann länger, höchstens
 * [MAX_MS]; nach einer Verbindung, die lange genug stand, wieder kurz.
 */
class Wiederverbindung(private val stufen: List<Long> = STUFEN_MS) {
    private var versuch = 0

    fun naechsteWarteZeit(): Long = stufen[minOf(versuch, stufen.lastIndex)].also { versuch++ }

    /** Die Verbindung stand ([STABIL_MS] oder ein `stand`): der nächste Abbruch beginnt kurz. */
    fun stabil() {
        versuch = 0
    }

    companion object {
        val STUFEN_MS = listOf(1_000L, 3_000L, 10_000L, 30_000L, 60_000L, 120_000L)
        const val MAX_MS = 120_000L
        const val STABIL_MS = 60_000L

        /** Ohne Lebenszeichen so lange gilt die Verbindung als tot (Server: alle 15 s). */
        const val LESEFRIST_MS = 45_000L
    }
}

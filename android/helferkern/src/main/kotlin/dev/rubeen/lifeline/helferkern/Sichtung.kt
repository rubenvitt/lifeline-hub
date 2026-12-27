package dev.rubeen.lifeline.helferkern

import java.text.BreakIterator
import java.time.Instant
import java.util.UUID
import kotlin.random.Random
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json

// Sichtung am Handy (Zunder LLH-2446, Gegenstück zu `ios/HelferKern/…/Sichtung.swift` aus LLH-2445;
// Entwurf LLH-2443 E1–E7, E17; Server: ADR-0156, `crates/lifeline-fachmodule/src/helfer/sichtung.rs`). Ersteintreffende sichten
// ohne Server und ohne Einsatz; alles liegt nur auf diesem Handy, bis „An Hub senden“ (LLH-2447,
// `SichtungSenden.kt`) es weitergibt. Gemeinsame Fälle: `src-tauri/faelle/helfer-sichtung.json`.

/** Kategorie einer Sichtung; [wert] ist die Drahtform des Servers (`category`). */
@Serializable
enum class Sichtungskategorie(val wert: String) {
    @SerialName("sk1") SK1("sk1"),
    @SerialName("sk2") SK2("sk2"),
    @SerialName("sk3") SK3("sk3"),
    @SerialName("sk4") SK4("sk4"),
    @SerialName("tot") TOT("tot"),
    @SerialName("unverletzt") UNVERLETZT("unverletzt"),
    ;

    companion object {
        fun from(wert: String): Sichtungskategorie? = entries.firstOrNull { it.wert == wert }
    }
}

/** Art der Nummer: aus der Patiententasche oder vorläufig vom Handy vergeben (`number_kind`). */
@Serializable
enum class NummerArt {
    @SerialName("pat") PAT,
    @SerialName("provisional") PROVISIONAL,
}

/** Zeitpunkt als ISO-8601 in UTC, wie die Ablage ihn schreibt. */
object InstantAlsText : KSerializer<Instant> {
    override val descriptor: SerialDescriptor = PrimitiveSerialDescriptor("Instant", PrimitiveKind.STRING)

    override fun serialize(encoder: Encoder, value: Instant) = encoder.encodeString(value.toString())

    override fun deserialize(decoder: Decoder): Instant = Instant.parse(decoder.decodeString())
}

/** Fundort, einmal beim ersten Erfassen gemessen; die Genauigkeit bleibt am Handy. */
@Serializable
data class Fundort(
    val lat: Double,
    val lon: Double,
    @SerialName("accuracy_m") val genauigkeitM: Double? = null,
)

/** Eine Sichtung eines Patienten (`triages[]`); [kategorie] `null` = betroffen, nicht gesichtet. */
@Serializable
data class Sichtungseintrag(
    @SerialName("client_id") val clientId: String,
    @SerialName("category") val kategorie: Sichtungskategorie?,
    @SerialName("at") @Serializable(with = InstantAlsText::class) val zeitpunkt: Instant,
    /** Geführte Vorsichtung, wenn die Fläche ihr Vorschlag war (LLH-2449, E5). */
    @SerialName("method") val verfahren: String? = null,
    @SerialName("reason") val grund: String? = null,
    /** Nur `true`; sonst fehlt das Feld. */
    @SerialName("bleeding_controlled") val blutungGestoppt: Boolean? = null,
) {
    val vorsichtung: Vorsichtung?
        get() {
            val v = verfahren ?: return null
            val g = grund ?: return null
            return Vorsichtung(v, g, blutungGestoppt == true)
        }

    companion object {
        fun mit(clientId: String, kategorie: Sichtungskategorie?, zeitpunkt: Instant, vorsichtung: Vorsichtung?) =
            Sichtungseintrag(
                clientId,
                kategorie,
                zeitpunkt,
                verfahren = vorsichtung?.verfahren,
                grund = vorsichtung?.grund,
                blutungGestoppt = vorsichtung?.blutungGestoppt?.takeIf { it },
            )
    }
}

/** Ein Patient der Sichtungslage (`patients[]`). Keine Namen (E5). */
@Serializable
data class Sichtungspatient(
    @SerialName("client_id") val clientId: String,
    /** PAT-Nummer aufbereitet oder die vorläufige Nummer. */
    @SerialName("number") val nummer: String,
    @SerialName("number_kind") val art: NummerArt,
    @SerialName("note") val notiz: String? = null,
    @SerialName("location") val fundort: Fundort? = null,
    /** Name aus dem Profil beim ersten Erfassen; am geteilten Gerät leer. */
    @SerialName("triaged_by") val gesichtetVon: String? = null,
    /** Aufsteigend nach Zeit, mindestens eine. */
    @SerialName("triages") val sichtungen: List<Sichtungseintrag>,
    /** Letzte Änderung (Sichtung oder Notiz); ordnet die Liste. */
    @SerialName("changed_at") @Serializable(with = InstantAlsText::class) val geaendert: Instant,
    /** Quittung des Hubs der aktuellen Verbindung (LLH-2447); fehlt in älteren Ablagen. */
    @SerialName("receipt") val quittung: Hubquittung? = null,
    /** Zuletzt abgeholter Stand im Hub (LLH-2451, `SichtungStand.kt`); fehlt ohne Abholen. */
    @SerialName("hub_state") val hubstand: Hubstand? = null,
) {
    /** Kategorie der letzten Sichtung. */
    val kategorie: Sichtungskategorie? get() = sichtungen.lastOrNull()?.kategorie
    val erfasst: Instant get() = sichtungen.firstOrNull()?.zeitpunkt ?: geaendert
    val isNachgesichtet: Boolean get() = sichtungen.size > 1

    /** Verlauf mit der neuesten Sichtung oben. */
    val verlauf: List<Sichtungseintrag> get() = sichtungen.asReversed()
}

/** Zähler je geltender Kategorie (LLH-2451, R2); Stornierte zählen nicht. */
data class Sichtungszaehler(val je: Map<Sichtungskategorie, Int> = emptyMap(), val nichtGesichtet: Int = 0) {
    operator fun get(k: Sichtungskategorie): Int = je[k] ?: 0
}

/** Wohin ein gescannter oder eingetippter Text führt. */
sealed interface Sichtungsziel {
    val code: String

    /** Neuer Patient mit dieser (aufbereiteten) Nummer der Tasche. */
    data class Neu(val nummer: String) : Sichtungsziel {
        override val code get() = "neu"
    }

    /** Der Patient ist schon erfasst: zur Nachsichtung öffnen. */
    data class Vorhanden(val clientId: String) : Sichtungsziel {
        override val code get() = "vorhanden"
    }

    data object Ungueltig : Sichtungsziel {
        override val code get() = "ungueltig"
    }
}

enum class Sichtungsfehler(val code: String) {
    NUMMER_UNGUELTIG("nummer_ungueltig"),
    NUMMER_VERGEBEN("nummer_vergeben"),
    UNBEKANNT("unbekannt"),
    NICHT_GESICHTET_NUR_ZUERST("nicht_gesichtet_nur_zuerst"),
    ZU_VIELE_SICHTUNGEN("zu_viele_sichtungen"),
    LAGE_VOLL("lage_voll"),

    /** Im Hub storniert; der Hub nimmt keine Sichtung mehr an (LLH-2451, R3). */
    STORNIERT("storniert"),

    /** Laut Hub nicht mehr vor Ort (R4). */
    NICHT_VOR_ORT("nicht_vor_ort"),
}

/** Ergebnis einer Änderung an der Sichtungslage. */
sealed interface Sichtungsergebnis {
    val code: String

    data class Ok(val clientId: String) : Sichtungsergebnis {
        override val code get() = "ok"
    }

    data class Abgewiesen(val fehler: Sichtungsfehler) : Sichtungsergebnis {
        override val code get() = fehler.code
    }
}

/** Die Lage nach einer Änderung; abgewiesen bleibt sie die alte. */
data class Sichtungsaenderung(val lage: Sichtungslage, val ergebnis: Sichtungsergebnis)

/** Zeile im PDF „Als PDF teilen“ (E7). */
data class Berichtszeile(
    val nummer: String,
    val kategorie: String,
    val erfasst: Instant,
    val geaendert: Instant,
    val isNachgesichtet: Boolean,
    val notiz: String?,
    val gesichtetVon: String?,
    /** Grund der geführten Vorsichtung der letzten Sichtung („PRIOR: Atemstörung“, LLH-2449). */
    val grund: String? = null,
    /** Die Kategorie kommt aus dem Hub (LLH-2451, R1). */
    val isVomHub: Boolean = false,
    /** Laut Hub nicht mehr vor Ort („abtransportiert“ …, R4). */
    val verbleib: String? = null,
)

/** Inhalt des PDF: Zähler und Liste, die zuletzt geänderten Patienten zuerst. */
data class Sichtungsbericht(
    val titel: String,
    val begonnen: Instant,
    val stand: Instant,
    val zaehler: Sichtungszaehler,
    val patientenAnzahl: Int,
    val zeilen: List<Berichtszeile>,
    /** Im Hub storniert, eigener Block (LLH-2451, R3); zählt nicht. */
    val stornierte: List<Berichtszeile> = emptyList(),
)

/** Frische `client_id`; Tests legen sie fest. */
fun interface NeueId {
    fun neu(): String

    companion object {
        val UUID_KLEIN = NeueId { UUID.randomUUID().toString() }
    }
}

/**
 * Die Sichtungen dieses Handys: ein Kürzel für vorläufige Nummern, die Patienten und ihre
 * Sichtungen. Unveränderlich; jede Änderung gibt die neue Lage mit ihrem Ergebnis zurück
 * ([Sichtungsaenderung]) und braucht `jetzt`.
 */
@Serializable
data class Sichtungslage(
    /** „S1“ … „S9“, zufällig je Sichtungslage (E4). */
    @SerialName("prefix") val kuerzel: String,
    @SerialName("started_at") @Serializable(with = InstantAlsText::class) val begonnen: Instant,
    @SerialName("changed_at") @Serializable(with = InstantAlsText::class) val geaendert: Instant,
    /** In Reihenfolge des Erfassens. */
    @SerialName("patients") val patienten: List<Sichtungspatient> = emptyList(),
    /** Zuletzt vergebene laufende Zahl ohne Tasche. */
    @SerialName("provisional_count") val laufend: Int = 0,
    /** Der Einsatz, an den die Sichtungslage geht (LLH-2447); fehlt ohne „An Hub senden“. */
    @SerialName("hub") val verbindung: Hubverbindung? = null,
    /** Verfahren, deren Lagefragen schon gezeigt wurden (LLH-2449, E4); fehlt in älteren Ablagen. */
    @SerialName("situation_checked") val lagefragenGezeigt: List<String> = emptyList(),
    /** Zuletzt vom Hub abgeholt (LLH-2451, R6); fehlt ohne Abholen. */
    @SerialName("hub_fetched_at") @Serializable(with = InstantAlsText::class) val hubAbgeholt: Instant? = null,
) {
    // Nummern

    val naechsteVorlaeufigeNummer: String get() = vorlaeufigeNummer(kuerzel, laufend + 1)

    // Lesen

    /** Kommen vor dem ersten geführten Patienten noch die Lagefragen dieses Verfahrens (E4). */
    fun brauchtLagefragen(v: Vorsichtungsverfahren): Boolean = v.kennung !in lagefragenGezeigt

    /** Merkt, dass die Lagefragen des Verfahrens gezeigt wurden; keine Änderung im Sinn der Frist. */
    fun merkeLagefragen(v: Vorsichtungsverfahren): Sichtungslage =
        if (brauchtLagefragen(v)) copy(lagefragenGezeigt = lagefragenGezeigt + v.kennung) else this

    fun patient(clientId: String): Sichtungspatient? = patienten.firstOrNull { it.clientId == clientId }

    /**
     * Patient zu einer Nummer, wie sie angezeigt wird oder eingegeben wurde. Im Hub Stornierte zählen
     * nicht: dieselbe Nummer erfasst neu (LLH-2451, R3).
     */
    fun patientZuNummer(nummer: String): Sichtungspatient? {
        val roh = nummer.trim()
        val aktive = patienten.filter { !it.isStorniert }
        aktive.firstOrNull { it.art == NummerArt.PROVISIONAL && it.nummer == roh }?.let { return it }
        val auf = aufbereitet(roh)
        return aktive.firstOrNull { it.art == NummerArt.PAT && it.nummer == auf }
    }

    /** Wohin ein gescannter oder eingetippter Text führt: eine bekannte Nummer öffnet den Patienten. */
    fun ziel(eingabe: String): Sichtungsziel {
        patientZuNummer(eingabe)?.let { return Sichtungsziel.Vorhanden(it.clientId) }
        val nummer = aufbereitet(eingabe)
        if (nummer.isEmpty() || nummer.codePointCount(0, nummer.length) > NUMMER_MAX) return Sichtungsziel.Ungueltig
        return Sichtungsziel.Neu(nummer)
    }

    val zaehler: Sichtungszaehler
        get() {
            val je = mutableMapOf<Sichtungskategorie, Int>()
            var nicht = 0
            for (p in patienten) {
                if (p.isStorniert) continue
                val k = p.geltendeKategorie
                if (k == null) nicht++ else je[k] = (je[k] ?: 0) + 1
            }
            return Sichtungszaehler(je, nicht)
        }

    /** Die zuletzt geänderten Patienten zuerst; bei gleicher Zeit der zuletzt erfasste. */
    val liste: List<Sichtungspatient>
        get() = patienten.withIndex()
            .sortedWith(compareByDescending<IndexedValue<Sichtungspatient>> { it.value.geaendert }.thenByDescending { it.index })
            .map { it.value }

    /** Verbunden oder vorgemerkt und noch etwas offen: nie (E6, erst nach voller Quittung des Hubs). */
    fun isAbgelaufen(jetzt: Instant): Boolean {
        val v = verbindung
        if (v != null && v.stand != Verbindungsstand.GELOEST && offene.isNotEmpty()) return false
        return !jetzt.isBefore(geaendert.plusSeconds(FRIST_S))
    }

    // Ändern

    /**
     * Erfasst einen neuen Patienten. [nummer] `null` = ohne Tasche, die nächste vorläufige Nummer.
     * [kategorie] `null` = betroffen, nicht gesichtet (nur hier, E17). Ein [vorschlag] der geführten
     * Vorsichtung wird nur mitgeschrieben, wenn [kategorie] sein Vorschlag ist (LLH-2449).
     */
    fun erfasse(
        nummer: String?,
        kategorie: Sichtungskategorie?,
        jetzt: Instant,
        fundort: Fundort? = null,
        von: String? = null,
        vorschlag: Vorsichtungsvorschlag? = null,
        neueId: NeueId = NeueId.UUID_KLEIN,
    ): Sichtungsaenderung {
        if (patienten.size >= PATIENTEN_MAX) return abgewiesen(Sichtungsfehler.LAGE_VOLL)
        var laufendNeu = laufend
        val (wert, art) = if (nummer != null) {
            when (val z = ziel(nummer)) {
                Sichtungsziel.Ungueltig -> return abgewiesen(Sichtungsfehler.NUMMER_UNGUELTIG)
                is Sichtungsziel.Vorhanden -> return abgewiesen(Sichtungsfehler.NUMMER_VERGEBEN)
                is Sichtungsziel.Neu -> z.nummer to NummerArt.PAT
            }
        } else {
            laufendNeu += 1
            vorlaeufigeNummer(kuerzel, laufendNeu) to NummerArt.PROVISIONAL
        }
        val p = Sichtungspatient(
            clientId = neueId.neu(),
            nummer = wert,
            art = art,
            fundort = fundort,
            gesichtetVon = von?.trim()?.takeIf { it.isNotEmpty() },
            sichtungen = listOf(Sichtungseintrag.mit(neueId.neu(), kategorie, jetzt, vorschlag?.vorsichtungFuer(kategorie))),
            geaendert = jetzt,
        )
        return Sichtungsaenderung(
            copy(patienten = patienten + p, laufend = laufendNeu, geaendert = jetzt),
            Sichtungsergebnis.Ok(p.clientId),
        )
    }

    /** Neue Sichtung eines erfassten Patienten; „nicht gesichtet“ geht hier nicht. */
    fun nachsichten(
        clientId: String,
        kategorie: Sichtungskategorie?,
        jetzt: Instant,
        vorschlag: Vorsichtungsvorschlag? = null,
        neueId: NeueId = NeueId.UUID_KLEIN,
    ): Sichtungsaenderung {
        val i = patienten.indexOfFirst { it.clientId == clientId }
        if (i < 0) return abgewiesen(Sichtungsfehler.UNBEKANNT)
        if (kategorie == null) return abgewiesen(Sichtungsfehler.NICHT_GESICHTET_NUR_ZUERST)
        val p = patienten[i]
        if (p.isStorniert) return abgewiesen(Sichtungsfehler.STORNIERT)
        if (!p.nimmtSichtung) return abgewiesen(Sichtungsfehler.NICHT_VOR_ORT)
        if (p.sichtungen.size >= SICHTUNGEN_MAX) return abgewiesen(Sichtungsfehler.ZU_VIELE_SICHTUNGEN)
        val eintrag = Sichtungseintrag.mit(neueId.neu(), kategorie, jetzt, vorschlag?.vorsichtungFuer(kategorie))
        val neu = p.copy(sichtungen = p.sichtungen + eintrag, geaendert = jetzt)
        return Sichtungsaenderung(ersetze(i, neu).copy(geaendert = jetzt), Sichtungsergebnis.Ok(clientId))
    }

    /**
     * Setzt die Notiz: getrimmt, höchstens [NOTIZ_MAX] Unicode-Zeichen wie der Server (`chars()`),
     * nur ganze sichtbare Zeichen; leer entfernt sie.
     */
    fun setzeNotiz(clientId: String, text: String, jetzt: Instant): Sichtungsaenderung {
        val i = patienten.indexOfFirst { it.clientId == clientId }
        if (i < 0) return abgewiesen(Sichtungsfehler.UNBEKANNT)
        val neu = gekuerzt(text.trim()).ifEmpty { null }
        val p = patienten[i]
        if (neu == p.notiz) return Sichtungsaenderung(this, Sichtungsergebnis.Ok(clientId))
        return Sichtungsaenderung(
            ersetze(i, p.copy(notiz = neu, geaendert = jetzt)).copy(geaendert = jetzt),
            Sichtungsergebnis.Ok(clientId),
        )
    }

    /**
     * Trägt den Fundort nach, wenn die Messung erst nach dem Erfassen kommt; einmal, ein vorhandener
     * Fundort bleibt. Keine Änderung im Sinn der Frist; verbunden macht er den Patienten wieder offen
     * ([isOffen]).
     */
    fun setzeFundort(clientId: String, fundort: Fundort): Sichtungslage {
        val i = patienten.indexOfFirst { it.clientId == clientId }
        if (i < 0 || patienten[i].fundort != null) return this
        return ersetze(i, patienten[i].copy(fundort = fundort))
    }

    // Bericht und Ablage

    /** Mit geltender Kategorie (LLH-2451, R1), Stornierte im eigenen Block (R3). */
    fun bericht(jetzt: Instant): Sichtungsbericht {
        fun zeile(p: Sichtungspatient): Berichtszeile {
            val vomHub = p.isKategorieVomHub
            return Berichtszeile(
                nummer = p.nummer,
                kategorie = Anzeige.kategorie(p.geltendeKategorie),
                erfasst = p.erfasst,
                geaendert = p.geaendert,
                isNachgesichtet = p.isNachgesichtet,
                notiz = p.notiz,
                gesichtetVon = p.gesichtetVon,
                grund = if (vomHub) null else p.sichtungen.lastOrNull()?.vorsichtung?.let(Vorsichtungsverfahren::beschreibung),
                isVomHub = vomHub,
                verbleib = p.verbleib?.let(Anzeige::verbleib),
            )
        }
        val (stornierte, aktive) = liste.partition { it.isStorniert }
        return Sichtungsbericht(
            titel = "${Anzeige.SICHTUNG} $kuerzel",
            begonnen = begonnen,
            stand = jetzt,
            zaehler = zaehler,
            patientenAnzahl = gezaehltePatienten,
            zeilen = aktive.map(::zeile),
            stornierte = stornierte.map(::zeile),
        )
    }

    /** JSON der Ablage (vor der Verschlüsselung in der App), Zeiten als ISO-8601 in UTC. */
    fun kodiert(): String = json.encodeToString(serializer(), this)

    private fun abgewiesen(fehler: Sichtungsfehler) = Sichtungsaenderung(this, Sichtungsergebnis.Abgewiesen(fehler))

    private fun ersetze(i: Int, p: Sichtungspatient): Sichtungslage =
        copy(patienten = patienten.toMutableList().also { it[i] = p })

    companion object {
        /** Grenzen wie am Server (`crates/lifeline-fachmodule/src/helfer/sichtung.rs`, `PAT_NUMMER_MAX` in `src/person`). */
        const val PATIENTEN_MAX = 500
        const val SICHTUNGEN_MAX = 50
        const val NOTIZ_MAX = 200
        const val NUMMER_MAX = 32

        /** Ohne offene Verbindung zum Hub löscht die App die Sichtungslage so lange nach der letzten Änderung (E6). */
        const val FRIST_S: Long = 72 * 3600

        private val json = Json { ignoreUnknownKeys = true }

        fun neu(kuerzel: String, jetzt: Instant): Sichtungslage = Sichtungslage(kuerzel, jetzt, jetzt)

        fun zufallsKuerzel(zufall: Random = Random.Default): String = "S${zufall.nextInt(1, 10)}"

        /**
         * Aufbereitete PAT-Nummer, gleich wie `normalisiere_pat_nummer` am Server: aus einer Adresse
         * nur der letzte Pfadteil ohne Abfrage und Anker, dann ohne Leerzeichen und Bindestriche, in
         * Großbuchstaben.
         */
        fun aufbereitet(roh: String): String {
            val text = roh.trim()
            var teil = text
            if (text.contains("://")) {
                val ohne = text.split('?', '#').firstOrNull { it.isNotEmpty() } ?: ""
                teil = ohne.split('/').lastOrNull { it.isNotEmpty() } ?: ""
            }
            return teil.filter { !it.isWhitespace() && it != '-' }.uppercase()
        }

        fun vorlaeufigeNummer(kuerzel: String, laufend: Int): String = "$kuerzel-${laufend.toString().padStart(3, '0')}"

        fun dekodiert(text: String): Sichtungslage = json.decodeFromString(serializer(), text)

        /** Höchstens [NOTIZ_MAX] Codepunkte, nur ganze Grapheme. */
        private fun gekuerzt(text: String): String {
            val grenzen = BreakIterator.getCharacterInstance().apply { setText(text) }
            var anfang = grenzen.first()
            var ende = grenzen.next()
            var punkte = 0
            val aus = StringBuilder()
            while (ende != BreakIterator.DONE) {
                val zeichen = text.substring(anfang, ende)
                punkte += zeichen.codePointCount(0, zeichen.length)
                if (punkte > NOTIZ_MAX) break
                aus.append(zeichen)
                anfang = ende
                ende = grenzen.next()
            }
            return aus.toString()
        }
    }
}

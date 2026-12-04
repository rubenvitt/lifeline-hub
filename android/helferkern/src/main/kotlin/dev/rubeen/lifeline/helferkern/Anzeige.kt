package dev.rubeen.lifeline.helferkern

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** Texte der Seiten, die ohne Oberfläche feststehen; gleich wie in `ios/Helfer/App`. */
object Anzeige {
    /** Relatives Alter der letzten Sendung („vor 12 s“). */
    fun alter(sekunden: Long): String {
        val s = maxOf(0L, sekunden)
        return when {
            s < 60 -> "vor $s s"
            s < 3600 -> "vor ${s / 60} min"
            else -> "vor ${s / 3600} h"
        }
    }

    /**
     * Satz für eine abgewiesene Anfrage: [status] `0` ist ein Netzfehler, [reason] und [error]
     * stammen aus dem Fehler-Body (`{error, reason?}`).
     */
    fun meldung(status: Int, reason: String? = null, error: String? = null): String = when {
        status == 0 -> "Der Server ist nicht erreichbar. Prüfe die Verbindung und versuche es erneut."
        status == 401 -> "Der Code ist ungültig oder abgelaufen. Bitte den QR-Code neu scannen."
        status == 403 && reason == "tracking_off" -> "Die Ortung ist für diese Organisation ausgeschaltet."
        status == 403 && reason == "no_role" -> "Dieses Gerät ortet weder ein Ziel noch eine Person."
        status == 403 && reason == "target_removed" -> "Das Ziel gibt es nicht mehr."
        status == 403 -> "Das ist mit dieser Anmeldung nicht erlaubt."
        status == 409 && reason == "person_session" -> "Auf diesem Gerät ist eine persönliche Anmeldung aktiv."
        status == 409 -> "Das geht im aktuellen Zustand der Anmeldung nicht."
        status == 422 && reason == "invitation_exhausted" ->
            "Diese Einladung ist ausgeschöpft. Bitte die Einsatzleitung um einen neuen QR-Code."
        status == 400 || status == 422 -> error ?: "Die Angaben passen nicht. Bitte prüfen."
        status == 429 -> "Zu viele Versuche. Bitte kurz warten."
        else -> error ?: "Unerwartete Antwort des Servers ($status)."
    }

    /** Hinweis, wenn ein gescannter Text keine Einladung ist. */
    const val KEINE_EINLADUNG = "Das ist kein QR-Code einer Helfer-Einladung."

    /** Hinweis, wenn „Code eingeben“ keine gültige Einladung ergibt. */
    const val EINGABE_UNGUELTIG = "Server oder Code passen nicht. Der Server braucht eine https-Adresse."

    /**
     * Link des QR-Codes aus „Code eingeben“: der Server auch ohne `https://` und mit `/` am Ende,
     * der Code ohne Leerzeichen. `null` ohne Code; ob der Link gilt, entscheidet [deuteHelferLink].
     */
    fun eingabeLink(server: String, code: String): String? {
        var adresse = server.trim().trimEnd('/')
        if (!adresse.lowercase().startsWith("https://")) adresse = "https://$adresse"
        val ohneLeer = code.trim().replace(" ", "")
        if (ohneLeer.isEmpty()) return null
        return "$adresse${HelferLink.PFAD}#$ohneLeer"
    }

    /** Taktisches Zeichen als Text: Organisation · Fachaufgabe; `null` ohne beides. */
    fun zeichen(organisation: String?, funktion: String?): String? =
        listOfNotNull(organisation, funktion).filter { it.isNotEmpty() }.takeIf { it.isNotEmpty() }?.joinToString(" · ")

    // Einrichten, Zuhause, Ich bin dabei, Ich bin raus (Spec Helfer-App eigenes Handy, „Die
    // Helfer-App“, Seiten 1–6); wörtlich aus dem Seitenentwurf (LLH-2394).

    /** Überschrift der Seite „Willkommen“. */
    const val WILLKOMMEN = "Lifeline Helfer auf deinem Handy"
    const val LOS_GEHTS = "Los geht's"
    const val GETEILTES_GERAET = "Das ist ein geteiltes Gerät"
    const val ORG_QR_SCANNEN = "Org-QR scannen"

    /** Hinweis im Sucher beim Scannen des Org-QR. */
    const val ORG_QR = "QR-Code deiner Organisation"
    const val ADRESSE_EINGEBEN = "Adresse eingeben"

    /** Überschrift der Seite „Profil“. */
    const val PROFIL_FRAGE = "Wer bist du?"

    /** Satz unter dem Feld Telefon. */
    const val TELEFON_HINWEIS = "Nur für die Einsatzleitung, wenn die App nicht erreichbar ist."

    /** Satz auf der Seite „Profil“, wohin die Daten gehen. */
    const val PROFIL_HINWEIS = "Deine Daten bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest."
    const val SPEICHERN = "Speichern"

    /** Band am Zuhause mit [Freischaltung.BEANTRAGT]. */
    const val WARTET_AUF_FREISCHALTUNG = "Wartet auf Freischaltung durch deine Organisation"
    const val LAUFENDE_EINSAETZE = "Laufende Einsätze"

    /** An einer Karte mit `reachable = false`; „Ich bin dabei“ bleibt tippbar. */
    const val NICHT_ERREICHBAR = "ELW gerade nicht erreichbar"
    const val ICH_BIN_DABEI = "Ich bin dabei"

    /** Statt „Ich bin dabei“ an einer Karte mit `relay_supported = false`. */
    const val NUR_VOR_ORT = "Nur vor Ort per QR"
    const val EINSATZ_QR_SCANNEN = "Einsatz-QR scannen"

    /** Vorgabe der Zielwahl im Blatt „Ich bin dabei“ (kein Ziel). */
    const val ZIEL_VON_DER_LEITUNG = "Teilt mir die Einsatzleitung zu"

    /** Häkchen, nur mit `tracking_allowed`; gewählt ist ein Ziel Pflicht. */
    const val MICH_ORTEN = "Mich orten lassen"

    /** Häkchen, nur mit `person_tracking_allowed` und nur wählbar mit [MICH_ORTEN]. */
    const val AUCH_ALS_PERSON = "… auch als Person"

    /** Einwilligung über „Anmelden“ im Blatt „Ich bin dabei“. */
    const val EINWILLIGUNG = "Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die Einsatzleitung dieses Einsatzes."
    const val ANMELDEN = "Anmelden"
    const val ICH_BIN_RAUS = "Ich bin raus"

    /** Rückfrage zu „Ich bin raus“: Titel, Text und der Knopf, der bleibt. */
    const val RAUS_FRAGE = "Ich bin raus?"
    const val RAUS_TEXT =
        "Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy."
    const val WEITER_DABEI = "Weiter dabei"

    /** Menü am Zuhause, in dieser Reihenfolge. */
    val MENUE_ZUHAUSE: List<String> = listOf("Profil", "Heimat ändern", "Gerätenutzung", "Code eingeben")

    private val uhrzeit: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
    private val tagUndUhrzeit: DateTimeFormatter = DateTimeFormatter.ofPattern("dd.MM. HH:mm")

    /**
     * Beginn eines Einsatzes der Liste (`started_at`, UTC im Format des Servers) in Ortszeit [zone]:
     * „seit 08:15“ am selben Tag wie [jetzt], sonst „seit 03.12. 22:40“; `null`, wenn unlesbar.
     */
    fun beginn(startedAt: String, jetzt: Instant, zone: ZoneId = ZoneId.systemDefault()): String? {
        val beginn = Wire.serverzeit(startedAt)?.atZone(zone) ?: return null
        val format = if (beginn.toLocalDate() == jetzt.atZone(zone).toLocalDate()) uhrzeit else tagUndUhrzeit
        return "seit ${beginn.format(format)}"
    }

    /** „geführt von <Name>“ an einer Karte der Liste; ohne Namen `null`. */
    fun gefuehrtVon(name: String?): String? = name?.trim()?.takeIf { it.isNotEmpty() }?.let { "geführt von $it" }

    /**
     * Satz für eine Antwort der Heimat ([entscheideHeimat]): eigene Sätze für [HeimatAntwort.ENTZOGEN],
     * [HeimatAntwort.NUR_VOR_ORT], [HeimatAntwort.GESCHLOSSEN] und [HeimatAntwort.VOLL]; für
     * [HeimatAntwort.MELDUNG] der Satz des Servers ([error]). `null` heißt: kein eigener Satz, die App
     * nimmt [meldung] mit Status und `reason` (bei [HeimatAntwort.WEITER] gar keinen).
     */
    fun meldungHeimat(antwort: HeimatAntwort, error: String? = null): String? = when (antwort) {
        HeimatAntwort.ENTZOGEN -> "Dieses Gerät ist nicht mehr freigeschaltet."
        HeimatAntwort.NUR_VOR_ORT -> NUR_VOR_ORT
        HeimatAntwort.GESCHLOSSEN -> "Die Selbstanmeldung ist für diesen Einsatz geschlossen."
        HeimatAntwort.VOLL -> "Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen."
        HeimatAntwort.MELDUNG -> error
        HeimatAntwort.WEITER, HeimatAntwort.WIEDERHOLEN -> null
    }
}

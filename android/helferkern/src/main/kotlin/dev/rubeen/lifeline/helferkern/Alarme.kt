package dev.rubeen.lifeline.helferkern

import java.util.Locale
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Ein offener Alarm des Geräts (`HelferGeraetAlarm`, `GET /api/helper-devices/me/alarms`, ADR-0176).
 * Nur im Speicher, nie auf der Platte.
 */
@Serializable
data class HelferAlarm(
    val id: Long,
    @SerialName("incident_id") val incidentId: Long,
    /** Stichwort des Einsatzes, ohne Stichwort die Bezeichnung. */
    val keyword: String,
    val location: String? = null,
    val text: String? = null,
    /** UTC im Format des Servers ([Wire.serverzeit]). */
    @SerialName("triggered_at") val triggeredAt: String,
    /** `coming`, `coming_in`, `not_coming` oder `null` ohne Antwort. */
    val response: String? = null,
    val minutes: Int? = null,
)

/** Body von `POST /api/helper-devices/me/alarms/{id}/response`; [minutes] nur bei `coming_in`. */
@Serializable
data class Antwortsendung(val response: String, val minutes: Int? = null)

/** Was die Person auf der Alarmseite tippt. */
sealed interface Alarmwahl {
    data object Komme : Alarmwahl

    data class KommeIn(val minuten: Int) : Alarmwahl

    data object KommeNicht : Alarmwahl

    companion object {
        /** Wahl aus den gemeinsamen Fällen (`komme`, `komme_in`, `komme_nicht`); `komme_in` ohne Minuten gibt es nicht. */
        fun aus(wahl: String, minuten: Int?): Alarmwahl? = when (wahl) {
            "komme" -> Komme
            "komme_in" -> minuten?.let(::KommeIn)
            "komme_nicht" -> KommeNicht
            else -> null
        }
    }
}

/** Kopplung des Geräts, gemessen am Einsatz eines Alarms (gemeinsame Fälle `anmelden`). */
enum class Kopplungslage(val wire: String) {
    KEINE("keine"),

    /** Gekoppelt am Einsatz des Alarms, am Server der Heimat. */
    DIESER_EINSATZ("dieser_einsatz"),

    /** Gekoppelt an einem anderen Einsatz (oder einem, den die App nicht sicher zuordnen kann). */
    ANDERER_EINSATZ("anderer_einsatz"),
}

/** Folge der Antwort auf `POST …/response` (gemeinsame Fälle `antwort_folge`). */
enum class Antwortfolge(val wire: String) {
    FERTIG("fertig"),
    WEG("weg"),
    BEENDET("beendet"),
    ENTZOGEN("entzogen"),
    FEHLER("fehler"),
    WIEDERHOLEN("wiederholen"),
}

/** Folge der Anmeldung (`POST …/me/incidents/{id}/join` mit `alarm_id`, gemeinsame Fälle `join_folge`). */
enum class Anmeldefolge(val wire: String) {
    ANGEMELDET("angemeldet"),
    GESCHLOSSEN("geschlossen"),
    ENTZOGEN("entzogen"),
    WIEDERHOLEN("wiederholen"),
    FEHLER("fehler"),
}

/**
 * Entscheidungen zu Alarmen in der Helfer-App (ADR-0176; gemeinsame Fälle
 * `src-tauri/faelle/helfer-alarm.json`). Hinweise sind Schlüssel von `texte` ([AlarmAnzeige.ALLE]).
 */
object Alarme {
    const val COMING = "coming"
    const val COMING_IN = "coming_in"
    const val NOT_COMING = "not_coming"

    /** Erlaubte Minuten bei „Komme in …“ (`MINUTEN` in crates/lifeline-fachmodule/src/helfer/alarm.rs). */
    val MINUTEN = listOf(5, 10, 15, 30)

    /** Erinnerung an einen offenen Alarm ohne Antwort nach 120 und 300 s (nur Android, Fälle `erinnerung`). */
    val ERINNERUNG_NACH_MS = listOf(120_000L, 300_000L)

    /** Body der Antwort; `null` für Minuten außerhalb von [MINUTEN]. */
    fun sendung(w: Alarmwahl): Antwortsendung? = when (w) {
        Alarmwahl.Komme -> Antwortsendung(COMING)
        is Alarmwahl.KommeIn -> if (w.minuten in MINUTEN) Antwortsendung(COMING_IN, w.minuten) else null
        Alarmwahl.KommeNicht -> Antwortsendung(NOT_COMING)
    }

    /**
     * Ob nach der Antwort [antwort] angemeldet wird (`join` mit `alarm_id`), und der Hinweis dazu:
     * nur „Komme“ ohne Kopplung; schon am Einsatz gekoppelt kein zweites `join` (der Server
     * ersetzte die Kopplung), an einem anderen nur antworten mit `schon_angemeldet`.
     */
    fun anmelden(antwort: String, kopplung: Kopplungslage): Pair<Boolean, String?> {
        val kommt = antwort == COMING || antwort == COMING_IN
        return when {
            !kommt -> false to null
            kopplung == Kopplungslage.KEINE -> true to null
            kopplung == Kopplungslage.ANDERER_EINSATZ -> false to "schon_angemeldet"
            else -> false to null
        }
    }

    /** Folge der Antwort nach Status (0 ohne Netz) und `reason`; jeder 409 heißt beendet. */
    fun antwortfolge(status: Int, grund: String?): Antwortfolge = when {
        status in 200..299 -> Antwortfolge.FERTIG
        status == 404 -> Antwortfolge.WEG
        status == 409 -> Antwortfolge.BEENDET
        status == 401 -> Antwortfolge.ENTZOGEN
        isVoruebergehend(status) -> Antwortfolge.WIEDERHOLEN
        else -> Antwortfolge.FEHLER
    }

    /**
     * Folge der Anmeldung und ihr Hinweis; nur 409 `enrollment_closed` heißt geschlossen (die Antwort
     * gilt), vorübergehende Fehler bieten „Erneut anmelden“, ohne Wiederholung von selbst.
     */
    fun anmeldefolge(status: Int, grund: String?): Pair<Anmeldefolge, String?> = when {
        status in 200..299 -> Anmeldefolge.ANGEMELDET to "angemeldet"
        status == 409 && grund == "enrollment_closed" -> Anmeldefolge.GESCHLOSSEN to "anmeldung_geschlossen"
        status == 401 -> Anmeldefolge.ENTZOGEN to null
        isVoruebergehend(status) -> Anmeldefolge.WIEDERHOLEN to "anmelden_fehlgeschlagen"
        else -> Anmeldefolge.FEHLER to "anmelden_fehlgeschlagen"
    }

    private fun isVoruebergehend(status: Int) = status == 0 || status == 408 || status == 429 || status >= 500

    /** Ob [a] eine Mitteilung bekommt: ohne Antwort und noch nicht gemeldet; kein Zeitfenster, er ist offen. */
    fun sollMitteilen(a: HelferAlarm, gemeldet: Set<Long>): Boolean = a.response == null && a.id !in gemeldet

    /** Stufe der Erinnerung zu [jetztMs]: vergangene Zeitpunkte aus [ERINNERUNG_NACH_MS]; 0 ohne lesbare Zeit. */
    fun stufe(a: HelferAlarm, jetztMs: Long): Int {
        val ausgeloest = Wire.serverzeit(a.triggeredAt)?.toEpochMilli() ?: return 0
        return ERINNERUNG_NACH_MS.count { jetztMs - ausgeloest >= it }
    }

    /** Neue Stufe der Erinnerung über [gemeldeteStufe] hinaus oder `null`; nie mit Antwort. */
    fun erinnerungsstufe(a: HelferAlarm, gemeldeteStufe: Int, jetztMs: Long): Int? {
        if (a.response != null) return null
        return stufe(a, jetztMs).takeIf { it > gemeldeteStufe }
    }

    /** Titel der Mitteilung: das Stichwort, bei einer Erinnerung mit „Erinnerung · “ davor. */
    fun meldungTitel(a: HelferAlarm, stufe: Int): String = (if (stufe > 0) Auftraege.ERINNERUNG else "") + a.keyword

    /** Text der Mitteilung: Ort und Alarmtext, je vorhanden, durch einen Zeilenumbruch getrennt (wie der Server). */
    fun meldungText(a: HelferAlarm): String =
        listOfNotNull(a.location, a.text).map { it.trim() }.filter { it.isNotEmpty() }.joinToString("\n")
}

/**
 * Ob der Helfer-Dienst nach Neustart oder Update von selbst startet (ADR-0176): nur mit
 * eingeschalteter Alarmierung und freigeschaltetem Gerät.
 */
object Selbststart {
    fun soll(schalter: Boolean, freigeschaltet: Boolean): Boolean = schalter && freigeschaltet
}

/**
 * Feste Texte der Alarmierung beider Apps; Wortlaut wie `texte` in `helfer-alarm.json`
 * (`AlarmeFaelleTest` prüft beide Richtungen). Nicht in [Anzeige].
 */
object AlarmAnzeige {
    const val KARTE_TITEL = "Alarmierung"
    const val SCHALTER = "Alarmierung empfangen"
    const val ERKLAERUNG = "Die Einsatzleitung kann dich über dieses Handy in einen Einsatz rufen."
    const val HINWEIS_MITTEILUNGEN_AUS = "Mitteilungen sind aus. So kommt kein Alarm an."
    const val HINWEIS_KRITISCH_FEHLT = "Bei Stumm oder Fokus klingelt der Alarm noch nicht. Dafür fehlt eine Freigabe von Apple."
    const val HINWEIS_AKKU = "Die Akku-Optimierung kann den Empfang beenden. Nimm die App davon aus."
    const val HINWEIS_VOLLBILD = "Alarme dürfen nicht als Vollbild erscheinen. Du siehst sie nur als Mitteilung."
    const val HINWEIS_NEUSTART = "Nach einem Neustart kommt ein Alarm erst an, wenn du das Handy einmal entsperrt hast."
    const val HINWEIS_NICHT_VERBUNDEN = "Gerade keine Verbindung zur Einrichtung. Alarme kommen an, sobald sie wieder steht."
    const val HINWEIS_PUSH_FEHLT = "Anmeldung für Alarme hat nicht geklappt. Schalte die Alarmierung aus und wieder ein."
    const val PROBEALARM = "Probealarm an mich"
    const val PROBEALARM_UNTERWEGS = "Probealarm ist unterwegs."
    const val PROBEALARM_WARTEN = "Ein Probealarm geht nur einmal je Minute."
    const val PROBEALARM_TITEL = "Probealarm"
    const val PROBEALARM_TEXT = "So klingt ein Alarm. Antworten musst du nicht."
    const val OFFENER_ALARM = "Offener Alarm"
    const val KOMME = "Komme"
    const val KOMME_IN = "Komme in …"
    const val KOMME_IN_MINUTEN = "Komme in %d min"
    const val KOMME_NICHT = "Komme nicht"
    const val DEINE_ANTWORT = "Deine Antwort"
    const val ALARM_BEENDET = "Der Alarm ist beendet."
    const val ANTWORT_FEHLER = "Antwort nicht gesendet. Versuch es noch einmal."
    const val ANGEMELDET = "Antwort gesendet. Du bist am Einsatz angemeldet."
    const val SCHON_ANGEMELDET = "Antwort gesendet. Du bist noch an einem anderen Einsatz angemeldet."
    const val ANMELDUNG_GESCHLOSSEN = "Antwort gesendet. Anmelden geht an diesem Einsatz gerade nicht."
    const val ANMELDEN_FEHLGESCHLAGEN = "Antwort gesendet. Anmelden hat nicht geklappt."
    const val ERNEUT_ANMELDEN = "Erneut anmelden"
    const val EINSTELLUNGEN_OEFFNEN = "Einstellungen öffnen"
    const val SPERRBILD_TITEL = "Alarm"
    const val SPERRBILD_ANSEHEN = "Ansehen"
    const val RUECKFALL_TEXT = "Öffnen, um den Alarm zu sehen."
    const val DIENST_BEREIT = "Alarmierung empfangsbereit"
    const val DIENST_VERBINDET = "Verbindung zur Einrichtung wird aufgebaut"

    /** Schlüssel aus `texte` → Wortlaut; Hinweise des Kerns ([Alarme.anmelden], [Alarme.anmeldefolge]) sind Schlüssel. */
    val ALLE: Map<String, String> = mapOf(
        "karte_titel" to KARTE_TITEL,
        "schalter" to SCHALTER,
        "erklaerung" to ERKLAERUNG,
        "hinweis_mitteilungen_aus" to HINWEIS_MITTEILUNGEN_AUS,
        "hinweis_kritisch_fehlt" to HINWEIS_KRITISCH_FEHLT,
        "hinweis_akku" to HINWEIS_AKKU,
        "hinweis_vollbild" to HINWEIS_VOLLBILD,
        "hinweis_neustart" to HINWEIS_NEUSTART,
        "hinweis_nicht_verbunden" to HINWEIS_NICHT_VERBUNDEN,
        "hinweis_push_fehlt" to HINWEIS_PUSH_FEHLT,
        "probealarm" to PROBEALARM,
        "probealarm_unterwegs" to PROBEALARM_UNTERWEGS,
        "probealarm_warten" to PROBEALARM_WARTEN,
        "probealarm_titel" to PROBEALARM_TITEL,
        "probealarm_text" to PROBEALARM_TEXT,
        "offener_alarm" to OFFENER_ALARM,
        "komme" to KOMME,
        "komme_in" to KOMME_IN,
        "komme_in_minuten" to KOMME_IN_MINUTEN,
        "komme_nicht" to KOMME_NICHT,
        "deine_antwort" to DEINE_ANTWORT,
        "alarm_beendet" to ALARM_BEENDET,
        "antwort_fehler" to ANTWORT_FEHLER,
        "angemeldet" to ANGEMELDET,
        "schon_angemeldet" to SCHON_ANGEMELDET,
        "anmeldung_geschlossen" to ANMELDUNG_GESCHLOSSEN,
        "anmelden_fehlgeschlagen" to ANMELDEN_FEHLGESCHLAGEN,
        "erneut_anmelden" to ERNEUT_ANMELDEN,
        "einstellungen_oeffnen" to EINSTELLUNGEN_OEFFNEN,
        "sperrbild_titel" to SPERRBILD_TITEL,
        "sperrbild_ansehen" to SPERRBILD_ANSEHEN,
        "rueckfall_text" to RUECKFALL_TEXT,
        "dienst_bereit" to DIENST_BEREIT,
        "dienst_verbindet" to DIENST_VERBINDET,
    )

    /** „Komme in 10 min“. */
    fun kommeIn(minuten: Int): String = String.format(Locale.ROOT, KOMME_IN_MINUTEN, minuten)

    /** Text einer gegebenen Antwort für „Deine Antwort“; `null` ohne Antwort. */
    fun antwort(a: HelferAlarm): String? = when (a.response) {
        Alarme.COMING -> KOMME
        Alarme.COMING_IN -> a.minutes?.let(::kommeIn) ?: KOMME_IN
        Alarme.NOT_COMING -> KOMME_NICHT
        else -> null
    }
}

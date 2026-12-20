package dev.rubeen.lifeline.helferkern

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Feste Texte der Seiten und Meldungen der Modelle; gleich wie `Anzeige` in `ios/HelferKern`. Jede
 * Konstante steht mit demselben Wortlaut in `src-tauri/faelle/helfer-einrichtung.json` („texte“), geprüft
 * in `AnzeigeTexteTest`. Texte mit Werten stehen als Anfang, die App hängt den Wert an.
 */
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
        status == 401 -> "Der Code ist ungültig oder abgelaufen. Bitte den Code prüfen oder neu scannen."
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
    /** Nebenknopf unter dem Sucher (Seite „Heimat“, Scanner): QR-Code aus einem Bild (LLH-2530). */
    const val BILD_WAEHLEN = "Bild wählen"
    /** Überschrift der Seite „Profil“. */
    const val PROFIL_FRAGE = "Wer bist du?"
    /** Satz unter dem Feld Telefon. */
    const val TELEFON_HINWEIS = "Nur für die Einsatzleitung, wenn die App nicht erreichbar ist."
    /** Satz auf der Seite „Profil“, wohin die Daten gehen. */
    const val PROFIL_HINWEIS =
        "Dein Name geht an deine Organisation, damit sie dein Handy freischaltet. Qualifikationen und Telefon bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest."
    const val SPEICHERN = "Speichern"
    /** Band am Zuhause mit `Freischaltung.BEANTRAGT`. */
    const val WARTET_AUF_FREISCHALTUNG = "Wartet auf Freischaltung durch deine Organisation"
    const val LAUFENDE_EINSAETZE = "Laufende Einsätze"
    /** An einer Karte mit `reachable = false`; „Ich bin dabei“ bleibt tippbar. */
    const val NICHT_ERREICHBAR = "ELW gerade nicht erreichbar"
    /** Auf „Wartet“, solange die vermittelte Kopplung ihr ELW nicht erreicht ([wartetHinweis]). */
    const val WARTET_NICHT_ERREICHBAR = "ELW gerade nicht erreichbar, Anmeldung wird zugestellt, sobald es sich meldet."

    /**
     * Hinweis auf „Wartet“ aus `reachable` des Zustands (LLH-2392): nur bei `false` der Satz der
     * Spec, sonst nichts (ohne Vermittlung oder bei einem älteren Server fehlt nichts).
     */
    fun wartetHinweis(reachable: Boolean?): String? = if (reachable == false) WARTET_NICHT_ERREICHBAR else null
    const val ICH_BIN_DABEI = "Ich bin dabei"
    /** Statt „Ich bin dabei“ an einer Karte mit `relay_supported = false`. */
    const val NUR_VOR_ORT = "Nur vor Ort per QR"
    const val EINSATZ_QR_SCANNEN = "Einsatz-QR scannen"
    /** Vorgabe der Zielwahl im Blatt „Ich bin dabei“ (kein Ziel). */
    const val ZIEL_VON_DER_LEITUNG = "Teilt mir die Einsatzleitung zu"
    /** Häkchen, nur mit `tracking_allowed`; gewählt ist ein Ziel Pflicht. */
    const val MICH_ORTEN = "Mich orten lassen"
    /** Häkchen, nur mit `person_tracking_allowed` und nur wählbar mit „Mich orten lassen“. */
    const val AUCH_ALS_PERSON = "… auch als Person"
    /** Einwilligung über „Anmelden“ im Blatt „Ich bin dabei“ und auf „Anmelden“. */
    const val EINWILLIGUNG =
        "Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die Einsatzleitung dieses Einsatzes."
    /** Zusatz zur [EINWILLIGUNG] mit „Mich orten lassen“: was an wen geht und bis wann. */
    const val EINWILLIGUNG_ORTUNG =
        "Mit „Mich orten lassen“ sendet Lifeline Helfer deine Position an die Einsatzleitung, auch bei gesperrtem Bildschirm, bis du raus bist, pausierst oder der Einsatz endet. Gespeichert wird nur die letzte Position."
    /** Unter „… auch als Person“. */
    const val PERSON_ZUORDNUNG = "Die Einsatzleitung ordnet dich beim Bestätigen einer Kraft zu."

    /** Einwilligungssatz über „Anmelden“; mit „Mich orten lassen“ dazu [EINWILLIGUNG_ORTUNG]. */
    fun einwilligung(mitOrtung: Boolean): String = if (mitOrtung) "$EINWILLIGUNG $EINWILLIGUNG_ORTUNG" else EINWILLIGUNG
    const val ANMELDEN = "Anmelden"
    const val ICH_BIN_RAUS = "Ich bin raus"
    /** Rückfrage zu „Ich bin raus“: Titel, Text und der Knopf, der bleibt. */
    const val RAUS_FRAGE = "Ich bin raus?"
    const val RAUS_TEXT =
        "Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy."
    const val WEITER_DABEI = "Weiter dabei"
    // Allgemein.
    /** Name der App im Kopf der Seiten. */
    const val APP_NAME = "Lifeline Helfer"
    const val ZURUECK = "Zurück"
    const val ABBRECHEN = "Abbrechen"
    const val WEITER = "Weiter"
    const val SCHLIESSEN = "Schließen"
    const val AENDERN = "Ändern"
    const val MENUE = "Menü"
    // Willkommen, Heimat, Profil.
    const val WILLKOMMEN_AUGENBRAUE = "Willkommen"
    const val HEIMAT = "Heimat"
    /** Fortschritt, solange der Org-QR beantragt wird. */
    const val FREISCHALTUNG_WIRD_BEANTRAGT = "Freischaltung wird beantragt …"
    /** Feld im Dialog „Adresse eingeben“. */
    const val ADRESSE = "Adresse"
    /** Zweites Feld im Dialog „Adresse eingeben“: mit Code wie der Org-QR (LLH-2530). */
    const val ORG_CODE = "Org-Code · freiwillig"
    /** Satz im Dialog „Adresse eingeben“. */
    const val ADRESSE_TEXT =
        "Adresse und Org-Code stehen unter dem Org-QR. Ohne Org-Code merkt sich die App nur die Adresse; anmelden geht dann mit dem Einsatz-QR."
    const val PROFIL = "Profil"
    const val NAME = "Name"
    const val QUALIFIKATIONEN = "Qualifikationen"
    const val TELEFON = "Telefon · freiwillig"
    /** Unter dem Freitextfeld der Qualifikationen (ohne Katalog). */
    const val QUALIFIKATIONEN_KOMMA = "Mehrere durch Komma trennen."
    /** Suche in der Liste der Qualifikationen ohne Treffer. */
    const val KEINE_QUALIFIKATION = "Keine Qualifikation passt."
    // Zuhause: Band, Liste, Menü und Dialoge.
    /** Beginn der Zeile „Beantragt <Tag> <Uhrzeit>“ im Band; die Zeit formatiert die App. */
    const val BEANTRAGT = "Beantragt"
    /** Beginn von „Stand <Uhrzeit>“ an der Liste; die Zeit formatiert die App. */
    const val STAND = "Stand"
    /** Zeile am Zuhause mit `Freischaltung.KEINE`. */
    const val KEINE_FREISCHALTUNG = "Anmelden geht mit dem Einsatz-QR."
    /** Titel des Bands mit `Freischaltung.ENTZOGEN`. */
    const val ENTZOGEN = "Dieses Gerät ist nicht mehr freigeschaltet."
    /** Zeile des Bands mit `Freischaltung.ENTZOGEN`. */
    const val ENTZOGEN_ZEILE = "Anmelden geht weiter mit dem Einsatz-QR."
    /** Beschriftung des Hakens neben der Heimat. */
    const val FREIGESCHALTET = "Freigeschaltet"
    const val EINSAETZE_LADEN = "Einsätze werden geladen …"
    /** Leere Liste „Laufende Einsätze“. */
    const val KEIN_EINSATZ = "Gerade läuft kein Einsatz, an dem du dich anmelden kannst."
    const val MENUE_PROFIL = "Profil"
    const val MENUE_HEIMAT = "Heimat ändern"

    /** Rückfrage eines Org-Links bei schon gesetzter Heimat (LLH-2456); [NEUE_HEIMAT] + Host. */
    const val HEIMAT_AENDERN_FRAGE = "Heimat ändern?"
    const val NEUE_HEIMAT = "Neue Heimat: "

    /** Org-Link während einer Anmeldung (LLH-2456). */
    const val HEIMAT_NACH_RAUS = "Das geht erst nach „Ich bin raus“."
    const val MENUE_NUTZUNG = "Gerätenutzung"
    const val MENUE_CODE = "Code eingeben"
    const val NUTZUNG_EIGEN = "Mein Handy"
    const val NUTZUNG_EIGEN_TEXT = "Das Profil bleibt auf diesem Handy."
    const val NUTZUNG_GETEILT = "Geteiltes Gerät"
    const val NUTZUNG_GETEILT_TEXT =
        "Kein Profil auf dem Gerät. Name und Qualifikationen kommen bei jeder Anmeldung neu."
    /**
     * `name` im Antrag eines geteilten Geräts (es hat keine Person); `device_name` ist das Modell.
     * Der Admin sieht beides und „geteilt“.
     */
    const val ANTRAG_NAME_GETEILT = "Geteiltes Gerät"
    /** Beim Wechsel zu „Geteiltes Gerät“ mit Profil. */
    const val NUTZUNG_PROFIL_GELOESCHT = "Das Profil wird von diesem Handy gelöscht."
    /** Satz im Dialog „Code eingeben“. */
    const val CODE_TEXT = "Server und Code stehen unter dem QR-Code der Einsatzleitung."
    const val SERVER = "Server"
    const val CODE = "Code"
    // Ich bin dabei und Anmelden.
    const val ZIEL = "Ziel"
    const val ZIEL_FREIWILLIG = "Ziel · freiwillig"
    const val ZIELE_LADEN = "Ziele werden geladen …"
    const val ZIELE_ERNEUT_LADEN = "Ziele erneut laden"
    /** Hinweis am Ziel, wenn „Mich orten lassen“ gewählt ist und kein Ziel. */
    const val ZIEL_NOETIG = "Wer sich orten lässt, wählt ein Ziel."
    const val KEINE_ZIELE =
        "Der Einsatz hat noch keine Einheiten oder Fahrzeuge. Bitte die Einsatzleitung fragen."
    /** Überschrift der Seite „Anmelden“. */
    const val ANMELDEN_TITEL = "Mit wem bist du unterwegs?"
    // Angemeldet und Beendet.
    const val ORTUNG_AN = "Ortung an"
    const val ORTUNG_AN_TEXT =
        "Deine Position geht an die Einsatzleitung, auch bei gesperrtem Bildschirm."
    const val ORTUNG_PAUSIERT = "Ortung pausiert"
    const val ORTUNG_PAUSIERT_TEXT =
        "Die Einsatzleitung sieht „pausiert“. Deine Position geht erst nach „Fortsetzen“ wieder raus."
    /** Titel ohne „Mich orten lassen“. */
    const val ANGEMELDET = "Angemeldet"
    /** Erklärung ohne „Mich orten lassen“. */
    const val ANGEMELDET_TEXT =
        "Die Einsatzleitung sieht dich mit deinem Profil. Deine Position geht nicht raus."
    const val ALS_PERSON = "Als Person"
    const val LETZTE_SENDUNG = "Letzte Sendung"
    const val NOCH_KEINE = "noch keine"
    const val VERBINDUNG = "Verbindung"
    const val VERBINDUNG_PRUEFEN = "wird geprüft"
    const val VERBUNDEN = "verbunden"
    const val OHNE_NETZ = "ohne Netz"
    /** Beginn von „ohne Netz, neuer Versuch in 12 s“; die Frist formatiert die App. */
    const val OHNE_NETZ_VERSUCH = "ohne Netz, neuer Versuch"
    const val ANGEMELDET_BIS = "Angemeldet bis"
    const val PAUSIEREN = "Pausieren"
    const val FORTSETZEN = "Fortsetzen"
    /** Augenbraue der Seite „Beendet“. */
    const val ORTUNG_AUS = "Ortung aus"
    const val EINSATZ = "Einsatz"
    /** Überschrift und Erklärung der Seite „Beendet“ je Grund ([Grund]). */
    const val ENDE_EINSATZ_BEENDET = "Einsatz beendet"
    const val ENDE_EINSATZ_BEENDET_TEXT = "Der Einsatz ist beendet. Die Ortung ist aus."
    const val ENDE_ENTFERNT = "Abgemeldet durch die Einsatzleitung"
    const val ENDE_ENTFERNT_TEXT = "Die Einsatzleitung hat dich entfernt. Die Ortung ist aus."
    const val ENDE_ABGELAUFEN = "Anmeldung abgelaufen"
    const val ENDE_ABGELAUFEN_TEXT = "Die Anmeldung ist abgelaufen. Die Ortung ist aus."
    const val ENDE_ABGELEHNT = "Anmeldung abgelehnt"
    const val ENDE_ABGELEHNT_TEXT = "Die Einsatzleitung hat die Anmeldung abgelehnt. Die Ortung ist aus."
    const val ENDE_ABGEMELDET = "Abgemeldet"
    const val ENDE_ABGEMELDET_TEXT = "Du hast dich abgemeldet. Die Ortung ist aus."
    const val ENDE_FUEHRUNG_GEWECHSELT = "Führung gewechselt"
    const val ENDE_FUEHRUNG_GEWECHSELT_TEXT =
        "Den Einsatz führt jetzt eine andere Stelle. Bitte neu anmelden. Die Ortung ist aus."
    // Meldungen der Modelle, soweit nicht `meldung(…)`.
    const val SELBSTANMELDUNG_GESCHLOSSEN = "Die Selbstanmeldung ist für diesen Einsatz geschlossen."
    const val ELW_VOLL =
        "Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen."
    /** Auf „Heimat“: weder Org-QR noch Einsatz-QR. */
    const val KEIN_ORG_QR = "Das ist kein QR-Code deiner Organisation."
    /** Aus „Bild wählen“: im gewählten Bild steht kein QR-Code (LLH-2530). */
    const val KEIN_QR_IM_BILD = "Im Bild ist kein QR-Code."
    /** Blatt der iOS-Share-Extension (LLH-2531); Android zeigt das Teilen-Menü des Systems. */
    const val TEILEN_OEFFNEN = "In Lifeline Helfer öffnen"
    const val TEILEN_ORG = "Zugang der Organisation"
    const val TEILEN_EINSATZ = "Einladung zum Einsatz"
    const val TEILEN_NICHT_GEOEFFNET = "Lifeline Helfer konnte nicht geöffnet werden."
    /** Aus „Adresse eingeben“. */
    const val ADRESSE_UNGUELTIG = "Die Adresse passt nicht. Die Heimat braucht eine https-Adresse."
    const val PROFIL_NICHT_GESPEICHERT = "Das Profil ließ sich auf diesem Handy nicht speichern."
    const val ORTUNG_NICHT_GESTARTET =
        "Die Ortung ließ sich nicht starten. Öffne die App und versuche es erneut."

    // Sichtung am Handy (LLH-2445, Seiten LLH-2446).
    /** Überschrift der Karte und der Übersicht „Sichtung“ (LLH-2445). */
    const val SICHTUNG = "Sichtung"
    const val NUR_AUF_DIESEM_HANDY = "nur auf diesem Handy"
    const val PATIENT_SICHTEN = "Patient sichten"
    const val PAT_NUMMER = "PAT-Nummer"
    const val PAT_NUMMER_HINWEIS = "Nummer der Patiententasche scannen oder eintippen"
    const val OHNE_TASCHE = "Ohne Tasche"
    const val STANDORT_MIT = "Standort wird mit gespeichert"
    const val SK1 = "SK I"
    const val SK2 = "SK II"
    const val SK3 = "SK III"
    const val SK4 = "SK IV"
    const val TOT = "tot"
    const val UNVERLETZT = "unverletzt"
    const val SK1_TEXT = "akut"
    const val SK2_TEXT = "schwer"
    const val SK3_TEXT = "leicht"
    const val SK4_TEXT = "abwartend"
    const val TOT_TEXT = "verstorben"
    const val UNVERLETZT_TEXT = "ohne Verletzung"
    const val NICHT_GESICHTET = "Betroffen, nicht gesichtet"
    const val GESPEICHERT = "Gespeichert"
    /** Anfang; die App hängt die Nummer an. */
    const val NOTIZ_ZU = "Notiz zu "
    const val NOTIZ = "Notiz"
    const val FERTIG = "Fertig"
    const val NACHGESICHTET = "nachgesichtet"
    const val NACHSICHTEN = "Nachsichten"
    const val ERSTSICHTUNG = "Erstsichtung"
    const val VERLAUF = "Verlauf"
    const val FUNDORT = "Fundort"
    const val OHNE_FUNDORT = "ohne Standort"
    /** Anfang; die App hängt den Namen an. */
    const val GESICHTET_VON = "gesichtet von "
    const val EIN_PATIENT = "1 Patient"
    /** Nach der Zahl: „8 Patienten“. */
    const val PATIENTEN = "Patienten"
    const val KEINE_PATIENTEN = "Noch niemand gesichtet."
    const val ALS_PDF_TEILEN = "Als PDF teilen"
    const val SICHTUNG_BEENDEN = "Sichtung beenden"
    const val BEENDEN_FRAGE = "Sichtung beenden?"
    const val BEENDEN_TEXT =
        "Alle Patienten und Sichtungen werden von diesem Handy gelöscht. Das lässt sich nicht rückgängig machen."
    const val LOESCHEN = "Löschen"
    const val FRIST_HINWEIS = "Die App löscht die Sichtung 72 Stunden nach der letzten Änderung."
    const val PDF_HINWEIS = "Erstellt mit Lifeline Helfer. Nur Nummern, keine Namen."
    /** Anfang; die App hängt Datum und Uhrzeit an. */
    const val STAND_PDF = "Stand "
    const val NUMMER_UNGUELTIG = "Diese Nummer passt nicht. Bitte erneut scannen oder eintippen."
    const val NUMMER_VERGEBEN = "Diese Nummer ist schon gesichtet."
    const val LAGE_VOLL = "Mehr als 500 Patienten passen nicht in eine Sichtung."
    const val ZU_VIELE_SICHTUNGEN = "Dieser Patient hat schon 50 Sichtungen."
    const val SICHTUNG_NICHT_GESPEICHERT = "Die Sichtung ließ sich auf diesem Handy nicht speichern."

    // An Hub senden (LLH-2447, Entwurf LLH-2443 E8, E9, E13–E16).
    const val AN_HUB_SENDEN = "An Hub senden"
    const val AN_HUB_SENDEN_HINWEIS = "Wähle den Einsatz. Danach sendet die App jede Änderung von selbst."
    const val KEIN_ZIEL = "Kein Einsatz zum Senden"
    const val KEIN_ZIEL_TEXT =
        "Richte die App mit deinem Hub ein oder scanne den QR-Code des Einsatzes. Bis dahin bleibt alles auf diesem Handy."
    const val KEINE_SENDEZIELE = "Gerade läuft kein Einsatz mit Personen."
    const val SENDEZIELE_LADEN = "Einsätze werden geladen …"
    const val EINSATZ_DER_ANMELDUNG = "Einsatz deiner Anmeldung"

    /** Anfang; die App hängt die führende Stelle an. */
    const val FUEHRT = "Führt "
    const val NICHT_VON_HIER = "Senden geht nur dort."

    /** Anfang; die App hängt das Stichwort an, dann [SENDEN_FRAGE_ENDE]. */
    const val SENDEN_FRAGE_ANFANG = "An "
    const val SENDEN_FRAGE_ENDE = " senden?"
    const val SENDEN_TEXT = "Alle Patienten dieser Sichtung gehen an den Hub. Danach sendet die App jede Änderung von selbst."
    const val SENDEN = "Senden"
    const val UEBERMITTELT = "Übermittelt"

    /** Nach der Zahl: „2 neu“. */
    const val NEU = "neu"

    /** Nach der Zahl: „1 ergänzt“. */
    const val ERGAENZT = "ergänzt"

    /** Nach der Zahl: „1 nicht übernommen“. */
    const val NICHT_UEBERNOMMEN = "nicht übernommen"

    /** Anfang; die App hängt die Nummern an. */
    const val MEHRFACH_IM_HUB = "Im Hub mehrfach: "
    const val MEHRFACH_TEXT = "Die Einsatzleitung ordnet sie zu."

    /** Anfang des Bands; die App hängt das Stichwort an. */
    const val AN = "An "
    const val ALLES_UEBERMITTELT = "Alles übermittelt"

    /** Nach der Zahl: „2 offen, wird gesendet“. */
    const val OFFEN_WIRD_GESENDET = "offen, wird gesendet"

    /** Nach der Zahl: „2 beim ELW, Antwort folgt“ (LLH-2450). */
    const val BEIM_ELW_ANTWORT_FOLGT = "beim ELW, Antwort folgt"

    const val WARTET_AUF_BESTAETIGUNG = "Wird gesendet, sobald die Einsatzleitung deine Anmeldung bestätigt."
    const val NICHT_ZUSTELLBAR = "Nicht zustellbar"
    const val SENDEN_BEENDET = "Senden beendet"
    const val GRUND_EINSATZ_WEG = "Der Einsatz ist beendet oder nicht mehr erreichbar."
    const val GRUND_GESPIEGELT = "Diesen Einsatz führt eine andere Stelle."
    const val GRUND_PERSONEN_AUS = "Der Einsatz führt keine Personen."
    const val GRUND_ENTZOGEN = "Die Freischaltung dieses Handys ist aufgehoben."
    const val GRUND_KOPPLUNG_BEENDET = "Deine Anmeldung am Einsatz ist beendet."
    const val GRUND_VON_HAND = "Was übermittelt ist, bleibt im Hub."
    const val OFFEN = "offen"

    /** Zeile eines Patienten, den der Hub an das ELW weitergereicht hat (LLH-2450). */
    const val BEIM_ELW = "beim ELW"
    const val NICHT_ZUGESTELLT = "nicht zugestellt"
    const val NICHT_MEHR_SENDEN = "Nicht mehr senden"

    /** Anfang; die App hängt das Stichwort an, dann [SENDEN_FRAGE_ENDE]. */
    const val NICHT_MEHR_AN = "Nicht mehr an "
    const val NICHT_MEHR_SENDEN_TEXT =
        "Was schon übermittelt ist, bleibt im Hub. Die Sichtung bleibt auf diesem Handy, bis du sie beendest."
    const val ERNEUT_SENDEN = "Erneut an Hub senden"

    /** Anfang; die App hängt die Zahl der Patienten an. */
    const val NOCH_NICHT_BEIM_HUB = "Noch nicht beim Hub: "
    const val HUB_NIMMT_NICHT = "Der Hub hat die Sichtungen nicht angenommen."

    // Rückkanal vom Hub (LLH-2451).
    /** Marke an einer Kategorie aus dem Hub; Anfang des abgeholten Stands am Band („Hub 14:32“). */
    const val HUB = "Hub"
    /** Eintrag im Verlauf eines Patienten für die Sichtung aus dem Hub. */
    const val IM_HUB = "im Hub"
    const val STORNIERT = "storniert"
    const val ABTRANSPORTIERT = "abtransportiert"
    const val ABGEMELDET = "abgemeldet"
    const val VERMISST = "vermisst"
    /** Überschrift des Blocks der Stornierten im PDF. */
    const val IM_HUB_STORNIERT = "Im Hub storniert"
    const val NIMMT_KEINE_SICHTUNG = "Der Hub nimmt für diesen Patienten keine Sichtung mehr an."

    // Geführte Vorsichtung (LLH-2449).
    const val VORSICHTUNG = "Vorsichtung"
    const val GEFUEHRT = "Geführt"
    const val IMMER_GEFUEHRT = "Immer geführt"
    const val VERFAHREN = "Verfahren"
    const val OHNE_VERFAHREN = "Ohne"
    const val VORGABE_ORGANISATION = "Vorgabe der Organisation"
    const val FLAECHEN = "Flächen"
    const val JA = "Ja"
    const val NEIN = "Nein"
    const val ERLEDIGT_WEITER = "Erledigt, weiter"
    const val VORSCHLAG = "Vorschlag"
    /** Anfang; die App hängt Verfahren, Buchstabe und Grund an. */
    const val VORSCHLAG_NACH = "Vorschlag nach "
    const val BLUTUNG_GESTOPPT = "Blutung gestoppt"
    const val LAGE_PRUEFEN = "Lage prüfen"
    const val GRUND = "Grund"

    /** Kurzname der Kategorie („SK I“ … „unverletzt“); `null` = „Betroffen, nicht gesichtet“. */
    fun kategorie(k: Sichtungskategorie?): String = when (k) {
        Sichtungskategorie.SK1 -> SK1
        Sichtungskategorie.SK2 -> SK2
        Sichtungskategorie.SK3 -> SK3
        Sichtungskategorie.SK4 -> SK4
        Sichtungskategorie.TOT -> TOT
        Sichtungskategorie.UNVERLETZT -> UNVERLETZT
        null -> NICHT_GESICHTET
    }

    /** Zweite Zeile einer Fläche der Kategoriewahl („akut“ …). */
    fun kategorieText(k: Sichtungskategorie): String = when (k) {
        Sichtungskategorie.SK1 -> SK1_TEXT
        Sichtungskategorie.SK2 -> SK2_TEXT
        Sichtungskategorie.SK3 -> SK3_TEXT
        Sichtungskategorie.SK4 -> SK4_TEXT
        Sichtungskategorie.TOT -> TOT_TEXT
        Sichtungskategorie.UNVERLETZT -> UNVERLETZT_TEXT
    }

    /** „1 Patient“, „8 Patienten“. */
    fun patientenAnzahl(n: Int): String = if (n == 1) EIN_PATIENT else "$n $PATIENTEN"

    /** „An MANV Bahnhof senden?“ */
    fun sendenFrage(stichwort: String): String = SENDEN_FRAGE_ANFANG + stichwort + SENDEN_FRAGE_ENDE

    /** „Nicht mehr an MANV Bahnhof senden?“ */
    fun nichtMehrSendenFrage(stichwort: String): String = NICHT_MEHR_AN + stichwort + SENDEN_FRAGE_ENDE

    /** „2 neu, 1 ergänzt, 1 nicht übernommen“; Teile mit null fehlen, außer „neu“ ohne alles andere. */
    fun uebergabe(e: Uebergabeergebnis): String {
        val teile = mutableListOf<String>()
        if (e.neu > 0 || (e.ergaenzt == 0 && e.nichtUebernommen == 0)) teile += "${e.neu} $NEU"
        if (e.ergaenzt > 0) teile += "${e.ergaenzt} $ERGAENZT"
        if (e.nichtUebernommen > 0) teile += "${e.nichtUebernommen} $NICHT_UEBERNOMMEN"
        return teile.joinToString(", ")
    }

    /** „Im Hub mehrfach: 12345678, AB12. Die Einsatzleitung ordnet sie zu.“; `null` ohne Mehrfache. */
    fun mehrfach(e: Uebergabeergebnis): String? =
        if (e.mehrfach.isEmpty()) null else MEHRFACH_IM_HUB + e.mehrfach.joinToString(", ") + ". " + MEHRFACH_TEXT

    fun grund(g: Loesegrund): String = when (g) {
        Loesegrund.EINSATZ_WEG -> GRUND_EINSATZ_WEG
        Loesegrund.GESPIEGELT -> GRUND_GESPIEGELT
        Loesegrund.PERSONEN_AUS -> GRUND_PERSONEN_AUS
        Loesegrund.ENTZOGEN -> GRUND_ENTZOGEN
        Loesegrund.KOPPLUNG_BEENDET -> GRUND_KOPPLUNG_BEENDET
        Loesegrund.VON_HAND -> GRUND_VON_HAND
    }

    /** Titel und Text des Bands über der Übersicht; `null` ohne Verbindung. */
    fun band(b: Hubband, stichwort: String): Pair<String, String>? = when (b) {
        Hubband.Keins -> null
        Hubband.AllesUebermittelt -> AN + stichwort to ALLES_UEBERMITTELT
        is Hubband.Offen -> AN + stichwort to "${b.anzahl} $OFFEN_WIRD_GESENDET"
        is Hubband.BeimElw -> AN + stichwort to "${b.anzahl} $BEIM_ELW_ANTWORT_FOLGT"
        Hubband.Vorgemerkt -> AN + stichwort to WARTET_AUF_BESTAETIGUNG
        is Hubband.Geloest ->
            if (b.grund == Loesegrund.VON_HAND) SENDEN_BEENDET to GRUND_VON_HAND else NICHT_ZUSTELLBAR to grund(b.grund)
    }

    /** Kennung rechts in der Zeile eines Patienten; `null` ohne Verbindung. */
    fun zustellung(z: Zustellung): String? = when (z) {
        Zustellung.Keine -> null
        Zustellung.Offen -> OFFEN
        Zustellung.BeimElw -> BEIM_ELW
        Zustellung.NichtZugestellt -> NICHT_ZUGESTELLT
        is Zustellung.Quittiert -> z.registrierNr
    }

    /** „Noch nicht beim Hub: 2 Patienten.“ */
    fun nochNichtBeimHubSatz(n: Int): String = NOCH_NICHT_BEIM_HUB + patientenAnzahl(n) + "."

    /** Satz zu einer abgewiesenen Änderung der Sichtungslage. */
    fun meldungSichtung(f: Sichtungsfehler): String = when (f) {
        Sichtungsfehler.NUMMER_UNGUELTIG, Sichtungsfehler.UNBEKANNT, Sichtungsfehler.NICHT_GESICHTET_NUR_ZUERST -> NUMMER_UNGUELTIG
        Sichtungsfehler.NUMMER_VERGEBEN -> NUMMER_VERGEBEN
        Sichtungsfehler.ZU_VIELE_SICHTUNGEN -> ZU_VIELE_SICHTUNGEN
        Sichtungsfehler.LAGE_VOLL -> LAGE_VOLL
        Sichtungsfehler.STORNIERT, Sichtungsfehler.NICHT_VOR_ORT -> NIMMT_KEINE_SICHTUNG
    }

    /** Marke für den Verbleib laut Hub; leer, solange der Patient vor Ort ist. */
    fun verbleib(v: Hubverbleib): String = when (v) {
        Hubverbleib.VOR_ORT -> ""
        Hubverbleib.ABTRANSPORTIERT -> ABTRANSPORTIERT
        Hubverbleib.ABGEMELDET -> ABGEMELDET
        Hubverbleib.VERMISST -> VERMISST
    }

    /** Menü am Zuhause, in dieser Reihenfolge. */
    val MENUE_ZUHAUSE: List<String> = listOf(MENUE_PROFIL, MENUE_HEIMAT, MENUE_NUTZUNG, MENUE_CODE)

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
        HeimatAntwort.ENTZOGEN -> ENTZOGEN
        HeimatAntwort.NUR_VOR_ORT -> NUR_VOR_ORT
        HeimatAntwort.GESCHLOSSEN -> SELBSTANMELDUNG_GESCHLOSSEN
        HeimatAntwort.VOLL -> ELW_VOLL
        HeimatAntwort.MELDUNG -> error
        HeimatAntwort.WEITER, HeimatAntwort.WIEDERHOLEN -> null
    }
}

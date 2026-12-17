package dev.rubeen.lifeline.helferkern

/**
 * Seiten, die die Helfer-App im Testzustand mit Beispieldaten zeigt (Intent-Extra [EXTRA]; ohne
 * Netz, Ablage und Ortung). Für die Bildschirmbilder in `android/helfer/src/test/…/BilderTest.kt`;
 * die Werte sind die von `-HelferTestzustand` der iOS-App.
 */
enum class Testzustand(val wert: String) {
    // Einrichten und Zuhause (LLH-2394; „start“ ist entfallen).

    /** „Willkommen“ ([Phase.Einrichten]). */
    WILLKOMMEN("willkommen"),

    /** „Heimat“ der Ersteinrichtung: Org-QR scannen oder Adresse eingeben. */
    HEIMAT("heimat"),

    /** „Wer bist du?“ mit Beispielprofil. */
    PROFIL("profil"),

    /** Zuhause mit dem Band „Wartet auf Freischaltung durch deine Organisation“, ohne Liste. */
    ZUHAUSE_WARTET("zuhause-wartet"),

    /** Zuhause mit drei Karten: erreichbar, „ELW gerade nicht erreichbar“, „Nur vor Ort per QR“. */
    ZUHAUSE("zuhause"),

    /** Zuhause freigeschaltet, ohne laufende Einsätze. */
    ZUHAUSE_LEER("zuhause-leer"),

    /** Blatt „Ich bin dabei“ auf dem eigenen Handy: Profil zum Lesen, Ziel, Häkchen. */
    DABEI("dabei"),

    /** Blatt „Ich bin dabei“ auf einem geteilten Gerät: Profilfelder leer zur Eingabe. */
    DABEI_GETEILT("dabei-geteilt"),
    ANMELDEN("anmelden"),
    WARTET("wartet"),
    ANGEMELDET("angemeldet"),

    /** „Angemeldet“ mit der Rückfrage „Ich bin raus?“. */
    RAUS("raus"),
    PAUSIERT("pausiert"),

    /** „Angemeldet – Ortung ruht“ ohne Ortungsrolle ([Phase.Ruht]). */
    RUHT("ruht"),
    BEENDET("beendet"),

    // Aufträge (ADR-0111); „angemeldet“ zeigt den leeren Bereich.

    /** „Angemeldet“ mit neuen, angenommenen, erledigten, abgelehnten und aufgehobenen Aufträgen. */
    AUFTRAEGE("auftraege"),

    /** „Angemeldet“ ohne Mitteilungsrecht: Hinweis über dem Bereich. */
    MITTEILUNGEN_AUS("mitteilungen-aus"),

    /** Detail eines neuen Auftrags mit allen Angaben, „Annehmen“ und „Ablehnen“ (LLH-2154). */
    AUFTRAG_OFFEN("auftrag-offen"),

    /** Detail eines angenommenen Auftrags mit „Erledigt“. */
    AUFTRAG_ANGENOMMEN("auftrag-angenommen"),

    /** Rückfrage „Auftrag ablehnen?“ mit dem Feld „Grund“. */
    AUFTRAG_ABLEHNEN("auftrag-ablehnen"),

    /** Rückfrage „Auftrag erledigt?“ mit dem Feld „Rückmeldung“. */
    AUFTRAG_ERLEDIGEN("auftrag-erledigen"),

    /** Detail eines abgelehnten Auftrags mit Grund. */
    AUFTRAG_ABGELEHNT("auftrag-abgelehnt"),

    /** Detail eines erledigten Auftrags, nur der Stand. */
    AUFTRAG_ERLEDIGT("auftrag-erledigt"),

    /** Detail eines aufgehobenen Auftrags, ohne Knopf. */
    AUFTRAG_AUFGEHOBEN("auftrag-aufgehoben"),

    /** Detail nach einem gescheiterten Schritt („Bitte über Funk bestätigen“). */
    SCHRITT_FEHLER("schritt-fehler"),

    /** „Angemeldet“ nach „Frei“ ohne Auftrag (LLH-2156): „Frei gemeldet“ unter dem Knopf. */
    FREI_GEMELDET("frei-gemeldet"),

    // Sichtung am Handy (LLH-2446, wie iOS aus LLH-2445), mit Beispiel-Sichtungslage.

    /** Zuhause mit der Karte „Sichtung“ (Zähler, Beginn, „nur auf diesem Handy“). */
    SICHTUNG_ZUHAUSE("sichtung-zuhause"),

    /** „Patient sichten“: Scanner, PAT-Nummer, „Ohne Tasche“. */
    SICHTEN_NUMMER("sichten-nummer"),

    /** „Patient sichten“: die sechs Flächen für einen neuen Patienten. */
    SICHTEN_KATEGORIE("sichten-kategorie"),

    /** „Patient sichten“: Quittung „Gespeichert“ mit Notiz, der Scanner wieder offen. */
    SICHTEN_GESPEICHERT("sichten-gespeichert"),

    /** Übersicht mit Zählern und Liste. */
    SICHTUNG_UEBERSICHT("sichtung-uebersicht"),

    /** Patient mit Verlauf, Notiz, Fundort und „gesichtet von“. */
    SICHTUNG_PATIENT("sichtung-patient"),

    /** Übersicht mit der Rückfrage „Sichtung beenden?“. */
    SICHTUNG_BEENDEN("sichtung-beenden"),

    // An Hub senden (LLH-2447, wie iOS).

    /** Seite „An Hub senden“ über der Übersicht ohne Verbindung, mit einem eigenen und zwei Einsätzen, die ein ELW führt. */
    SICHTUNG_SENDEN("sichtung-senden"),

    /** Übersicht verbunden: Rückmeldung der Übergabe, R-Nummern und ein offener Patient. */
    SICHTUNG_VERBUNDEN("sichtung-verbunden"),

    /** Übersicht vorgemerkt: die Einsatzleitung hat die Anmeldung noch nicht bestätigt. */
    SICHTUNG_VORGEMERKT("sichtung-vorgemerkt"),

    /** Übersicht nicht zustellbar: der Einsatz ist beendet. */
    SICHTUNG_NICHT_ZUSTELLBAR("sichtung-nicht-zustellbar"),

    /** Übersicht beim ELW: der Hub reicht die Sichtungen an das führende ELW weiter (LLH-2450). */
    SICHTUNG_BEIM_ELW("sichtung-beim-elw"),

    // Geführte Vorsichtung (LLH-2449, wie iOS).

    /** „Patient sichten“: Lagefragen von PRIOR vor dem ersten geführten Patienten. */
    SICHTEN_LAGE("sichten-lage"),

    /** „Patient sichten“: eine Frage von PRIOR mit „Ja“ und „Nein“. */
    SICHTEN_GEFUEHRT("sichten-gefuehrt"),

    /** „Patient sichten“: die Flächen mit dem Vorschlag nach PRIOR. */
    SICHTEN_VORSCHLAG("sichten-vorschlag"),

    /** Seite „Vorsichtung“ über der Übersicht: Verfahren und „Immer geführt“. */
    SICHTUNG_VORSICHTUNG("sichtung-vorsichtung"),

    // Rückkanal vom Hub (LLH-2451, wie iOS).
    /** Übersicht mit Kategorie aus dem Hub, Abtransport, Storno und dem Stand am Band. */
    SICHTUNG_HUBSTAND("sichtung-hubstand"),

    /** Der Patient, den der Hub storniert hat: kein „Nachsichten“. */
    SICHTUNG_STORNIERT("sichtung-storniert"),

    // Alarme (ADR-0176, wie iOS aus LLH-2569).

    /** Zuhause mit der Karte „Alarmierung“, Schalter an, ohne Hinweis. */
    ALARMIERUNG("alarmierung"),

    /** Karte „Alarmierung“ mit Schalter an und dem Hinweis zur Akku-Optimierung. */
    ALARMIERUNG_HINWEIS("alarmierung-hinweis"),

    /** Alarmseite eines offenen Alarms ohne Antwort. */
    ALARM("alarm"),

    /** Alarmseite mit der Antwort „Komme in 10 min“. */
    ALARM_BEANTWORTET("alarm-beantwortet"),

    /**
     * Ein Alarm kommt, während ein Dialog offen ist (Android: „Ich bin raus?“; iOS: das Blatt
     * „Ich bin dabei“); die Alarmseite liegt darüber.
     */
    ALARM_UEBER_BLATT("alarm-ueber-blatt");

    companion object {
        const val EXTRA = "lifeline.helfer.testzustand"

        fun from(wert: String?): Testzustand? = entries.firstOrNull { it.wert == wert }

        /**
         * Testzustand aus dem Start der Activity: nur in einem Debug-Bau. Die Release-App übergeht
         * das Extra; sonst könnte jede App sie mit erfundenen Seiten starten.
         */
        fun fromStart(wert: String?, isDebug: Boolean): Testzustand? = if (isDebug) from(wert) else null
    }
}

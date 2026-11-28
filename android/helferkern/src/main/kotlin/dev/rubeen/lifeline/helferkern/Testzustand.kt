package dev.rubeen.lifeline.helferkern

/**
 * Seiten, die die Helfer-App im Testzustand mit Beispieldaten zeigt (Intent-Extra [EXTRA]; ohne
 * Netz, Ablage und Ortung). Für die Bildschirmbilder in `android/helfer/src/test/…/BilderTest.kt`;
 * die Werte sind die von `-HelferTestzustand` der iOS-App.
 */
enum class Testzustand(val wert: String) {
    START("start"),
    ANMELDEN("anmelden"),
    WARTET("wartet"),
    ANGEMELDET("angemeldet"),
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
    SCHRITT_FEHLER("schritt-fehler");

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

package dev.rubeen.lifeline.helferkern

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Testzustände der Bilder (Intent-Extra `lifeline.helfer.testzustand`): nur in Debug-Bauten. */
class TestzustandTest {
    @Test
    fun `ein Debug-Bau liest den Testzustand aus dem Start`() {
        assertEquals(Testzustand.ANGEMELDET, Testzustand.fromStart("angemeldet", isDebug = true))
        assertNull(Testzustand.fromStart("unbekannt", isDebug = true))
        assertNull(Testzustand.fromStart(null, isDebug = true))
    }

    @Test
    fun `ein Release-Bau uebergeht den Testzustand`() {
        for (zustand in Testzustand.entries) {
            assertNull(Testzustand.fromStart(zustand.wert, isDebug = false), zustand.wert)
        }
    }

    @Test
    fun `die Werte sind die der iOS-App`() {
        assertEquals(
            listOf(
                "willkommen", "heimat", "profil", "zuhause-wartet", "zuhause", "zuhause-leer", "dabei",
                "dabei-geteilt", "anmelden", "wartet", "angemeldet", "raus", "pausiert", "ruht", "beendet",
                "auftraege", "mitteilungen-aus", "auftrag-offen", "auftrag-angenommen", "auftrag-ablehnen",
                "auftrag-erledigen", "auftrag-abgelehnt", "auftrag-erledigt", "auftrag-aufgehoben", "schritt-fehler",
                "frei-gemeldet",
                "sichtung-zuhause", "sichten-nummer", "sichten-kategorie", "sichten-gespeichert",
                "sichtung-uebersicht", "sichtung-patient", "sichtung-beenden", "sichtung-senden",
                "sichtung-verbunden", "sichtung-vorgemerkt", "sichtung-nicht-zustellbar", "sichtung-beim-elw",
                "sichten-lage", "sichten-gefuehrt", "sichten-vorschlag", "sichtung-vorsichtung",
                "sichtung-hubstand", "sichtung-storniert",
                "alarmierung", "alarmierung-hinweis", "alarm", "alarm-beantwortet",
                "alarm-ueber-blatt",
            ),
            Testzustand.entries.map { it.wert },
        )
    }

    @Test
    fun `die Werte sind eindeutig, start gibt es nicht mehr`() {
        val werte = Testzustand.entries.map { it.wert }
        assertEquals(werte.size, werte.toSet().size)
        assertNull(Testzustand.from("start"))
        assertEquals(Testzustand.WILLKOMMEN, Testzustand.from("willkommen"))
    }
}

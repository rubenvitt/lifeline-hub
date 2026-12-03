package dev.rubeen.lifeline.helferkern

import dev.rubeen.lifeline.kern.Updatestand
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** Hinweis auf ein Update der Android-Helfer-App (LLH-2373). */
class AktualisierungTest {
    @Test
    fun `ein bereites Update bietet Installieren, mit Kopplung mit Folgesatz`() {
        val frei = Aktualisierung.hinweis(Updatestand.BEREIT, gekoppelt = false)!!
        assertEquals("Neue Version bereit", frei.titel)
        assertNull(frei.folge)
        assertEquals("Installieren", frei.knopf)
        assertEquals(Aktualisierung.Aktion.INSTALLIEREN, frei.aktion)

        val gekoppelt = Aktualisierung.hinweis(Updatestand.BEREIT, gekoppelt = true)!!
        assertEquals("Die Ortung stoppt beim Installieren.", gekoppelt.folge)
        assertEquals(Aktualisierung.Aktion.INSTALLIEREN, gekoppelt.aktion)
    }

    @Test
    fun `fehlt die Erlaubnis, fuehrt der Knopf in die Systemeinstellung`() {
        val hinweis = Aktualisierung.hinweis(Updatestand.ERLAUBNIS_FEHLT, gekoppelt = false)!!
        assertEquals("Installation erlauben", hinweis.knopf)
        assertEquals(Aktualisierung.Aktion.ERLAUBEN, hinweis.aktion)
    }

    @Test
    fun `eine Sperre des Geraets laesst sich erneut versuchen`() {
        val hinweis = Aktualisierung.hinweis(Updatestand.BLOCKIERT, gekoppelt = true)!!
        assertEquals("Installation blockiert", hinweis.titel)
        assertEquals(Aktualisierung.Aktion.ERNEUT_PRUEFEN, hinweis.aktion)
    }

    @Test
    fun `ohne Handlung der Person kein Hinweis`() {
        for (stand in listOf(Updatestand.KEINS, Updatestand.LAEDT, Updatestand.INSTALLIERT_GLEICH, Updatestand.FEHLER)) {
            for (gekoppelt in listOf(false, true)) assertNull(Aktualisierung.hinweis(stand, gekoppelt), "$stand")
        }
        // Jeder Stand mit Hinweis im Kern (`Updatestand.isHinweis`) hat hier einen.
        for (stand in Updatestand.entries.filter { it.isHinweis }) {
            assertEquals(true, Aktualisierung.hinweis(stand, gekoppelt = false) != null, "$stand")
        }
    }

    @Test
    fun `die Fusszeile nennt Version und Build`() {
        assertEquals("Version 0.1.0 · Build 1234", Aktualisierung.version("0.1.0", 1234))
    }
}

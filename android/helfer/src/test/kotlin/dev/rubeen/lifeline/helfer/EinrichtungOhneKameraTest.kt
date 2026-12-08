package dev.rubeen.lifeline.helfer

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import dev.rubeen.lifeline.helfer.seiten.HeimatSeite
import dev.rubeen.lifeline.helfer.seiten.ScannerSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Einrichten ohne Kamera-Scan (LLH-2530): „Bild wählen“ auf der Seite „Heimat“ und am Scanner,
 * „Adresse eingeben“ mit „Org-Code · freiwillig“. Die Bilder dazu nimmt `EinrichtungBilderTest` auf
 * (mit nativer Grafik wird Compose nach einer Texteingabe im Dialog nie „idle“).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class EinrichtungOhneKameraTest {
    @get:Rule
    val compose = createComposeRule()

    private fun heimat(): HelferModell {
        val modell = HelferModell.start(Testzustand.HEIMAT) { error("keine Dienste im Test") }
        compose.setContent { HelferThema { HeimatSeite(modell) } }
        return modell
    }

    @Test
    fun `die Heimat bietet Bild waehlen und Adresse eingeben`() {
        heimat()
        compose.onNodeWithTag("bild-waehlen").assertIsEnabled()
        compose.onNodeWithTag("adresse-eingeben").assertIsEnabled()
    }

    @Test
    fun `Adresse mit Org-Code gilt wie der Org-QR`() {
        val modell = heimat()
        compose.onNodeWithTag("adresse-eingeben").performClick()
        compose.onNodeWithTag("adresse").performTextInput("hub.musterstadt.example")
        compose.onNodeWithTag("org-code").performTextInput("K7RM-4QX2")
        compose.onNodeWithTag("dialog-ok").performClick()
        compose.waitForIdle()
        // Ohne Dienste (Testzustand) gilt der Antrag sofort; das eigene Handy ohne Profil zeigt
        // dann „Wer bist du?“.
        assertEquals("https://hub.musterstadt.example/", modell.heimat?.server?.text)
        assertTrue(modell.phase !is Phase.HeimatWaehlen)
    }

    @Test
    fun `eine ungueltige Adresse mit Org-Code bleibt im Dialog`() {
        val modell = heimat()
        compose.onNodeWithTag("adresse-eingeben").performClick()
        compose.onNodeWithTag("adresse").performTextInput("http://hub.example")
        compose.onNodeWithTag("org-code").performTextInput("K7RM4QX2")
        compose.onNodeWithTag("dialog-ok").performClick()
        compose.waitForIdle()
        assertEquals(Anzeige.ADRESSE_UNGUELTIG, modell.meldung)
        assertTrue(modell.phase is Phase.HeimatWaehlen)
        compose.onNodeWithTag("org-code").assertExists()
    }

    @Test
    fun `ein Bild ohne QR-Code meldet das auf der Heimat`() {
        val modell = heimat()
        assertFalse(modell.heimatAusBild(emptyList()))
        compose.waitForIdle()
        assertEquals(Anzeige.KEIN_QR_IM_BILD, modell.meldung)
    }

    @Test
    fun `der Scanner bietet Bild waehlen, auch ohne Kamera`() {
        var bild = 0
        compose.setContent { HelferThema { ScannerSeite(onGefunden = {}, onAbbrechen = {}, onBild = { bild += 1 }) } }
        compose.onNodeWithTag("bild-waehlen").performClick()
        assertEquals(1, bild)
    }

    @Test
    fun `ohne onBild hat der Scanner kein Bild waehlen (Sichtung)`() {
        compose.setContent { HelferThema { ScannerSeite(onGefunden = {}, onAbbrechen = {}) } }
        compose.onNodeWithTag("bild-waehlen").assertDoesNotExist()
    }
}

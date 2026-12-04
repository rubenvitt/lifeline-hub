package dev.rubeen.lifeline.helfer

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.rubeen.lifeline.helfer.seiten.LEER
import dev.rubeen.lifeline.helfer.seiten.ZuhauseSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Seite „Zuhause“ (Seitenentwurf LLH-2394): drei Kartenformen, „Nur vor Ort per QR“ ohne Knopf,
 * das Band „Wartet auf Freischaltung …“, das Menü mit „Code eingeben“.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ZuhauseSeiteTest {
    @get:Rule
    val compose = createComposeRule()

    private var scans = 0

    private fun zeige(testzustand: Testzustand): HelferModell {
        val modell = HelferModell.start(testzustand) { error("keine Dienste im Test") }
        compose.setContent { HelferThema { ZuhauseSeite(modell, onScannen = { scans += 1 }, onBeitreten = {}) } }
        return modell
    }

    @Test
    fun `drei Kartenformen, nur vor Ort ohne Knopf`() {
        zeige(Testzustand.ZUHAUSE)
        compose.onNodeWithText(Anzeige.LAUFENDE_EINSAETZE.uppercase(), useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("stand").assertExists()
        // Nicht erreichbar: Hinweis, „Ich bin dabei“ bleibt tippbar.
        compose.onNodeWithText(Anzeige.NICHT_ERREICHBAR, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("dabei-1").performScrollTo().assertIsEnabled()
        compose.onNodeWithTag("dabei-2").performScrollTo().assertIsEnabled()
        compose.onNodeWithTag("dabei-3").assertDoesNotExist()
        compose.onNodeWithTag("nur-vor-ort-3").performScrollTo()
        compose.onNodeWithText(Anzeige.NUR_VOR_ORT, useUnmergedTree = true).assertExists()
        compose.onNodeWithText("geführt von ELW 1", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("band").assertDoesNotExist()
    }

    @Test
    fun `Ich bin dabei oeffnet das Blatt`() {
        val modell = zeige(Testzustand.ZUHAUSE)
        compose.onNodeWithTag("dabei-2").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(Phase.Dabei(2), modell.phase)
        compose.onNodeWithTag("dabei-blatt").assertExists()
    }

    @Test
    fun `beantragt zeigt das Band und das Profil, aber keine Liste`() {
        zeige(Testzustand.ZUHAUSE_WARTET)
        compose.onNodeWithTag("band").assertExists()
        compose.onNodeWithText(Anzeige.WARTET_AUF_FREISCHALTUNG, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("profil-karte").assertExists()
        compose.onNodeWithText(Anzeige.LAUFENDE_EINSAETZE.uppercase(), useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun `ohne laufende Einsaetze steht der Leertext`() {
        zeige(Testzustand.ZUHAUSE_LEER)
        compose.onNodeWithText(LEER, useUnmergedTree = true).assertExists()
    }

    @Test
    fun `Einsatz-QR scannen oeffnet den Scanner`() {
        zeige(Testzustand.ZUHAUSE)
        compose.onNodeWithTag("scannen").performScrollTo().performClick()
        assertEquals(1, scans)
    }

    @Test
    fun `das Menue fuehrt zu Profil und Heimat und oeffnet Code eingeben als Dialog`() {
        val modell = zeige(Testzustand.ZUHAUSE)
        compose.onNodeWithTag("menue").assertExists()
        compose.onNodeWithTag("menue").performClick()
        Anzeige.MENUE_ZUHAUSE.forEach { compose.onNodeWithTag("menue-$it").assertExists() }
        compose.onNodeWithTag("menue-Code eingeben").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Server und Code stehen unter dem QR-Code der Einsatzleitung.").assertExists()
        compose.onNodeWithTag("dialog-abbrechen").performClick()
        compose.onNodeWithTag("menue").performClick()
        compose.onNodeWithTag("menue-Profil").performClick()
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = false), modell.phase)
    }

    @Test
    fun `auf einem geteilten Geraet fehlt Profil im Menue`() {
        val modell = HelferModell.start(Testzustand.ZUHAUSE) { error("keine Dienste im Test") }
        modell.nutzungAendern(Nutzung.GETEILT)
        compose.setContent { HelferThema { ZuhauseSeite(modell, onScannen = {}, onBeitreten = {}) } }
        compose.onNodeWithTag("menue").performClick()
        compose.onNodeWithTag("menue-Profil").assertDoesNotExist()
        compose.onNodeWithTag("menue-Gerätenutzung").assertExists()
    }
}

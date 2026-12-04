package dev.rubeen.lifeline.helfer

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.rubeen.lifeline.helfer.seiten.ZuhauseSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Blatt „Ich bin dabei“ (Seitenentwurf LLH-2394): mit „Mich orten lassen“ ist ein Ziel Pflicht,
 * „… auch als Person“ nur mit „Mich orten lassen“, beide Häkchen fehlen ohne `tracking_allowed`.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class DabeiBlattTest {
    @get:Rule
    val compose = createComposeRule()

    private var beitritte = 0

    private fun zeige(testzustand: Testzustand, vorher: (HelferModell) -> Unit = {}): HelferModell {
        val modell = HelferModell.start(testzustand) { error("keine Dienste im Test") }
        vorher(modell)
        compose.setContent { HelferThema { ZuhauseSeite(modell, onScannen = {}, onBeitreten = { beitritte += 1 }) } }
        return modell
    }

    @Test
    fun `das eigene Handy zeigt das Profil zum Lesen, ohne Ziel geht Anmelden`() {
        zeige(Testzustand.DABEI)
        compose.onNodeWithTag("profil-karte").assertExists()
        compose.onNodeWithTag("name").assertDoesNotExist()
        compose.onNodeWithText(Anzeige.ZIEL_VON_DER_LEITUNG, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("beitreten").performScrollTo().assertIsEnabled().performClick()
        assertEquals(1, beitritte)
    }

    @Test
    fun `mit Mich orten lassen ist ein Ziel Pflicht`() {
        val modell = zeige(Testzustand.DABEI)
        compose.onNodeWithTag("person-orten").assertIsNotEnabled()
        compose.onNodeWithTag("orten").performScrollTo().performClick()
        compose.onNodeWithTag("beitreten").performScrollTo().assertIsNotEnabled()
        compose.onNodeWithTag("ziel-pflicht").assertExists()
        compose.onNodeWithTag("person-orten").assertIsEnabled()
        compose.onNodeWithTag("ziel-waehlen").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("ziel-unit-1").performClick()
        compose.waitForIdle()
        assertEquals("San-Trupp 2", modell.gewaehltesZiel?.name)
        compose.onNodeWithTag("beitreten").performScrollTo().assertIsEnabled()
    }

    @Test
    fun `ohne tracking_allowed fehlen beide Haekchen`() {
        zeige(Testzustand.DABEI) { it.zielliste = Beispiel.zielliste.copy(trackingAllowed = false) }
        compose.onNodeWithTag("orten").assertDoesNotExist()
        compose.onNodeWithTag("person-orten").assertDoesNotExist()
    }

    @Test
    fun `ohne person_tracking_allowed fehlt nur auch als Person`() {
        zeige(Testzustand.DABEI) { it.zielliste = Beispiel.zielliste.copy(personTrackingAllowed = false) }
        compose.onNodeWithTag("orten").assertExists()
        compose.onNodeWithTag("person-orten").assertDoesNotExist()
    }

    @Test
    fun `ein geteiltes Geraet fragt Name, Qualifikationen und Telefon`() {
        val modell = zeige(Testzustand.DABEI_GETEILT)
        compose.onNodeWithTag("profil-karte").assertDoesNotExist()
        compose.onNodeWithTag("name").assertExists()
        compose.onNodeWithTag("qualifikationen-waehlen").assertExists()
        compose.onNodeWithTag("telefon").assertExists()
        compose.onNodeWithTag("beitreten").performScrollTo().assertIsNotEnabled()
        modell.eingabeName = "Erika Muster"
        compose.onNodeWithTag("beitreten").performScrollTo().assertIsEnabled()
    }

    @Test
    fun `Schliessen fuehrt nach Zuhause, Aendern zum Profil`() {
        val modell = zeige(Testzustand.DABEI)
        compose.onNodeWithTag("schliessen").performClick()
        assertEquals(Phase.Zuhause, modell.phase)
        modell.dabei(Beispiel.einsaetze.first())
        compose.waitForIdle()
        compose.onNodeWithTag("profil-aendern").performClick()
        assertTrue(modell.phase is Phase.ProfilBearbeiten)
    }
}

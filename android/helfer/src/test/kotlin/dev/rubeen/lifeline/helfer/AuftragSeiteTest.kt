package dev.rubeen.lifeline.helfer

import android.content.Intent
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import dev.rubeen.lifeline.helfer.seiten.AuftragSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Auftraege
import dev.rubeen.lifeline.helferkern.Testzustand
import dev.rubeen.lifeline.helferkern.Zeilenschritt
import dev.rubeen.lifeline.helferkern.Zeilenstand
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Detail eines Auftrags (ADR-0111, LLH-2154): Annehmen und Ablehnen, dann Erledigt, die Rückfragen,
 * der Stand danach, alle Angaben, aufgehoben.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class AuftragSeiteTest {
    @get:Rule
    val compose = createComposeRule()

    private fun zeige(testzustand: Testzustand, auftrag: Long? = null): HelferModell {
        val modell = HelferModell.start(testzustand) { error("keine Dienste im Test") }
        if (auftrag != null) modell.zeigeAuftrag(auftrag)
        compose.setContent {
            HelferThema {
                val auftrag = modell.auftraege.first { it.id == modell.offenerAuftrag }
                AuftragSeite(modell, auftrag)
            }
        }
        return modell
    }

    private fun HelferModell.stand(auftrag: Long, zeile: Long): Zeilenstand {
        val a = auftraege.first { it.id == auftrag }
        return Auftraege.zeilenstand(a, a.recipients.first { it.id == zeile })
    }

    @Test
    fun `ein neuer Auftrag hat Annehmen und Ablehnen, Annehmen geht mit einem Tipp`() {
        val modell = zeige(Testzustand.AUFTRAG_OFFEN)
        compose.onNodeWithTag("ablehnen-${Beispiel.OFFEN_EINHEIT}").assertExists()
        compose.onNodeWithTag("annehmen-${Beispiel.OFFEN_EINHEIT}").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(Zeilenstand.ANGENOMMEN, modell.stand(Beispiel.OFFEN, Beispiel.OFFEN_EINHEIT))
        assertNull(modell.rueckfrage)
        compose.onNodeWithTag("annehmen-${Beispiel.OFFEN_EINHEIT}").assertDoesNotExist()
        compose.onNodeWithTag("ablehnen-${Beispiel.OFFEN_EINHEIT}").assertDoesNotExist()
        compose.onNodeWithTag("erledigt-${Beispiel.OFFEN_EINHEIT}").assertExists()
        compose.onNodeWithText("Angenommen · ", substring = true, useUnmergedTree = true).assertExists()
    }

    @Test
    fun `Ablehnen fragt mit Grund, Abbrechen sendet nichts`() {
        val modell = zeige(Testzustand.AUFTRAG_OFFEN)
        compose.onNodeWithTag("ablehnen-${Beispiel.OFFEN_EINHEIT}").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals(Zeilenschritt.ABLEHNEN, modell.rueckfrage?.schritt)
        compose.onNodeWithText("Auftrag ablehnen?").assertExists()
        compose.onNodeWithText("Grund", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("rueckfrage-abbrechen").performClick()
        compose.waitForIdle()
        assertNull(modell.rueckfrage)
        assertEquals(Zeilenstand.NEU, modell.stand(Beispiel.OFFEN, Beispiel.OFFEN_EINHEIT))
    }

    @Test
    fun `Ablehnen mit Grund zeigt danach Stand und Grund, ohne Knopf`() {
        val modell = zeige(Testzustand.AUFTRAG_OFFEN)
        compose.onNodeWithTag("ablehnen-${Beispiel.OFFEN_EINHEIT}").performScrollTo().performClick()
        compose.onNodeWithTag("rueckfrage-feld").performTextInput("Kein Material")
        compose.onNodeWithTag("rueckfrage-bestaetigen").performClick()
        compose.waitForIdle()
        assertEquals(Zeilenstand.ABGELEHNT, modell.stand(Beispiel.OFFEN, Beispiel.OFFEN_EINHEIT))
        compose.onNodeWithTag("grund-${Beispiel.OFFEN_EINHEIT}", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Kein Material", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Abgelehnt · ", substring = true, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("annehmen-${Beispiel.OFFEN_EINHEIT}").assertDoesNotExist()
    }

    @Test
    fun `der Grund ist hoechstens 500 Zeichen lang`() {
        val modell = zeige(Testzustand.AUFTRAG_ABLEHNEN)
        modell.aendereRueckfrage("x".repeat(600))
        assertEquals(Auftraege.GRUND_MAX, modell.rueckfrageText.length)
    }

    @Test
    fun `ein angenommener Auftrag hat nur Erledigt, das mit Rueckmeldung fragt`() {
        val modell = zeige(Testzustand.AUFTRAG_ANGENOMMEN)
        compose.onNodeWithTag("annehmen-${Beispiel.ANGENOMMEN_EINHEIT}").assertDoesNotExist()
        compose.onNodeWithTag("ablehnen-${Beispiel.ANGENOMMEN_EINHEIT}").assertDoesNotExist()
        compose.onNodeWithTag("erledigt-${Beispiel.ANGENOMMEN_EINHEIT}").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Auftrag erledigt?").assertExists()
        compose.onNodeWithText("Rückmeldung", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("rueckfrage-bestaetigen").performClick()
        compose.waitForIdle()
        assertEquals(Zeilenstand.ERLEDIGT, modell.stand(Beispiel.ANGENOMMEN, Beispiel.ANGENOMMEN_EINHEIT))
        compose.onNodeWithTag("erledigt-${Beispiel.ANGENOMMEN_EINHEIT}").assertDoesNotExist()
        compose.onNodeWithText("Erledigt · ", substring = true, useUnmergedTree = true).assertExists()
    }

    @Test
    fun `ein erledigter Auftrag zeigt nur den Stand`() {
        zeige(Testzustand.AUFTRAG_ERLEDIGT)
        compose.onNodeWithText("Erledigt · ", substring = true, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("erledigt-80").assertDoesNotExist()
        compose.onNodeWithTag("annehmen-80").assertDoesNotExist()
    }

    @Test
    fun `je eigene Zeile eigene Knoepfe`() {
        val modell = zeige(Testzustand.AUFTRAEGE, auftrag = Beispiel.ZWEI_ZEILEN)
        compose.onNodeWithTag("annehmen-${Beispiel.ZWEI_ZEILEN_EINHEIT}").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("erledigt-${Beispiel.ZWEI_ZEILEN_EINHEIT}").assertExists()
        // Die Zeile an die Person bleibt neu, bis sie selbst angenommen ist.
        compose.onNodeWithTag("annehmen-${Beispiel.ZWEI_ZEILEN_PERSON}").assertExists()
        assertEquals(Zeilenstand.NEU, modell.stand(Beispiel.ZWEI_ZEILEN, Beispiel.ZWEI_ZEILEN_PERSON))
    }

    @Test
    fun `das Detail zeigt alle Angaben in fester Reihenfolge`() {
        zeige(Testzustand.AUFTRAG_OFFEN)
        for (art in listOf("lage", "absicht", "ort", "weg", "zeit", "mittel", "verbindung", "sicherheit", "frist", "erteilt", "prioritaet")) {
            compose.onNodeWithTag("angabe-$art").assertExists()
        }
        compose.onNodeWithText("Funk Kanal 34, Rufname Abschnitt Nord", useUnmergedTree = true).assertExists()
        // Der Auftrag steht als Titel oben, nicht noch einmal als Angabe.
        compose.onNodeWithTag("angabe-auftrag").assertDoesNotExist()
    }

    @Test
    fun `leere Angaben fehlen`() {
        zeige(Testzustand.AUFTRAG_ANGENOMMEN)
        compose.onNodeWithTag("angabe-ort").assertExists()
        compose.onNodeWithTag("angabe-lage").assertDoesNotExist()
        compose.onNodeWithTag("angabe-sicherheit").assertDoesNotExist()
    }

    @Test
    fun `der Ort mit Koordinate oeffnet die Karten-App am Punkt`() {
        zeige(Testzustand.AUFTRAG_OFFEN)
        compose.onNodeWithTag("karte", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("angabe-ort").assertHasClickAction().performScrollTo().performClick()
        compose.waitForIdle()
        val intent = shadowOf(RuntimeEnvironment.getApplication()).nextStartedActivity
        assertEquals(Intent.ACTION_VIEW, intent.action)
        assertEquals(
            "geo:50.110900,8.682100?q=50.110900,8.682100(Bereitstellungsraum%20Nord%2C%20Zufahrt%20Tor%202)",
            intent.dataString,
        )
    }

    @Test
    fun `der Ort ohne Koordinate bleibt Text`() {
        zeige(Testzustand.AUFTRAG_ANGENOMMEN)
        compose.onNodeWithTag("angabe-ort").assertHasNoClickAction()
        compose.onNodeWithTag("karte", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun `ein aufgehobener Auftrag hat keinen Knopf`() {
        zeige(Testzustand.AUFTRAG_AUFGEHOBEN)
        compose.onNodeWithTag("aufgehoben").assertExists()
        compose.onNodeWithTag("annehmen-90").assertDoesNotExist()
        compose.onNodeWithTag("ablehnen-90").assertDoesNotExist()
    }

    @Test
    fun `ein gescheiterter Schritt bittet um Funk`() {
        zeige(Testzustand.SCHRITT_FEHLER)
        compose.onNodeWithTag("quittung-fehler", useUnmergedTree = true).assertExists()
        compose.onNodeWithText(Auftraege.QUITTUNG_FEHLGESCHLAGEN, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("annehmen-${Beispiel.OFFEN_EINHEIT}").assertIsEnabled()
    }

    @Test
    fun `mit Netz gehen die Knoepfe`() {
        val modell = zeige(Testzustand.AUFTRAG_OFFEN)
        compose.onNodeWithTag("ablehnen-${Beispiel.OFFEN_EINHEIT}").assertIsEnabled()
    }

    @Test
    fun `Zurueck schliesst das Detail`() {
        val modell = zeige(Testzustand.AUFTRAG_OFFEN)
        compose.onNodeWithTag("zurueck").performScrollTo().performClick()
        assertNull(modell.offenerAuftrag)
    }
}

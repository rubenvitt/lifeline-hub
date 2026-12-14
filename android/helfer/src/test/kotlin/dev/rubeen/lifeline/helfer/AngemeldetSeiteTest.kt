package dev.rubeen.lifeline.helfer

import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import dev.rubeen.lifeline.helfer.seiten.AngemeldetSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Auftraege
import dev.rubeen.lifeline.helferkern.Ruhegrund
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Bildschirm 4 „Angemeldet“: an, pausiert und in der Ruhe (Spec „Bildschirme“, `Phase.Ruht`). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class AngemeldetSeiteTest {
    @get:Rule
    val compose = createComposeRule()

    private fun zeige(testzustand: Testzustand) {
        val modell = HelferModell.start(testzustand) { error("keine Dienste im Test") }
        compose.setContent {
            HelferThema {
                AngemeldetSeite(modell, onFortsetzen = {}, onOrtungStarten = {}, onEinstellungen = {})
            }
        }
    }

    @Test
    fun `in der Ruhe stehen Titel und Grund und nur Ich bin raus`() {
        zeige(Testzustand.RUHT)
        compose.onNodeWithText(Ruhegrund.TITEL, useUnmergedTree = true).assertExists()
        compose.onNodeWithText(Ruhegrund.KEINE_ROLLE.text, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("raus").assertExists()
        compose.onNodeWithTag("pausieren").assertDoesNotExist()
        compose.onNodeWithTag("fortsetzen").assertDoesNotExist()
    }

    @Test
    fun `ohne Auftraege steht der Leertext und der Empfang`() {
        zeige(Testzustand.ANGEMELDET)
        compose.onNodeWithText(Auftraege.LEER, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("empfang").assertExists()
        compose.onNodeWithTag("mitteilungen-aus").assertDoesNotExist()
    }

    @Test
    fun `ohne Mitteilungsrecht steht der Hinweis`() {
        zeige(Testzustand.MITTEILUNGEN_AUS)
        compose.onNodeWithText(Auftraege.MITTEILUNGEN_AUS, useUnmergedTree = true).assertExists()
    }

    @Test
    fun `auch in der Ruhe gibt es den Bereich Auftraege`() {
        zeige(Testzustand.RUHT)
        compose.onNodeWithTag("auftraege").assertExists()
    }

    @Test
    fun `angemeldet zeigt Ortung an mit Pausieren`() {
        zeige(Testzustand.ANGEMELDET)
        compose.onNodeWithText("Ortung an", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("pausieren").assertExists()
    }

    // „Frei“ ohne Auftrag (LLH-2156)

    @Test
    fun `ohne angenommenen Auftrag steht Frei`() {
        zeige(Testzustand.ANGEMELDET)
        compose.onNodeWithTag("frei").assertExists()
        compose.onNodeWithTag("frei-stand").assertDoesNotExist()
    }

    @Test
    fun `in der Ruhe steht Frei`() {
        zeige(Testzustand.RUHT)
        compose.onNodeWithTag("frei").assertExists()
    }

    @Test
    fun `mit angenommenem Auftrag gibt es kein Frei`() {
        zeige(Testzustand.AUFTRAEGE)
        compose.onNodeWithTag("frei").assertDoesNotExist()
    }

    @Test
    fun `ein Tipp auf Frei meldet ohne Rueckfrage und zeigt den Stand`() {
        zeige(Testzustand.ANGEMELDET)
        compose.onNodeWithTag("frei").performScrollTo().performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("frei-stand").assertExists()
        compose.onNodeWithText(Auftraege.FREI_GEMELDET, substring = true, useUnmergedTree = true).assertExists()
    }

    @Test
    fun `nach Frei steht der Stand unter dem Knopf`() {
        zeige(Testzustand.FREI_GEMELDET)
        compose.onNodeWithTag("frei").assertExists()
        compose.onNodeWithText(Auftraege.FREI_GEMELDET, substring = true, useUnmergedTree = true).assertExists()
    }
}

package dev.rubeen.lifeline.helfer

import androidx.compose.foundation.layout.Box
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.text.AnnotatedString
import dev.rubeen.lifeline.helfer.dienste.Ablagestand
import dev.rubeen.lifeline.helfer.dienste.Sichtungsdienste
import dev.rubeen.lifeline.helfer.seiten.SichtungEbene
import dev.rubeen.lifeline.helfer.seiten.Sichtungskarte
import dev.rubeen.lifeline.helfer.seiten.fundort
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Sichtungslage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Seiten der Sichtung am Handy (LLH-2446): Karte, „Patient sichten“ von der Nummer bis zur Notiz,
 * Patient mit Nachsichtung und „Sichtung beenden“ nach der Rückfrage.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class SichtungSeitenTest {
    @get:Rule
    val compose = createComposeRule()

    /** Ablage im Speicher, ohne Fundort. */
    private class Ablage : Sichtungsdienste {
        var stand: Ablagestand = Ablagestand.Leer
        var geloescht = 0

        override fun lesen(): Ablagestand = stand

        override fun speichern(lage: Sichtungslage): Boolean {
            stand = Ablagestand.Lage(lage)
            return true
        }

        override fun loeschen() {
            geloescht += 1
            stand = Ablagestand.Leer
        }

        override suspend fun messeFundort(): Fundort? = null
    }

    private val ablage = Ablage()
    private var gesichtet = 0

    private fun zeige(): SichtungsModell {
        val sichtung = SichtungsModell(ablage, CoroutineScope(Dispatchers.Unconfined))
        val sichten = {
            gesichtet += 1
            sichtung.sichtenStarten()
        }
        compose.setContent {
            HelferThema {
                Box {
                    Sichtungskarte(sichtung, onSichten = sichten)
                    SichtungEbene(sichtung, kamera = false, onSichten = sichten)
                }
            }
        }
        return sichtung
    }

    private fun gespeichert(): Sichtungslage = (ablage.stand as Ablagestand.Lage).lage

    @Test
    fun `ohne Patienten zeigt die Karte nur den Knopf`() {
        zeige()
        compose.onNodeWithTag("sichtung-karte").assertDoesNotExist()
        compose.onNodeWithTag("patient-sichten").performClick()
        assertEquals(1, gesichtet)
        compose.onNodeWithTag("sichten").assertExists()
        compose.onNodeWithTag("scanner").assertExists()
    }

    @Test
    fun `eine eingetippte Nummer, ein Tipp auf die Kategorie und die Notiz landen in der Ablage`() {
        val sichtung = zeige()
        compose.onNodeWithTag("patient-sichten").performClick()
        compose.onNodeWithTag("pat-nummer").performTextInput("1234 5678")
        compose.onNodeWithTag("nummer-weiter").performClick()
        compose.onNodeWithTag("sichten-nummer").assertExists()
        compose.onNodeWithText("12345678", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("kategorie-sk2").performScrollTo().performClick()
        compose.onNodeWithTag("gespeichert").assertExists()
        assertEquals(Sichtungskategorie.SK2, gespeichert().patientZuNummer("12345678")?.kategorie)
        // Der Scanner ist sofort für den nächsten Patienten offen.
        compose.onNodeWithTag("scanner").assertExists()
        compose.onNodeWithTag("notiz").performTextInput("eingeklemmt")
        compose.onNodeWithTag("sichten-fertig").performClick()
        compose.waitForIdle()
        assertEquals("eingeklemmt", gespeichert().patientZuNummer("12345678")?.notiz)
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, sichtung.ansicht)
        compose.onNodeWithTag("sichtung-uebersicht").assertExists()
        compose.onNodeWithTag("patient-12345678").assertExists()
    }

    @Test
    fun `eine schon gesichtete Nummer oeffnet den Patienten mit der eben getippten Notiz`() {
        val sichtung = zeige()
        compose.onNodeWithTag("patient-sichten").performClick()
        compose.onNodeWithTag("pat-nummer").performTextInput("11")
        compose.onNodeWithTag("nummer-weiter").performClick()
        compose.onNodeWithTag("kategorie-sk2").performScrollTo().performClick()
        compose.onNodeWithTag("notiz").performTextInput("Bein")
        // Dieselbe Tasche noch einmal, die Notiz behält den Fokus (wie beim Scan der Kamera).
        compose.onNodeWithTag("pat-nummer").performSemanticsAction(SemanticsActions.SetText) { it(AnnotatedString("11")) }
        compose.onNodeWithTag("notiz").assertIsFocused()
        compose.onNodeWithTag("nummer-weiter").performScrollTo().performClick()
        compose.waitForIdle()
        assertEquals("Bein", gespeichert().patientZuNummer("11")?.notiz)
        compose.onNodeWithTag("sichtung-patient").assertExists()
        compose.onNodeWithTag("zurueck").performClick()
        compose.waitForIdle()
        assertEquals("Bein", gespeichert().patientZuNummer("11")?.notiz)
        assertNull(sichtung.offenerPatient)
    }

    @Test
    fun `ohne Tasche bekommt die vorlaeufige Nummer, nicht gesichtet zaehlt mit`() {
        val sichtung = zeige()
        compose.onNodeWithTag("patient-sichten").performClick()
        val vorlaeufig = sichtung.naechsteVorlaeufigeNummer
        compose.onNodeWithTag("ohne-tasche").performScrollTo().performClick()
        compose.onNodeWithText(vorlaeufig, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("nicht-gesichtet").performScrollTo().performClick()
        val p = gespeichert().patientZuNummer(vorlaeufig)
        assertNull(p?.kategorie)
        assertEquals(1, gespeichert().zaehler.nichtGesichtet)
    }

    @Test
    fun `der Patient laesst sich nachsichten, der Verlauf zeigt beide`() {
        val sichtung = zeige()
        compose.onNodeWithTag("patient-sichten").performClick()
        compose.onNodeWithTag("pat-nummer").performTextInput("11")
        compose.onNodeWithTag("nummer-weiter").performClick()
        compose.onNodeWithTag("kategorie-sk3").performScrollTo().performClick()
        compose.onNodeWithTag("sichten-fertig").performClick()
        compose.onNodeWithTag("patient-11").performScrollTo().performClick()
        compose.onNodeWithTag("sichtung-patient").assertExists()
        compose.onNodeWithText(Anzeige.ERSTSICHTUNG, useUnmergedTree = true).assertExists()
        compose.onNodeWithText(Anzeige.OHNE_FUNDORT, useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("nachsichten").performClick()
        compose.onNodeWithTag("kategorie-sk1").performScrollTo().performClick()
        compose.onNodeWithTag("sichtung-patient").assertExists()
        compose.onNodeWithText(Anzeige.NACHGESICHTET, useUnmergedTree = true).assertExists()
        assertEquals(Sichtungskategorie.SK1, gespeichert().patientZuNummer("11")?.kategorie)
        compose.onNodeWithTag("zurueck").performClick()
        compose.onNodeWithTag("sichtung-uebersicht").assertExists()
        assertNull(sichtung.offenerPatient)
    }

    @Test
    fun `Sichtung beenden fragt erst und loescht dann alles`() {
        val sichtung = zeige()
        compose.onNodeWithTag("patient-sichten").performClick()
        compose.onNodeWithTag("ohne-tasche").performScrollTo().performClick()
        compose.onNodeWithTag("kategorie-sk4").performScrollTo().performClick()
        compose.onNodeWithTag("sichten-fertig").performClick()
        compose.onNodeWithTag("sichtung-menue").performClick()
        compose.onNodeWithTag("als-pdf-teilen").assertExists()
        compose.onNodeWithTag("sichtung-beenden").performClick()
        compose.onNodeWithText(Anzeige.BEENDEN_FRAGE).assertExists()
        compose.onNodeWithTag("beenden-abbrechen").performClick()
        assertEquals(0, ablage.geloescht)
        compose.onNodeWithTag("sichtung-menue").performClick()
        compose.onNodeWithTag("sichtung-beenden").performClick()
        compose.onNodeWithTag("beenden-loeschen").performClick()
        compose.waitForIdle()
        assertEquals(1, ablage.geloescht)
        assertNull(sichtung.lage)
        compose.onNodeWithTag("sichtung").assertDoesNotExist()
        compose.onNodeWithTag("sichtung-karte").assertDoesNotExist()
    }

    @Test
    fun `mit Patienten zeigt die Karte Zaehler und oeffnet die Uebersicht`() {
        val sichtung = zeige()
        compose.onNodeWithTag("patient-sichten").performClick()
        compose.onNodeWithTag("ohne-tasche").performScrollTo().performClick()
        compose.onNodeWithTag("kategorie-sk1").performScrollTo().performClick()
        compose.onNodeWithTag("sichten-fertig").performClick()
        compose.onNodeWithTag("sichtung-schliessen").performClick()
        compose.waitForIdle()
        assertNull(sichtung.ansicht)
        compose.onNodeWithTag("sichtung-karte").assertExists()
        compose.onNodeWithTag("zaehler-sk1").assertExists()
        compose.onNodeWithTag("sichtung-oeffnen").performClick()
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, sichtung.ansicht)
    }

    @Test
    fun `der Fundort steht mit vier Stellen und Genauigkeit`() {
        assertEquals("52.3712 · 9.7361  ± 6 m", fundort(Fundort(52.37123, 9.73609, 6.0)))
        assertEquals("52.3712 · 9.7361", fundort(Fundort(52.37123, 9.73609, null)))
        assertEquals(Anzeige.OHNE_FUNDORT, fundort(null))
    }
}

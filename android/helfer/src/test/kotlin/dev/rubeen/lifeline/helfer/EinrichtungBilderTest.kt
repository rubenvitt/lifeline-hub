package dev.rubeen.lifeline.helfer

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.compose.ui.test.onRoot
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureRoboImage
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.rubeen.lifeline.helfer.seiten.AdresseEingeben
import dev.rubeen.lifeline.helfer.seiten.HeimatSeite
import dev.rubeen.lifeline.helfer.seiten.ScannerSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Bilder der Einrichtung ohne Kamera-Scan (LLH-2530) nach `build/bilder/einrichtung-*.png`, hell
 * und dunkel: Heimat, Dialog „Adresse eingeben“ ausgefüllt, Heimat mit „Im Bild ist kein QR-Code.“,
 * Scanner mit „Bild wählen“.
 */
@OptIn(ExperimentalRoborazziApi::class)
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class EinrichtungBilderTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    /**
     * Setzt den Inhalt über die Activity statt über die Regel: deren `setContent` wartet auf
     * „idle“, und mit Dialog wird Compose unter Robolectric nie „idle“ (wie in BilderTest).
     */
    private fun zeige(inhalt: @Composable () -> Unit): ActivityScenario<ComponentActivity> =
        ActivityScenario.launch(ComponentActivity::class.java).onActivity { it.setContent { HelferThema { inhalt() } } }

    @Test
    fun `Heimat hell`() = heimat(HELL, "hell")

    @Test
    fun `Heimat dunkel`() = heimat(DUNKEL, "dunkel")

    @Test
    fun `Adresse eingeben hell`() = adresse(HELL, "hell")

    @Test
    fun `Adresse eingeben dunkel`() = adresse(DUNKEL, "dunkel")

    @Test
    fun `Scanner hell`() = scanner(HELL, "hell")

    @Test
    fun `Scanner dunkel`() = scanner(DUNKEL, "dunkel")

    private fun heimat(modus: String, kennung: String) {
        RuntimeEnvironment.setQualifiers(modus)
        val modell = HelferModell.start(Testzustand.HEIMAT) { error("keine Dienste im Test") }
        zeige { HeimatSeite(modell) }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/bilder/einrichtung-heimat-$kennung.png")
        modell.heimatAusBild(emptyList())
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/bilder/einrichtung-heimat-kein-qr-$kennung.png")
    }

    private fun adresse(modus: String, kennung: String) {
        RuntimeEnvironment.setQualifiers(modus)
        val modell = HelferModell.start(Testzustand.HEIMAT) { error("keine Dienste im Test") }
        zeige {
            Box {
                HeimatSeite(modell)
                AdresseEingeben(modell, fertig = {}, adresse = "hub.musterstadt.example", orgCode = "K7RM-4QX2")
            }
        }
        // Der Dialog liegt in einem eigenen Fenster, das Bild nimmt alle Fenster auf; die Uhr von Hand.
        compose.mainClock.autoAdvance = false
        compose.mainClock.advanceTimeBy(2_000)
        captureScreenRoboImage("build/bilder/einrichtung-adresse-$kennung.png")
    }

    private fun scanner(modus: String, kennung: String) {
        RuntimeEnvironment.setQualifiers(modus)
        zeige { ScannerSeite(onGefunden = {}, onAbbrechen = {}, onBild = {}) }
        compose.waitForIdle()
        compose.onRoot().captureRoboImage("build/bilder/einrichtung-scanner-$kennung.png")
    }

    private companion object {
        const val HELL = "w411dp-h891dp-port-notnight-xhdpi"
        const val DUNKEL = "w411dp-h891dp-port-night-xhdpi"
    }
}

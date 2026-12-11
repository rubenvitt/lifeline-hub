package dev.rubeen.lifeline.helfer

import android.content.Intent
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onRoot
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureRoboImage
import com.github.takahirom.roborazzi.captureScreenRoboImage
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Bildlauf der Helfer-App: jede Seite über ihren Testzustand, ohne Netz, Ablage und Ortung, hell
 * und dunkel, als Bild nach `android/helfer/build/bilder/<zustand>-<modus>.png` (Bilder der Änderung).
 */
@OptIn(ExperimentalRoborazziApi::class)
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class BilderTest(private val zustand: Testzustand, private val modus: Modus) {
    enum class Modus(val kennung: String, val qualifiers: String) {
        HELL("hell", "w411dp-h891dp-port-notnight-xhdpi"),
        DUNKEL("dunkel", "w411dp-h891dp-port-night-xhdpi"),
    }

    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun `die Seite des Testzustands wird als Bild aufgenommen`() {
        RuntimeEnvironment.setQualifiers(modus.qualifiers)
        val intent = Intent(ApplicationProvider.getApplicationContext(), MainActivity::class.java)
            .putExtra(Testzustand.EXTRA, zustand.wert)
        ActivityScenario.launch<MainActivity>(intent).use {
            val datei = "build/bilder/${zustand.wert}-${modus.kennung}.png"
            if (zustand in MIT_FENSTER) {
                // Rückfrage und Alarmseite liegen in einem eigenen Fenster über der Seite; das Bild nimmt alle
                // Fenster auf. Mit Dialog über der randlosen Activity wird Compose unter Robolectric
                // nie „idle“ (in AuftragSeiteTest ohne Activity schon), daher die Uhr von Hand.
                compose.mainClock.autoAdvance = false
                compose.mainClock.advanceTimeBy(2_000)
                captureScreenRoboImage(datei)
            } else {
                compose.waitForIdle()
                compose.onRoot().captureRoboImage(datei)
            }
        }
    }

    companion object {
        /**
         * Zustände mit eigenem Fenster: offene Rückfrage (Dialog, LLH-2154; „Ich bin raus?“, LLH-2394;
         * „Sichtung beenden?“, LLH-2446) und die Alarmseite (ADR-0176), auch über „Ich bin raus?“.
         */
        private val MIT_FENSTER = setOf(
            Testzustand.AUFTRAG_ABLEHNEN,
            Testzustand.AUFTRAG_ERLEDIGEN,
            Testzustand.RAUS,
            Testzustand.SICHTUNG_BEENDEN,
            Testzustand.ALARM,
            Testzustand.ALARM_BEANTWORTET,
            Testzustand.ALARM_UEBER_BLATT,
        )

        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}-{1}")
        fun faelle(): List<Array<Any>> = Testzustand.entries.flatMap { zustand -> Modus.entries.map { arrayOf(zustand, it) } }
    }
}

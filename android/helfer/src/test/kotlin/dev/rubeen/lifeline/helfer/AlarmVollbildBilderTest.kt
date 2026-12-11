package dev.rubeen.lifeline.helfer

import android.content.Intent
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import dev.rubeen.lifeline.helfer.dienste.Alarmmitteilungen
import dev.rubeen.lifeline.helferkern.AlarmAnzeige
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Vollbild eines Alarms (ADR-0176) wie der Pager: nur „Alarm“ und „Ansehen“, ohne Inhalt, hell und
 * dunkel als Bild nach `android/helfer/build/bilder/alarm-vollbild-<modus>.png`.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class AlarmVollbildBilderTest(private val modus: BilderTest.Modus) {
    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun `das Vollbild zeigt nur Alarm und Ansehen`() {
        RuntimeEnvironment.setQualifiers(modus.qualifiers)
        val intent = Intent(ApplicationProvider.getApplicationContext(), PagerActivity::class.java)
            .putExtra(Alarmmitteilungen.EXTRA_ALARM, 3L)
        ActivityScenario.launch<PagerActivity>(intent).use {
            compose.waitForIdle()
            compose.onNodeWithTag("pager-titel").assertTextEquals(AlarmAnzeige.SPERRBILD_TITEL)
            compose.onNodeWithTag("pager-ansehen").assertTextEquals(AlarmAnzeige.SPERRBILD_ANSEHEN)
            compose.onNodeWithTag("pager-ansehen").assertIsDisplayed()
            compose.onRoot().captureRoboImage("build/bilder/alarm-vollbild-${modus.kennung}.png")
        }
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun faelle(): List<Array<Any>> = BilderTest.Modus.entries.map { arrayOf(it) }
    }
}

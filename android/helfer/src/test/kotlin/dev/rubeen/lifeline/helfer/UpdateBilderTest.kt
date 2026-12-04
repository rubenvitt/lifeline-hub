package dev.rubeen.lifeline.helfer

import android.content.Intent
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import dev.rubeen.lifeline.helferkern.Testzustand
import dev.rubeen.lifeline.kern.Updatestand
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Hinweis „Neue Version bereit“ (LLH-2373) auf „Zuhause“ und „Angemeldet“, hell und dunkel, als Bild
 * nach `android/helfer/build/bilder/update-<seite>-<modus>.png`. Der Testzustand kennt kein Update
 * (seine Werte sind die der iOS-App); das Bild setzt den Stand am Modell der Activity.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class UpdateBilderTest(private val zustand: Testzustand, private val modus: BilderTest.Modus) {
    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun `die Seite mit bereitem Update wird als Bild aufgenommen`() {
        RuntimeEnvironment.setQualifiers(modus.qualifiers)
        val intent = Intent(ApplicationProvider.getApplicationContext(), MainActivity::class.java)
            .putExtra(Testzustand.EXTRA, zustand.wert)
        ActivityScenario.launch<MainActivity>(intent).use { szenario ->
            szenario.onActivity { it.modell.updatestand = Updatestand.BEREIT }
            compose.waitForIdle()
            compose.onNodeWithTag("update").performScrollTo()
            compose.waitForIdle()
            compose.onRoot().captureRoboImage("build/bilder/update-${zustand.wert}-${modus.kennung}.png")
        }
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}-{1}")
        fun faelle(): List<Array<Any>> =
            listOf(Testzustand.ZUHAUSE, Testzustand.ANGEMELDET).flatMap { z -> BilderTest.Modus.entries.map { arrayOf(z, it) } }
    }
}

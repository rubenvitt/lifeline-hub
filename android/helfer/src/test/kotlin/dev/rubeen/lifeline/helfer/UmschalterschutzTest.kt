package dev.rubeen.lifeline.helfer

import android.app.Activity
import android.content.Intent
import android.view.WindowManager.LayoutParams.FLAG_SECURE
import androidx.activity.ComponentActivity
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helfer.dienste.Mitteilungen
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowActivity

/**
 * App-Umschalter ohne Inhalt (LLH-2208, `android/AGENTS.md`, „Umschalter-Schutz“): jede Activity
 * der Helfer-App schaltet ab API 33 das Bild für „Letzte Apps“ ab, ohne `FLAG_SECURE`; darunter
 * bleibt alles wie bisher. Robolectric merkt sich den Aufruf nicht, deshalb hält
 * [ShadowUmschalter] ihn fest.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], shadows = [UmschalterschutzTest.ShadowUmschalter::class])
class UmschalterschutzTest {
    private val context = ApplicationProvider.getApplicationContext<android.content.Context>()

    @Test
    fun `die Hauptactivity schaltet das Bild für Letzte Apps ab`() {
        val intent = Intent(context, MainActivity::class.java).putExtra(Testzustand.EXTRA, Testzustand.ZUHAUSE.wert)
        ActivityScenario.launch<MainActivity>(intent).use { szenario ->
            szenario.onActivity { activity ->
                assertEquals(false, bildFuerLetzteApps(activity))
                assertEquals(0, activity.window.attributes.flags and FLAG_SECURE)
            }
        }
    }

    @Test
    fun `das Vollbild des Pagers schaltet das Bild für Letzte Apps ab`() {
        val intent = Intent(context, PagerActivity::class.java).putExtra(Mitteilungen.EXTRA_AUFTRAG, 7L)
        ActivityScenario.launch<PagerActivity>(intent).use { szenario ->
            szenario.onActivity { activity ->
                assertEquals(false, bildFuerLetzteApps(activity))
                assertEquals(0, activity.window.attributes.flags and FLAG_SECURE)
            }
        }
    }

    @Test
    fun `ab API 33 abgeschaltet`() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).create().get()

        activity.schuetzeUmschalter(sdk = 33)

        assertEquals(false, bildFuerLetzteApps(activity))
    }

    @Test
    fun `unter API 33 kein Aufruf, also auch kein FLAG_SECURE-Ersatz`() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).create().get()

        activity.schuetzeUmschalter(sdk = 32)

        assertNull(bildFuerLetzteApps(activity))
        assertEquals(0, activity.window.attributes.flags and FLAG_SECURE)
    }

    private fun bildFuerLetzteApps(activity: Activity): Boolean? =
        Shadow.extract<ShadowUmschalter>(activity).bildFuerLetzteApps

    /** Hält `setRecentsScreenshotEnabled` fest; sonst wie Robolectrics eigener Schatten. */
    @Implements(Activity::class)
    class ShadowUmschalter : ShadowActivity() {
        var bildFuerLetzteApps: Boolean? = null
            private set

        @Implementation(minSdk = 33)
        fun setRecentsScreenshotEnabled(enabled: Boolean) {
            bildFuerLetzteApps = enabled
        }
    }
}

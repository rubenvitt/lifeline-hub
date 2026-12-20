package dev.rubeen.lifeline.helfer

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Looper
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * „Teilen → Lifeline Helfer“ (LLH-2531, ADR-0187): die App steht im Teilen-Menü für genau ein Bild,
 * liest das geteilte Bild einmal und geht weiter wie ein Deeplink. ML Kit läuft unter Robolectric
 * nicht; der Leser ist deshalb über [MainActivity.qrLeser] ersetzt.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class TeilenTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val bild = Uri.parse("content://dev.rubeen.probe/qr.png")
    private val gelesen = mutableListOf<Uri>()
    private val vorgabe = MainActivity.qrLeser

    @Before
    fun naht() {
        MainActivity.qrLeser = { _, uri ->
            gelesen += uri
            emptyList()
        }
    }

    @After
    fun zurueck() {
        MainActivity.qrLeser = vorgabe
    }

    private fun warte() = shadowOf(Looper.getMainLooper()).idle()

    private fun teilen(mitBild: Boolean = true) =
        Intent(context, MainActivity::class.java)
            .setAction(Intent.ACTION_SEND)
            .setType("image/png")
            .putExtra(Testzustand.EXTRA, Testzustand.ZUHAUSE.wert)
            .apply { if (mitBild) putExtra(Intent.EXTRA_STREAM, bild) }

    @Test
    fun `die App steht im Teilen-Menue fuer ein Bild, nicht fuer Text oder mehrere Bilder`() {
        val pm = context.packageManager
        fun ziele(intent: Intent) = pm.queryIntentActivities(intent, 0).map { it.activityInfo.name }
        val main = MainActivity::class.java.name
        assertTrue(main in ziele(Intent(Intent.ACTION_SEND).setType("image/png")))
        assertTrue(main !in ziele(Intent(Intent.ACTION_SEND).setType("text/plain")))
        assertTrue(main !in ziele(Intent(Intent.ACTION_SEND_MULTIPLE).setType("image/png")))
    }

    @Test
    fun `ein geteiltes Bild wird einmal gelesen und meldet ohne QR-Code`() {
        ActivityScenario.launch<MainActivity>(teilen()).use { szenario ->
            warte()
            szenario.onActivity { assertEquals(Anzeige.KEIN_QR_IM_BILD, it.modell.meldung) }
            assertEquals(listOf(bild), gelesen)
            szenario.recreate()
            warte()
            assertEquals("ein Neubau liest nicht noch einmal", listOf(bild), gelesen)
        }
    }

    @Test
    fun `ein geteilter Org-QR geht weiter wie der Deeplink`() {
        MainActivity.qrLeser = { _, _ -> listOf("https://hub.musterstadt.example/helfer-org#org12345") }
        ActivityScenario.launch<MainActivity>(teilen()).use { szenario ->
            warte()
            szenario.onActivity { assertNull(it.modell.meldung) }
        }
    }

    @Test
    fun `Teilen ohne Bild tut nichts`() {
        ActivityScenario.launch<MainActivity>(teilen(mitBild = false)).use { szenario ->
            warte()
            szenario.onActivity { assertNull(it.modell.meldung) }
            assertTrue(gelesen.isEmpty())
        }
    }
}

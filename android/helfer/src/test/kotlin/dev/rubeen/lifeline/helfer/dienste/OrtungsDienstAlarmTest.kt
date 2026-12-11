package dev.rubeen.lifeline.helfer.dienste

import android.app.Service
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.kern.ServerAdresse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Der Dienst ohne Kopplung (ADR-0176): er bleibt nur, wenn die Alarmierung an ist und das Gerät
 * freigeschaltet; sonst endet er und startet nicht von selbst wieder. Der Weg „an“ braucht den
 * Keystore (Geräteschlüssel), den Robolectric nicht hat; ihn prüfen `GeraeteempfangTest` und
 * `Selbststart.soll` im Kern. SDK 35: Robolectric 36 kennt `setRequestPromotedOngoing` (36.1) nicht,
 * das die Dienstbenachrichtigung ab Android 16 setzt.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class OrtungsDienstAlarmTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun starte(intent: Intent?): Pair<OrtungsDienst, Int> {
        val dienst = Robolectric.buildService(OrtungsDienst::class.java, intent).create().get()
        return dienst to dienst.onStartCommand(intent, 0, 1)
    }

    @Test
    fun `Neustart durch das System ohne Schalter endet und bleibt aus`() {
        val (dienst, art) = starte(null)
        assertEquals(Service.START_NOT_STICKY, art)
        assertTrue(shadowOf(dienst).isStoppedBySelf)
        assertFalse(Ortungsstand.dienstLaeuft.value)
    }

    @Test
    fun `Schalter an, aber nicht freigeschaltet, startet keinen Strom`() {
        val ablage = Heimatablage(context)
        ablage.speichern(Heimat(ServerAdresse.parse("https://heimat.example/"), Nutzung.EIGEN))
        ablage.alarmierung = true
        val (dienst, art) = starte(Intent(context, OrtungsDienst::class.java).setAction("dev.rubeen.lifeline.helfer.ALARMIERUNG"))
        assertEquals(Service.START_NOT_STICKY, art)
        assertTrue(shadowOf(dienst).isStoppedBySelf)
        assertFalse(Alarmstand.verbunden.value)
    }

    @Test
    fun `das Ende der Kopplung ohne Alarmierung beendet den Dienst`() {
        val (dienst, art) = starte(Intent(context, OrtungsDienst::class.java).setAction("dev.rubeen.lifeline.helfer.KOPPLUNG_ENDE"))
        assertEquals(Service.START_NOT_STICKY, art)
        assertTrue(shadowOf(dienst).isStoppedBySelf)
    }
}

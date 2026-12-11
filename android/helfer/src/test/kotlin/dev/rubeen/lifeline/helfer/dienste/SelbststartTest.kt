package dev.rubeen.lifeline.helfer.dienste

import android.app.Application
import android.content.Intent
import android.content.pm.ServiceInfo
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helferkern.Freischaltung
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.kern.ServerAdresse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Selbststart nach Neustart und Update (ADR-0176): nur mit Schalter an und freigeschaltetem Gerät,
 * und dann nur als Empfang (`remoteMessaging`), nie mit `location`. SDK 35 wie
 * `OrtungsDienstAlarmTest` (Dienstbenachrichtigung ab Android 16).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SelbststartTest {
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val frei = Heimat(ServerAdresse.parse("https://heimat.example/"), Nutzung.EIGEN, "llh_hg_geheim", Freischaltung.FREIGESCHALTET)

    private fun gestartet(): Intent? = shadowOf(app).nextStartedService

    @Test
    fun `Neustart mit Schalter aus startet nichts`() {
        assertFalse(SelbststartEmpfaenger.starteAlarm(app, frei, schalter = false))
        assertNull(gestartet())
    }

    @Test
    fun `Neustart ohne Freischaltung startet nichts`() {
        val beantragt = frei.copy(freischaltung = Freischaltung.BEANTRAGT)
        assertFalse(SelbststartEmpfaenger.starteAlarm(app, beantragt, schalter = true))
        assertFalse(SelbststartEmpfaenger.starteAlarm(app, null, schalter = true))
        assertFalse(SelbststartEmpfaenger.starteAlarm(app, frei.copy(schluessel = null), schalter = true))
        assertNull(gestartet())
    }

    @Test
    fun `Schalter an und freigeschaltet startet die Alarmierung`() {
        assertTrue(SelbststartEmpfaenger.starteAlarm(app, frei, schalter = true))
        val intent = gestartet()
        assertEquals(OrtungsDienst::class.java.name, intent?.component?.className)
        assertEquals(OrtungsDienst.AKTION_ALARM, intent?.action)
    }

    @Test
    fun `der Empfaenger hoert nur auf BOOT_COMPLETED und das Update`() {
        // Ohne Schalter (Robolectric hat keinen Keystore, also auch keinen Schlüssel): kein Start.
        SelbststartEmpfaenger().onReceive(app, Intent(Intent.ACTION_BOOT_COMPLETED))
        PaketErsetzt().onReceive(app, Intent(Intent.ACTION_MY_PACKAGE_REPLACED))
        SelbststartEmpfaenger().onReceive(app, Intent(Intent.ACTION_LOCKED_BOOT_COMPLETED))
        assertNull(gestartet())
    }

    @Test
    fun `der Dienst nimmt fuer die Alarmierung ohne Kopplung nur remoteMessaging`() {
        val intent = Intent(app, OrtungsDienst::class.java).setAction(OrtungsDienst.AKTION_ALARM)
        val dienst = Robolectric.buildService(OrtungsDienst::class.java, intent).create().get()
        dienst.onStartCommand(intent, 0, 1)
        assertEquals(ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING, dienst.foregroundServiceType)
    }
}

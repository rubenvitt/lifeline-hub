package dev.rubeen.lifeline.helfer.dienste

import android.Manifest
import android.app.Application
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helferkern.HelferAlarm
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.helferkern.Ortungslage
import dev.rubeen.lifeline.kern.ServerAdresse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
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

    @Before
    fun leer() {
        Ortungsstand.vergessen()
        Alarmstand.vergessen()
    }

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

    // Kopplung im Dienst (Review LLH-2568): der Dienst kann nur für Alarme laufen.

    private val vorgabe = Dienstvorgabe(7, "Stadtfest", "UHS", orten = false, empfangen = true, Ortungslage.AUS, imVordergrund = false)

    @Test
    fun `aus dem Hintergrund erreicht eine Vorgabe keinen Dienst, der nur fuer Alarme laeuft`() {
        Ortungsstand.dienstLaeuft.value = true
        assertFalse(OrtungsDienst.starte(context, vorgabe))
        assertNull(shadowOf(context as Application).nextStartedService)
    }

    @Test
    fun `das Ende der Kopplung loescht die Kopplung im Dienst`() {
        Ortungsstand.kopplungImDienst.value = true
        starte(Intent(context, OrtungsDienst::class.java).setAction("dev.rubeen.lifeline.helfer.KOPPLUNG_ENDE"))
        assertFalse(Ortungsstand.kopplungImDienst.value)
    }

    @Test
    fun `Ausschalten erreicht den Dienst auch, wenn er als beendet gilt`() {
        assertFalse(Ortungsstand.dienstLaeuft.value)
        OrtungsDienst.stoppeAlarm(context)
        assertEquals("dev.rubeen.lifeline.helfer.ALARMIERUNG", shadowOf(context as Application).nextStartedService?.action)
    }

    @Test
    fun `Alarmierung aus nimmt die Mitteilungen offener Alarme weg`() {
        shadowOf(context as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        val alarm = HelferAlarm(3, 42, "ÜBUNG – Starkregen", "Marktplatz", "Sandsäcke", "2026-12-10 10:00:00")
        Alarmstand.uebernimm(listOf(alarm), 0, Alarmstand.beginneLauf())
        assertTrue(Alarmmitteilungen.zeige(context, alarm))
        val manager = shadowOf(context.getSystemService(NotificationManager::class.java))
        assertEquals(1, manager.allNotifications.count { it.channelId == Alarmmitteilungen.KANAL })
        starte(Intent(context, OrtungsDienst::class.java).setAction("dev.rubeen.lifeline.helfer.ALARMIERUNG"))
        assertEquals(0, manager.allNotifications.count { it.channelId == Alarmmitteilungen.KANAL })
        assertTrue(Alarmstand.liste.value.isEmpty())
    }
}

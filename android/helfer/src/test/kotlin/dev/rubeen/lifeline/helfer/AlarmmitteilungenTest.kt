package dev.rubeen.lifeline.helfer

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helfer.dienste.Alarmmitteilungen
import dev.rubeen.lifeline.helferkern.AlarmAnzeige
import dev.rubeen.lifeline.helferkern.Alarme
import dev.rubeen.lifeline.helferkern.HelferAlarm
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Mitteilung eines Alarms (ADR-0176): eigener Kanal „Alarmierung“ wie der Pager (Pagerton über die
 * Weckerlautstärke, Dauerton, Vollbild), auf dem Sperrbildschirm nur „Alarm“.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class AlarmmitteilungenTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val alarm = HelferAlarm(3, 42, "ÜBUNG – Starkregen", "Musterstadt, Marktplatz", "Sandsäcke füllen", "2026-12-10 10:00:00")

    @Test
    fun `der Kanal Alarmierung klingelt ueber die Weckerlautstaerke und ist privat`() {
        Alarmmitteilungen.legeKanalAn(context)
        val kanal = context.getSystemService(NotificationManager::class.java).getNotificationChannel(Alarmmitteilungen.KANAL)
        assertNotNull(kanal)
        assertEquals(AlarmAnzeige.KARTE_TITEL, kanal.name)
        assertEquals(NotificationManager.IMPORTANCE_HIGH, kanal.importance)
        assertEquals(AudioAttributes.USAGE_ALARM, kanal.audioAttributes.usage)
        assertTrue(kanal.sound.toString().endsWith("/${R.raw.pagerton}"))
        assertEquals(Notification.VISIBILITY_PRIVATE, kanal.lockscreenVisibility)
    }

    @Test
    fun `ein Alarm klingelt mit Dauerton und Vollbild und zeigt gesperrt nur Alarm`() {
        val n = Alarmmitteilungen.baue(context, alarm, stufe = 0)
        assertEquals(Alarmmitteilungen.KANAL, n.channelId)
        assertEquals(alarm.keyword, n.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertEquals(Alarme.meldungText(alarm), n.extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString())
        assertEquals(Notification.CATEGORY_ALARM, n.category)
        assertNotEquals(0, n.flags and Notification.FLAG_INSISTENT)
        assertNotNull("Vollbild", n.fullScreenIntent)
        assertNotNull("Tippen öffnet die Alarmseite", n.contentIntent)
        assertEquals(Notification.VISIBILITY_PRIVATE, n.visibility)
        assertEquals(AlarmAnzeige.SPERRBILD_TITEL, n.publicVersion.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
    }

    @Test
    fun `eine Erinnerung setzt Erinnerung vor den Titel, stumm klingelt nicht`() {
        val n = Alarmmitteilungen.baue(context, alarm, stufe = 1)
        assertEquals(Alarme.meldungTitel(alarm, 1), n.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        val stumm = Alarmmitteilungen.baue(context, alarm, stufe = 0, klingeln = false)
        assertEquals(0, stumm.flags and Notification.FLAG_INSISTENT)
        assertNull(stumm.fullScreenIntent)
    }

    @Test
    fun `der Probealarm zeigt seinen festen Text`() {
        val n = Alarmmitteilungen.baueProbe(context)
        assertEquals(Alarmmitteilungen.KANAL, n.channelId)
        assertEquals(AlarmAnzeige.PROBEALARM_TITEL, n.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertEquals(AlarmAnzeige.PROBEALARM_TEXT, n.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
    }
}

package dev.rubeen.lifeline.helfer.dienste

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import dev.rubeen.lifeline.helfer.MainActivity
import dev.rubeen.lifeline.helfer.PagerActivity
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helferkern.AlarmAnzeige
import dev.rubeen.lifeline.helferkern.Alarme
import dev.rubeen.lifeline.helferkern.HelferAlarm

/**
 * Mitteilungen zu Alarmen (ADR-0176), wie der Pager der Aufträge ([Mitteilungen]): eigener Kanal
 * „Alarmierung“ mit Pagerton über die Weckerlautstärke (`USAGE_ALARM`), Vibration, Dauerton
 * (`FLAG_INSISTENT`) und Vollbild [PagerActivity] über dem Sperrbildschirm, das nur „Alarm“ zeigt.
 * Auf dem Sperrbildschirm nur „Alarm“ (`VISIBILITY_PRIVATE` mit öffentlicher Fassung); Tippen öffnet
 * die Alarmseite. Ob eine Mitteilung kommt, entscheidet `Alarme.sollMitteilen` im Kern, über
 * [Alarmstand]. Kein Alarmtext ins Log.
 */
object Alarmmitteilungen {
    /** Kanal mit Pagerton; unveränderlich nach dem Anlegen, ein neuer Ton braucht eine neue Kennung. */
    const val KANAL = "alarmierung"

    /** Intent-Extra mit der Kennung des Alarms, den die App auf der Alarmseite öffnet; 0 ist der Probealarm. */
    const val EXTRA_ALARM = "lifeline.helfer.alarm"

    private const val TAG = "alarm"

    fun legeKanalAn(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val kanal = NotificationChannel(KANAL, AlarmAnzeige.KARTE_TITEL, NotificationManager.IMPORTANCE_HIGH).apply {
            description = AlarmAnzeige.ERKLAERUNG
            enableVibration(true)
            vibrationPattern = Mitteilungen.VIBRATION
            setSound(
                Mitteilungen.pagerton(context),
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            setBypassDnd(true)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }
        manager.createNotificationChannel(kanal)
    }

    /**
     * Mitteilung zu [a], klingelnd; [stufe] > 0 ist eine Erinnerung. Ohne Recht nichts (die Karte
     * zeigt den Hinweis). `true`, wenn sie am Gerät gemeldet hat: nur dann ist der Alarm zugestellt.
     */
    fun zeige(context: Context, a: HelferAlarm, stufe: Int = 0): Boolean {
        if (!Mitteilungen.isErlaubt(context)) return false
        legeKanalAn(context)
        val manager = context.getSystemService(NotificationManager::class.java) ?: return false
        manager.notify(TAG, kennung(a.id), baue(context, a, stufe))
        return true
    }

    /** Der Probealarm: klingelt wie ein Alarm, mit festem Text, ohne Knöpfe und ohne Zustellung. */
    fun zeigeProbe(context: Context) {
        if (!Mitteilungen.isErlaubt(context)) return
        legeKanalAn(context)
        context.getSystemService(NotificationManager::class.java)?.notify(TAG, kennung(0), baueProbe(context))
    }

    /** Beendet den Dauerton zu [alarmId], ohne die Mitteilung zu entfernen (das Vollbild ist sichtbar). */
    fun stumm(context: Context, alarmId: Long) {
        if (!Mitteilungen.isErlaubt(context)) return
        val n = if (alarmId == 0L) {
            baueProbe(context, klingeln = false)
        } else {
            val a = Alarmstand.liste.value.firstOrNull { it.id == alarmId } ?: return
            baue(context, a, 0, klingeln = false)
        }
        context.getSystemService(NotificationManager::class.java)?.notify(TAG, kennung(alarmId), n)
    }

    fun entferne(context: Context, alarmId: Long) {
        context.getSystemService(NotificationManager::class.java)?.cancel(TAG, kennung(alarmId))
    }

    fun baue(context: Context, a: HelferAlarm, stufe: Int, klingeln: Boolean = true): Notification =
        baue(context, a.id, Alarme.meldungTitel(a, stufe), Alarme.meldungText(a), klingeln)

    fun baueProbe(context: Context, klingeln: Boolean = true): Notification =
        baue(context, 0, AlarmAnzeige.PROBEALARM_TITEL, AlarmAnzeige.PROBEALARM_TEXT, klingeln)

    private fun baue(context: Context, alarmId: Long, titel: String, text: String, klingeln: Boolean): Notification {
        val oeffnen = PendingIntent.getActivity(
            context,
            kennung(alarmId),
            Intent(context, MainActivity::class.java)
                .putExtra(EXTRA_ALARM, alarmId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val oeffentlich = Notification.Builder(context, KANAL)
            .setSmallIcon(R.drawable.symbol_auftrag)
            .setContentTitle(AlarmAnzeige.SPERRBILD_TITEL)
            .build()
        val builder = Notification.Builder(context, KANAL)
            .setSmallIcon(R.drawable.symbol_auftrag)
            .setContentTitle(titel)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(oeffentlich)
            .setContentIntent(oeffnen)
            .setAutoCancel(true)
            .setOnlyAlertOnce(!klingeln)
        if (klingeln) builder.setFullScreenIntent(vollbild(context, alarmId), true)
        val n = builder.build()
        if (klingeln) n.flags = n.flags or Notification.FLAG_INSISTENT
        return n
    }

    private fun vollbild(context: Context, alarmId: Long): PendingIntent =
        PendingIntent.getActivity(
            context,
            kennung(alarmId),
            Intent(context, PagerActivity::class.java)
                .putExtra(EXTRA_ALARM, alarmId)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )

    /** Kennung je Alarm (eigener Tag neben den Aufträgen und dem Dienst); Request-Code der PendingIntents gleich. */
    private fun kennung(alarmId: Long): Int = alarmId.hashCode() xor TAG.hashCode()
}

/**
 * Das System als [Alarmziel]: Mitteilungen und Stand des Gerätestroms für Modell und Dienst.
 * [OrtungsDienst] wertet das Ende des Stroms (401) selbst aus.
 */
class Systemalarmziel(context: Context) : Alarmziel {
    private val app = context.applicationContext

    override fun zeige(a: HelferAlarm, stufe: Int) = Alarmmitteilungen.zeige(app, a, stufe)

    override fun zeigeProbe() = Alarmmitteilungen.zeigeProbe(app)

    override fun entferne(alarmId: Long) = Alarmmitteilungen.entferne(app, alarmId)

    override fun verbunden(an: Boolean) {
        Alarmstand.verbunden.value = an
    }

    override fun entzogen() = Unit
}

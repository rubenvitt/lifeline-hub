package dev.rubeen.lifeline.helfer.dienste

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dev.rubeen.lifeline.aktualisierung.UpdaterTraeger
import dev.rubeen.lifeline.helfer.BuildConfig
import dev.rubeen.lifeline.helfer.MainActivity
import dev.rubeen.lifeline.helfer.R

/**
 * Meldung nach einem Update der App (`ACTION_MY_PACKAGE_REPLACED`, LLH-2373), wie in der
 * Lifeline-App: Android beendet die App beim Update und lässt sie sich nicht selbst öffnen. Mit
 * Kopplung waren damit Ortung und Empfang beendet; „Lifeline Helfer aktualisiert – zum Öffnen
 * tippen“ führt zurück. Ohne Mitteilungsrecht keine Meldung. Der Updater räumt beim Bau das
 * installierte Update weg. Die Alarmierung startet von selbst wieder ([SelbststartEmpfaenger],
 * ADR-0176).
 */
class PaketErsetzt : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        (context.applicationContext as? UpdaterTraeger)?.updater
        SelbststartEmpfaenger.starteAlarm(context)
        if (!Mitteilungen.isErlaubt(context)) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(NotificationChannel(KANAL, KANALNAME, NotificationManager.IMPORTANCE_LOW))
        val oeffnen = PendingIntent.getActivity(
            context,
            0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val meldung = Notification.Builder(context, KANAL)
            .setSmallIcon(R.drawable.symbol_ortung)
            .setContentTitle(TITEL)
            .setContentText("Version ${BuildConfig.VERSION_NAME} · Build ${BuildConfig.VERSION_CODE}")
            .setContentIntent(oeffnen)
            .setAutoCancel(true)
            .build()
        try {
            manager.notify(MELDUNG_ID, meldung)
        } catch (_: SecurityException) {
            // Zwischen Prüfung und Meldung entzogen: dann eben ohne Meldung.
        }
    }

    companion object {
        const val TITEL = "Lifeline Helfer aktualisiert – zum Öffnen tippen"
        const val KANAL = "aktualisierung"
        const val KANALNAME = "App-Updates"

        /** Eigene Kennung neben den Mitteilungen der Aufträge (Hash der Auftrags-ID). */
        const val MELDUNG_ID = Int.MAX_VALUE
    }
}

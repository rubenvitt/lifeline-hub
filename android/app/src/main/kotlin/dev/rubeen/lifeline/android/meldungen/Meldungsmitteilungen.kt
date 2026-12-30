package dev.rubeen.lifeline.android.meldungen

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import dev.rubeen.lifeline.android.MainActivity
import dev.rubeen.lifeline.android.R
import dev.rubeen.lifeline.kern.Meldungsanzeige
import dev.rubeen.lifeline.kern.Meldungsereignis

/**
 * Systemmeldungen des Dauerdiensts (LLH-2633): Kanal „Meldungen“ für Hinweise, „Alarme“ für
 * Alarme, beide mit Ton. Ein Tipp öffnet die App auf dem Server und der Seite der Benachrichtigung
 * ([MainActivity.AKTION_MELDUNG]); eine Quittung am Server räumt sie.
 */
object Meldungsmitteilungen {
    const val KANAL_MELDUNGEN = "lifeline-meldungen"
    const val KANAL_ALARME = "lifeline-alarme"

    fun kanaeleAnlegen(context: Context) {
        val verwaltung = NotificationManagerCompat.from(context)
        Meldungsdienst.dienstkanal(context)
        verwaltung.createNotificationChannel(
            NotificationChannelCompat.Builder(KANAL_MELDUNGEN, NotificationManagerCompat.IMPORTANCE_HIGH)
                .setName("Meldungen")
                .setDescription("Hinweise der Server, auch bei geschlossener App.")
                .build(),
        )
        verwaltung.createNotificationChannel(
            NotificationChannelCompat.Builder(KANAL_ALARME, NotificationManagerCompat.IMPORTANCE_HIGH)
                .setName("Alarme")
                .setDescription("Alarme der Server, auch bei geschlossener App.")
                .setVibrationEnabled(true)
                .build(),
        )
    }

    fun zeigen(context: Context, serverId: String, n: Meldungsereignis.Neu) {
        kanaeleAnlegen(context)
        val tag = Meldungsanzeige.tag(serverId, n.einsatz, n.id)
        val oeffnen = PendingIntent.getActivity(
            context,
            tag.hashCode(),
            Intent(context, MainActivity::class.java)
                .setAction(MainActivity.AKTION_MELDUNG)
                .putExtra(MainActivity.EXTRA_SERVER, serverId)
                .putExtra(MainActivity.EXTRA_PFAD, n.pfad)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val text = Meldungsanzeige.text(n)
        val meldung = NotificationCompat.Builder(context, if (n.alarm) KANAL_ALARME else KANAL_MELDUNGEN)
            .setSmallIcon(R.drawable.symbol_meldung)
            .setContentTitle(n.titel)
            .setContentText(text)
            .setSubText(n.server.takeIf { it.isNotBlank() })
            .setStyle(text?.let { NotificationCompat.BigTextStyle().bigText(it) })
            .setCategory(if (n.alarm) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(if (n.alarm) NotificationCompat.PRIORITY_MAX else NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(oeffnen)
            .setAutoCancel(true)
            .build()
        try {
            NotificationManagerCompat.from(context).notify(tag, ID, meldung)
        } catch (_: SecurityException) {
            // Meldungen entzogen: der Dienst läuft weiter, die Oberfläche zeigt „blockiert“.
        }
    }

    /** Räumt die Meldungen, die die Quittung erledigt. */
    fun raeumen(context: Context, serverId: String, q: Meldungsereignis.Quittiert) {
        val verwaltung = context.getSystemService(NotificationManager::class.java) ?: return
        val offen = try {
            verwaltung.activeNotifications
        } catch (_: RuntimeException) {
            return
        }
        for (meldung in offen) {
            val tag = Meldungsanzeige.lesen(meldung.tag) ?: continue
            if (Meldungsanzeige.raeumt(q, serverId, tag)) verwaltung.cancel(meldung.tag, meldung.id)
        }
    }

    /** Räumt alle Meldungen eines Servers (Schalter aus, Server entfernt). */
    fun alleRaeumen(context: Context, serverId: String) {
        val verwaltung = context.getSystemService(NotificationManager::class.java) ?: return
        val offen = try {
            verwaltung.activeNotifications
        } catch (_: RuntimeException) {
            return
        }
        for (meldung in offen) {
            if (Meldungsanzeige.lesen(meldung.tag)?.serverId == serverId) verwaltung.cancel(meldung.tag, meldung.id)
        }
    }

    /** Alle Meldungen tragen dieselbe Nummer; das Kennwort unterscheidet sie. */
    private const val ID = 1
}

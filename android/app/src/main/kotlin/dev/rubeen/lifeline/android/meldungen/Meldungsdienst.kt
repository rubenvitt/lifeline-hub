package dev.rubeen.lifeline.android.meldungen

import android.annotation.SuppressLint
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import dev.rubeen.lifeline.android.LifelineApp
import dev.rubeen.lifeline.android.MainActivity
import dev.rubeen.lifeline.android.R
import dev.rubeen.lifeline.kern.Hintergrundeintrag
import dev.rubeen.lifeline.kern.Meldungsanzeige
import dev.rubeen.lifeline.kern.Meldungsereignis
import dev.rubeen.lifeline.kern.Meldungsleser
import dev.rubeen.lifeline.kern.Serverablage
import dev.rubeen.lifeline.kern.Wiederverbindung
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Dauerdienst der Meldungen bei geschlossener App (LLH-2633, ADR-0197; Vorbild ist der Empfang der
 * Helfer-App, ADR-0176): ein Vordergrund-Dienst `remoteMessaging` mit der ständigen Meldung
 * „Lifeline empfängt Meldungen“ und einer Verbindung zu `GET /api/android-push/live` je Server mit
 * Schalter an ([Hintergrundablage]). Neue Benachrichtigungen erscheinen als Systemmeldung, eine
 * Quittung räumt sie. Steht die App mit genau diesem Server vorn, meldet die Oberfläche selbst.
 *
 * - Neu verbinden nach [Wiederverbindung], sofort, sobald wieder Netz da ist.
 * - 401/403/404: der Server kennt die Anmeldung nicht mehr (abgemeldet, Logout, Konto aus); der
 *   Schalter geht für ihn aus, die Oberfläche meldet beim nächsten Öffnen neu an.
 * - Ohne Server mit Schalter an endet der Dienst. `START_STICKY`, solange einer an ist.
 */
class Meldungsdienst : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val verbindungen = mutableMapOf<String, Job>()
    private val netzDa = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    private lateinit var ablage: Hintergrundablage
    private var netzRueckruf: ConnectivityManager.NetworkCallback? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ablage = Hintergrundablage(this)
        laeuft = true
        val rueckruf = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                netzDa.tryEmit(Unit)
            }
        }
        try {
            getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(rueckruf)
            netzRueckruf = rueckruf
        } catch (e: RuntimeException) {
            Log.w(TAG, "Netzwechsel nicht abonniert", e)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Erst in den Vordergrund: das System verlangt es nach `startForegroundService`.
        val aktive = ablage.liste().aktive
        if (!inDenVordergrund(aktive) || aktive.isEmpty()) {
            beenden()
            return START_NOT_STICKY
        }
        abgleichen(aktive)
        return START_STICKY
    }

    override fun onDestroy() {
        laeuft = false
        netzRueckruf?.let { r ->
            try {
                getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(r)
            } catch (_: RuntimeException) {
                // Schon abgemeldet.
            }
        }
        scope.cancel()
        super.onDestroy()
    }

    /** Hält je aktivem Server genau eine Verbindung. */
    private fun abgleichen(aktive: List<Hintergrundeintrag>) {
        val ids = aktive.map { it.serverId }.toSet()
        verbindungen.keys.filterNot { it in ids }.forEach { verbindungen.remove(it)?.cancel() }
        for (e in aktive) {
            if (verbindungen[e.serverId]?.isActive == true) continue
            verbindungen[e.serverId] = scope.launch { verbinden(e.serverId) }
        }
    }

    private fun beenden() {
        verbindungen.values.forEach { it.cancel() }
        verbindungen.clear()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    private suspend fun verbinden(serverId: String) {
        val takt = Wiederverbindung()
        while (currentCoroutineContext().isActive) {
            val e = ablage.liste().fuer(serverId)?.takeIf { it.aktiv } ?: return
            val geheimnis = ablage.geheimnis(e)
            if (geheimnis == null) {
                abschalten(serverId)
                return
            }
            val beginn = System.currentTimeMillis()
            when (lauschen(e, geheimnis, takt)) {
                Ende.ABGEWIESEN -> {
                    abschalten(serverId)
                    return
                }
                Ende.ABBRUCH -> Unit
            }
            if (System.currentTimeMillis() - beginn >= Wiederverbindung.STABIL_MS) takt.stabil()
            withTimeoutOrNull(takt.naechsteWarteZeit()) { netzDa.first() }
        }
    }

    private enum class Ende { ABGEWIESEN, ABBRUCH }

    private suspend fun lauschen(e: Hintergrundeintrag, geheimnis: String, takt: Wiederverbindung): Ende {
        val adresse = buildString {
            append(e.adresse.trimEnd('/'))
            append("/api/android-push/live?kennung=")
            append(URLEncoder.encode(e.kennung, "UTF-8"))
            e.seit?.let { append("&seit=").append(it) }
        }
        val verbindung = try {
            URL(adresse).openConnection() as HttpURLConnection
        } catch (_: IOException) {
            return Ende.ABBRUCH
        }
        // Ein abgebrochener Empfang (Schalter aus, Dienst endet) trennt sofort, statt bis zur
        // Lesefrist im `readLine` zu hängen.
        val job = currentCoroutineContext()[Job]
        val trennen = job?.invokeOnCompletion { verbindung.disconnect() }
        return try {
            verbindung.connectTimeout = VERBINDEN_MS
            verbindung.readTimeout = Wiederverbindung.LESEFRIST_MS.toInt()
            verbindung.setRequestProperty("Authorization", "Bearer $geheimnis")
            verbindung.setRequestProperty("Accept", "text/event-stream")
            verbindung.useCaches = false
            when (verbindung.responseCode) {
                HttpURLConnection.HTTP_OK -> Unit
                HttpURLConnection.HTTP_UNAUTHORIZED, HttpURLConnection.HTTP_FORBIDDEN, HttpURLConnection.HTTP_NOT_FOUND ->
                    return Ende.ABGEWIESEN
                else -> return Ende.ABBRUCH
            }
            val leser = Meldungsleser()
            verbindung.inputStream.bufferedReader(Charsets.UTF_8).use { zeilen ->
                while (job?.isActive != false) {
                    val zeile = zeilen.readLine() ?: break
                    val ereignis = leser.zeile(zeile) ?: continue
                    behandeln(e.serverId, ereignis, takt)
                }
            }
            Ende.ABBRUCH
        } catch (_: IOException) {
            Ende.ABBRUCH
        } finally {
            trennen?.dispose()
            verbindung.disconnect()
        }
    }

    private fun behandeln(serverId: String, ereignis: Meldungsereignis, takt: Wiederverbindung) {
        when (ereignis) {
            is Meldungsereignis.Stand -> {
                takt.stabil()
                ablage.aendern { it.seit(serverId, ereignis.bis) }
            }
            is Meldungsereignis.Neu -> {
                val seit = ablage.liste().fuer(serverId)?.seit
                if (Meldungsanzeige.zeigen(ereignis, seit, vorn = istVorn(serverId))) {
                    Meldungsmitteilungen.zeigen(this, serverId, ereignis)
                }
                ablage.aendern { it.seit(serverId, ereignis.id) }
            }
            is Meldungsereignis.Quittiert -> Meldungsmitteilungen.raeumen(this, serverId, ereignis)
            Meldungsereignis.Lebenszeichen, Meldungsereignis.Unbekannt -> Unit
        }
    }

    /** Steht die App vorn und zeigt diesen Server? Dann meldet die Oberfläche selbst. */
    private fun istVorn(serverId: String): Boolean {
        val app = application as? LifelineApp ?: return false
        if (!app.imVordergrund) return false
        val aktiv = try {
            Serverablage(File(filesDir, "lifeline")).load().aktivId
        } catch (_: Exception) {
            null
        }
        return aktiv == serverId
    }

    private suspend fun abschalten(serverId: String) {
        ablage.aendern { it.aktiv(serverId, false) }
        withContext(Dispatchers.Main) {
            val aktive = ablage.liste().aktive
            verbindungen.remove(serverId)
            if (aktive.isEmpty()) beenden() else aktualisiereMeldung(aktive)
        }
    }

    @SuppressLint("InlinedApi") // `REMOTE_MESSAGING` ist eine Konstante; ältere Systeme kennen den Typ aus dem Manifest.
    private fun inDenVordergrund(aktive: List<Hintergrundeintrag>): Boolean {
        Meldungsmitteilungen.kanaeleAnlegen(this)
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(DAUERMELDUNG, dauermeldung(aktive), ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING)
            } else {
                startForeground(DAUERMELDUNG, dauermeldung(aktive))
            }
            true
        } catch (e: RuntimeException) {
            // Auch `SecurityException` und `ForegroundServiceStartNotAllowedException`.
            Log.w(TAG, "Dauerdienst für Meldungen abgelehnt", e)
            false
        }
    }

    private fun aktualisiereMeldung(aktive: List<Hintergrundeintrag>) {
        try {
            NotificationManagerCompat.from(this).notify(DAUERMELDUNG, dauermeldung(aktive))
        } catch (_: SecurityException) {
            // Ohne Freigabe bleibt die alte stehen.
        }
    }

    private fun dauermeldung(aktive: List<Hintergrundeintrag>): Notification {
        val oeffnen = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val text = if (aktive.size == 1) null else "${aktive.size} Server"
        return NotificationCompat.Builder(this, KANAL_DIENST)
            .setSmallIcon(R.drawable.symbol_meldung)
            .setContentTitle("Lifeline empfängt Meldungen")
            .setContentText(text)
            .setContentIntent(oeffnen)
            .setOngoing(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    companion object {
        private const val TAG = "Lifeline"
        private const val VERBINDEN_MS = 15_000
        private const val DAUERMELDUNG = 2633

        /** Kanal der ständigen Meldung; leise, ohne Abzeichen. */
        const val KANAL_DIENST = "lifeline-dienst"

        /** Läuft der Dienst in diesem Prozess? */
        @Volatile
        var laeuft: Boolean = false
            private set

        /**
         * Stößt den Dienst an, nachdem sich die Ablage geändert hat: startet ihn, wenn ein Server
         * an ist, und lässt einen laufenden neu abgleichen (er endet ohne Server). `false`, wenn
         * das System den Start ablehnt.
         */
        fun anstossen(context: Context, ablage: Hintergrundablage = Hintergrundablage(context)): Boolean {
            if (ablage.liste().aktive.isEmpty() && !laeuft) return true
            val intent = Intent(context, Meldungsdienst::class.java)
            return try {
                context.startForegroundService(intent)
                true
            } catch (e: RuntimeException) {
                Log.w(TAG, "Dauerdienst für Meldungen nicht gestartet", e)
                false
            }
        }

        /** Kanal der ständigen Meldung anlegen; mehrfach unschädlich. */
        internal fun dienstkanal(context: Context) {
            NotificationManagerCompat.from(context).createNotificationChannel(
                NotificationChannelCompat.Builder(KANAL_DIENST, NotificationManagerCompat.IMPORTANCE_MIN)
                    .setName("Empfang im Hintergrund")
                    .setDescription("Zeigt, solange Lifeline Meldungen bei geschlossener App empfängt.")
                    .setShowBadge(false)
                    .build(),
            )
        }
    }
}

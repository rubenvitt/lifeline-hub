package dev.rubeen.lifeline.android.meldungen

import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import dev.rubeen.lifeline.kern.HINTERGRUND_FEHLT
import dev.rubeen.lifeline.kern.Hintergrundzugang
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * Was Brücke und Serverliste mit den Meldungen bei geschlossener App tun (LLH-2633): Kennung und
 * Geheimnis je Server, Schalter an und aus, Abmelden beim Entfernen eines Servers. Den Empfang
 * selbst hält der [Meldungsdienst].
 *
 * @param abmeldenBeimServer `POST /api/android-push/unregister`; Tests setzen ein Doppel ein
 */
class Hintergrundempfang(
    context: Context,
    private val ablage: Hintergrundablage = Hintergrundablage(context),
    private val abmeldenBeimServer: suspend (adresse: String, kennung: String, geheimnis: String) -> Unit = ::abmelden,
    private val anstossen: (Context) -> Unit = { Meldungsdienst.anstossen(it) },
) {
    private val app = context.applicationContext

    fun zugang(serverId: String, adresse: String): Hintergrundzugang {
        val (kennung, geheimnis) = ablage.zugang(serverId, adresse) ?: throw IllegalStateException(HINTERGRUND_FEHLT)
        return Hintergrundzugang(kennung, geheimnis)
    }

    /** Schalter an: der Dienst verbindet. Ohne Zugang (nie `zugang`) lehnt es ab. */
    fun starten(serverId: String) {
        if (ablage.liste().fuer(serverId) == null) throw IllegalStateException(HINTERGRUND_FEHLT)
        ablage.aendern { it.aktiv(serverId, true) }
        anstossen(app)
    }

    /** Schalter aus: Kennung und Geheimnis gehen, die Meldungen dieses Servers auch. */
    fun abmelden(serverId: String) {
        ablage.aendern { it.ohne(serverId) }
        Meldungsmitteilungen.alleRaeumen(app, serverId)
        anstossen(app)
    }

    /** Kennung und Schalter des Servers. */
    fun stand(serverId: String): Pair<String?, Boolean> {
        val e = ablage.liste().fuer(serverId)
        return e?.kennung to (e?.aktiv == true)
    }

    /**
     * Der Server wird entfernt: erst beim Server abmelden (ohne Sitzung, mit dem Geheimnis), dann
     * vergessen. Ohne Netz bleibt die Anmeldung am Server, bis ein Logout oder „Sitzungen
     * beenden“ sie mitnimmt; der Dienst verbindet ohne Eintrag nicht mehr.
     */
    suspend fun entfernen(serverId: String) {
        val e = ablage.liste().fuer(serverId) ?: return
        val geheimnis = ablage.geheimnis(e)
        if (geheimnis != null) {
            try {
                abmeldenBeimServer(e.adresse, e.kennung, geheimnis)
            } catch (fehler: IOException) {
                Log.w(TAG, "Abmelden der Meldungen beim Server nicht möglich", fehler)
            }
        }
        abmelden(serverId)
    }

    /** Darf die Akku-Optimierung die App beenden? Dann kommen Meldungen verspätet oder nicht. */
    val akkuOptimiert: Boolean
        get() = app.getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(app.packageName) == false

    /** Systemliste der Akku-Optimierung (kein eigenes Recht nötig). */
    fun oeffneAkkuEinstellungen() {
        try {
            app.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (_: ActivityNotFoundException) {
            // Ohne diese Systemeinstellung bleibt der Hinweis stehen.
        }
    }

    private companion object {
        const val TAG = "Lifeline"

        suspend fun abmelden(adresse: String, kennung: String, geheimnis: String) = withContext(Dispatchers.IO) {
            val verbindung = URL(adresse.trimEnd('/') + "/api/android-push/unregister").openConnection() as HttpURLConnection
            try {
                verbindung.requestMethod = "POST"
                verbindung.connectTimeout = 10_000
                verbindung.readTimeout = 10_000
                verbindung.doOutput = true
                verbindung.setRequestProperty("Content-Type", "application/json")
                val body = JSONObject().put("kennung", kennung).put("geheimnis", geheimnis).toString()
                verbindung.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                verbindung.responseCode
            } finally {
                verbindung.disconnect()
            }
            Unit
        }
    }
}

/**
 * Selbststart des Dauerdiensts nach einem Neustart des Geräts und nach einem Update der App
 * (`BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`): nur, wenn ein Server den Schalter an hat. Beide
 * Anlässe dürfen einen Vordergrund-Dienst `remoteMessaging` starten.
 */
class Selbststart : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val ablage = Hintergrundablage(context)
        if (ablage.liste().aktive.isEmpty()) return
        Meldungsdienst.anstossen(context, ablage)
    }
}

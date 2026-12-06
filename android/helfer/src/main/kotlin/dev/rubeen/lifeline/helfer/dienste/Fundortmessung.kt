package dev.rubeen.lifeline.helfer.dienste

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Looper
import android.os.SystemClock
import dev.rubeen.lifeline.helferkern.Fundort
import kotlin.coroutines.resume
import kotlin.math.roundToLong
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Einmalige Ortung für den Fundort eines Patienten (LLH-2446, `android/helfer/AGENTS.md`, „Sichtung
 * am Handy“): die einzige Ortung ohne Kopplung und ohne Dienst. Nur aus der geöffneten App beim
 * Erfassen, eine Messung, höchstens [FRIST_MS], gespeichert nur am Patienten. Ohne Recht (fein oder
 * grob, nur Vordergrund) kein Fundort. Kein Verlauf, keine Hintergrundortung.
 */
class Fundortmessung(context: Context) {
    private val app = context.applicationContext

    @SuppressLint("MissingPermission")
    suspend fun messen(): Fundort? {
        val manager = app.getSystemService(LocationManager::class.java) ?: return null
        val namen = anbieter(manager)
        if (namen.isEmpty()) return null
        // Eine Messung der letzten Minute reicht als Fundort.
        namen.firstNotNullOfOrNull { name ->
            try {
                manager.getLastKnownLocation(name)?.takeIf { isFrisch(it) }
            } catch (_: SecurityException) {
                null
            }
        }?.let { return fundort(it) }
        return withTimeoutOrNull(FRIST_MS) { einmal(manager, namen) }?.let(::fundort)
    }

    @SuppressLint("MissingPermission")
    @Suppress("DEPRECATION") // `requestSingleUpdate` vor Android 11, dort ohne Nachfolger.
    private suspend fun einmal(manager: LocationManager, namen: List<String>): Location? =
        suspendCancellableCoroutine { fortsetzung ->
            val abbrueche = mutableListOf<CancellationSignal>()
            val zuhoerer = mutableListOf<LocationListener>()
            fun fertig(ort: Location?) {
                if (!fortsetzung.isActive) return
                abbrueche.forEach { it.cancel() }
                zuhoerer.forEach { manager.removeUpdates(it) }
                fortsetzung.resume(ort)
            }
            var offen = 0
            for (name in namen) {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        val abbruch = CancellationSignal()
                        abbrueche += abbruch
                        offen += 1
                        manager.getCurrentLocation(name, abbruch, app.mainExecutor) { ort ->
                            offen -= 1
                            if (ort != null || offen == 0) fertig(ort)
                        }
                    } else {
                        // Alle Methoden: vor API 30 sind onProviderEnabled/-Disabled abstrakt (wie
                        // im OrtungsDienst), eine SAM-Lambda stürzte beim Umschalten ab.
                        val z = object : LocationListener {
                            override fun onLocationChanged(ort: Location) = fertig(ort)

                            override fun onProviderEnabled(provider: String) = Unit

                            override fun onProviderDisabled(provider: String) = Unit

                            @Deprecated("Vor API 29 abstrakt, danach ohne Aufruf.")
                            override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) = Unit
                        }
                        zuhoerer += z
                        offen += 1
                        manager.requestSingleUpdate(name, z, Looper.getMainLooper())
                    }
                } catch (_: SecurityException) {
                    // Recht inzwischen entzogen: ohne diesen Anbieter.
                } catch (_: IllegalArgumentException) {
                    // Anbieter fehlt.
                }
            }
            if (offen == 0) fertig(null)
            fortsetzung.invokeOnCancellation {
                abbrueche.forEach { it.cancel() }
                zuhoerer.forEach { manager.removeUpdates(it) }
            }
        }

    /** Anbieter wie im Helfer-Dienst: Fused ab Android 12, sonst GPS und Netz bzw. nur Netz bei „ungefähr“. */
    private fun anbieter(manager: LocationManager): List<String> {
        val fein = app.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val grob = app.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!fein && !grob) return emptyList()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && manager.hasProvider(LocationManager.FUSED_PROVIDER)) {
            return listOf(LocationManager.FUSED_PROVIDER)
        }
        val moeglich = if (fein) listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER) else listOf(LocationManager.NETWORK_PROVIDER)
        return moeglich.filter { it in manager.allProviders && manager.isProviderEnabled(it) }
    }

    private fun isFrisch(ort: Location): Boolean =
        (SystemClock.elapsedRealtimeNanos() - ort.elapsedRealtimeNanos) / 1_000_000 < HOECHSTALTER_MS

    private fun fundort(ort: Location): Fundort =
        Fundort(ort.latitude, ort.longitude, if (ort.hasAccuracy()) ort.accuracy.toDouble().roundToLong().toDouble() else null)

    companion object {
        /** Längste Wartezeit auf eine Messung, wie iOS (6 s). */
        const val FRIST_MS = 6_000L

        /** Ältere Messungen gelten nicht als Fundort. */
        const val HOECHSTALTER_MS = 60_000L
    }
}

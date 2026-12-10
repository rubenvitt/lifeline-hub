package dev.rubeen.lifeline.helfer.dienste

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import dev.rubeen.lifeline.helferkern.Freischaltung
import dev.rubeen.lifeline.helferkern.Selbststart

/**
 * Selbststart der Alarmierung nach einem Neustart des Geräts (`BOOT_COMPLETED`, ADR-0176); nach
 * einem Update startet [PaketErsetzt] sie ebenso. Nur mit Schalter an und freigeschaltetem Gerät
 * ([Selbststart.soll]), und nur als Empfang (`remoteMessaging`): `location` darf Android aus einem
 * solchen Empfänger nicht starten. Eine Kopplung startet nie von selbst.
 */
class SelbststartEmpfaenger : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        starteAlarm(context)
    }

    companion object {
        /** Startet die Alarmierung, wenn [Selbststart.soll]; `true`, wenn der Dienst gestartet wurde. */
        fun starteAlarm(
            context: Context,
            heimat: Heimat? = Heimatablage(context).lesen(),
            schalter: Boolean = Heimatablage(context).alarmierung,
        ): Boolean {
            val freigeschaltet = heimat?.schluessel != null && heimat.freischaltung == Freischaltung.FREIGESCHALTET
            if (!Selbststart.soll(schalter, freigeschaltet)) return false
            return OrtungsDienst.starteAlarm(context)
        }
    }
}

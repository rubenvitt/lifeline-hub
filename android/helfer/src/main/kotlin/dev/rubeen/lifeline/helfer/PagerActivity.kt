package dev.rubeen.lifeline.helfer

import android.app.KeyguardManager
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import dev.rubeen.lifeline.helfer.dienste.Alarmmitteilungen
import dev.rubeen.lifeline.helfer.dienste.Mitteilungen
import dev.rubeen.lifeline.helfer.seiten.PagerSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.AlarmAnzeige
import dev.rubeen.lifeline.helferkern.Auftraege

/**
 * Vollbild des Pagers (LLH-2157): startet über den Full-Screen-Intent der Auftragsmitteilung, auch
 * über dem Sperrbildschirm und mit eingeschaltetem Bildschirm (Manifest: `showWhenLocked`,
 * `turnScreenOn`). Zeigt keinen Inhalt; sichtbar beendet es den Dauerton
 * ([Mitteilungen.stumm]), „Ansehen“ entsperrt und öffnet das Detail in [MainActivity]. Ebenso für
 * einen Alarm (ADR-0176, [Alarmmitteilungen.EXTRA_ALARM]): nur „Alarm“ und „Ansehen“, das die
 * Alarmseite öffnet.
 */
class PagerActivity : ComponentActivity() {
    private var auftrag = -1L
    private val alarm = mutableLongStateOf(-1L)
    private val erinnerung = mutableIntStateOf(0)

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        // Wie jede Activity (LLH-2208), auch wenn das Vollbild keinen Inhalt zeigt.
        schuetzeUmschalter()
        uebernimm(intent)
        setContent {
            HelferThema {
                if (alarm.longValue >= 0) {
                    PagerSeite(AlarmAnzeige.KARTE_TITEL, AlarmAnzeige.SPERRBILD_TITEL, AlarmAnzeige.SPERRBILD_ANSEHEN, ::ansehen)
                } else {
                    val titel = if (erinnerung.intValue > 0) Auftraege.ERINNERUNG_OEFFENTLICH else Auftraege.MITTEILUNG_OEFFENTLICH
                    PagerSeite(Auftraege.KANAL, titel, Auftraege.ANSEHEN, ::ansehen)
                }
            }
        }
    }

    /** Eine Erinnerung, während das Vollbild noch steht (`singleTop`). */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        uebernimm(intent)
    }

    private fun uebernimm(intent: Intent?) {
        auftrag = intent?.getLongExtra(Mitteilungen.EXTRA_AUFTRAG, -1L) ?: -1L
        alarm.longValue = intent?.getLongExtra(Alarmmitteilungen.EXTRA_ALARM, -1L) ?: -1L
        erinnerung.intValue = intent?.getIntExtra(EXTRA_ERINNERUNG, 0) ?: 0
        if (alarm.longValue >= 0) {
            Alarmmitteilungen.stumm(this, alarm.longValue)
        } else if (auftrag >= 0) {
            Mitteilungen.stumm(this, auftrag)
        }
    }

    private fun ansehen() {
        val keyguard = getSystemService(KeyguardManager::class.java)
        if (keyguard?.isKeyguardLocked == true) {
            keyguard.requestDismissKeyguard(
                this,
                object : KeyguardManager.KeyguardDismissCallback() {
                    override fun onDismissSucceeded() = oeffneDetail()
                },
            )
        } else {
            oeffneDetail()
        }
    }

    private fun oeffneDetail() {
        val ziel = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (alarm.longValue >= 0) ziel.putExtra(Alarmmitteilungen.EXTRA_ALARM, alarm.longValue) else ziel.putExtra(Mitteilungen.EXTRA_AUFTRAG, auftrag)
        startActivity(ziel)
        finish()
    }

    companion object {
        /** Stufe der Erinnerung (0 beim ersten Mal). */
        const val EXTRA_ERINNERUNG = "lifeline.helfer.erinnerung"
    }
}

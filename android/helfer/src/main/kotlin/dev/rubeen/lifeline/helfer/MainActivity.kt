package dev.rubeen.lifeline.helfer

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.core.content.IntentCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.lifecycleScope
import dev.rubeen.lifeline.aktualisierung.UpdatePruefung
import dev.rubeen.lifeline.helfer.dienste.Alarmmitteilungen
import dev.rubeen.lifeline.helfer.dienste.Mitteilungen
import dev.rubeen.lifeline.helfer.dienste.Systemdienste
import dev.rubeen.lifeline.helfer.seiten.liesQr
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Testzustand
import kotlinx.coroutines.launch

/**
 * Einzige Activity von Lifeline Helfer (ADR-0101): von Rand zu Rand, die Systemleisten folgen dem
 * Systemmodus, Zurück mit vorausschauender Geste (`enableOnBackInvokedCallback` im Manifest,
 * `BackHandler` in den Seiten). `singleTask`: ein Deeplink `lifeline-helfer://anmelden` oder ein
 * geteiltes Bild („Teilen → Lifeline Helfer“, LLH-2531) kommt als neues Intent in dieselbe Activity. Ein Testzustand im Intent ([Testzustand.EXTRA]) zeigt nur in
 * einem Debug-Bau seine Seite mit Beispieldaten, ohne Netz, Ablage und Ortung.
 */
class MainActivity : ComponentActivity() {
    internal lateinit var modell: HelferModell
        private set

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        // Aufträge, Ort und Personen nicht als Bild in „Letzte Apps“ (LLH-2208).
        schuetzeUmschalter()
        val testzustand = testzustand(intent)
        val fabrik = HelferModell.Fabrik(testzustand) { Systemdienste(applicationContext) }
        modell = ViewModelProvider(this, fabrik).get(HelferModell::class.java)
        // Updater (LLH-2373): nur mit Kanal (Release-Bau) und nie im Testzustand.
        val app = application as? HelferApp
        val updater = if (testzustand == null) app?.updater?.takeIf { it.kanal != null } else null
        if (updater != null) UpdatePruefung.planen(this)
        lifecycle.addObserver(
            LifecycleEventObserver { _, ereignis ->
                when (ereignis) {
                    Lifecycle.Event.ON_START -> {
                        app?.imVordergrund = true
                        modell.szene(aktiv = true)
                        if (updater != null) {
                            // Zurück im Vordergrund: keine Installation unter der Hand; vielleicht
                            // kommt die Person aus „Unbekannte Apps installieren“ zurück.
                            UpdatePruefung.rueckkehr(this)
                            updater.aktualisiereStand()
                            lifecycleScope.launch { updater.pruefen() }
                        }
                    }
                    Lifecycle.Event.ON_STOP -> {
                        app?.imVordergrund = false
                        modell.szene(aktiv = false)
                        // Nach 15 Minuten im Hintergrund darf der Updater installieren, aber nur
                        // ohne Kopplung (`HelferApp`).
                        if (updater != null) UpdatePruefung.verlassen(this, System.currentTimeMillis())
                    }
                    else -> Unit
                }
            },
        )
        setContent {
            HelferThema {
                Wurzel(modell, onEinstellungen = ::oeffneEinstellungen)
            }
        }
        // Nach einem Neubau der Activity ist das Intent schon ausgewertet.
        if (savedInstanceState == null) oeffne(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        oeffne(intent)
    }

    /**
     * Ein Deeplink von außen (`lifeline-helfer://anmelden?server=…#CODE`) oder das Tippen auf die
     * Mitteilung eines Auftrags (öffnet sein Detail) oder eines Alarms (Alarmseite). Der Auftrag gilt einmal: das Extra fällt
     * sofort weg, damit ein späterer Neubau mit demselben Intent (Start aus „Zuletzt verwendet“)
     * das Detail nicht wieder öffnet.
     */
    private fun oeffne(intent: Intent?) {
        val auftrag = intent?.getLongExtra(Mitteilungen.EXTRA_AUFTRAG, -1L) ?: -1L
        intent?.removeExtra(Mitteilungen.EXTRA_AUFTRAG)
        if (auftrag >= 0) modell.zeigeAuftrag(auftrag)
        // Alarm (ADR-0176) aus Mitteilung oder Vollbild: die Alarmseite; 0 ist der Probealarm.
        val alarm = intent?.getLongExtra(Alarmmitteilungen.EXTRA_ALARM, -1L) ?: -1L
        intent?.removeExtra(Alarmmitteilungen.EXTRA_ALARM)
        if (alarm >= 0) modell.oeffneAlarm(alarm)
        if (intent?.action == Intent.ACTION_SEND) {
            teile(intent)
            return
        }
        val link = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.dataString ?: return
        modell.oeffne(link)
    }

    /**
     * „Teilen → Lifeline Helfer“ (LLH-2531, ADR-0187): liest die QR-Codes des einen geteilten Bilds
     * wie „Bild wählen“ (auf dem Handy, nichts gespeichert) und gibt sie dem Modell. Das Leserecht
     * gibt das teilende Programm für genau dieses Bild mit. Ein Neubau der Activity liest nicht noch
     * einmal (`savedInstanceState` in [onCreate]).
     */
    private fun teile(intent: Intent) {
        val bild = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java) ?: return
        val leser = qrLeser
        lifecycleScope.launch { modell.geteilt(leser(applicationContext, bild)) }
    }

    /** Die Seite der App in den Einstellungen des Systems (Standort, Kamera, Benachrichtigungen). */
    private fun oeffneEinstellungen() {
        try {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        } catch (_: ActivityNotFoundException) {
            // Ohne Einstellungen bleibt der Hinweis stehen.
        }
    }

    companion object {
        /** Liest die QR-Texte eines Bilds; Naht für Tests, in denen ML Kit nicht läuft. */
        internal var qrLeser: suspend (Context, Uri) -> List<String> = ::liesQr

        /** Testzustand des Starts; die Release-App übergeht das Extra (`Testzustand.fromStart`). */
        internal fun testzustand(intent: Intent?, isDebug: Boolean = BuildConfig.DEBUG): Testzustand? =
            Testzustand.fromStart(intent?.getStringExtra(Testzustand.EXTRA), isDebug)
    }
}

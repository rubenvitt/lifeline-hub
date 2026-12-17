package dev.rubeen.lifeline.helfer

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.clearAndSetSemantics
import dev.rubeen.lifeline.helfer.seiten.AlarmSeite
import dev.rubeen.lifeline.helfer.seiten.AngemeldetSeite
import dev.rubeen.lifeline.helfer.seiten.rememberBildwahl
import dev.rubeen.lifeline.helfer.seiten.AnmeldenSeite
import dev.rubeen.lifeline.helfer.seiten.AuftragSeite
import dev.rubeen.lifeline.helfer.seiten.BeendetSeite
import dev.rubeen.lifeline.helfer.seiten.HeimatSeite
import dev.rubeen.lifeline.helfer.seiten.ProfilSeite
import dev.rubeen.lifeline.helfer.seiten.ScannerSeite
import dev.rubeen.lifeline.helfer.seiten.SichtungEbene
import dev.rubeen.lifeline.helfer.seiten.WartetSeite
import dev.rubeen.lifeline.helfer.seiten.WillkommenSeite
import dev.rubeen.lifeline.helfer.seiten.ZuhauseSeite
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Phase

/**
 * Grobe Art der Seite, damit ein Wechsel innerhalb einer Seite (aktiv ⇄ pausiert ⇄ ruht, Zuhause ⇄
 * Blatt „Ich bin dabei“) nicht überblendet.
 */
private fun seitenart(phase: Phase): Int = when (phase) {
    Phase.Einrichten -> 0
    is Phase.HeimatWaehlen -> 1
    is Phase.ProfilBearbeiten -> 2
    Phase.Zuhause, is Phase.Dabei -> 3
    is Phase.Anmelden -> 4
    Phase.Unbestaetigt -> 5
    Phase.Aktiv, Phase.Pausiert, is Phase.Ruht -> 6
    is Phase.Beendet -> 7
}

/**
 * Wählt die Seite nach der Phase der `Anmeldung` im Kern; Wechsel sind sanft animiert. Fragt vor dem
 * Anmelden und vor dem Start der Ortung nach Benachrichtigungen und, nur mit „Mich orten lassen“,
 * nach dem Standort (fein oder grob, nur im Vordergrund); nie nach dem Standort im Hintergrund
 * (ADR-0101). Vor dem ersten „Patient sichten“ fragt sie einmal nach dem Standort für den Fundort;
 * die Sichtung liegt als Vollbild-Ebene über jeder Phase (LLH-2446).
 */
@Composable
fun Wurzel(modell: HelferModell, onEinstellungen: () -> Unit) {
    val kontext = LocalContext.current
    var scannt by rememberSaveable { mutableStateOf(false) }
    // „Bild wählen“ am Scanner (LLH-2530): das Bild gilt wie ein Scan, der Scanner schließt.
    val bildWaehlen = rememberBildwahl { texte ->
        scannt = false
        modell.ausBild(texte)
    }
    // Was nach der Antwort auf die Rechte-Abfrage geschieht (Anmelden oder Ortung starten).
    var danach by rememberSaveable { mutableStateOf<String?>(null) }
    val ausfuehren: (String?) -> Unit = { schritt ->
        when (schritt) {
            NACH_ANMELDEN -> modell.anmelden()
            NACH_BEITRETEN -> modell.beitreten()
            NACH_FORTSETZEN -> modell.fortsetzen()
            NACH_STARTEN -> modell.starteOrtung()
        }
    }
    val rechte = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        ausfuehren(danach)
        danach = null
    }
    val mitRechten: (String) -> Unit = schritt@{ schritt ->
        // Ein Profil, das nicht passt, meldet sich vor der Frage nach den Rechten.
        if ((schritt == NACH_ANMELDEN || schritt == NACH_BEITRETEN) && !modell.pruefeAnmeldeprofil()) {
            return@schritt
        }
        // Den Standort braucht nur, wer sich orten lässt (vor dem Anmelden: das Häkchen).
        val orten = when (schritt) {
            NACH_ANMELDEN, NACH_BEITRETEN -> modell.ortenLassen
            else -> modell.ortet
        }
        val noetig = noetigeRechte(orten)
        if (!modell.isEcht || noetig.isEmpty()) {
            ausfuehren(schritt)
        } else {
            danach = schritt
            rechte.launch(noetig)
        }
    }

    // Sichtung (LLH-2446): vor dem ersten „Patient sichten“ einmal nach dem Standort fragen, für den
    // Fundort; ohne Freigabe wird ohne Fundort gesichtet.
    var standortGefragt by rememberSaveable { mutableStateOf(false) }
    val standortFuerSichtung = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        modell.sichtung.sichtenStarten()
    }
    val sichten: () -> Unit = {
        val frei = STANDORT.any { kontext.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
        if (!modell.isEcht || frei || standortGefragt) {
            modell.sichtung.sichtenStarten()
        } else {
            standortGefragt = true
            standortFuerSichtung.launch(STANDORT)
        }
    }

    val ansicht = LocalView.current
    val bestaetigungen by rememberUpdatedState(modell.bestaetigungen)
    LaunchedEffect(bestaetigungen) {
        if (bestaetigungen > 0) {
            ansicht.performHapticFeedback(
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.LONG_PRESS,
            )
        }
    }

    val sichtungOffen = modell.sichtung.ansicht != null
    // Unter der Sichtung liest TalkBack die Seite nicht mit.
    Box(Modifier.fillMaxSize().then(if (sichtungOffen) Modifier.clearAndSetSemantics {} else Modifier)) {
        if (scannt) {
            ScannerSeite(
                onGefunden = { text ->
                    scannt = false
                    modell.gescannt(text)
                },
                onAbbrechen = { scannt = false },
                onBild = {
                    modell.meldung = null
                    bildWaehlen()
                },
            )
        } else {
            AnimatedContent(
                targetState = modell.phase,
                contentKey = ::seitenart,
                transitionSpec = {
                    if (targetState is Phase.Anmelden) {
                        (slideInHorizontally { it / 3 } + fadeIn()) togetherWith fadeOut()
                    } else {
                        fadeIn() togetherWith fadeOut()
                    }
                },
                label = "seite",
            ) { phase ->
                when (phase) {
                    Phase.Einrichten -> WillkommenSeite(modell, onSichten = sichten)
                    is Phase.HeimatWaehlen -> HeimatSeite(modell)
                    is Phase.ProfilBearbeiten -> ProfilSeite(modell)
                    Phase.Zuhause, is Phase.Dabei -> ZuhauseSeite(
                        modell,
                        onScannen = { scannt = true },
                        onBeitreten = { mitRechten(NACH_BEITRETEN) },
                        onSichten = sichten,
                    )
                    is Phase.Anmelden -> AnmeldenSeite(modell, onAnmelden = { mitRechten(NACH_ANMELDEN) })
                    Phase.Unbestaetigt -> WartetSeite(modell, onOrtungStarten = { mitRechten(NACH_STARTEN) }, onEinstellungen = onEinstellungen)
                    Phase.Aktiv, Phase.Pausiert, is Phase.Ruht -> {
                        // Detail eines Auftrags (aus der Liste oder einer Mitteilung, ADR-0111).
                        val auftrag = modell.offenerAuftrag?.let { id -> modell.auftraege.firstOrNull { it.id == id } }
                        if (auftrag != null) {
                            AuftragSeite(modell, auftrag)
                        } else {
                            AngemeldetSeite(
                                modell,
                                onFortsetzen = { mitRechten(NACH_FORTSETZEN) },
                                onOrtungStarten = { mitRechten(NACH_STARTEN) },
                                onEinstellungen = onEinstellungen,
                            )
                        }
                    }
                    is Phase.Beendet -> BeendetSeite(modell, phase.grund)
                }
            }
        }
    }

    // Sichtung am Handy (LLH-2446): Vollbild-Ebene über jeder Phase, auch vor der Einrichtung (E1).
    SichtungEbene(
        modell.sichtung,
        kamera = modell.isEcht,
        onSichten = sichten,
        seiteDarunter = listOf(modell.phase, modell.offenerAuftrag, scannt),
    )

    // Ein neuer Scan während einer Anmeldung: erst fragen, ob die alte enden soll.
    if (modell.ausstehenderScan != null) {
        BackHandler { modell.bestaetigeNeuenScan(false) }
        AlertDialog(
            onDismissRequest = { modell.bestaetigeNeuenScan(false) },
            shape = eckig,
            title = { Text("Neue Einladung") },
            text = { Text("Du bist schon an „${modell.einsatzname}“ angemeldet. Je Gerät gibt es eine Anmeldung.") },
            confirmButton = {
                TextButton(onClick = { modell.bestaetigeNeuenScan(true) }) {
                    Text("Alte Anmeldung beenden und neu anmelden", color = farbe.alarmText)
                }
            },
            dismissButton = { TextButton(onClick = { modell.bestaetigeNeuenScan(false) }) { Text("Abbrechen") } },
        )
    }

    // Org-Link von außen (Weiche `/helfer-org`, LLH-2456): andere Heimat oder während einer Anmeldung.
    modell.orgLinkFrage?.let { frage ->
        BackHandler { modell.bestaetigeOrgLink(false) }
        AlertDialog(
            onDismissRequest = { modell.bestaetigeOrgLink(false) },
            shape = eckig,
            title = { Text(Anzeige.HEIMAT_AENDERN_FRAGE) },
            text = { Text(if (frage.angemeldet) Anzeige.HEIMAT_NACH_RAUS else Anzeige.NEUE_HEIMAT + frage.org.server.host) },
            confirmButton = {
                if (frage.angemeldet) {
                    TextButton(onClick = { modell.bestaetigeOrgLink(false) }) { Text(Anzeige.SCHLIESSEN) }
                } else {
                    TextButton(onClick = { modell.bestaetigeOrgLink(true) }) { Text(Anzeige.AENDERN) }
                }
            },
            dismissButton = if (frage.angemeldet) {
                null
            } else {
                { TextButton(onClick = { modell.bestaetigeOrgLink(false) }) { Text(Anzeige.ABBRECHEN) } }
            },
        )
    }

    // Alarmseite (ADR-0176): eigenes Fenster über jeder Phase und jedem Dialog, aus Mitteilung,
    // Vollbild oder Band; zuletzt, damit sie auch über „Neue Einladung“ liegt.
    if (modell.alarmGeoeffnet) AlarmSeite(modell)
}

private val STANDORT = arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

private const val NACH_ANMELDEN = "anmelden"
private const val NACH_BEITRETEN = "beitreten"
private const val NACH_FORTSETZEN = "fortsetzen"
private const val NACH_STARTEN = "starten"

/**
 * Rechte vor einem Schritt: mit [orten] der Standort fein oder grob (die Person darf „ungefähr“
 * wählen), ab Android 13 Benachrichtigungen (Aufträge kommen auch ohne Ortung).
 */
private fun noetigeRechte(orten: Boolean): Array<String> = buildList {
    if (orten) {
        add(Manifest.permission.ACCESS_FINE_LOCATION)
        add(Manifest.permission.ACCESS_COARSE_LOCATION)
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
}.toTypedArray()

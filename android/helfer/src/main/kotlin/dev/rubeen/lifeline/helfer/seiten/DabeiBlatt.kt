package dev.rubeen.lifeline.helfer.seiten

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.HeimatEinsatz

/**
 * Blatt „Ich bin dabei“ (Seite 5 im Seitenentwurf LLH-2394) über Zuhause: Einsatz, Profil (auf dem
 * eigenen Handy zum Lesen mit „Ändern“, auf einem geteilten Gerät die Felder), Ziel (freiwillig, mit
 * „Mich orten lassen“ Pflicht), Häkchen, Einwilligung und „Anmelden“. Schließen und Zurück führen
 * nach Zuhause, aber nicht, solange „Anmelden“ läuft. [onBeitreten] fragt mit Ortung erst nach dem
 * Standort.
 */
@Composable
fun DabeiBlatt(modell: HelferModell, onBeitreten: () -> Unit) {
    // Das Modell nimmt Zurück nicht an, solange der Beitritt läuft; die Geste bleibt im Blatt.
    BackHandler { modell.zurueck() }
    val einsatz = modell.dabeiEinsatz
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(KOPF_SCHWARZ.copy(alpha = 0.6f))
            // Ein Tipp neben das Blatt schließt es nicht (Eingaben gingen sonst verloren) und
            // erreicht Zuhause darunter nicht.
            .pointerInput(Unit) { detectTapGestures {} }
            .windowInsetsPadding(WindowInsets.safeDrawing)
            .padding(top = Abstand.lg),
        contentAlignment = Alignment.BottomCenter,
    ) {
        BoxWithConstraints(
            modifier = Modifier
                .widthIn(max = 560.dp)
                .fillMaxSize()
                .background(farbe.grund)
                .border(1.dp, farbe.linieStark)
                .semantics { paneTitle = Anzeige.ICH_BIN_DABEI }
                .testTag("dabei-blatt"),
        ) {
            val hoehe = maxHeight
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .heightIn(min = hoehe)
                    .padding(start = Abstand.rinne, end = Abstand.rinne, top = Abstand.sm, bottom = Abstand.lg),
                verticalArrangement = Arrangement.spacedBy(Abstand.md),
            ) {
                Box(Modifier.align(Alignment.CenterHorizontally).size(width = 40.dp, height = 4.dp).background(farbe.linieStark))
                Kopf(einsatz, schliessbar = !modell.beschaeftigt, onSchliessen = { modell.zurueck() })
                Anmeldeprofil(modell, onAendern = { modell.profilAusBlatt() })
                Zielfeld(modell)
                Ortungswahl(modell)
                Spacer(Modifier.weight(1f))
                modell.meldung?.let { Hinweis(it) }
                Text(Anzeige.EINWILLIGUNG, modifier = Modifier.testTag("einwilligung"), style = Stil.klein, color = farbe.text2)
                Hauptknopf(
                    Anzeige.ANMELDEN,
                    onClick = onBeitreten,
                    modifier = Modifier.testTag("beitreten"),
                    enabled = modell.kannBeitreten,
                    beschaeftigt = modell.beschaeftigt,
                )
            }
        }
    }
}

@Composable
private fun Kopf(einsatz: HeimatEinsatz?, schliessbar: Boolean, onSchliessen: () -> Unit) {
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Augenbraue(Anzeige.ICH_BIN_DABEI)
            Seitentitel(einsatz?.keyword.orEmpty(), stil = Stil.titel.copy(fontSize = 28.sp, lineHeight = 32.sp))
            val zeile = listOfNotNull(einsatz?.location, Anzeige.gefuehrtVon(einsatz?.ledBy)).joinToString(" · ")
            if (zeile.isNotEmpty()) Text(zeile, style = Stil.klein, color = farbe.text2)
        }
        Eckknopf(
            R.drawable.symbol_schliessen,
            Anzeige.SCHLIESSEN,
            onClick = onSchliessen,
            modifier = Modifier.testTag("schliessen"),
            enabled = schliessbar,
        )
    }
}

/** „Ziel · freiwillig“ öffnet die Liste; ohne Wahl teilt die Einsatzleitung zu. */
@Composable
private fun Zielfeld(modell: HelferModell) {
    var waehlt by rememberSaveable { mutableStateOf(false) }
    val liste = modell.zielliste
    if (liste == null) {
        if (modell.zieleLaden) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = farbe.bedien)
                Text(Anzeige.ZIELE_LADEN, style = Stil.klein, color = farbe.gedaempft)
            }
        } else {
            modell.dabeiEinsatz?.let { e ->
                Nebenknopf(Anzeige.ZIELE_ERNEUT_LADEN, onClick = { modell.ladeHeimatZiele(e.id) }, modifier = Modifier.testTag("ziele-laden"))
            }
        }
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
        Auswahlfeld(
            titel = if (modell.ortenLassen) Anzeige.ZIEL else Anzeige.ZIEL_FREIWILLIG,
            wert = modell.gewaehltesZiel?.name ?: Anzeige.ZIEL_VON_DER_LEITUNG,
            onClick = { waehlt = true },
            kennung = "ziel-waehlen",
        )
        if (modell.ortenLassen && modell.gewaehltesZiel == null) {
            Text(Anzeige.ZIEL_NOETIG, modifier = Modifier.testTag("ziel-pflicht"), style = Stil.klein, color = farbe.achtungText)
        }
    }
    if (waehlt) {
        Formulardialog(titel = Anzeige.ZIEL, onAbbrechen = { waehlt = false }, bestaetigen = null, onBestaetigen = {}) {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                Zielauswahl(
                    liste.targets,
                    modell.gewaehltesZiel,
                    ohneZiel = Anzeige.ZIEL_VON_DER_LEITUNG,
                    waehleOhne = {
                        modell.gewaehltesZiel = null
                        waehlt = false
                    },
                ) {
                    modell.gewaehltesZiel = it
                    waehlt = false
                }
            }
        }
    }
}

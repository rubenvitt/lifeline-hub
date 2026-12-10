package dev.rubeen.lifeline.helfer.seiten

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import dev.rubeen.lifeline.helfer.BuildConfig
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Aktualisierung
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Freischaltung
import dev.rubeen.lifeline.helferkern.HeimatEinsatz
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.helferkern.Phase
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Seite 4 „Zuhause“ (Seitenentwurf LLH-2394): Kopf mit Heimat und Menü, je nach Freischaltung das
 * Band „Wartet auf Freischaltung …“ mit dem Profil oder die Liste „Laufende Einsätze“ (Ziehen
 * aktualisiert), die Sichtung am Handy (LLH-2446), unten „Einsatz-QR scannen“ und die Version. Das
 * Blatt „Ich bin dabei“ liegt darüber.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ZuhauseSeite(modell: HelferModell, onScannen: () -> Unit, onBeitreten: () -> Unit, onSichten: () -> Unit = {}) {
    var dialog by rememberSaveable { mutableStateOf<String?>(null) }
    Box(Modifier.fillMaxSize()) {
        PullToRefreshBox(
            isRefreshing = modell.listeLaedt,
            onRefresh = { modell.aktualisiereZuhause() },
            modifier = Modifier
                .fillMaxSize()
                // Unter dem Blatt „Ich bin dabei“ liest TalkBack Zuhause nicht mit.
                .then(if (modell.phase is Phase.Dabei) Modifier.clearAndSetSemantics {} else Modifier)
                .testTag("zuhause"),
        ) {
            VolleSeite(abstand = Abstand.md + 2.dp) {
                Kopf(modell, onMenue = { eintrag ->
                    modell.meldung = null
                    when (eintrag) {
                        MENUE_PROFIL -> modell.profilOeffnen()
                        MENUE_HEIMAT -> modell.heimatAendern()
                        else -> dialog = eintrag
                    }
                })
                when (modell.freischaltung) {
                    Freischaltung.BEANTRAGT -> Band(
                        Anzeige.WARTET_AUF_FREISCHALTUNG,
                        modell.heimat?.beantragtAm?.let { "${Anzeige.BEANTRAGT} ${zeit(it, TAG_UND_UHRZEIT)}" },
                        symbol = R.drawable.symbol_uhr,
                    )
                    Freischaltung.ENTZOGEN -> Band(
                        Anzeige.ENTZOGEN,
                        Anzeige.ENTZOGEN_ZEILE,
                        symbol = R.drawable.symbol_warnung,
                    )
                    Freischaltung.KEINE -> Text(
                        Anzeige.KEINE_FREISCHALTUNG,
                        modifier = Modifier.testTag("ohne-freischaltung"),
                        style = Stil.klein,
                        color = farbe.text2,
                    )
                    Freischaltung.FREIGESCHALTET -> Unit
                }
                OffenerAlarmBand(modell)
                if (modell.freischaltung == Freischaltung.FREIGESCHALTET) {
                    Einsatzliste(modell)
                } else {
                    val profil = modell.profil
                    if (modell.zeigtProfil && profil != null) {
                        Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
                            Augenbraue(Anzeige.PROFIL)
                            ProfilKarte(profil)
                        }
                    }
                }
                // Alarmierung (ADR-0176): nur am freigeschalteten eigenen Handy mit Profil.
                if (modell.zeigtAlarmierung) Alarmkarte(modell)
                // Sichtung am Handy (LLH-2446): Karte mit Zählern oder der Knopf „Patient sichten“.
                Sichtungskarte(modell.sichtung, onSichten)
                modell.meldung?.let { Hinweis(it) }
                Spacer(Modifier.weight(1f))
                UpdateHinweis(modell, gekoppelt = false)
                Hauptknopf(
                    Anzeige.EINSATZ_QR_SCANNEN,
                    onClick = {
                        modell.meldung = null
                        onScannen()
                    },
                    modifier = Modifier.testTag("scannen"),
                    rolle = Knopfrolle.NEUTRAL,
                    symbol = R.drawable.symbol_qr,
                )
                Text(
                    Aktualisierung.version(BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE),
                    modifier = Modifier.align(Alignment.CenterHorizontally).testTag("version"),
                    style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily),
                    color = farbe.gedaempft,
                )
            }
        }
        if (modell.phase is Phase.Dabei) DabeiBlatt(modell, onBeitreten)
    }
    when (dialog) {
        MENUE_NUTZUNG -> NutzungDialog(modell, fertig = { dialog = null })
        MENUE_CODE -> CodeDialog(modell, fertig = { dialog = null })
    }
}

/** Kopf: Bildmarke, „Lifeline Helfer“, die Heimat in Mono (mit Haken, wenn freigeschaltet), Menü. */
@Composable
private fun Kopf(modell: HelferModell, onMenue: (String) -> Unit) {
    var offen by rememberSaveable { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Markenzeichen()
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(Anzeige.APP_NAME, style = Stil.kartentitel, color = farbe.text)
            Row(
                modifier = Modifier.semantics(mergeDescendants = true) {}.testTag("heimat"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Abstand.xs),
            ) {
                if (modell.freischaltung == Freischaltung.FREIGESCHALTET) {
                    Icon(
                        painterResource(R.drawable.symbol_haken),
                        contentDescription = Anzeige.FREIGESCHALTET,
                        tint = farbe.normalText,
                        modifier = Modifier.size(14.dp),
                    )
                }
                Text(modell.heimatname, style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily), color = farbe.gedaempft)
            }
        }
        Box {
            Eckknopf(R.drawable.symbol_menue, Anzeige.MENUE, onClick = { offen = true }, modifier = Modifier.testTag("menue"))
            DropdownMenu(
                expanded = offen,
                onDismissRequest = { offen = false },
                shape = eckig,
                containerColor = farbe.flaeche,
                border = BorderStroke(1.dp, farbe.linieStark),
            ) {
                // Ein geteiltes Gerät hat kein Profil.
                Anzeige.MENUE_ZUHAUSE.filter { it != MENUE_PROFIL || modell.nutzung == Nutzung.EIGEN }.forEach { eintrag ->
                    DropdownMenuItem(
                        text = { Text(eintrag, style = Stil.text, color = farbe.text) },
                        onClick = {
                            offen = false
                            onMenue(eintrag)
                        },
                        modifier = Modifier.testTag("menue-$eintrag"),
                    )
                }
            }
        }
    }
}

/** Band in Achtung-Farben (beantragt, entzogen): Symbol, Satz, darunter Mono. */
@Composable
private fun Band(titel: String, zeile: String?, symbol: Int) {
    val f = farbe
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(f.achtungFlaeche, eckig)
            .border(1.dp, f.linieStark, eckig)
            .padding(Abstand.md)
            .semantics(mergeDescendants = true) {}
            .testTag("band"),
        horizontalArrangement = Arrangement.spacedBy(Abstand.sm + 4.dp),
    ) {
        Icon(painterResource(symbol), contentDescription = null, tint = f.achtungText, modifier = Modifier.size(24.dp))
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Text(titel, style = Stil.text.copy(fontWeight = Stil.kartentitel.fontWeight), color = f.achtungText)
            zeile?.let { Text(it, style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily), color = f.achtungText) }
        }
    }
}

/** „Laufende Einsätze“ mit Stand, die Karten oder der Satz für eine leere Liste. */
@Composable
private fun Einsatzliste(modell: HelferModell) {
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm + 4.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Augenbraue(Anzeige.LAUFENDE_EINSAETZE, modifier = Modifier.weight(1f))
            modell.listeStand?.let {
                Text(
                    "${Anzeige.STAND} ${zeit(it, UHRZEIT)}",
                    modifier = Modifier.testTag("stand"),
                    style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily),
                    color = farbe.gedaempft,
                )
            }
        }
        val liste = modell.einsaetze
        when {
            liste == null -> Text(Anzeige.EINSAETZE_LADEN, style = Stil.klein, color = farbe.gedaempft)
            liste.isEmpty() -> Text(LEER, modifier = Modifier.testTag("leer"), style = Stil.text, color = farbe.text2)
            else -> liste.forEach { e ->
                Einsatzkarte(e, modell.jetzt, enabled = !modell.beschaeftigt, onDabei = { modell.dabei(e) })
            }
        }
    }
}

/** Karte eines laufenden Einsatzes: Stichwort, Ort, Beginn und Führung, Erreichbarkeit, Aktion. */
@Composable
private fun Einsatzkarte(e: HeimatEinsatz, jetzt: Instant, enabled: Boolean, onDabei: () -> Unit) {
    val f = farbe
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(f.flaeche, eckig)
            .border(1.dp, f.linie, eckig)
            .padding(start = Abstand.md, end = Abstand.md, top = Abstand.sm + 6.dp, bottom = Abstand.md)
            .testTag("einsatz-${e.id}"),
        verticalArrangement = Arrangement.spacedBy(Abstand.xs + 2.dp),
    ) {
        Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(Abstand.xs + 2.dp)) {
            Text(e.keyword, style = Stil.kartentitel, color = f.text)
            e.location?.let { Text(it, style = Stil.klein, color = f.text2) }
            val beginn = Anzeige.beginn(e.startedAt, jetzt)
            val fuehrung = Anzeige.gefuehrtVon(e.ledBy)
            if (beginn != null || fuehrung != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
                    beginn?.let { Text(it, style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily), color = f.gedaempft) }
                    if (beginn != null && fuehrung != null) Text("·", style = Stil.klein, color = f.gedaempft)
                    fuehrung?.let { Text(it, style = Stil.klein, color = f.gedaempft) }
                }
            }
            if (!e.reachable) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.xs)) {
                    Icon(painterResource(R.drawable.symbol_warnung), contentDescription = null, tint = f.achtungText, modifier = Modifier.size(16.dp))
                    Text(
                        Anzeige.NICHT_ERREICHBAR,
                        style = Stil.klein.copy(fontWeight = Stil.kartentitel.fontWeight),
                        color = f.achtungText,
                    )
                }
            }
        }
        Spacer(Modifier.size(Abstand.xs))
        if (e.relaySupported) {
            Button(
                onClick = onDabei,
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("dabei-${e.id}"),
                enabled = enabled,
                shape = eckig,
                colors = ButtonDefaults.buttonColors(containerColor = f.bedien, contentColor = f.aufBedien),
            ) {
                Text(Anzeige.ICH_BIN_DABEI, style = Stil.text.copy(fontWeight = Stil.kartentitel.fontWeight))
            }
        } else {
            val linie = f.linieStark
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .drawBehind {
                        val breite = 1.dp.toPx()
                        drawRect(
                            linie,
                            topLeft = Offset(breite / 2, breite / 2),
                            size = size.copy(width = size.width - breite, height = size.height - breite),
                            style = Stroke(breite, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx()))),
                        )
                    }
                    .testTag("nur-vor-ort-${e.id}"),
                contentAlignment = Alignment.Center,
            ) {
                Text(Anzeige.NUR_VOR_ORT, style = Stil.text, color = f.gedaempft)
            }
        }
    }
}

/** Menü „Gerätenutzung“: eigenes Handy oder geteiltes Gerät; geteilt löscht das Profil. */
@Composable
private fun NutzungDialog(modell: HelferModell, fertig: () -> Unit) {
    var wahl by rememberSaveable { mutableStateOf(modell.nutzung) }
    Formulardialog(
        titel = MENUE_NUTZUNG,
        onAbbrechen = fertig,
        bestaetigen = "Übernehmen",
        onBestaetigen = {
            modell.nutzungAendern(wahl)
            fertig()
        },
    ) {
        Liste(Modifier.selectableGroup()) {
            Nutzungszeile(Anzeige.NUTZUNG_EIGEN, Anzeige.NUTZUNG_EIGEN_TEXT, wahl == Nutzung.EIGEN, "nutzung-eigen") { wahl = Nutzung.EIGEN }
            Trennlinie()
            Nutzungszeile(
                Anzeige.NUTZUNG_GETEILT,
                Anzeige.NUTZUNG_GETEILT_TEXT,
                wahl == Nutzung.GETEILT,
                "nutzung-geteilt",
            ) { wahl = Nutzung.GETEILT }
        }
        if (wahl == Nutzung.GETEILT && modell.nutzung == Nutzung.EIGEN && modell.profil != null) {
            Hinweis(Anzeige.NUTZUNG_PROFIL_GELOESCHT)
        }
    }
}

@Composable
private fun Nutzungszeile(titel: String, text: String, gewaehlt: Boolean, kennung: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .selectable(selected = gewaehlt, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = Abstand.sm, vertical = Abstand.sm)
            .testTag(kennung),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Abstand.sm),
    ) {
        RadioButton(
            selected = gewaehlt,
            onClick = null,
            colors = RadioButtonDefaults.colors(selectedColor = farbe.bedien, unselectedColor = farbe.linieStark),
        )
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(titel, style = Stil.text, color = farbe.text)
            Text(text, style = Stil.klein, color = farbe.text2)
        }
    }
}

/** Menü „Code eingeben“: Server und Code von Hand, wenn die Kamera nicht geht. */
@Composable
private fun CodeDialog(modell: HelferModell, fertig: () -> Unit) {
    var server by rememberSaveable { mutableStateOf(modell.heimat?.server?.text.orEmpty()) }
    var code by rememberSaveable { mutableStateOf("") }
    val uebernehmen = { if (modell.eingegeben(server, code)) fertig() }
    Formulardialog(
        titel = MENUE_CODE,
        text = Anzeige.CODE_TEXT,
        onAbbrechen = {
            modell.meldung = null
            fertig()
        },
        bestaetigen = Anzeige.WEITER,
        onBestaetigen = uebernehmen,
        enabled = server.isNotBlank() && code.isNotBlank(),
    ) {
        Eingabefeld(
            titel = Anzeige.SERVER,
            wert = server,
            onWert = { server = it },
            kennung = "server",
            beispiel = "elw.example.org",
            mono = true,
            tastatur = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false, imeAction = ImeAction.Next),
        )
        Eingabefeld(
            titel = Anzeige.CODE,
            wert = code,
            onWert = { code = it },
            kennung = "code",
            beispiel = "AB12CD34",
            mono = true,
            tastatur = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Ascii,
                imeAction = ImeAction.Go,
            ),
            aktionen = KeyboardActions(onGo = { uebernehmen() }),
        )
        modell.meldung?.let { Hinweis(it) }
    }
}

private fun zeit(wann: Instant, format: DateTimeFormatter): String = wann.atZone(ZoneId.systemDefault()).format(format)

private val UHRZEIT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")
private val TAG_UND_UHRZEIT: DateTimeFormatter = DateTimeFormatter.ofPattern("dd.MM. HH:mm")

private const val MENUE_PROFIL = Anzeige.MENUE_PROFIL
private const val MENUE_HEIMAT = Anzeige.MENUE_HEIMAT
private const val MENUE_NUTZUNG = Anzeige.MENUE_NUTZUNG
private const val MENUE_CODE = Anzeige.MENUE_CODE

/** Leere Liste „Laufende Einsätze“. */
internal const val LEER = Anzeige.KEIN_EINSATZ

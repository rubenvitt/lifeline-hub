package dev.rubeen.lifeline.helfer.seiten

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.AlarmAnzeige
import dev.rubeen.lifeline.helferkern.Alarme
import dev.rubeen.lifeline.helferkern.Alarmwahl
import dev.rubeen.lifeline.helferkern.HelferAlarm
import dev.rubeen.lifeline.helferkern.Wire
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Karte „Alarmierung“ auf Zuhause (ADR-0176): Schalter, Erklärung, Hinweise des Modells (die
 * Akku-Optimierung mit „Einstellungen öffnen“) und „Probealarm an mich“, solange der Strom steht.
 */
@Composable
fun Alarmkarte(modell: HelferModell) {
    val f = farbe
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Augenbraue(AlarmAnzeige.KARTE_TITEL)
        Karte(modifier = Modifier.testTag("alarmierung")) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = Abstand.steuer + 4.dp)
                    .toggleable(value = modell.alarmierungAn, role = Role.Switch, onValueChange = modell::setzeAlarmierung)
                    .testTag("alarmierung-schalter"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(AlarmAnzeige.SCHALTER, modifier = Modifier.weight(1f), style = Stil.kartentitel, color = f.text)
                Switch(
                    checked = modell.alarmierungAn,
                    onCheckedChange = null,
                    colors = SwitchDefaults.colors(checkedTrackColor = f.bedien, checkedThumbColor = f.aufBedien),
                )
            }
            Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
                Text(AlarmAnzeige.ERKLAERUNG, style = Stil.klein, color = f.text2)
                modell.alarmhinweise.forEach { hinweis ->
                    Hinweis(hinweis)
                    if (hinweis == AlarmAnzeige.HINWEIS_AKKU) {
                        Verweis(
                            AlarmAnzeige.EINSTELLUNGEN_OEFFNEN,
                            onClick = modell::oeffneAkkuEinstellungen,
                            modifier = Modifier.testTag("akku-einstellungen"),
                        )
                    }
                }
                if (modell.kannProbealarm) {
                    Nebenknopf(AlarmAnzeige.PROBEALARM, onClick = modell::probealarm, modifier = Modifier.testTag("probealarm"))
                }
                modell.probeMeldung?.let { Text(it, modifier = Modifier.testTag("probe-meldung"), style = Stil.klein, color = f.text2) }
            }
        }
    }
}

/** Band „Offener Alarm“ auf Zuhause, solange `GET me/alarms` etwas liefert; Tippen öffnet die Alarmseite. */
@Composable
fun OffenerAlarmBand(modell: HelferModell) {
    val a = modell.offeneAlarme.firstOrNull() ?: return
    val f = farbe
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(f.alarmFlaeche, eckig)
            .border(1.dp, f.alarm, eckig)
            .clickable(role = Role.Button) { modell.oeffneAlarm(a.id) }
            .padding(Abstand.md)
            .semantics(mergeDescendants = true) {}
            .testTag("offener-alarm"),
        horizontalArrangement = Arrangement.spacedBy(Abstand.sm + 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Statuspunkt(f.alarm, pulsiert = a.response == null)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Text(AlarmAnzeige.OFFENER_ALARM, style = Stil.klein, color = f.alarmText)
            Text(a.keyword, style = Stil.kartentitel, color = f.text)
        }
        Icon(painterResource(R.drawable.symbol_weiter), contentDescription = null, tint = f.alarmText, modifier = Modifier.size(20.dp))
    }
}

/**
 * Alarmseite über jeder Phase: Stichwort, Ort, Text, Zeit und „Komme“, „Komme in …“ (5/10/15/30),
 * „Komme nicht“. Eine Antwort steht oben als „Deine Antwort“ und bleibt änderbar, solange der
 * Alarm offen ist; beendet stehen nur der Satz und „Zurück“. Der Probealarm zeigt nur Titel und Text.
 * In einem eigenen Vollbild-Fenster, damit sie auch über einem offenen Dialog der Seite darunter
 * liegt (Ziel ändern, „Ich bin raus?“, Menüs); Zurück schließt sie.
 */
@Composable
fun AlarmSeite(modell: HelferModell) {
    Dialog(
        onDismissRequest = modell::schliesseAlarm,
        properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false, decorFitsSystemWindows = false),
    ) {
        AlarmSeiteInhalt(modell)
    }
}

@Composable
private fun AlarmSeiteInhalt(modell: HelferModell) {
    val f = farbe
    Seite(modifier = Modifier.testTag("alarmseite")) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
                Statuspunkt(f.alarm, pulsiert = !modell.alarmBeendet)
                Augenbraue(AlarmAnzeige.SPERRBILD_TITEL, farbe = f.alarmText)
            }
            Eckknopf(R.drawable.symbol_schliessen, beschreibung = "Schließen", onClick = modell::schliesseAlarm)
        }
        val a = modell.geoeffneterAlarm
        when {
            modell.probeGeoeffnet -> {
                Seitentitel(AlarmAnzeige.PROBEALARM_TITEL, modifier = Modifier.testTag("alarm-stichwort"))
                Text(AlarmAnzeige.PROBEALARM_TEXT, style = Stil.text, color = f.text)
            }
            a != null -> Alarminhalt(modell, a)
            // Geöffnet, bevor die Liste geladen war, und der Alarm fehlt darin.
            modell.alarmBeendet -> AlarmBeendet(modell)
            // Ohne Netz beim Öffnen der Hinweis, sonst bis zum Laden der Rückfalltext.
            else -> modell.alarmMeldung?.let { Hinweis(it, modifier = Modifier.testTag("alarm-meldung")) }
                ?: Text(AlarmAnzeige.RUECKFALL_TEXT, style = Stil.text, color = f.text2)
        }
    }
}

@Composable
private fun Alarminhalt(modell: HelferModell, a: HelferAlarm) {
    val f = farbe
    Seitentitel(a.keyword, modifier = Modifier.testTag("alarm-stichwort"))
    val zeit = Wire.serverzeit(a.triggeredAt)?.atZone(ZoneId.systemDefault())?.format(UHRZEIT)
    Karte(modifier = Modifier.testTag("alarm-angaben")) {
        a.location?.takeIf { it.isNotBlank() }?.let { Wertzeile("Ort", it, symbol = R.drawable.symbol_karte) }
        a.text?.takeIf { it.isNotBlank() }?.let { Wertzeile("Text", it) }
        zeit?.let { Wertzeile("Alarmiert", "$it Uhr", symbol = R.drawable.symbol_uhr) }
    }
    if (modell.alarmBeendet) return AlarmBeendet(modell)
    AlarmAnzeige.antwort(a)?.let { antwort ->
        Column(Modifier.testTag("deine-antwort"), verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Augenbraue(AlarmAnzeige.DEINE_ANTWORT)
            Text(antwort, style = Stil.titel, color = f.text)
        }
    }
    modell.alarmMeldung?.let { Hinweis(it, modifier = Modifier.testTag("alarm-meldung")) }
    if (modell.kannErneutAnmelden) {
        Hauptknopf(
            AlarmAnzeige.ERNEUT_ANMELDEN,
            onClick = modell::erneutAnmelden,
            modifier = Modifier.testTag("erneut-anmelden"),
            beschaeftigt = modell.alarmSendet,
        )
    }
    var minuten by rememberSaveable { mutableStateOf(false) }
    Hauptknopf(
        AlarmAnzeige.KOMME,
        onClick = { modell.antworte(Alarmwahl.Komme) },
        modifier = Modifier.testTag("komme"),
        rolle = Knopfrolle.NORMAL,
        enabled = !modell.alarmSendet,
    )
    if (minuten) {
        Row(horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            Alarme.MINUTEN.forEach { m ->
                Nebenknopf(
                    "$m",
                    onClick = {
                        minuten = false
                        modell.antworte(Alarmwahl.KommeIn(m))
                    },
                    modifier = Modifier.weight(1f).testTag("komme-in-$m"),
                    enabled = !modell.alarmSendet,
                )
            }
        }
    } else {
        Nebenknopf(
            AlarmAnzeige.KOMME_IN,
            onClick = { minuten = true },
            modifier = Modifier.testTag("komme-in"),
            enabled = !modell.alarmSendet,
        )
    }
    Nebenknopf(
        AlarmAnzeige.KOMME_NICHT,
        onClick = { modell.antworte(Alarmwahl.KommeNicht) },
        modifier = Modifier.testTag("komme-nicht"),
        farbe = f.alarmText,
        enabled = !modell.alarmSendet,
    )
}

@Composable
private fun AlarmBeendet(modell: HelferModell) {
    Text(AlarmAnzeige.ALARM_BEENDET, modifier = Modifier.testTag("alarm-beendet"), style = Stil.kartentitel, color = farbe.alarmText)
    Nebenknopf("Zurück", onClick = modell::schliesseAlarm)
}

private val UHRZEIT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

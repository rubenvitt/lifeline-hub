package dev.rubeen.lifeline.helfer.seiten

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.SichtungsModell
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Vorsichtungseinstellung
import dev.rubeen.lifeline.helferkern.Vorsichtungsgang
import dev.rubeen.lifeline.helferkern.Vorsichtungsschritt
import dev.rubeen.lifeline.helferkern.Vorsichtungsverfahren
import dev.rubeen.lifeline.helferkern.Vorsichtungsvorschlag

// Geführte Vorsichtung (LLH-2449, Entwurf E1–E10; Gegenstück zu `VorsichtungSeiten.swift`): eine
// Frage je Bildschirm mit „Ja“/„Nein“, eine Maßnahme mit „Erledigt, weiter“, am Ende die Flächen
// mit dem markierten Vorschlag. Was gilt, entscheidet der Kern (`Vorsichtungsgang`,
// `Vorsichtungseinstellung`); die Seiten zeigen nur an.

/**
 * Der Teil von „Patient sichten“ (oder „Nachsichten“) unter der Nummer: Festlegen, Lagefragen,
 * Frage, Maßnahme oder die Flächen mit dem Vorschlag.
 */
@Composable
internal fun ColumnScope.Vorsichtungsteil(sichtung: SichtungsModell, onWahl: (Sichtungskategorie) -> Unit) {
    val gang = sichtung.gang
    val lagefragen = sichtung.lagefragen
    when {
        sichtung.isFestlegen -> Verfahrenwahl(sichtung)
        lagefragen != null -> Lagefragenansicht(lagefragen) { sichtung.lagefragenGeprueft() }
        gang != null -> when (val stand = gang.stand) {
            is Vorsichtungsgang.Stand.Frage -> Fragenansicht(sichtung, gang.verfahren, stand.schritt)
            is Vorsichtungsgang.Stand.Massnahme -> Massnahmenansicht(sichtung, gang.verfahren, stand.schritt)
            is Vorsichtungsgang.Stand.Vorschlag -> {
                Vorschlagszeile(gang.verfahren, stand.vorschlag)
                Kategorieflaechen(vorschlag = stand.vorschlag.kategorie, onWahl = onWahl)
            }
        }
        else -> {
            val e = sichtung.vorsichtung
            if (e.zeigtGefuehrt) {
                // „Geführt · PRIOR“, ohne gewähltes Verfahren nur „Geführt“.
                val text = e.verfahren?.let { "${Anzeige.GEFUEHRT} · ${it.name}" } ?: Anzeige.GEFUEHRT
                Nebenknopf(text, onClick = { sichtung.gefuehrt() }, modifier = Modifier.testTag("gefuehrt"))
            }
            Kategorieflaechen(onWahl = onWahl)
        }
    }
}

/** Kopf einer Frage: „PRIOR · B“ und die Abkürzung „Flächen“. */
@Composable
private fun Fragenkopf(verfahren: Vorsichtungsverfahren, schritt: Vorsichtungsschritt, onFlaechen: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Augenbraue(
            if (schritt.zeichen.isEmpty()) verfahren.name else "${verfahren.name} · ${schritt.zeichen}",
            modifier = Modifier.weight(1f),
        )
        Verweis(Anzeige.FLAECHEN, onClick = onFlaechen, modifier = Modifier.testTag("flaechen"))
    }
}

/** Eine Frage der Checkliste mit „Ja“ und „Nein“, groß genug für Handschuhe. */
@Composable
private fun Fragenansicht(sichtung: SichtungsModell, verfahren: Vorsichtungsverfahren, schritt: Vorsichtungsschritt) {
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Fragenkopf(verfahren, schritt) { sichtung.zuDenFlaechen() }
        Text(schritt.frage, modifier = Modifier.testTag("vorsichtung-frage"), style = Stil.titel, color = farbe.text)
        if (schritt.merkmale.isNotEmpty()) Text(schritt.merkmale, style = Stil.klein, color = farbe.text2)
        Row(modifier = Modifier.padding(top = Abstand.xs), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Antwortflaeche(Anzeige.JA, "antwort-ja", Modifier.weight(1f)) { sichtung.antworte(true) }
            Antwortflaeche(Anzeige.NEIN, "antwort-nein", Modifier.weight(1f)) { sichtung.antworte(false) }
        }
    }
}

/** „Ja“ oder „Nein“: so hoch wie eine Fläche der Kategoriewahl. */
@Composable
private fun Antwortflaeche(text: String, kennung: String, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier = modifier
            .heightIn(min = 96.dp)
            .background(farbe.flaeche2, eckig)
            .border(1.dp, farbe.linieStark, eckig)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) {}
            .testTag(kennung),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(text, style = Stil.titel, color = farbe.text, textAlign = TextAlign.Center)
    }
}

/** Maßnahme nach einem Ja (kritische Blutung, E3): sie endet nicht, „Erledigt, weiter“. */
@Composable
private fun Massnahmenansicht(sichtung: SichtungsModell, verfahren: Vorsichtungsverfahren, schritt: Vorsichtungsschritt) {
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Fragenkopf(verfahren, schritt) { sichtung.zuDenFlaechen() }
        Text(schritt.frage, style = Stil.kartentitel, color = farbe.text2)
        Text(
            schritt.massnahme.orEmpty(),
            modifier = Modifier
                .fillMaxWidth()
                .background(farbe.alarmFlaeche, eckig)
                .padding(Abstand.sm)
                .testTag("vorsichtung-massnahme"),
            style = Stil.titel,
            color = farbe.alarmText,
        )
        Hauptknopf(Anzeige.ERLEDIGT_WEITER, onClick = { sichtung.massnahmeErledigt() }, modifier = Modifier.testTag("erledigt-weiter"))
    }
}

/** Lagefragen des Verfahrens, einmal je Sichtungslage vor dem ersten geführten Patienten (E4). */
@Composable
private fun Lagefragenansicht(verfahren: Vorsichtungsverfahren, onWeiter: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Augenbraue(verfahren.name)
        Text(Anzeige.LAGE_PRUEFEN, style = Stil.titel, color = farbe.text)
        Liste(Modifier.testTag("lagefragen")) {
            verfahren.lage.forEachIndexed { i, text ->
                if (i > 0) Trennlinie()
                Text(text, modifier = Modifier.padding(horizontal = Abstand.md, vertical = Abstand.sm), style = Stil.text, color = farbe.text)
            }
        }
        Hauptknopf(Anzeige.WEITER, onClick = onWeiter, modifier = Modifier.testTag("lagefragen-weiter"))
    }
}

/** „Vorschlag nach PRIOR: B Atemstörung“ über den Flächen. */
@Composable
private fun Vorschlagszeile(verfahren: Vorsichtungsverfahren, vorschlag: Vorsichtungsvorschlag) {
    val grund = vorschlag.vorsichtung.grund
    val zeichen = verfahren.zeichen(grund)
    val text = verfahren.grundText(grund).orEmpty()
    Column(
        modifier = Modifier.semantics(mergeDescendants = true) {}.testTag("vorschlag"),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            "${Anzeige.VORSCHLAG_NACH}${verfahren.name}: ${if (zeichen.isEmpty()) "" else "$zeichen "}$text",
            style = Stil.kartentitel,
            color = farbe.text,
        )
        if (vorschlag.vorsichtung.blutungGestoppt) Text(Anzeige.BLUTUNG_GESTOPPT, style = Stil.klein, color = farbe.text2)
    }
}

/**
 * Wahl des Verfahrens: „Ohne“ und die eingebauten Verfahren mit ihrer Fassung (E1). Mit Vorgabe der
 * Organisation gesperrt (E7).
 */
@Composable
private fun Verfahrenwahl(sichtung: SichtungsModell) {
    val e = sichtung.vorsichtung
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
        Augenbraue(Anzeige.VERFAHREN)
        Liste(Modifier.testTag("verfahren")) {
            if (!e.isGesperrt) {
                Verfahrenzeile(sichtung, Vorsichtungseinstellung.OHNE, Anzeige.OHNE_VERFAHREN, null, e.eigenes == Vorsichtungseinstellung.OHNE)
                Trennlinie()
            }
            Vorsichtungsverfahren.alle.forEachIndexed { i, v ->
                if (i > 0) Trennlinie()
                Verfahrenzeile(sichtung, v.kennung, v.name, v.fassung, e.verfahren?.kennung == v.kennung)
            }
        }
        if (e.isGesperrt) {
            Row(
                modifier = Modifier.testTag("vorgabe-organisation"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Abstand.xs),
            ) {
                Icon(painterResource(R.drawable.symbol_schloss), contentDescription = null, tint = farbe.gedaempft, modifier = Modifier.size(16.dp))
                Text(Anzeige.VORGABE_ORGANISATION, style = Stil.klein, color = farbe.gedaempft)
            }
        }
    }
}

@Composable
private fun Verfahrenzeile(sichtung: SichtungsModell, kennung: String, name: String, fassung: String?, an: Boolean) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = Abstand.steuer + 4.dp)
            .selectable(selected = an, enabled = !sichtung.vorsichtung.isGesperrt, role = Role.RadioButton) {
                sichtung.waehleVerfahren(kennung)
            }
            .padding(horizontal = Abstand.md, vertical = Abstand.xs)
            .testTag("verfahren-$kennung"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Abstand.sm),
    ) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(name, style = Stil.kartentitel, color = farbe.text)
            fassung?.let { Text(it, style = Stil.klein, color = farbe.text2) }
        }
        if (an) Icon(painterResource(R.drawable.symbol_haken), contentDescription = null, tint = farbe.bedien, modifier = Modifier.size(20.dp))
    }
}

/** Seite „Vorsichtung“ aus dem Menü der Übersicht: Verfahren und „Immer geführt“. */
@Composable
internal fun VorsichtungSeite(sichtung: SichtungsModell) {
    Seite(modifier = Modifier.testTag("vorsichtung-seite")) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            Eckknopf(R.drawable.symbol_zurueck, Anzeige.ZURUECK, onClick = { sichtung.isVorsichtungOffen = false }, modifier = Modifier.testTag("zurueck"))
            Seitentitel(Anzeige.VORSICHTUNG, modifier = Modifier.weight(1f))
        }
        Verfahrenwahl(sichtung)
        val e = sichtung.vorsichtung
        val f = farbe
        Liste {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = Abstand.steuer + 4.dp)
                    .toggleable(value = e.immerGefuehrt, enabled = e.verfahren != null, role = Role.Switch, onValueChange = sichtung::setzeImmerGefuehrt)
                    .padding(horizontal = Abstand.md)
                    .testTag("immer-gefuehrt"),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(Anzeige.IMMER_GEFUEHRT, modifier = Modifier.weight(1f), style = Stil.kartentitel, color = if (e.verfahren != null) f.text else f.gedaempft)
                Switch(
                    checked = e.immerGefuehrt,
                    onCheckedChange = null,
                    enabled = e.verfahren != null,
                    colors = SwitchDefaults.colors(checkedTrackColor = f.bedien, checkedThumbColor = f.aufBedien),
                )
            }
        }
    }
}

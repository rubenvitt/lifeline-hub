package dev.rubeen.lifeline.helfer.seiten

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.HelferFarben
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Angabe
import dev.rubeen.lifeline.helferkern.Auftraege
import dev.rubeen.lifeline.helferkern.Dienstanzeige
import dev.rubeen.lifeline.helferkern.HelperTask
import dev.rubeen.lifeline.helferkern.HelperTaskRecipient
import dev.rubeen.lifeline.helferkern.Zeilenschritt
import dev.rubeen.lifeline.helferkern.Zeilenstand
import java.time.ZoneId

// Aufträge in der Helfer-App (ADR-0111, LLH-2154): der Bereich auf „Angemeldet“ und das Detail mit
// allen Angaben und je eigener Zeile dem nächsten Schritt (Annehmen · Ablehnen, dann Erledigt).
// Was gilt, entscheidet `helferkern/Auftraege`; hier steht nur die Anzeige. Gegenstück zu
// ios/Helfer/App/Seiten/AuftragSeite.swift.

/**
 * Bereich „Aufträge“ unter der Ortungsanzeige: Zahl der offenen, ohne Mitteilungsrecht der Hinweis,
 * die Liste (leer: „Keine Aufträge …“) und darunter der Empfangszustand des Dienstes.
 */
@Composable
fun AuftraegeBereich(modell: HelferModell) {
    val offen = Auftraege.offen(modell.auftraege)
    Column(modifier = Modifier.testTag("auftraege"), verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Augenbraue(if (offen > 0) "Aufträge · $offen offen" else "Aufträge")
        if (modell.mitteilungenAus) {
            Hinweis(Auftraege.MITTEILUNGEN_AUS, modifier = Modifier.testTag("mitteilungen-aus"))
        }
        if (modell.auftraege.isEmpty()) {
            Karte { Text(Auftraege.LEER, style = Stil.text, color = farbe.text2) }
        } else {
            modell.auftraege.forEach { a -> Auftragszeile(modell, a) }
        }
        Karte {
            Wertzeile(
                "Empfang",
                if (modell.empfangVerbunden) Dienstanzeige.EMPFAENGT else Dienstanzeige.GETRENNT,
                R.drawable.symbol_netz,
                modifier = Modifier.testTag("empfang"),
                wertFarbe = if (modell.empfangVerbunden) farbe.text else farbe.achtungText,
            )
        }
    }
}

/** Eine Zeile der Liste, knapp: Nummer, Priorität, Frist; Text; Ort; eigener Stand. */
@Composable
private fun Auftragszeile(modell: HelferModell, a: HelperTask) {
    val zone = ZoneId.systemDefault()
    val zeile = Auftraege.eigeneZeile(a)
    val stand = Auftraege.zeilenstand(a, zeile)
    val aufgehoben = stand == Zeilenstand.AUFGEHOBEN
    val (kante, flaeche) = when (stand) {
        Zeilenstand.NEU, Zeilenstand.QUITTIERT -> farbe.bedien to farbe.flaeche
        Zeilenstand.ANGENOMMEN -> farbe.normal to farbe.flaeche
        Zeilenstand.ABGELEHNT, Zeilenstand.ERLEDIGT, Zeilenstand.AUFTRAG_ERLEDIGT -> farbe.linie to farbe.flaeche
        Zeilenstand.AUFGEHOBEN -> farbe.linie to farbe.flaeche2
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(flaeche, eckig)
            .border(1.dp, kante, eckig)
            .clickable(role = Role.Button) { modell.zeigeAuftrag(a.id) }
            .padding(Abstand.md)
            .semantics(mergeDescendants = true) {}
            .testTag("auftrag-${a.id}"),
        verticalArrangement = Arrangement.spacedBy(Abstand.xs),
    ) {
        Auftraege.listenkopf(a, zone).takeIf { it.isNotEmpty() }?.let {
            Text(it, style = Stil.klein, color = if (a.priority == "normal") farbe.gedaempft else farbe.achtungText)
        }
        Text(
            a.text,
            style = Stil.kartentitel,
            color = if (aufgehoben) farbe.gedaempft else farbe.text,
            textDecoration = if (aufgehoben) TextDecoration.LineThrough else null,
            maxLines = 3,
        )
        a.location?.takeIf { it.isNotBlank() }?.let { Text(it, style = Stil.klein, color = farbe.text2, maxLines = 1) }
        Text(
            Auftraege.standtext(a, zeile, zone),
            modifier = Modifier.testTag("stand-${a.id}"),
            style = Stil.klein,
            color = standfarbe(stand),
        )
    }
}

/**
 * Detail eines Auftrags: Nummer, Text groß, je eigener Empfängerzeile (Einheit, Fahrzeug, Person)
 * an wen und der nächste Schritt als großer Knopf bzw. der Stand, dann alle Angaben in fester
 * Reihenfolge (leere fehlen). Aufgehoben durchgestrichen ohne Knopf.
 */
@Composable
fun AuftragSeite(modell: HelferModell, a: HelperTask) {
    BackHandler { modell.zeigeAuftrag(null) }
    val zone = ZoneId.systemDefault()
    val aufgehoben = a.isAufgehoben
    Seite {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Augenbraue(a.number?.let { "Auftrag $it" } ?: "Auftrag", modifier = Modifier.weight(1f))
            Schliessknopf(onClick = { modell.zeigeAuftrag(null) }, beschreibung = "Zurück zu den Aufträgen")
        }
        Text(
            a.text,
            modifier = Modifier.testTag("auftragstext"),
            style = Stil.titel,
            color = if (aufgehoben) farbe.gedaempft else farbe.text,
            textDecoration = if (aufgehoben) TextDecoration.LineThrough else null,
        )
        if (aufgehoben) {
            Text(Auftraege.AUFGEHOBEN, modifier = Modifier.testTag("aufgehoben"), style = Stil.kartentitel, color = farbe.alarmText)
        }
        // Der nächste Schritt gleich unter dem Auftrag, ohne Rollen erreichbar (Einfachheit geht vor).
        a.recipients.forEach { zeile -> Schrittzeile(modell, a, zeile, zone) }
        // „Auftrag“ steht oben als Titel; die übrigen Angaben in der Reihenfolge des Kerns.
        val angaben = Auftraege.angaben(a, zone).filter { it.art != Angabe.Art.AUFTRAG }
        // Der Ort mit Koordinate öffnet die Karten-App am Punkt (LLH-2163); ohne bleibt er Text.
        val kontext = LocalContext.current
        val karte = Auftraege.kartenlink(a)
        Karte(modifier = Modifier.testTag("angaben")) {
            angaben.forEach { angabe ->
                val link = karte?.takeIf { angabe.art == Angabe.Art.ORT }
                Angabezeile(angabe, onKarte = link?.let { { oeffneKarte(kontext, it) } })
            }
        }
        Nebenknopf("Zurück zu den Aufträgen", onClick = { modell.zeigeAuftrag(null) }, modifier = Modifier.testTag("zurueck"))
    }
    modell.rueckfrage?.takeIf { it.auftragId == a.id }?.let { frage -> Rueckfragedialog(modell, frage.schritt) }
}

/**
 * Eine Angabe: kleine Bezeichnung über dem Wert. Mit [onKarte] (nur der Ort mit Koordinate,
 * LLH-2163) ist die Zeile ein Knopf: Wert in Bedienfarbe mit Kartenzeichen, Tippen öffnet die
 * Karten-App am Punkt.
 */
@Composable
private fun Angabezeile(angabe: Angabe, onKarte: (() -> Unit)? = null) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .then(
                if (onKarte != null) {
                    Modifier.clickable(role = Role.Button, onClickLabel = "In Karten öffnen", onClick = onKarte)
                } else {
                    Modifier
                },
            )
            .semantics(mergeDescendants = true) {}
            .testTag("angabe-${angabe.art.name.lowercase()}"),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            symbol(angabe.art)?.let {
                Icon(painterResource(it), contentDescription = null, tint = farbe.gedaempft, modifier = Modifier.size(16.dp))
            }
            Text(angabe.bezeichnung, style = Stil.klein, color = farbe.gedaempft)
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            Text(
                angabe.wert,
                modifier = Modifier.weight(1f),
                style = if (angabe.art == Angabe.Art.FRIST || angabe.art == Angabe.Art.ERTEILT) Stil.wert else Stil.text,
                color = if (onKarte != null) farbe.bedienText else farbe.text,
            )
            if (onKarte != null) {
                Icon(
                    painterResource(R.drawable.symbol_karte),
                    contentDescription = null,
                    tint = farbe.bedienText,
                    modifier = Modifier.size(20.dp).testTag("karte"),
                )
            }
        }
    }
}

/** Öffnet [link] (`geo:`) in der Karten-App; ohne passende App geschieht nichts, der Ort bleibt Text. */
private fun oeffneKarte(kontext: Context, link: String) {
    try {
        kontext.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)))
    } catch (_: ActivityNotFoundException) {
        // Keine Karten-App: der Ortstext steht ohnehin da.
    }
}

private fun symbol(art: Angabe.Art): Int? = when (art) {
    Angabe.Art.ORT -> R.drawable.symbol_ziel
    Angabe.Art.FRIST -> R.drawable.symbol_sanduhr
    Angabe.Art.ERTEILT -> R.drawable.symbol_uhr
    Angabe.Art.VERBINDUNG -> R.drawable.symbol_netz
    else -> null
}

/**
 * Eine eigene Empfängerzeile: an wen, der Stand, dann der nächste Schritt (Annehmen groß, Ablehnen
 * darunter; angenommen nur Erledigt). Nichts wird vorgemerkt (ADR-0111); ein gescheiterter Schritt nennt darunter,
 * was zu tun ist.
 */
@Composable
private fun Schrittzeile(modell: HelferModell, a: HelperTask, zeile: HelperTaskRecipient, zone: ZoneId) {
    val stand = Auftraege.zeilenstand(a, zeile)
    val knoepfe = Auftraege.knoepfe(stand)
    val gesperrt = modell.sendetGerade != null && modell.sendetGerade != zeile.id
    val sendet = modell.sendetGerade == zeile.id
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Karte {
            Wertzeile(
                "An",
                Auftraege.empfaengertext(zeile),
                if (zeile.kind == "person") R.drawable.symbol_person else if (zeile.kind == "vehicle") R.drawable.symbol_fahrzeug else R.drawable.symbol_einheit,
            )
            // Neu braucht keinen Stand: die Knöpfe sagen es.
            if (stand != Zeilenstand.NEU && stand != Zeilenstand.QUITTIERT && stand != Zeilenstand.AUFGEHOBEN) {
                Text(
                    Auftraege.standtext(a, zeile, zone),
                    modifier = Modifier.testTag("stand-${zeile.id}"),
                    style = Stil.kartentitel,
                    color = standfarbe(stand),
                )
                Auftraege.ablehnungsgrund(a, zeile)?.let {
                    Text(it, modifier = Modifier.testTag("grund-${zeile.id}"), style = Stil.text, color = farbe.text2)
                }
            }
        }
        knoepfe.forEach { schritt ->
            if (schritt == Zeilenschritt.ABLEHNEN) {
                Nebenknopf(
                    schritt.text,
                    onClick = { modell.waehle(a, zeile, schritt) },
                    modifier = Modifier.testTag("${schritt.wire}-${zeile.id}"),
                    farbe = farbe.alarmText,
                    enabled = !gesperrt && !sendet,
                )
            } else {
                Hauptknopf(
                    schritt.text,
                    onClick = { modell.waehle(a, zeile, schritt) },
                    modifier = Modifier.testTag("${schritt.wire}-${zeile.id}"),
                    rolle = Knopfrolle.NORMAL,
                    symbol = R.drawable.symbol_auftrag,
                    enabled = !gesperrt,
                    beschaeftigt = sendet,
                )
            }
        }
        modell.schrittFehler[zeile.id]?.let { text ->
            Hinweis(text, modifier = Modifier.testTag("quittung-fehler"), farbe = farbe.alarmText, flaeche = farbe.alarmFlaeche)
        }
    }
}

/** Rückfrage vor Ablehnen oder Erledigt: Titel, ein freies Feld, bestätigen oder abbrechen. */
@Composable
private fun Rueckfragedialog(modell: HelferModell, schritt: Zeilenschritt) {
    val frage = Auftraege.rueckfrage(schritt) ?: return
    val f = farbe
    AlertDialog(
        onDismissRequest = { modell.verwerfeRueckfrage() },
        modifier = Modifier.testTag("rueckfrage"),
        shape = eckig,
        title = { Text(frage.titel) },
        text = {
            OutlinedTextField(
                value = modell.rueckfrageText,
                onValueChange = { modell.aendereRueckfrage(it) },
                modifier = Modifier.fillMaxWidth().testTag("rueckfrage-feld"),
                textStyle = Stil.text,
                placeholder = { Text(frage.feld, style = Stil.text, color = f.gedaempft) },
                minLines = 3,
                shape = eckig,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = f.flaeche,
                    unfocusedContainerColor = f.flaeche,
                    focusedBorderColor = f.bedien,
                    unfocusedBorderColor = f.linieStark,
                    focusedTextColor = f.text,
                    unfocusedTextColor = f.text,
                    cursorColor = f.bedien,
                ),
            )
        },
        confirmButton = {
            TextButton(onClick = { modell.bestaetigeRueckfrage() }, modifier = Modifier.testTag("rueckfrage-bestaetigen")) {
                Text(frage.bestaetigen, color = if (schritt == Zeilenschritt.ABLEHNEN) f.alarmText else f.normalText)
            }
        },
        dismissButton = {
            TextButton(onClick = { modell.verwerfeRueckfrage() }, modifier = Modifier.testTag("rueckfrage-abbrechen")) {
                Text(Auftraege.ABBRECHEN)
            }
        },
    )
}

private fun HelferFarben.stand(stand: Zeilenstand): Color = when (stand) {
    Zeilenstand.NEU, Zeilenstand.QUITTIERT -> bedienText
    Zeilenstand.ANGENOMMEN, Zeilenstand.ERLEDIGT -> normalText
    Zeilenstand.ABGELEHNT -> achtungText
    Zeilenstand.AUFTRAG_ERLEDIGT -> gedaempft
    Zeilenstand.AUFGEHOBEN -> alarmText
}

@Composable
private fun standfarbe(stand: Zeilenstand): Color = farbe.stand(stand)

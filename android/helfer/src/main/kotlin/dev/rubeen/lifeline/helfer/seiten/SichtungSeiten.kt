package dev.rubeen.lifeline.helfer.seiten

import android.os.Build
import android.view.HapticFeedbackConstants
import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.SichtungsModell
import dev.rubeen.lifeline.helfer.SichtungsModell.Ansicht
import dev.rubeen.lifeline.helfer.SichtungsModell.Schritt
import dev.rubeen.lifeline.helfer.dienste.Sichtungspdf
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.LifelineFarbe
import dev.rubeen.lifeline.helferkern.NummerArt
import dev.rubeen.lifeline.helferkern.Paar
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Sichtungspatient
import dev.rubeen.lifeline.helferkern.Sichtungszaehler
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

// Sichtung am Handy (LLH-2446, Entwurf LLH-2443; Gegenstück zu `SichtungSeiten.swift` aus
// LLH-2445): Karte auf Willkommen und Zuhause, „Patient sichten“ (PAT-Nummer, Kategorie,
// gespeichert), Übersicht, Patient mit Verlauf, „Sichtung beenden“ und „Als PDF teilen“. Was gilt,
// entscheidet `Sichtungslage` im Kern; die Seiten zeigen nur an. Sie liegen als Vollbild-Ebene über
// jeder Phase der App (`SichtungEbene` in `Wurzel`), auch vor der Einrichtung (E1).

/** Fläche einer Kategorie aus den Tokens (`sichtungFlaeche*`); unverletzt und „nicht gesichtet“ neutral. */
@Composable
private fun flaeche(k: Sichtungskategorie?): Color = when (k) {
    Sichtungskategorie.SK1 -> token(LifelineFarbe.sichtungFlaecheSk1)
    Sichtungskategorie.SK2 -> token(LifelineFarbe.sichtungFlaecheSk2)
    Sichtungskategorie.SK3 -> token(LifelineFarbe.sichtungFlaecheSk3)
    Sichtungskategorie.SK4 -> token(LifelineFarbe.sichtungFlaecheSk4)
    Sichtungskategorie.TOT -> token(LifelineFarbe.sichtungFlaecheTot)
    Sichtungskategorie.UNVERLETZT, null -> farbe.flaeche2
}

/** Schrift auf der [flaeche] einer Kategorie (`sichtungSchrift*`). */
@Composable
private fun schrift(k: Sichtungskategorie?): Color = when (k) {
    Sichtungskategorie.SK1 -> token(LifelineFarbe.sichtungSchriftSk1)
    Sichtungskategorie.SK2 -> token(LifelineFarbe.sichtungSchriftSk2)
    Sichtungskategorie.SK3 -> token(LifelineFarbe.sichtungSchriftSk3)
    Sichtungskategorie.SK4 -> token(LifelineFarbe.sichtungSchriftSk4)
    Sichtungskategorie.TOT -> token(LifelineFarbe.sichtungSchriftTot)
    Sichtungskategorie.UNVERLETZT, null -> farbe.text
}

@Composable
private fun token(paar: Paar): Color = Color(if (isSystemInDarkTheme()) paar.nacht else paar.tag)

/** Uhrzeit „14:02“ in Ortszeit. */
private fun uhrzeit(t: Instant): String = UHRZEIT.format(t.atZone(ZoneId.systemDefault()))

private val UHRZEIT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/** Kategorie als kleines Schild („SK I“). */
@Composable
private fun Kategorieschild(k: Sichtungskategorie?, modifier: Modifier = Modifier, gross: Boolean = false) {
    Text(
        Anzeige.kategorie(k),
        modifier = modifier
            .widthIn(min = if (gross) 68.dp else 52.dp)
            .background(flaeche(k), eckig)
            .border(1.dp, token(LifelineFarbe.sichtungKante).copy(alpha = 0.25f), eckig)
            .padding(horizontal = Abstand.xs + 2.dp, vertical = if (gross) 6.dp else 3.dp),
        style = if (gross) Stil.augenbraue.copy(fontSize = 17.sp) else Stil.augenbraue,
        color = schrift(k),
        maxLines = 1,
        textAlign = TextAlign.Center,
    )
}

/** Zähler je Kategorie in zwei Reihen zu drei. */
@Composable
private fun Zaehlerraster(zaehler: Sichtungszaehler) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Sichtungskategorie.entries.chunked(3).forEach { reihe ->
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                reihe.forEach { k ->
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 64.dp)
                            .background(flaeche(k), eckig)
                            .border(1.dp, if (k == Sichtungskategorie.UNVERLETZT) farbe.linie else Color.Transparent, eckig)
                            .padding(vertical = Abstand.xs)
                            .semantics(mergeDescendants = true) {}
                            .testTag("zaehler-${k.wert}"),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Text("${zaehler[k]}", style = Stil.titel.copy(fontFamily = Stil.wert.fontFamily, fontSize = 28.sp), color = schrift(k))
                        Text(Anzeige.kategorie(k), style = Stil.augenbraue, color = schrift(k))
                    }
                }
            }
        }
    }
}

/** „nur auf diesem Handy“ mit Schloss. */
@Composable
private fun NurAufDiesemHandy() {
    Zeichenzeile(R.drawable.symbol_schloss, Anzeige.NUR_AUF_DIESEM_HANDY)
}

@Composable
private fun Zeichenzeile(@DrawableRes symbol: Int, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.xs)) {
        Icon(painterResource(symbol), contentDescription = null, tint = farbe.gedaempft, modifier = Modifier.size(14.dp))
        Text(text, style = Stil.klein, color = farbe.gedaempft)
    }
}

/**
 * Karte „Sichtung“ auf Willkommen und Zuhause: Zähler, Beginn, „nur auf diesem Handy“; ein Tipp
 * öffnet die Übersicht. Ohne Patienten nur der Knopf „Patient sichten“.
 */
@Composable
fun Sichtungskarte(sichtung: SichtungsModell, onSichten: () -> Unit) {
    val lage = sichtung.lage
    if (lage != null && lage.patienten.isNotEmpty()) {
        Karte(modifier = Modifier.testTag("sichtung-karte")) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button, onClickLabel = Anzeige.SICHTUNG) { sichtung.oeffnen() }
                    .testTag("sichtung-oeffnen"),
                verticalArrangement = Arrangement.spacedBy(Abstand.sm),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Augenbraue(Anzeige.SICHTUNG, modifier = Modifier.weight(1f))
                    Text("seit ${uhrzeit(lage.begonnen)}", style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily), color = farbe.gedaempft)
                    Icon(
                        painterResource(R.drawable.symbol_weiter_klein),
                        contentDescription = null,
                        tint = farbe.gedaempft,
                        modifier = Modifier.padding(start = Abstand.xs).size(16.dp),
                    )
                }
                Zaehlerraster(lage.zaehler)
                NurAufDiesemHandy()
            }
            Hauptknopf(Anzeige.PATIENT_SICHTEN, onClick = onSichten, modifier = Modifier.testTag("patient-sichten"), rolle = Knopfrolle.ALARM)
        }
    } else {
        Hauptknopf(
            Anzeige.PATIENT_SICHTEN,
            onClick = onSichten,
            modifier = Modifier.testTag("patient-sichten"),
            rolle = Knopfrolle.NEUTRAL,
            symbol = R.drawable.symbol_sichtung,
        )
    }
}

/**
 * Vollbild-Ebene der Sichtung über jeder Phase: Übersicht, Patient oder „Patient sichten“. Die
 * Zurück-Taste geht Schritt für Schritt zurück ([SichtungsModell.zurueck]). Ohne [kamera]
 * (Testzustand) ohne Kamera und ohne Rückfrage nach ihr.
 */
@Composable
fun SichtungEbene(sichtung: SichtungsModell, kamera: Boolean, onSichten: () -> Unit, seiteDarunter: Any? = null) {
    val ansicht = sichtung.ansicht ?: return
    // Der zuletzt angemeldete BackHandler gewinnt: wechselt die Seite darunter (Deeplink, Auftrag),
    // meldet sich die Ebene neu an und bleibt oben.
    key(seiteDarunter) { BackHandler { sichtung.zurueck() } }
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(farbe.grund)
            // Nichts geht durch die Ebene auf die Seite darunter.
            .pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }
            .testTag("sichtung"),
    ) {
        AnimatedContent(
            targetState = ansicht,
            transitionSpec = {
                if (targetState == Ansicht.SICHTEN) {
                    (slideInVertically { it / 4 } + fadeIn()) togetherWith fadeOut()
                } else {
                    fadeIn() togetherWith fadeOut()
                }
            },
            label = "sichtung",
        ) { seite ->
            when (seite) {
                Ansicht.SICHTEN -> SichtenSeite(sichtung, kamera)
                Ansicht.UEBERSICHT -> {
                    val offen = sichtung.offenerPatient?.let { id -> sichtung.lage?.patient(id) }
                    when {
                        offen != null && sichtung.nachsichtenFuer == offen.clientId -> NachsichtenSeite(sichtung, offen.clientId)
                        offen != null -> PatientSeite(sichtung, offen)
                        else -> SichtungUebersicht(sichtung, onSichten)
                    }
                }
            }
        }
    }
}

// Übersicht

@Composable
private fun SichtungUebersicht(sichtung: SichtungsModell, onSichten: () -> Unit) {
    val context = LocalContext.current
    val teilen: () -> Unit = {
        sichtung.lage?.let { lage ->
            try {
                val datei = Sichtungspdf.datei(context, lage.bericht(sichtung.jetzt()))
                context.startActivity(Sichtungspdf.teilen(context, datei))
            } catch (_: IOException) {
                sichtung.meldung = Anzeige.SICHTUNG_NICHT_GESPEICHERT
            }
        }
    }
    Seite(modifier = Modifier.testTag("sichtung-uebersicht")) {
        UebersichtKopf(sichtung, onTeilen = { teilen() })
        val lage = sichtung.lage ?: return@Seite
        Zaehlerraster(lage.zaehler)
        NurAufDiesemHandy()
        sichtung.meldung?.let { Hinweis(it) }
        Hauptknopf(Anzeige.PATIENT_SICHTEN, onClick = onSichten, modifier = Modifier.testTag("patient-sichten"), rolle = Knopfrolle.ALARM)
        if (lage.patienten.isEmpty()) {
            Text(Anzeige.KEINE_PATIENTEN, style = Stil.text, color = farbe.gedaempft)
        } else {
            Liste {
                lage.liste.forEachIndexed { i, p ->
                    if (i > 0) Trennlinie()
                    Patientenzeile(p, onClick = { sichtung.offenerPatient = p.clientId })
                }
            }
        }
        Text(Anzeige.FRIST_HINWEIS, style = Stil.klein, color = farbe.gedaempft)
    }
    if (sichtung.beendenFragen) {
        AlertDialog(
            onDismissRequest = { sichtung.beendenFragen = false },
            shape = eckig,
            title = { Text(Anzeige.BEENDEN_FRAGE) },
            text = { Text(Anzeige.BEENDEN_TEXT) },
            confirmButton = {
                TextButton(onClick = { sichtung.beenden() }, modifier = Modifier.testTag("beenden-loeschen")) {
                    Text(Anzeige.LOESCHEN, color = farbe.alarmText)
                }
            },
            dismissButton = {
                TextButton(onClick = { sichtung.beendenFragen = false }, modifier = Modifier.testTag("beenden-abbrechen")) {
                    Text(Anzeige.ABBRECHEN)
                }
            },
        )
    }
}

/** Kopf der Übersicht: Schließen, „Sichtung“ mit Stand, Menü (PDF, beenden). */
@Composable
private fun UebersichtKopf(sichtung: SichtungsModell, onTeilen: () -> Unit) {
    var offen by remember { mutableStateOf(false) }
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Eckknopf(R.drawable.symbol_schliessen, Anzeige.SCHLIESSEN, onClick = { sichtung.schliessen() }, modifier = Modifier.testTag("sichtung-schliessen"))
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Seitentitel(Anzeige.SICHTUNG)
            sichtung.lage?.let { lage ->
                Text(
                    "${Anzeige.patientenAnzahl(lage.patienten.size)} · seit ${uhrzeit(lage.begonnen)}",
                    modifier = Modifier.testTag("sichtung-stand"),
                    style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily),
                    color = farbe.gedaempft,
                    maxLines = 1,
                )
            }
        }
        Box {
            Eckknopf(R.drawable.symbol_menue, Anzeige.MENUE, onClick = { offen = true }, modifier = Modifier.testTag("sichtung-menue"))
            DropdownMenu(
                expanded = offen,
                onDismissRequest = { offen = false },
                shape = eckig,
                containerColor = farbe.flaeche,
                border = BorderStroke(1.dp, farbe.linieStark),
            ) {
                if (sichtung.hatPatienten) {
                    Menueeintrag(R.drawable.symbol_teilen, Anzeige.ALS_PDF_TEILEN, farbe.text, "als-pdf-teilen") {
                        offen = false
                        onTeilen()
                    }
                }
                Menueeintrag(R.drawable.symbol_loeschen, Anzeige.SICHTUNG_BEENDEN, farbe.alarmText, "sichtung-beenden") {
                    offen = false
                    sichtung.beendenFragen = true
                }
            }
        }
    }
}

@Composable
private fun Menueeintrag(@DrawableRes symbol: Int, text: String, schrift: Color, kennung: String, onClick: () -> Unit) {
    DropdownMenuItem(
        text = { Text(text, style = Stil.text, color = schrift) },
        leadingIcon = { Icon(painterResource(symbol), contentDescription = null, tint = schrift, modifier = Modifier.size(20.dp)) },
        onClick = onClick,
        modifier = Modifier.testTag(kennung),
    )
}

@Composable
private fun Patientenzeile(p: Sichtungspatient, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = Abstand.steuer + 4.dp)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = Abstand.md, vertical = Abstand.xs)
            .semantics(mergeDescendants = true) {}
            .testTag("patient-${p.nummer}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Abstand.sm),
    ) {
        Kategorieschild(p.kategorie)
        Column(modifier = Modifier.weight(1f)) {
            Text(p.nummer, style = Stil.wert, color = farbe.text)
            if (p.isNachgesichtet) Text(Anzeige.NACHGESICHTET, style = Stil.klein, color = farbe.gedaempft)
        }
        Text(uhrzeit(p.geaendert), style = Stil.klein.copy(fontFamily = Stil.wert.fontFamily), color = farbe.gedaempft)
        Icon(painterResource(R.drawable.symbol_weiter_klein), contentDescription = null, tint = farbe.gedaempft, modifier = Modifier.size(16.dp))
    }
}

// Patient sichten

/**
 * „Patient sichten“: PAT-Nummer (Scanner, Eingabe, „Ohne Tasche“) → Kategorie → gespeichert; nach
 * dem Speichern ist der Scanner sofort für den nächsten Patienten offen (E2).
 */
@Composable
private fun SichtenSeite(sichtung: SichtungsModell, kamera: Boolean) {
    // Nummer und Notiz nur im Speicher, nie im Instanzzustand (Bundle): beim Neuaufbau sichert
    // onDispose die Notiz in die Ablage, und sie kommt von dort zurück.
    val schritt = sichtung.schritt
    var eingabe by remember { mutableStateOf("") }
    var notiz by remember {
        mutableStateOf((schritt as? Schritt.Gespeichert)?.let { sichtung.lage?.patient(it.clientId)?.notiz }.orEmpty())
    }
    val aktuelleNotiz by rememberUpdatedState(notiz)
    val sichereNotiz: () -> Unit = {
        (sichtung.schritt as? Schritt.Gespeichert)?.let { sichtung.notiz(it.clientId, aktuelleNotiz) }
    }

    // Wechsel des Schritts: die Notiz des letzten Patienten sichern, die des neuen laden.
    var vorher by remember { mutableStateOf(schritt) }
    LaunchedEffect(schritt) {
        val alt = vorher
        if (alt == schritt) return@LaunchedEffect
        if (alt is Schritt.Gespeichert) sichtung.notiz(alt.clientId, notiz)
        notiz = (schritt as? Schritt.Gespeichert)?.let { sichtung.lage?.patient(it.clientId)?.notiz }.orEmpty()
        eingabe = ""
        vorher = schritt
    }
    // Zurück-Taste oder „Fertig“: was in der Notiz steht, bleibt.
    DisposableEffect(Unit) { onDispose { sichereNotiz() } }

    // Haptik beim Speichern eines Patienten.
    val ansicht = LocalView.current
    val anzahl = sichtung.lage?.patienten?.size ?: 0
    var gezaehlt by remember { mutableIntStateOf(anzahl) }
    LaunchedEffect(anzahl) {
        if (anzahl > gezaehlt) {
            ansicht.performHapticFeedback(
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.LONG_PRESS,
            )
        }
        gezaehlt = anzahl
    }

    Seite(modifier = Modifier.testTag("sichten")) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            if (schritt is Schritt.Kategorie) {
                Eckknopf(R.drawable.symbol_zurueck, Anzeige.ZURUECK, onClick = { sichtung.schritt = Schritt.Nummer }, modifier = Modifier.testTag("zurueck"))
            }
            Seitentitel(Anzeige.PATIENT_SICHTEN, modifier = Modifier.weight(1f), stil = Stil.titel.copy(fontSize = 28.sp, lineHeight = 32.sp))
            Verweis(
                Anzeige.FERTIG,
                onClick = {
                    sichereNotiz()
                    sichtung.sichtenFertig()
                },
                modifier = Modifier.testTag("sichten-fertig"),
            )
        }
        sichtung.meldung?.let { Hinweis(it) }
        when (schritt) {
            Schritt.Nummer -> Nummerwahl(sichtung, kamera, eingabe, onEingabe = { eingabe = it })
            is Schritt.Kategorie -> Kategoriewahl(sichtung, schritt.nummer)
            is Schritt.Gespeichert -> {
                Gespeichert(sichtung, schritt.clientId, notiz, onNotiz = { notiz = it }, onSichern = sichereNotiz)
                // Eine schon gesichtete Nummer öffnet den Patienten: die Notiz vorher sichern.
                Nummerwahl(sichtung, kamera, eingabe, onEingabe = { eingabe = it }, vorher = sichereNotiz)
            }
        }
    }
}

/** Scanner, Eingabe der PAT-Nummer und „Ohne Tasche“. */
@Composable
private fun Nummerwahl(
    sichtung: SichtungsModell,
    kamera: Boolean,
    eingabe: String,
    onEingabe: (String) -> Unit,
    vorher: () -> Unit = {},
) {
    val nummer: (String) -> Unit = {
        vorher()
        sichtung.nummer(it)
    }
    val weiter = { if (eingabe.isNotBlank()) nummer(eingabe) }
    // Der Leser meldet je Lauf einen Code; nach jeder Nummer beginnt er neu.
    key(sichtung.scanRunde) {
        Kamerasucher(
            hinweis = Anzeige.PAT_NUMMER_HINWEIS,
            onGefunden = nummer,
            kamera = kamera,
            modifier = Modifier.height(240.dp).testTag("scanner"),
            formate = TASCHENFORMATE,
            ausweg = "Oder die Nummer eintippen.",
            // Flach wie ein Barcode, über dem Hinweis.
            rahmen = DpSize(260.dp, 120.dp),
            rahmenVersatz = 28.dp,
        )
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        OutlinedTextField(
            value = eingabe,
            onValueChange = onEingabe,
            modifier = Modifier.weight(1f).testTag("pat-nummer"),
            textStyle = Stil.wert,
            placeholder = { Text(Anzeige.PAT_NUMMER, style = Stil.wert, color = farbe.gedaempft) },
            singleLine = true,
            shape = eckig,
            keyboardOptions = KeyboardOptions(
                capitalization = KeyboardCapitalization.Characters,
                autoCorrectEnabled = false,
                keyboardType = KeyboardType.Ascii,
                imeAction = ImeAction.Next,
            ),
            keyboardActions = KeyboardActions(onNext = { weiter() }),
            colors = feldfarben(),
        )
        Hauptknopf(
            Anzeige.WEITER,
            onClick = weiter,
            modifier = Modifier.widthIn(max = 120.dp).testTag("nummer-weiter"),
            enabled = eingabe.isNotBlank(),
        )
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = Abstand.steuer + 4.dp)
            .border(1.dp, farbe.linieStark, eckig)
            .clickable(role = Role.Button) { sichtung.ohneTasche() }
            .padding(horizontal = Abstand.md)
            .semantics(mergeDescendants = true) {}
            .testTag("ohne-tasche"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(Anzeige.OHNE_TASCHE, modifier = Modifier.weight(1f), style = Stil.kartentitel, color = farbe.text)
        Text(sichtung.naechsteVorlaeufigeNummer, style = Stil.wert, color = farbe.gedaempft)
    }
    Zeichenzeile(R.drawable.symbol_ortung, Anzeige.STANDORT_MIT)
}

/** Kategoriewahl: ein Tipp speichert. */
@Composable
private fun Kategoriewahl(sichtung: SichtungsModell, nummer: String?) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Augenbraue(if (nummer == null) Anzeige.OHNE_TASCHE else Anzeige.PAT_NUMMER)
        Text(
            nummer ?: sichtung.naechsteVorlaeufigeNummer,
            modifier = Modifier.testTag("sichten-nummer"),
            style = Stil.zustand.copy(fontFamily = Stil.wert.fontFamily, fontSize = 36.sp, lineHeight = 40.sp),
            color = farbe.text,
        )
    }
    Kategorieflaechen { sichtung.erfasse(it) }
    Verweis(
        Anzeige.NICHT_GESICHTET,
        onClick = { sichtung.erfasse(null) },
        modifier = Modifier.fillMaxWidth().testTag("nicht-gesichtet"),
        farbe = farbe.gedaempft,
    )
}

/** Quittung des letzten Patienten mit Notiz. */
@Composable
private fun Gespeichert(sichtung: SichtungsModell, clientId: String, notiz: String, onNotiz: (String) -> Unit, onSichern: () -> Unit) {
    val p = sichtung.lage?.patient(clientId) ?: return
    val fokus = LocalFocusManager.current
    Karte(modifier = Modifier.testTag("gespeichert")) {
        Row(
            modifier = Modifier.semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Abstand.sm),
        ) {
            Icon(painterResource(R.drawable.symbol_haken), contentDescription = null, tint = farbe.normalText, modifier = Modifier.size(20.dp))
            Text(p.nummer, style = Stil.wert, color = farbe.text)
            Kategorieschild(p.kategorie)
            Spacer(Modifier.weight(1f))
            Text(Anzeige.GESPEICHERT, style = Stil.klein, color = farbe.normalText)
        }
        Notizfeld(
            notiz,
            onNotiz,
            beispiel = Anzeige.NOTIZ_ZU + p.nummer,
            zeilen = 3,
            kennung = "notiz",
            onSichern = onSichern,
            onFertig = {
                onSichern()
                fokus.clearFocus()
            },
        )
    }
}

/** Die sechs Flächen SK I–IV, tot, unverletzt (E3), zwei Spalten, groß genug für Handschuhe. */
@Composable
private fun Kategorieflaechen(onWahl: (Sichtungskategorie) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Sichtungskategorie.entries.chunked(2).forEach { reihe ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                reihe.forEach { k ->
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 96.dp)
                            .background(flaeche(k), eckig)
                            .border(1.dp, if (k == Sichtungskategorie.UNVERLETZT) farbe.linieStark else Color.Transparent, eckig)
                            .clickable(role = Role.Button) { onWahl(k) }
                            .padding(Abstand.sm)
                            .semantics(mergeDescendants = true) {}
                            .testTag("kategorie-${k.wert}"),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Text(Anzeige.kategorie(k), style = Stil.titel.copy(fontSize = 28.sp, lineHeight = 32.sp), color = schrift(k))
                        Text(Anzeige.kategorieText(k), style = Stil.klein, color = schrift(k), textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
}

// Patient

/** Patient: Nummer, Kategorie, „Nachsichten“, Verlauf, Notiz, Fundort, gesichtet von. */
@Composable
private fun PatientSeite(sichtung: SichtungsModell, p: Sichtungspatient) {
    var notiz by remember(p.clientId) { mutableStateOf(p.notiz.orEmpty()) }
    val aktuelleNotiz by rememberUpdatedState(notiz)
    val speichere = { sichtung.notiz(p.clientId, aktuelleNotiz) }
    DisposableEffect(p.clientId) { onDispose { speichere() } }
    val fokus = LocalFocusManager.current

    Seite(modifier = Modifier.testTag("sichtung-patient")) {
        Zurueckzeile(Anzeige.SICHTUNG) {
            speichere()
            sichtung.offenerPatient = null
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Augenbraue(if (p.art == NummerArt.PAT) Anzeige.PAT_NUMMER else Anzeige.OHNE_TASCHE)
                Text(
                    p.nummer,
                    modifier = Modifier.testTag("patient-nummer"),
                    style = Stil.zustand.copy(fontFamily = Stil.wert.fontFamily, fontSize = 36.sp, lineHeight = 40.sp),
                    color = farbe.text,
                )
            }
            Kategorieschild(p.kategorie, gross = true)
        }
        sichtung.meldung?.let { Hinweis(it) }
        Hauptknopf(Anzeige.NACHSICHTEN, onClick = { sichtung.nachsichtenFuer = p.clientId }, modifier = Modifier.testTag("nachsichten"))
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Augenbraue(Anzeige.VERLAUF)
            Liste(Modifier.testTag("verlauf")) {
                val verlauf = p.verlauf
                verlauf.forEachIndexed { i, s ->
                    if (i > 0) Trennlinie()
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .heightIn(min = 44.dp)
                            .padding(horizontal = Abstand.md)
                            .semantics(mergeDescendants = true) {},
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(Abstand.sm),
                    ) {
                        Text(uhrzeit(s.zeitpunkt), style = Stil.wert, color = farbe.gedaempft)
                        Kategorieschild(s.kategorie)
                        Spacer(Modifier.weight(1f))
                        Text(if (i == verlauf.lastIndex) Anzeige.ERSTSICHTUNG else Anzeige.NACHGESICHTET, style = Stil.klein, color = farbe.gedaempft)
                    }
                }
            }
        }
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Augenbraue(Anzeige.NOTIZ)
            Notizfeld(
                notiz,
                onNotiz = { notiz = it },
                beispiel = Anzeige.NOTIZ,
                zeilen = 4,
                kennung = "patient-notiz",
                onSichern = speichere,
                onFertig = {
                    speichere()
                    fokus.clearFocus()
                },
            )
        }
        Karte {
            Wertzeile(Anzeige.FUNDORT, fundort(p.fundort), symbol = R.drawable.symbol_ortung, wertStil = Stil.klein.copy(fontFamily = Stil.wert.fontFamily))
            p.gesichtetVon?.let { von ->
                Trennlinie()
                Text("${Anzeige.GESICHTET_VON}$von · ${uhrzeit(p.erfasst)}", style = Stil.klein, color = farbe.gedaempft)
            }
        }
    }
}

/** „Nachsichten“: die Flächen; ein Tipp speichert und führt zurück zum Patienten. */
@Composable
private fun NachsichtenSeite(sichtung: SichtungsModell, clientId: String) {
    Seite(modifier = Modifier.testTag("nachsichten-seite")) {
        Zurueckzeile(Anzeige.NACHSICHTEN) { sichtung.nachsichtenFuer = null }
        Kategorieflaechen { sichtung.nachsichten(clientId, it) }
    }
}

@Composable
private fun Zurueckzeile(titel: String, onZurueck: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
        Eckknopf(R.drawable.symbol_zurueck, Anzeige.ZURUECK, onClick = onZurueck, modifier = Modifier.testTag("zurueck"))
        Augenbraue(titel)
    }
}

/** Mehrzeiliges Feld für die Notiz; sichert, wenn es den Fokus verliert. */
@Composable
private fun Notizfeld(
    wert: String,
    onNotiz: (String) -> Unit,
    beispiel: String,
    zeilen: Int,
    kennung: String,
    onSichern: () -> Unit,
    onFertig: () -> Unit,
) {
    var hatteFokus by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = wert,
        // Kürzen und Leerraum ordnet der Kern (`Sichtungslage.setzeNotiz`).
        onValueChange = onNotiz,
        modifier = Modifier
            .fillMaxWidth()
            .onFocusChanged { f ->
                if (hatteFokus && !f.isFocused) onSichern()
                hatteFokus = f.isFocused
            }
            .testTag(kennung),
        textStyle = Stil.text,
        placeholder = { Text(beispiel, style = Stil.text, color = farbe.gedaempft) },
        minLines = 1,
        maxLines = zeilen,
        shape = eckig,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onFertig() }),
        colors = feldfarben(),
    )
}

@Composable
private fun feldfarben() = OutlinedTextFieldDefaults.colors(
    focusedContainerColor = farbe.flaeche,
    unfocusedContainerColor = farbe.flaeche,
    focusedBorderColor = farbe.bedien,
    unfocusedBorderColor = farbe.linieStark,
    focusedTextColor = farbe.text,
    unfocusedTextColor = farbe.text,
    cursorColor = farbe.bedien,
)

/** Fundort „52.3712 · 9.7361  ± 6 m“ oder „ohne Standort“. */
internal fun fundort(f: Fundort?): String {
    f ?: return Anzeige.OHNE_FUNDORT
    val lage = String.format(Locale.ROOT, "%.4f · %.4f", f.lat, f.lon)
    val g = f.genauigkeitM ?: return lage
    return "$lage  ± ${g.toLong()} m"
}

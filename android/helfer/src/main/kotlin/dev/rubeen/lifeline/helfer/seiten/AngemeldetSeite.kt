package dev.rubeen.lifeline.helfer.seiten

import android.view.HapticFeedbackConstants
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.Verbindungsstand
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Auftraege
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Ruhegrund
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * Bildschirm 4 „Angemeldet“ (Spec „Bildschirme“): große Anzeige „Ortung an“ mit Ziel, Alter der
 * letzten Sendung und Verbindungszustand, darunter der Bereich „Aufträge“ (ADR-0111, auch pausiert
 * und in der Ruhe), „Frei“ ohne Auftrag (LLH-2156, auch in der Ruhe, nicht solange ein eigener
 * Auftrag angenommen ist), „Pausieren“/„Fortsetzen“, „Abmelden“. In der Ruhe ([Phase.Ruht])
 * „Angemeldet – Ortung ruht“ mit dem Grund, „Frei“ und „Ich bin raus“.
 */
@Composable
fun AngemeldetSeite(modell: HelferModell, onFortsetzen: () -> Unit, onOrtungStarten: () -> Unit, onEinstellungen: () -> Unit) {
    val pausiert = modell.phase == Phase.Pausiert
    val ruhegrund = (modell.phase as? Phase.Ruht)?.grund
    val jetzt = modell.jetzt
    val ansicht = LocalView.current
    // Haptik beim Wechsel zwischen „an“ und „pausiert“, nicht beim ersten Zeigen.
    var vorher by remember { mutableStateOf(pausiert) }
    LaunchedEffect(pausiert) {
        if (pausiert != vorher) ansicht.performHapticFeedback(HapticFeedbackConstants.CONTEXT_CLICK)
        vorher = pausiert
    }

    Seite {
        Seitenkopf(untertitel = modell.servername)
        if (ruhegrund != null) {
            Zustandsbuehne(
                augenbraue = modell.einsatzname,
                zustand = Ruhegrund.TITEL,
                erklaerung = ruhegrund.text,
                farbe = farbe.achtung,
                flaeche = farbe.achtungFlaeche,
                pulsiert = false,
            )
        } else if (pausiert) {
            Zustandsbuehne(
                augenbraue = modell.einsatzname,
                zustand = Anzeige.ORTUNG_PAUSIERT,
                erklaerung = Anzeige.ORTUNG_PAUSIERT_TEXT,
                farbe = farbe.achtung,
                flaeche = farbe.achtungFlaeche,
                pulsiert = false,
            )
        } else if (!modell.ortungGewuenscht) {
            // Ohne „Mich orten lassen“: angemeldet, Aufträge kommen, keine Position (LLH-2394).
            Zustandsbuehne(
                augenbraue = modell.einsatzname,
                zustand = Anzeige.ANGEMELDET,
                erklaerung = Anzeige.ANGEMELDET_TEXT,
                farbe = farbe.normal,
                flaeche = farbe.normalFlaeche,
                pulsiert = false,
            )
        } else {
            Zustandsbuehne(
                augenbraue = modell.einsatzname,
                zustand = Anzeige.ORTUNG_AN,
                erklaerung = Anzeige.ORTUNG_AN_TEXT,
                farbe = farbe.normal,
                flaeche = farbe.normalFlaeche,
                pulsiert = modell.ortungLaeuft,
            )
        }
        Karte {
            Wertzeile(Anzeige.ZIEL, modell.zielname, R.drawable.symbol_ziel)
            modell.zustand?.person?.let { Wertzeile(Anzeige.ALS_PERSON, it.name, R.drawable.symbol_person) }
            if (modell.ortungGewuenscht) {
                Wertzeile(
                    Anzeige.LETZTE_SENDUNG,
                    modell.letzteSendung?.let { Anzeige.alter(Duration.between(it, jetzt).seconds) } ?: Anzeige.NOCH_KEINE,
                    R.drawable.symbol_uhr,
                    modifier = Modifier.testTag("letzte-sendung"),
                    wertStil = Stil.wert,
                )
            }
            when (modell.verbindungsstand) {
                Verbindungsstand.UNBEKANNT -> Wertzeile(Anzeige.VERBINDUNG, Anzeige.VERBINDUNG_PRUEFEN, R.drawable.symbol_netz)
                Verbindungsstand.VERBUNDEN -> Wertzeile(Anzeige.VERBINDUNG, Anzeige.VERBUNDEN, R.drawable.symbol_netz)
                Verbindungsstand.WIEDERHOLT -> {
                    val sekunden = modell.naechsterVersuch?.let { Duration.between(jetzt, it).seconds.coerceAtLeast(0) }
                    Wertzeile(
                        Anzeige.VERBINDUNG,
                        if (sekunden == null) Anzeige.OHNE_NETZ else "${Anzeige.OHNE_NETZ_VERSUCH} in $sekunden s",
                        R.drawable.symbol_kein_netz,
                        wertFarbe = farbe.achtungText,
                    )
                }
            }
            modell.zustand?.ablauf(Instant.now())?.let { ablauf ->
                Wertzeile(Anzeige.ANGEMELDET_BIS, UHRZEIT.format(ablauf.atZone(ZoneId.systemDefault())), R.drawable.symbol_sanduhr)
            }
        }
        AuftraegeBereich(modell)
        OrtungsHinweise(modell, onOrtungStarten, onEinstellungen)
        modell.meldung?.let { Hinweis(it) }
        UpdateHinweis(modell, gekoppelt = true)
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            if (Auftraege.freiSichtbar(modell.auftraege)) {
                Hauptknopf(
                    Auftraege.FREI,
                    onClick = { modell.frei() },
                    modifier = Modifier.testTag("frei"),
                    rolle = Knopfrolle.NORMAL,
                    symbol = R.drawable.symbol_haken,
                    beschaeftigt = modell.freiSendet,
                )
                modell.freiStand?.let {
                    Text(
                        it,
                        style = Stil.text,
                        color = if (it.startsWith(Auftraege.FREI_GEMELDET)) farbe.text2 else farbe.achtungText,
                        modifier = Modifier.testTag("frei-stand"),
                    )
                }
            }
            // In der Ruhe (die App prüft selbst) und ohne Ortung gibt es nichts zu pausieren.
            val pausierbar = ruhegrund == null && modell.ortungGewuenscht
            if (pausierbar && pausiert) {
                Hauptknopf(
                    Anzeige.FORTSETZEN,
                    onClick = onFortsetzen,
                    modifier = Modifier.testTag("fortsetzen"),
                    rolle = Knopfrolle.NORMAL,
                    symbol = R.drawable.symbol_weiter,
                    beschaeftigt = modell.beschaeftigt,
                )
            } else if (pausierbar) {
                Hauptknopf(
                    Anzeige.PAUSIEREN,
                    onClick = { modell.pausieren() },
                    modifier = Modifier.testTag("pausieren"),
                    rolle = Knopfrolle.NEUTRAL,
                    symbol = R.drawable.symbol_pause,
                    beschaeftigt = modell.beschaeftigt,
                )
            }
            Nebenknopf(
                Anzeige.ICH_BIN_RAUS,
                onClick = { modell.rausFragen = true },
                modifier = Modifier.testTag("raus"),
                farbe = farbe.alarmText,
                enabled = !modell.beschaeftigt,
            )
        }
    }
    if (modell.rausFragen) RausDialog(modell)
}

/** Rückfrage „Ich bin raus?“ (Seite 6b im Seitenentwurf): „Ich bin raus“ in Alarmrot, „Weiter dabei“. */
@Composable
fun RausDialog(modell: HelferModell) {
    Dialog(onDismissRequest = { modell.rausFragen = false }, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            modifier = Modifier
                .padding(horizontal = Abstand.rinne + Abstand.sm)
                .widthIn(max = 420.dp)
                .fillMaxWidth()
                .background(farbe.flaeche, eckig)
                .border(1.dp, farbe.linieStark, eckig)
                .padding(Abstand.lg)
                .semantics { paneTitle = Anzeige.RAUS_FRAGE }
                .testTag("raus-dialog"),
            verticalArrangement = Arrangement.spacedBy(Abstand.sm + 6.dp),
        ) {
            Seitentitel(Anzeige.RAUS_FRAGE, stil = Stil.titel.copy(fontSize = 26.sp, lineHeight = 30.sp))
            Text(Anzeige.RAUS_TEXT, style = Stil.text, color = farbe.text2)
            Column(modifier = Modifier.padding(top = Abstand.xs), verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
                Hauptknopf(
                    Anzeige.ICH_BIN_RAUS,
                    onClick = { modell.raus() },
                    modifier = Modifier.testTag("raus-ja"),
                    rolle = Knopfrolle.ALARM,
                )
                Nebenknopf(Anzeige.WEITER_DABEI, onClick = { modell.rausFragen = false }, modifier = Modifier.testTag("raus-nein"))
            }
        }
    }
}

private val UHRZEIT: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

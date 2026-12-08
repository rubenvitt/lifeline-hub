package dev.rubeen.lifeline.helfer.seiten

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige

/**
 * Seite 2 „Heimat“ (Seitenentwurf LLH-2394): „Org-QR scannen“ mit dem Sucher über die freie Fläche,
 * darunter „Bild wählen“ (QR-Code aus einem Bild, LLH-2530) und „Adresse eingeben“. Ein Org-QR
 * beantragt die Freischaltung, ein Einsatz-QR führt gleich zum Anmelden; Adresse mit Org-Code gilt
 * wie der Org-QR, die Adresse allein speichert die Heimat ohne Freischaltung. Zurück führt bei der
 * Ersteinrichtung zum Willkommen, sonst nach Zuhause (Kern).
 */
@Composable
fun HeimatSeite(modell: HelferModell) {
    // Während der Antrag läuft, bleibt die Seite (das Modell nimmt Zurück dann nicht an).
    BackHandler { modell.zurueck() }
    var adresse by rememberSaveable { mutableStateOf(false) }
    // Nach einem abgewiesenen Code liest der Sucher neu.
    var versuch by rememberSaveable { mutableIntStateOf(0) }
    val bildWaehlen = rememberBildwahl { texte -> if (!modell.heimatAusBild(texte)) versuch += 1 }
    VolleSeite(abstand = Abstand.md + 4.dp) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            Eckknopf(
                R.drawable.symbol_zurueck,
                Anzeige.ZURUECK,
                onClick = { modell.zurueck() },
                modifier = Modifier.testTag("zurueck"),
                enabled = !modell.beschaeftigt,
            )
            Augenbraue(Anzeige.HEIMAT)
        }
        Seitentitel(Anzeige.ORG_QR_SCANNEN, stil = Stil.titel.copy(fontSize = 34.sp, lineHeight = 39.sp))
        key(versuch, modell.meldung) {
            Kamerasucher(
                hinweis = Anzeige.ORG_QR,
                onGefunden = { text -> if (!modell.heimatGescannt(text)) versuch += 1 },
                kamera = modell.isEcht && !modell.beschaeftigt,
                ausweg = "Oder „${Anzeige.BILD_WAEHLEN}“ oder „${Anzeige.ADRESSE_EINGEBEN}“.",
                modifier = Modifier.weight(1f).heightIn(min = 300.dp),
            )
        }
        if (modell.beschaeftigt) {
            Text(Anzeige.FREISCHALTUNG_WIRD_BEANTRAGT, style = Stil.klein, color = farbe.gedaempft)
        }
        modell.meldung?.let { Hinweis(it) }
        Nebenknopf(
            Anzeige.BILD_WAEHLEN,
            onClick = {
                modell.meldung = null
                bildWaehlen()
            },
            modifier = Modifier.testTag("bild-waehlen"),
            enabled = !modell.beschaeftigt,
        )
        Nebenknopf(
            Anzeige.ADRESSE_EINGEBEN,
            onClick = {
                modell.meldung = null
                adresse = true
            },
            modifier = Modifier.testTag("adresse-eingeben"),
            enabled = !modell.beschaeftigt,
        )
    }
    if (adresse) AdresseEingeben(modell, fertig = { adresse = false })
}

/**
 * „Adresse eingeben“: mit Org-Code wie der Org-QR (LLH-2530), ohne nur die Heimat, ohne Freischaltung;
 * dann bleibt der Einsatz-QR.
 */
@Composable
internal fun AdresseEingeben(modell: HelferModell, fertig: () -> Unit, adresse: String = "", orgCode: String = "") {
    // `adresse` und `orgCode` füllen den Dialog nur für die Bilder vor (EinrichtungOhneKameraTest).
    var text by rememberSaveable { mutableStateOf(adresse) }
    var code by rememberSaveable { mutableStateOf(orgCode) }
    val uebernehmen = {
        val gilt = if (code.isBlank()) modell.adresseEingegeben(text) else modell.orgEingegeben(text, code)
        if (gilt) fertig()
    }
    Formulardialog(
        titel = Anzeige.ADRESSE_EINGEBEN,
        text = Anzeige.ADRESSE_TEXT,
        onAbbrechen = {
            modell.meldung = null
            fertig()
        },
        bestaetigen = Anzeige.WEITER,
        onBestaetigen = uebernehmen,
        enabled = text.isNotBlank(),
    ) {
        Eingabefeld(
            titel = Anzeige.ADRESSE,
            wert = text,
            onWert = { text = it },
            kennung = "adresse",
            beispiel = "hub.example.org",
            mono = true,
            tastatur = KeyboardOptions(keyboardType = KeyboardType.Uri, autoCorrectEnabled = false, imeAction = ImeAction.Next),
        )
        Eingabefeld(
            titel = Anzeige.ORG_CODE,
            wert = code,
            onWert = { code = it },
            kennung = "org-code",
            beispiel = "K7RM4QX2",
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

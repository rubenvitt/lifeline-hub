package dev.rubeen.lifeline.helfer.seiten

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Profil

/**
 * Seite 3 „Profil“ (Seitenentwurf LLH-2394): Name, Qualifikationen (mit Katalog Suche und Häkchen,
 * sonst freie Eingabe) und Telefon, nur auf diesem Handy. Bei der Ersteinrichtung ohne Zurück-Knopf;
 * die Zurück-Geste führt dort zur Heimat (Kern), nicht aus der App.
 */
@Composable
fun ProfilSeite(modell: HelferModell) {
    val ersteinrichtung = (modell.phase as? Phase.ProfilBearbeiten)?.ersteinrichtung ?: false
    BackHandler { modell.zurueck() }
    val vorher = modell.profil
    var name by rememberSaveable { mutableStateOf(vorher?.name.orEmpty()) }
    var qualifikationen by rememberSaveable { mutableStateOf(vorher?.qualifikationen.orEmpty()) }
    var telefon by rememberSaveable { mutableStateOf(vorher?.telefon.orEmpty()) }

    VolleSeite(abstand = Abstand.md + 2.dp) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            if (!ersteinrichtung) {
                Eckknopf(R.drawable.symbol_zurueck, Anzeige.ZURUECK, onClick = { modell.zurueck() }, modifier = Modifier.testTag("zurueck"))
            }
            Augenbraue(Anzeige.PROFIL)
        }
        Seitentitel(Anzeige.PROFIL_FRAGE, stil = Stil.titel.copy(fontSize = 34.sp, lineHeight = 39.sp))
        NameFeld(name, onWert = { name = it })
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Augenbraue(Anzeige.QUALIFIKATIONEN)
            QualifikationenWahl(modell.katalog, qualifikationen, onAendern = { qualifikationen = it })
        }
        TelefonFeld(telefon, onWert = { telefon = it })
        Spacer(Modifier.weight(1f))
        modell.meldung?.let { Hinweis(it) }
        Text(Anzeige.PROFIL_HINWEIS, style = Stil.klein, color = farbe.text2)
        Hauptknopf(
            Anzeige.SPEICHERN,
            onClick = { modell.profilSpeichern(Profil(name, qualifikationen, telefon.ifBlank { null })) },
            modifier = Modifier.testTag("speichern"),
            enabled = name.isNotBlank(),
            beschaeftigt = modell.beschaeftigt,
        )
    }
}

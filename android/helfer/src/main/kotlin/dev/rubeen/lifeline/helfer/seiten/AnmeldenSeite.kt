package dev.rubeen.lifeline.helfer.seiten

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.ZielOption

/**
 * „Anmelden“ nach einem Einsatz-QR (Spec „Bildschirme“, Seitenentwurf LLH-2394): das Profil (auf dem
 * eigenen Handy zum Lesen, sonst die Felder), das Ziel aus der Liste (Pflicht), „Mich orten lassen“
 * und „… auch als Person“, wenn die Organisation es erlaubt, die Einwilligung und „Anmelden“.
 * [onAnmelden] fragt mit Ortung erst nach dem Standort und meldet dann an.
 */
@Composable
fun AnmeldenSeite(modell: HelferModell, onAnmelden: () -> Unit) {
    // Zurück (auch die vorausschauende Geste) bricht ab: Zuhause oder Willkommen (Kern); nicht,
    // solange das Einlösen läuft (das Modell nimmt es dann nicht an).
    BackHandler { modell.abbrechen() }
    Seite {
        Seitenkopf(untertitel = modell.servername)
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            Augenbraue(Anzeige.ANMELDEN)
            Seitentitel(Anzeige.ANMELDEN_TITEL)
        }
        Anmeldeprofil(modell, onAendern = null)
        Zielwahl(modell)
        Ortungswahl(modell)
        modell.meldung?.let { Hinweis(it) }
        Einwilligung(modell)
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            Hauptknopf(
                Anzeige.ANMELDEN,
                onClick = onAnmelden,
                modifier = Modifier.testTag("anmelden"),
                enabled = modell.kannAnmelden,
                beschaeftigt = modell.beschaeftigt,
            )
            Nebenknopf(
                Anzeige.ABBRECHEN,
                onClick = { modell.abbrechen() },
                modifier = Modifier.testTag("abbrechen"),
                farbe = farbe.gedaempft,
                enabled = !modell.beschaeftigt,
            )
        }
    }
}

/**
 * Profil der Anmeldung: auf dem eigenen Handy mit Profil die Karte zum Lesen (mit „Ändern“, wenn
 * [onAendern] gesetzt ist), sonst Name, Qualifikationen (Auswahl im Dialog) und Telefon, die nur mit
 * dieser Anmeldung gehen.
 */
@Composable
fun Anmeldeprofil(modell: HelferModell, onAendern: (() -> Unit)?) {
    val profil = modell.profil
    if (modell.zeigtProfil && profil != null) {
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Augenbraue(Anzeige.PROFIL, modifier = Modifier.weight(1f))
                if (onAendern != null) Verweis(Anzeige.AENDERN, onClick = onAendern, modifier = Modifier.testTag("profil-aendern"))
            }
            ProfilKarte(profil)
        }
    } else {
        var waehlt by rememberSaveable { mutableStateOf(false) }
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.sm + 4.dp)) {
            NameFeld(modell.eingabeName, onWert = { modell.eingabeName = it }, beispiel = "Vor- und Nachname")
            Auswahlfeld(
                titel = Anzeige.QUALIFIKATIONEN,
                wert = modell.eingabeQualifikationen.joinToString(" · ").ifEmpty { "Auswählen" },
                onClick = { waehlt = true },
                kennung = "qualifikationen-waehlen",
                leer = modell.eingabeQualifikationen.isEmpty(),
            )
            TelefonFeld(modell.eingabeTelefon, onWert = { modell.eingabeTelefon = it }, mitHinweis = false)
        }
        if (waehlt) {
            var auswahl by rememberSaveable { mutableStateOf(modell.eingabeQualifikationen) }
            Formulardialog(
                titel = Anzeige.QUALIFIKATIONEN,
                onAbbrechen = { waehlt = false },
                bestaetigen = "Übernehmen",
                onBestaetigen = {
                    modell.eingabeQualifikationen = auswahl
                    waehlt = false
                },
            ) {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    QualifikationenWahl(modell.katalog, auswahl, onAendern = { auswahl = it })
                }
            }
        }
    }
}

/** „Mich orten lassen“ und „… auch als Person“, nur wenn die Organisation es erlaubt. */
@Composable
fun Ortungswahl(modell: HelferModell) {
    if (!modell.isOrtungWaehlbar) return
    Liste(Modifier.testTag("ortungswahl")) {
        Haekchenzeile(Anzeige.MICH_ORTEN, modell.ortenLassen, onAendern = modell::setzeOrtenLassen, kennung = "orten")
        if (modell.isPersonWaehlbar) {
            Trennlinie()
            Haekchenzeile(
                Anzeige.AUCH_ALS_PERSON,
                modell.personOrten,
                onAendern = modell::setzePersonOrten,
                kennung = "person-orten",
                enabled = modell.ortenLassen,
            )
            Text(
                Anzeige.PERSON_ZUORDNUNG,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = Abstand.md, end = Abstand.md, bottom = Abstand.sm),
                style = Stil.klein,
                color = farbe.gedaempft,
            )
        }
    }
}

/** Einwilligungssatz über „Anmelden“, mit „Mich orten lassen“ samt Ortungssatz (Kern). */
@Composable
fun Einwilligung(modell: HelferModell) {
    Text(
        Anzeige.einwilligung(modell.ortenLassen),
        modifier = Modifier.testTag("einwilligung"),
        style = Stil.klein,
        color = farbe.text2,
    )
}

@Composable
private fun Zielwahl(modell: HelferModell) {
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
        Augenbraue(Anzeige.ZIEL)
        val liste = modell.zielliste
        when {
            liste != null -> {
                if (liste.targets.isEmpty()) {
                    Hinweis(
                        Anzeige.KEINE_ZIELE,
                        farbe = farbe.bedienText,
                        flaeche = farbe.bedienFlaeche,
                    )
                }
                Zielauswahl(liste.targets, modell.gewaehltesZiel) { modell.gewaehltesZiel = it }
            }
            modell.zieleLaden -> Karte {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                    Text(Anzeige.ZIELE_LADEN, style = Stil.klein, color = farbe.gedaempft)
                }
            }
            else -> Nebenknopf(Anzeige.ZIELE_ERNEUT_LADEN, onClick = { modell.ladeZiele() })
        }
    }
}

/** Auswählbare Liste der Ziele, eine Zeile je Einheit oder Fahrzeug (Auswahl wie Optionsfelder). */
@Composable
fun Zielauswahl(
    optionen: List<ZielOption>,
    gewaehlt: ZielOption?,
    ohneZiel: String? = null,
    waehleOhne: () -> Unit = {},
    waehle: (ZielOption) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(farbe.flaeche, eckig)
            .border(1.dp, farbe.linie, eckig)
            .selectableGroup(),
    ) {
        if (ohneZiel != null) Zielzeile(null, ohneZiel, gewaehlt == null, waehleOhne)
        optionen.forEachIndexed { index, option ->
            if (index > 0 || ohneZiel != null) HorizontalDivider(color = farbe.linie)
            Zielzeile(option, option.name, option == gewaehlt) { waehle(option) }
        }
    }
}

/**
 * Eine Zeile der Zielliste: Symbol der Art, Name, Rufname und taktisches Zeichen; ohne [option] die
 * Zeile „kein Ziel“ mit [name].
 */
@Composable
private fun Zielzeile(option: ZielOption?, name: String, gewaehlt: Boolean, onClick: () -> Unit) {
    val f = farbe
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .heightIn(min = Abstand.steuer + 16.dp)
            .background(if (gewaehlt) f.bedienFlaeche else Color.Transparent)
            .selectable(selected = gewaehlt, role = Role.RadioButton, onClick = onClick)
            .testTag("ziel-${option?.kennung ?: "keins"}"),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(3.dp).fillMaxHeight().background(if (gewaehlt) f.bedien else Color.Transparent))
        Row(
            modifier = Modifier.weight(1f).padding(Abstand.sm),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Abstand.sm),
        ) {
            Icon(
                painterResource(
                    when {
                        option == null -> R.drawable.symbol_person
                        option.isFahrzeug -> R.drawable.symbol_fahrzeug
                        else -> R.drawable.symbol_einheit
                    },
                ),
                contentDescription = when {
                    option == null -> null
                    option.isFahrzeug -> "Fahrzeug"
                    else -> "Einheit"
                },
                tint = if (gewaehlt) f.bedien else f.gedaempft,
                modifier = Modifier.size(28.dp),
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(name, style = Stil.text, color = f.text)
                option?.callSign?.let { Text(it, style = Stil.klein, color = f.text2) }
                option?.zeichen?.let { Text(it.uppercase(), style = Stil.augenbraue, color = f.gedaempft) }
            }
            // Die Zeile trägt die Auswahl; das Optionsfeld zeigt sie nur.
            RadioButton(
                selected = gewaehlt,
                onClick = null,
                colors = RadioButtonDefaults.colors(selectedColor = f.bedien, unselectedColor = f.linieStark),
            )
        }
    }
}

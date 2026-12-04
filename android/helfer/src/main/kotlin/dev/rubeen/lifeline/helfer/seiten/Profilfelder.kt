package dev.rubeen.lifeline.helfer.seiten

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import dev.rubeen.lifeline.helfer.R
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Profilgrenzen
import dev.rubeen.lifeline.helferkern.Qualifikation

// Felder des Profils (Seite „Profil“ und das Blatt „Ich bin dabei“ auf einem geteilten Gerät).

/** „Name“ als Eingabe. */
@Composable
fun NameFeld(wert: String, onWert: (String) -> Unit, beispiel: String = "") {
    Eingabefeld(
        titel = Anzeige.NAME,
        wert = wert,
        onWert = onWert,
        kennung = "name",
        beispiel = beispiel,
        tastatur = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
    )
}

/** „Telefon · freiwillig“ in Mono, darunter wofür es dient. */
@Composable
fun TelefonFeld(wert: String, onWert: (String) -> Unit, mitHinweis: Boolean = true) {
    Column(verticalArrangement = Arrangement.spacedBy(Abstand.xs)) {
        Eingabefeld(
            titel = Anzeige.TELEFON,
            wert = wert,
            onWert = onWert,
            kennung = "telefon",
            mono = true,
            tastatur = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
        )
        if (mitHinweis) Text(Anzeige.TELEFON_HINWEIS, style = Stil.klein, color = farbe.text2)
    }
}

/**
 * Qualifikationen wählen: mit dem Katalog der Organisation (Gerät freigeschaltet) eine Suche über
 * einer Liste mit Häkchen; ohne Katalog freie Eingabe mit „Hinzufügen“. Höchstens
 * [Profilgrenzen.QUALIFIKATIONEN_MAX].
 */
@Composable
fun QualifikationenWahl(
    katalog: List<Qualifikation>?,
    gewaehlt: List<String>,
    onAendern: (List<String>) -> Unit,
    modifier: Modifier = Modifier,
) {
    val voll = gewaehlt.size >= Profilgrenzen.QUALIFIKATIONEN_MAX
    var suche by rememberSaveable { mutableStateOf("") }
    Liste(modifier.testTag("qualifikationen")) {
        if (katalog != null) {
            Suchzeile(suche, onWert = { suche = it }, beispiel = "Suchen", kennung = "quali-suche")
            // Gewählte, die nicht (mehr) im Katalog stehen, bleiben sichtbar und abwählbar.
            val labels = katalog.map { it.label } + gewaehlt.filter { g -> katalog.none { it.label == g } }
            val treffer = labels.filter { suche.isBlank() || it.contains(suche.trim(), ignoreCase = true) }
            treffer.forEachIndexed { i, label ->
                val an = label in gewaehlt
                Haekchenzeile(
                    text = label,
                    an = an,
                    onAendern = { onAendern(if (it) gewaehlt + label else gewaehlt - label) },
                    kennung = "quali-$label",
                    enabled = an || !voll,
                )
                if (i < treffer.lastIndex) Trennlinie()
            }
            if (treffer.isEmpty()) {
                Text(
                    Anzeige.KEINE_QUALIFIKATION,
                    modifier = Modifier.padding(Abstand.md),
                    style = Stil.klein,
                    color = farbe.gedaempft,
                )
            }
        } else {
            val hinzufuegen = {
                // „Mehrere durch Komma trennen.“
                var neu = gewaehlt
                for (teil in suche.split(',').map { it.trim() }) {
                    if (teil.isNotEmpty() && teil !in neu && neu.size < Profilgrenzen.QUALIFIKATIONEN_MAX) neu = neu + teil
                }
                if (neu != gewaehlt) onAendern(neu)
                suche = ""
            }
            Suchzeile(
                suche,
                onWert = { suche = it },
                beispiel = "Qualifikation eingeben",
                kennung = "quali-eingabe",
                symbol = null,
                aktion = hinzufuegen,
                aktionAn = suche.isNotBlank() && !voll,
            )
            Text(
                Anzeige.QUALIFIKATIONEN_KOMMA,
                modifier = Modifier.padding(horizontal = Abstand.md, vertical = Abstand.xs),
                style = Stil.klein,
                color = farbe.text2,
            )
            gewaehlt.forEachIndexed { i, label ->
                Haekchenzeile(
                    text = label,
                    an = true,
                    onAendern = { onAendern(gewaehlt - label) },
                    kennung = "quali-$label",
                )
                if (i < gewaehlt.lastIndex) Trennlinie()
            }
        }
    }
}

/** Kopfzeile der [Liste]: Suche bzw. freie Eingabe, ohne eigenen Rahmen. */
@Composable
private fun Suchzeile(
    wert: String,
    onWert: (String) -> Unit,
    beispiel: String,
    kennung: String,
    symbol: Int? = R.drawable.symbol_suche,
    aktion: (() -> Unit)? = null,
    aktionAn: Boolean = false,
) {
    val f = farbe
    Column {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(start = Abstand.md - 2.dp),
            verticalAlignment = Alignment.CenterVertically,
            // Das Textfeld bringt seinen eigenen Innenabstand mit.
        ) {
            if (symbol != null) {
                Icon(painterResource(symbol), contentDescription = null, tint = f.gedaempft, modifier = Modifier.size(18.dp))
            }
            TextField(
                value = wert,
                onValueChange = onWert,
                modifier = Modifier.weight(1f).testTag(kennung),
                textStyle = Stil.text,
                placeholder = { Text(beispiel, style = Stil.text, color = f.gedaempft) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.Sentences,
                    imeAction = if (aktion != null) ImeAction.Done else ImeAction.Search,
                ),
                keyboardActions = KeyboardActions(onDone = { aktion?.invoke() }),
                colors = TextFieldDefaults.colors(
                    focusedContainerColor = Color.Transparent,
                    unfocusedContainerColor = Color.Transparent,
                    focusedIndicatorColor = Color.Transparent,
                    unfocusedIndicatorColor = Color.Transparent,
                    focusedTextColor = f.text,
                    unfocusedTextColor = f.text,
                    cursorColor = f.bedien,
                ),
            )
            if (aktion != null) {
                IconButton(onClick = aktion, enabled = aktionAn, modifier = Modifier.testTag("quali-hinzufuegen")) {
                    Icon(
                        painterResource(R.drawable.symbol_hinzufuegen),
                        contentDescription = "Hinzufügen",
                        tint = if (aktionAn) f.bedienText else f.gedaempft,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }
        Trennlinie(stark = true)
    }
}

/** Feine Linie zwischen den Zeilen einer [Liste]. */
@Composable
fun Trennlinie(stark: Boolean = false) {
    Box(Modifier.fillMaxWidth().height(1.dp).background(if (stark) farbe.linie else farbe.linie.copy(alpha = 0.6f)))
}

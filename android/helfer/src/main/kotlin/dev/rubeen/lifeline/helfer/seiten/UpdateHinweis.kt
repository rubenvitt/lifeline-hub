package dev.rubeen.lifeline.helfer.seiten

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.eckig
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Aktualisierung

/**
 * Hinweis auf ein Update der App (LLH-2373): ein Band in Bedienblau mit Titel, bei bestehender
 * Kopplung dem Folgesatz zur Ortung und einem Knopf. Was dort steht, entscheidet
 * `Aktualisierung.hinweis` im Kern; ohne Hinweis zeigt die Stelle nichts.
 */
@Composable
fun UpdateHinweis(modell: HelferModell, gekoppelt: Boolean, modifier: Modifier = Modifier) {
    val hinweis = Aktualisierung.hinweis(modell.updatestand, gekoppelt) ?: return
    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .background(farbe.bedienFlaeche, eckig)
            .testTag("update"),
    ) {
        Box(Modifier.width(3.dp).fillMaxHeight().background(farbe.bedien))
        Column(
            modifier = Modifier.padding(Abstand.sm),
            verticalArrangement = Arrangement.spacedBy(Abstand.sm),
        ) {
            Text(hinweis.titel, style = Stil.kartentitel, color = farbe.text)
            hinweis.folge?.let { Text(it, style = Stil.klein, color = farbe.text2) }
            Nebenknopf(
                hinweis.knopf,
                onClick = { modell.aktualisiere(hinweis.aktion) },
                modifier = Modifier.testTag("update-knopf"),
                farbe = farbe.bedienText,
            )
        }
    }
}

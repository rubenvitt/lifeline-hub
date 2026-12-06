package dev.rubeen.lifeline.helfer.seiten

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.sp
import dev.rubeen.lifeline.helfer.HelferModell
import dev.rubeen.lifeline.helfer.ui.Stil
import dev.rubeen.lifeline.helfer.ui.farbe
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Nutzung

/**
 * Seite 1 „Willkommen“ (Spec Helfer-App eigenes Handy, „Die Helfer-App“; Seitenentwurf LLH-2394):
 * der erste Start fragt nicht, sondern nimmt „Mein Handy“ an („Los geht's“); klein darunter „Das ist
 * ein geteiltes Gerät“. Beides führt zur Heimat. Darunter „Patient sichten“ (Sichtung am Handy,
 * LLH-2446), ohne Einrichtung.
 */
@Composable
fun WillkommenSeite(modell: HelferModell, onSichten: () -> Unit = {}) {
    VolleSeite {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Abstand.sm)) {
            Markenzeichen()
            Text(Anzeige.APP_NAME, style = Stil.kartentitel, color = farbe.text)
        }
        Spacer(Modifier.weight(1f))
        Column(verticalArrangement = Arrangement.spacedBy(Abstand.md)) {
            Augenbraue(Anzeige.WILLKOMMEN_AUGENBRAUE)
            Seitentitel(Anzeige.WILLKOMMEN, stil = Stil.titel.copy(fontSize = 40.sp, lineHeight = 45.sp))
        }
        Spacer(Modifier.weight(1f))
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(Abstand.sm),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            UpdateHinweis(modell, gekoppelt = false)
            Hauptknopf(
                Anzeige.LOS_GEHTS,
                onClick = { modell.einrichten(Nutzung.EIGEN) },
                modifier = Modifier.testTag("los"),
            )
            Verweis(
                Anzeige.GETEILTES_GERAET,
                onClick = { modell.einrichten(Nutzung.GETEILT) },
                modifier = Modifier.testTag("geteilt"),
                unterstrichen = true,
            )
            // Sichten ohne Einrichtung vom ersten Start an (E1, LLH-2446).
            Sichtungskarte(modell.sichtung, onSichten)
        }
    }
}

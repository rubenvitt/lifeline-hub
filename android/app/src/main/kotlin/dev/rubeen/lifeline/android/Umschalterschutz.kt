package dev.rubeen.lifeline.android

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Build

/**
 * App-Umschalter ohne Inhalt (LLH-2208, `android/AGENTS.md`, „Umschalter-Schutz“): ab Android 13
 * (API 33) nimmt das System für „Letzte Apps“ kein Bild dieser Activity mehr auf. Kein
 * `FLAG_SECURE`, Bildschirmfotos zur Lagedokumentation bleiben erlaubt; darunter gibt es keinen
 * Weg ohne `FLAG_SECURE`, dort bleibt das Bild.
 */
@SuppressLint("NewApi") // Die Prüfung steht in `sdk`, damit Tests beide Seiten der Grenze sehen.
internal fun Activity.schuetzeUmschalter(sdk: Int = Build.VERSION.SDK_INT) {
    if (sdk >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)
}

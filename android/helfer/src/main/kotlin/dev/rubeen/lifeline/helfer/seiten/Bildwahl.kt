package dev.rubeen.lifeline.helfer.seiten

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlin.coroutines.resume

/**
 * „Bild wählen“ (LLH-2530): öffnet die Bildauswahl des Systems (Photo Picker; die App sieht nur das
 * gewählte Bild und braucht kein Recht auf die Fotos) und liest die QR-Codes des Bilds mit ML Kit auf
 * dem Handy, wie der Sucher. Das Bild verlässt das Gerät nicht und wird nicht gespeichert. Meldet
 * die Texte aller QR-Codes (leer: keiner gefunden oder Bild nicht lesbar); welcher gilt, entscheidet
 * `qrAusBild` im Modell. Abbrechen der Auswahl meldet nichts.
 */
@Composable
fun rememberBildwahl(onTexte: (List<String>) -> Unit): () -> Unit {
    val context = LocalContext.current.applicationContext
    val gelesen by rememberUpdatedState(onTexte)
    val scope = rememberCoroutineScope()
    val auswahl = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) scope.launch { gelesen(liesQr(context, uri)) }
    }
    return { auswahl.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }
}

/**
 * Texte aller QR-Codes im Bild unter [uri]; leer, wenn keiner da ist oder das Bild nicht lesbar ist.
 * Auch für ein geteiltes Bild („Teilen → Lifeline Helfer“, LLH-2531, `MainActivity`).
 */
internal suspend fun liesQr(context: Context, uri: Uri): List<String> {
    val bild = withContext(Dispatchers.IO) { ladeBild(context, uri) } ?: return emptyList()
    val leser = BarcodeScanning.getClient(
        BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build(),
    )
    return try {
        suspendCancellableCoroutine { weiter ->
            leser.process(InputImage.fromBitmap(bild, 0))
                .addOnSuccessListener { codes -> weiter.resume(codes.mapNotNull { it.rawValue }) }
                .addOnFailureListener { weiter.resume(emptyList()) }
        }
    } finally {
        leser.close()
    }
}

/**
 * Lädt das Bild mit der Drehung aus seinen Metadaten, die längere Kante höchstens [GROESSTE_KANTE]
 * Pixel (ein Foto der Kamera hätte sonst leicht 200 MB im Speicher); `null`, wenn es nicht lesbar ist.
 */
private fun ladeBild(context: Context, uri: Uri): Bitmap? =
    try {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(context.contentResolver, uri)) { decoder, info, _ ->
            val kante = maxOf(info.size.width, info.size.height)
            if (kante > GROESSTE_KANTE) {
                val faktor = GROESSTE_KANTE.toFloat() / kante
                decoder.setTargetSize(
                    (info.size.width * faktor).toInt().coerceAtLeast(1),
                    (info.size.height * faktor).toInt().coerceAtLeast(1),
                )
            }
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
        }
    } catch (_: Exception) {
        // Unbekanntes Format, verschwundene Datei, fehlende Leserechte: wie „kein QR-Code“.
        null
    }

/** Bildschirmfotos bleiben in voller Größe, Kamerafotos werden verkleinert. */
private const val GROESSTE_KANTE = 3000

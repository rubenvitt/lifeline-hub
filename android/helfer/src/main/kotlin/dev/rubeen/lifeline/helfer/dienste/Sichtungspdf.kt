package dev.rubeen.lifeline.helfer.dienste

import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.core.content.FileProvider
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Berichtszeile
import dev.rubeen.lifeline.helferkern.Sichtungsbericht
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import java.io.File
import java.io.IOException
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * „Als PDF teilen“ (E7, LLH-2446; Gegenstück zu `Sichtungspdf.swift`): Zähler und Liste der
 * Sichtungslage als A4-PDF, über das Teilen-Menü des Systems. Den Inhalt bestimmt
 * `Sichtungslage.bericht` im Kern; hier nur der Satz. Die Datei liegt nur in `cacheDir/sichtung/`
 * und geht über den `FileProvider` der App nur an die gewählte App hinaus. Anders als unter iOS
 * kehrt das Teilen-Menü zurück, sobald die Ziel-App startet, und die liest die Datei oft erst
 * danach; [aufraeumen] nimmt sie deshalb beim nächsten Teilen, beim Beenden der Sichtung und beim
 * Start der App.
 */
object Sichtungspdf {
    private fun ordner(context: Context) = File(context.cacheDir, "sichtung")

    /** Schreibt das PDF; wirft [IOException], wenn es sich nicht ablegen lässt. */
    fun datei(context: Context, bericht: Sichtungsbericht, zone: ZoneId = ZoneId.systemDefault()): File {
        aufraeumen(context)
        val ordner = ordner(context).apply { mkdirs() }
        val stempel = DateTimeFormatter.ISO_LOCAL_DATE.format(bericht.stand.atZone(zone))
        val datei = File(ordner, "${bericht.titel.replace(' ', '-')}-$stempel.pdf")
        val dokument = setze(bericht, zone)
        try {
            datei.outputStream().use { dokument.writeTo(it) }
        } finally {
            dokument.close()
        }
        return datei
    }

    /** Teilen-Menü des Systems für [datei], nur mit Leserecht für die gewählte App. */
    fun teilen(context: Context, datei: File): Intent {
        val uri: Uri = FileProvider.getUriForFile(context, "${context.packageName}.sichtung", datei)
        val senden = Intent(Intent.ACTION_SEND)
            .setType("application/pdf")
            .putExtra(Intent.EXTRA_STREAM, uri)
            .putExtra(Intent.EXTRA_TITLE, datei.name)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return Intent.createChooser(senden, Anzeige.ALS_PDF_TEILEN)
    }

    fun aufraeumen(context: Context) {
        ordner(context).deleteRecursively()
    }

    // Satz

    private const val BREITE = 595
    private const val HOEHE = 842
    private const val RAND = 40f

    private fun stift(groesse: Float, fett: Boolean = false, farbe: Int = Color.BLACK) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = groesse
        typeface = Typeface.create(Typeface.SANS_SERIF, if (fett) Typeface.BOLD else Typeface.NORMAL)
        color = farbe
    }

    private fun setze(b: Sichtungsbericht, zone: ZoneId): PdfDocument {
        val zeitformat = DateTimeFormatter.ofPattern("dd.MM. HH:mm").withZone(zone)
        fun zeit(t: Instant) = zeitformat.format(t)
        val dokument = PdfDocument()
        val breite = BREITE - 2 * RAND
        val spalten = listOf(
            Anzeige.PAT_NUMMER to 96f,
            Anzeige.SICHTUNG to 56f,
            Anzeige.ERSTSICHTUNG to 64f,
            Anzeige.VERLAUF to 70f,
            Anzeige.GRUND to 120f,
            Anzeige.NOTIZ to breite - 406f,
        )
        var nummer = 0
        var seite: PdfDocument.Page? = null
        lateinit var leinwand: Canvas
        var y = 0f

        fun schreibe(text: String, stift: TextPaint, x: Float, w: Float): Float {
            val satz = StaticLayout.Builder.obtain(text, 0, text.length, stift, w.toInt().coerceAtLeast(1))
                .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                .build()
            leinwand.save()
            leinwand.translate(x, y)
            satz.draw(leinwand)
            leinwand.restore()
            return satz.height.toFloat()
        }

        fun neueSeite() {
            seite?.let { dokument.finishPage(it) }
            nummer += 1
            val neu = dokument.startPage(PdfDocument.PageInfo.Builder(BREITE, HOEHE, nummer).create())
            seite = neu
            leinwand = neu.canvas
            y = RAND
        }

        fun linie(grau: Int) {
            leinwand.drawRect(RAND, y, RAND + breite, y + 0.5f, Paint().apply { color = grau })
        }

        fun kopfzeile() {
            var x = RAND
            var hoehe = 0f
            for ((titel, w) in spalten) {
                hoehe = maxOf(hoehe, schreibe(titel.uppercase(), stift(8f, fett = true, farbe = Color.DKGRAY), x, w - 6))
                x += w
            }
            y += hoehe + 4
            linie(Color.LTGRAY)
            y += 4
        }

        neueSeite()
        y += schreibe(b.titel, stift(22f, fett = true), RAND, breite) + 2
        y += schreibe(
            "${Anzeige.patientenAnzahl(b.patientenAnzahl)} · seit ${zeit(b.begonnen)} · ${Anzeige.STAND_PDF}${zeit(b.stand)}",
            stift(10f, farbe = Color.DKGRAY),
            RAND,
            breite,
        ) + 12
        val zaehler = Sichtungskategorie.entries.map { "${Anzeige.kategorie(it)}: ${b.zaehler[it]}" }.toMutableList()
        if (b.zaehler.nichtGesichtet > 0) zaehler += "${Anzeige.NICHT_GESICHTET}: ${b.zaehler.nichtGesichtet}"
        y += schreibe(zaehler.joinToString("   "), stift(12f, fett = true), RAND, breite) + 16
        // Eine Zeile; die Kategorie aus dem Hub mit Marke, der Verbleib laut Hub im Verlauf (LLH-2451).
        fun zeile(z: Berichtszeile, farbe: Int = Color.BLACK) {
            var notiz = z.notiz.orEmpty()
            z.gesichtetVon?.let { von -> notiz += if (notiz.isEmpty()) "${Anzeige.GESICHTET_VON}$von" else " · ${Anzeige.GESICHTET_VON}$von" }
            val werte = listOf(
                z.nummer,
                if (z.isVomHub) "${z.kategorie} · ${Anzeige.HUB}" else z.kategorie,
                zeit(z.erfasst),
                (if (z.isNachgesichtet) "${Anzeige.NACHGESICHTET} ${zeit(z.geaendert)}" else "–") +
                    (z.verbleib?.let { "\n$it" } ?: ""),
                // Geführte Vorsichtung der letzten Sichtung (LLH-2449).
                z.grund ?: "–",
                notiz,
            )
            if (y > HOEHE - RAND - 40) {
                neueSeite()
                kopfzeile()
            }
            var x = RAND
            var hoehe = 0f
            spalten.forEachIndexed { i, (_, w) ->
                hoehe = maxOf(hoehe, schreibe(werte[i], stift(9.5f, fett = i < 2, farbe = farbe), x, w - 6))
                x += w
            }
            y += hoehe + 3
            linie(Color.rgb(230, 230, 230))
            y += 3
        }

        kopfzeile()
        for (z in b.zeilen) zeile(z)
        // Im Hub storniert: eigener Block, zählt nicht (R3).
        if (b.stornierte.isNotEmpty()) {
            if (y > HOEHE - RAND - 60) neueSeite() else y += 12
            y += schreibe(Anzeige.IM_HUB_STORNIERT.uppercase(), stift(9f, fett = true, farbe = Color.DKGRAY), RAND, breite) + 4
            for (z in b.stornierte) zeile(z, Color.DKGRAY)
        }
        y = maxOf(y + 12, HOEHE - RAND - 14)
        if (y > HOEHE - RAND) neueSeite()
        schreibe(Anzeige.PDF_HINWEIS, stift(8f, farbe = Color.DKGRAY), RAND, breite)
        seite?.let { dokument.finishPage(it) }
        return dokument
    }
}

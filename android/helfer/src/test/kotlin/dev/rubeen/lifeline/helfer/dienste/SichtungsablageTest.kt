package dev.rubeen.lifeline.helfer.dienste

import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Sichtungslage
import java.io.File
import java.nio.file.Files
import java.time.Instant
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Ablage der Sichtung (LLH-2446, `android/helfer/AGENTS.md`, „Sichtung am Handy“): verschlüsselt,
 * und eine Ablage, deren Schlüssel gesperrt ist, wird nie überschrieben und ihr Schlüssel nie
 * ersetzt.
 */
class SichtungsablageTest {
    /** Schlüssel im Speicher; [stand] steuert, was der „Keystore“ hergibt. */
    private class Probequelle : Schluesselquelle {
        var schluessel: SecretKey? = null
        var gesperrt = false
        var neuAngelegt = 0

        override fun lesen(): Schluessel = when {
            gesperrt -> Schluessel.Gesperrt
            schluessel == null -> Schluessel.Fehlt
            else -> Schluessel.Da(schluessel!!)
        }

        override fun neu(): SecretKey = KeyGenerator.getInstance("AES").apply { init(256) }.generateKey().also {
            neuAngelegt += 1
            schluessel = it
        }

        override fun loeschen() {
            schluessel = null
        }
    }

    private val ordner: File = Files.createTempDirectory("sichtung").toFile()
    private val datei = File(ordner, "sichtung.bin")
    private val start = Instant.ofEpochSecond(1_796_000_000)
    private val lage = Sichtungslage.neu("S4", start).erfasse("12345678", Sichtungskategorie.SK1, start).lage

    @Test
    fun `ohne Datei ist die Ablage leer`() {
        assertEquals(Ablagestand.Leer, Sichtungsablage(datei, Probequelle()).lesen())
    }

    @Test
    fun `gespeichert und gelesen ergibt dieselbe Lage, die Datei ist kein Klartext`() {
        val quelle = Probequelle()
        val ablage = Sichtungsablage(datei, quelle)
        assertTrue(ablage.speichern(lage))
        assertEquals(Ablagestand.Lage(lage), ablage.lesen())
        val roh = String(datei.readBytes(), Charsets.ISO_8859_1)
        assertFalse(roh.contains("12345678"))
        // Zwei Zeichen kommen in zufälligem Chiffrat gelegentlich vor (etwa 1 zu 65536 je Stelle):
        // geprüft wird das Kürzel so, wie es im Klartext steht, mit Anführungszeichen.
        assertTrue(lage.kodiert().contains("\"S4\""))
        assertFalse(roh.contains("\"S4\""))
        assertEquals(1, quelle.neuAngelegt)
        // Zweites Speichern nimmt denselben Schlüssel.
        assertTrue(ablage.speichern(lage))
        assertEquals(1, quelle.neuAngelegt)
    }

    @Test
    fun `eine gesperrte Ablage wird nie ueberschrieben und ihr Schluessel nie ersetzt`() {
        val quelle = Probequelle()
        val ablage = Sichtungsablage(datei, quelle)
        assertTrue(ablage.speichern(lage))
        val vorher = datei.readBytes()
        quelle.gesperrt = true
        assertEquals(Ablagestand.Gesperrt, ablage.lesen())
        val neuer = Sichtungslage.neu("S9", start)
        assertFalse(ablage.speichern(neuer))
        assertArrayEquals(vorher, datei.readBytes())
        assertEquals(1, quelle.neuAngelegt)
        quelle.gesperrt = false
        assertEquals(Ablagestand.Lage(lage), ablage.lesen())
    }

    @Test
    fun `meldet der Keystore den Schluessel als fehlend, obwohl die Datei da ist, entsteht kein neuer`() {
        // Der Keystore meldet auch vorübergehende Fehler als „fehlt“ (containsAlias = false).
        val quelle = Probequelle()
        val ablage = Sichtungsablage(datei, quelle)
        assertTrue(ablage.speichern(lage))
        val vorher = datei.readBytes()
        val alt = quelle.schluessel
        quelle.schluessel = null
        assertEquals(Ablagestand.Gesperrt, ablage.lesen())
        assertFalse(ablage.speichern(Sichtungslage.neu("S9", start)))
        assertArrayEquals(vorher, datei.readBytes())
        assertEquals(1, quelle.neuAngelegt)
        // Kommt er wieder, ist die Lage da.
        quelle.schluessel = alt
        assertEquals(Ablagestand.Lage(lage), ablage.lesen())
        // Aus der Sperre führt „Sichtung beenden“.
        quelle.schluessel = null
        ablage.loeschen()
        assertTrue(ablage.speichern(lage))
        assertEquals(Ablagestand.Lage(lage), ablage.lesen())
    }

    @Test
    fun `eine Datei, die nicht zum Schluessel passt, ist verloren und geht mit dem Schluessel`() {
        val quelle = Probequelle()
        val ablage = Sichtungsablage(datei, quelle)
        assertTrue(ablage.speichern(lage))
        val roh = datei.readBytes()
        roh[roh.size - 1] = (roh[roh.size - 1].toInt() xor 1).toByte()
        datei.writeBytes(roh)
        assertEquals(Ablagestand.Leer, ablage.lesen())
        assertFalse(datei.exists())
        assertEquals(Schluessel.Fehlt, quelle.lesen())
        assertTrue(ablage.speichern(lage))
    }

    @Test
    fun `loeschen nimmt Datei und Schluessel`() {
        val quelle = Probequelle()
        val ablage = Sichtungsablage(datei, quelle)
        assertTrue(ablage.speichern(lage))
        ablage.loeschen()
        assertFalse(datei.exists())
        assertEquals(Schluessel.Fehlt, quelle.lesen())
        assertEquals(Ablagestand.Leer, ablage.lesen())
    }
}

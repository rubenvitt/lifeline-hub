package dev.rubeen.lifeline.helferkern

import java.time.Instant
import kotlin.random.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Sichtungslage am Handy (LLH-2446) gegen `src-tauri/faelle/helfer-sichtung.json`: Aufbereitung der
 * PAT-Nummer, vorläufige Nummer, Frist und Abläufe mit Zählern und Liste. Gegenstück zu
 * `ios/HelferKern/Tests/HelferKernTests/SichtungTests.swift`; der Server liest `pat_nummer` aus
 * derselben Datei.
 */
class SichtungFaelleTest {
    @Serializable
    private class Datei(
        val pat_nummer: List<PatFall>,
        val vorlaeufige_nummer: List<VorlaeufigFall>,
        val frist: List<FristFall>,
        val ablauf: List<AblaufFall>,
    )

    @Serializable
    private class PatFall(val eingabe: String, val ergebnis: String)

    @Serializable
    private class VorlaeufigFall(val kuerzel: String, val laufend: Int, val ergebnis: String)

    @Serializable
    private class FristFall(val stunden_seit_aenderung: Double, val geloescht: Boolean)

    @Serializable
    private class Schritt(
        val art: String,
        val eingabe: String? = null,
        val nummer: String? = null,
        val kategorie: String? = null,
        val text: String? = null,
        val erwartet: String? = null,
        val ergebnis: String,
    )

    @Serializable
    private class AblaufFall(
        val beschreibung: String,
        val schritte: List<Schritt>,
        val zaehler: Map<String, Int>,
        val liste: List<String>,
    )

    private val datei = GemeinsameFaelle.load("helfer-sichtung.json", Datei.serializer())
    private val start: Instant = Instant.ofEpochSecond(1_796_000_000)

    @Test
    fun `PAT-Nummern werden wie am Hub aufbereitet`() {
        assertTrue(datei.pat_nummer.isNotEmpty())
        for (fall in datei.pat_nummer) {
            assertEquals(fall.ergebnis, Sichtungslage.aufbereitet(fall.eingabe), fall.eingabe)
        }
    }

    @Test
    fun `vorlaeufige Nummern aus Kuerzel und laufender Zahl`() {
        for (fall in datei.vorlaeufige_nummer) {
            assertEquals(fall.ergebnis, Sichtungslage.vorlaeufigeNummer(fall.kuerzel, fall.laufend))
        }
    }

    @Test
    fun `Frist nach letzter Aenderung`() {
        for (fall in datei.frist) {
            val lage = Sichtungslage.neu("S7", start).erfasse(null, Sichtungskategorie.SK1, start).lage
            val jetzt = start.plusMillis((fall.stunden_seit_aenderung * 3_600_000).toLong())
            assertEquals(fall.geloescht, lage.isAbgelaufen(jetzt), "${fall.stunden_seit_aenderung} h")
        }
    }

    @Test
    fun `Ablaeufe`() {
        assertTrue(datei.ablauf.isNotEmpty())
        for (fall in datei.ablauf) {
            var lage = Sichtungslage.neu("S7", start)
            fall.schritte.forEachIndexed { i, schritt ->
                val jetzt = start.plusSeconds((i + 1) * 60L)
                val kategorie = schritt.kategorie?.let { roh ->
                    assertNotNull(Sichtungskategorie.from(roh), roh)
                }
                val wo = "${fall.beschreibung}, Schritt ${i + 1}"
                when (schritt.art) {
                    "gescannt" -> assertEquals(schritt.ergebnis, lage.ziel(schritt.eingabe ?: "").code, wo)
                    "erfasst" -> {
                        val a = lage.erfasse(schritt.nummer, kategorie, jetzt)
                        assertEquals(schritt.ergebnis, a.ergebnis.code, wo)
                        lage = a.lage
                    }
                    "nachgesichtet" -> {
                        val id = lage.patientZuNummer(schritt.nummer ?: "")?.clientId ?: "fehlt"
                        val a = lage.nachsichten(id, kategorie, jetzt)
                        assertEquals(schritt.ergebnis, a.ergebnis.code, wo)
                        lage = a.lage
                    }
                    "notiz" -> {
                        val id = assertNotNull(lage.patientZuNummer(schritt.nummer ?: "")?.clientId, wo)
                        val a = lage.setzeNotiz(id, schritt.text ?: "", jetzt)
                        assertEquals(schritt.ergebnis, a.ergebnis.code, wo)
                        lage = a.lage
                        assertEquals(schritt.erwartet, lage.patient(clientId = id)?.notiz, wo)
                    }
                    else -> error("unbekannte Art ${schritt.art}")
                }
            }
            val z = lage.zaehler
            val ist = buildMap {
                put("nicht_gesichtet", z.nichtGesichtet)
                for (k in Sichtungskategorie.entries) put(k.wert, z[k])
            }
            assertEquals(fall.zaehler, ist, fall.beschreibung)
            assertEquals(fall.liste, lage.liste.map { it.nummer }, fall.beschreibung)
        }
    }
}

class SichtungslageTest {
    private val start: Instant = Instant.ofEpochSecond(1_796_000_000)

    private fun Sichtungsaenderung.id(): String = assertIs<Sichtungsergebnis.Ok>(ergebnis).clientId

    @Test
    fun `das Kuerzel ist S mit einer Ziffer von eins bis neun`() {
        val erlaubt = (1..9).map { "S$it" }.toSet()
        val zufall = Random(7)
        repeat(50) {
            val k = Sichtungslage.zufallsKuerzel(zufall)
            assertTrue(k in erlaubt, k)
        }
    }

    @Test
    fun `ohne Tasche zaehlt die laufende Nummer weiter`() {
        var lage = Sichtungslage.neu("S4", start)
        assertEquals("S4-001", lage.naechsteVorlaeufigeNummer)
        lage = lage.erfasse(null, Sichtungskategorie.SK3, start).lage
        lage = lage.erfasse("123", Sichtungskategorie.SK3, start).lage
        assertEquals("S4-002", lage.naechsteVorlaeufigeNummer)
        lage = lage.erfasse(null, Sichtungskategorie.SK2, start).lage
        assertEquals(listOf("S4-001", "123", "S4-002"), lage.patienten.map { it.nummer })
        assertEquals(listOf(NummerArt.PROVISIONAL, NummerArt.PAT, NummerArt.PROVISIONAL), lage.patienten.map { it.art })
    }

    @Test
    fun `bei gleicher Zeit steht der zuletzt erfasste Patient oben`() {
        val lage = Sichtungslage.neu("S7", start)
            .erfasse("1", Sichtungskategorie.SK2, start).lage
            .erfasse("2", Sichtungskategorie.SK2, start).lage
            .erfasse("3", Sichtungskategorie.SK2, start).lage
        assertEquals(listOf("3", "2", "1"), lage.liste.map { it.nummer })
    }

    @Test
    fun `ein gescannter Text mit dem Muster der vorlaeufigen Nummer findet den Patienten`() {
        val lage = Sichtungslage.neu("S7", start).erfasse(null, Sichtungskategorie.SK3, start).lage
        assertEquals("vorhanden", lage.ziel("S7-001").code)
    }

    @Test
    fun `erfassen fuehrt Fundort, Verfasser und Zeiten mit`() {
        val ort = Fundort(52.3712, 9.7361, 6.0)
        val spaeter = start.plusSeconds(120)
        val a = Sichtungslage.neu("S7", start).erfasse("12345678", Sichtungskategorie.SK2, spaeter, ort, " J. Muster ")
        val p = assertNotNull(a.lage.patient(clientId = a.id()))
        assertEquals(ort, p.fundort)
        assertEquals("J. Muster", p.gesichtetVon)
        assertEquals(spaeter, p.erfasst)
        assertEquals(Sichtungskategorie.SK2, p.kategorie)
        assertFalse(p.isNachgesichtet)
        assertEquals(spaeter, a.lage.geaendert)
        assertEquals(start, a.lage.begonnen)
        assertNotEquals(p.clientId, p.sichtungen[0].clientId)
    }

    @Test
    fun `ein leerer Verfasser bleibt leer`() {
        val a = Sichtungslage.neu("S7", start).erfasse("1", Sichtungskategorie.SK2, start, von = "  ")
        assertEquals(null, a.lage.patient(clientId = a.id())?.gesichtetVon)
    }

    @Test
    fun `der Fundort kommt einmal nach und bleibt`() {
        val a = Sichtungslage.neu("S7", start).erfasse("1", Sichtungskategorie.SK2, start)
        val erst = Fundort(1.0, 2.0, 5.0)
        val lage = a.lage.setzeFundort(a.id(), erst).setzeFundort(a.id(), Fundort(3.0, 4.0, 5.0))
        assertEquals(erst, lage.patient(clientId = a.id())?.fundort)
        assertEquals(start, lage.geaendert)
    }

    @Test
    fun `nachsichten behaelt den Verlauf in Zeitfolge`() {
        val a = Sichtungslage.neu("S7", start).erfasse("1", Sichtungskategorie.SK2, start)
        val lage = a.lage.nachsichten(a.id(), Sichtungskategorie.SK1, start.plusSeconds(60)).lage
        val p = assertNotNull(lage.patient(clientId = a.id()))
        assertEquals(listOf(Sichtungskategorie.SK2, Sichtungskategorie.SK1), p.sichtungen.map { it.kategorie })
        assertEquals(Sichtungskategorie.SK1, p.kategorie)
        assertTrue(p.isNachgesichtet)
        assertEquals(listOf(Sichtungskategorie.SK1, Sichtungskategorie.SK2), p.verlauf.map { it.kategorie })
    }

    @Test
    fun `eine abgewiesene Aenderung laesst die Lage stehen`() {
        val lage = Sichtungslage.neu("S7", start).erfasse("22", null, start).lage
        val a = lage.erfasse("2-2", Sichtungskategorie.SK4, start.plusSeconds(5))
        assertEquals("nummer_vergeben", a.ergebnis.code)
        assertEquals(lage, a.lage)
    }

    @Test
    fun `Grenzen wie am Server`() {
        val a = Sichtungslage.neu("S7", start).erfasse("1", Sichtungskategorie.SK2, start)
        var lage = a.lage
        repeat(Sichtungslage.SICHTUNGEN_MAX - 1) {
            val n = lage.nachsichten(a.id(), Sichtungskategorie.SK3, start)
            assertEquals("ok", n.ergebnis.code)
            lage = n.lage
        }
        assertEquals("zu_viele_sichtungen", lage.nachsichten(a.id(), Sichtungskategorie.SK3, start).ergebnis.code)
        repeat(Sichtungslage.PATIENTEN_MAX - 1) {
            lage = lage.erfasse(null, Sichtungskategorie.SK4, start).lage
        }
        assertEquals(Sichtungslage.PATIENTEN_MAX, lage.patienten.size)
        assertEquals("lage_voll", lage.erfasse(null, Sichtungskategorie.SK4, start).ergebnis.code)
        assertEquals(200, Sichtungslage.NOTIZ_MAX)
        assertEquals(32, Sichtungslage.NUMMER_MAX)
    }

    @Test
    fun `die Notiz zaehlt wie der Server in Unicode-Zeichen und schneidet nur ganze Zeichen`() {
        val a = Sichtungslage.neu("S2", start).erfasse(null, Sichtungskategorie.SK2, start)
        // Eine Familie ist ein sichtbares Zeichen, aber sieben für den Server (`chars()`).
        val familie = "👨‍👩‍👧‍👦"
        val lage = a.lage.setzeNotiz(a.id(), familie.repeat(100), start).lage
        val notiz = lage.patient(clientId = a.id())?.notiz ?: ""
        assertTrue(notiz.codePointCount(0, notiz.length) <= Sichtungslage.NOTIZ_MAX)
        assertEquals(familie.repeat(28), notiz)
    }

    @Test
    fun `die Ablage liest was sie schreibt`() {
        val lage = Sichtungslage.neu("S2", start)
            .erfasse("AB-12", null, start.plusMillis(1_234), Fundort(1.0, 2.0, null)).lage
        assertEquals(lage, Sichtungslage.dekodiert(lage.kodiert()))
    }

    @Test
    fun `die Feldnamen der Patienten sind die des Servers`() {
        val lage = Sichtungslage.neu("S2", start).erfasse("AB-12", Sichtungskategorie.SK1, start).lage
        val json = Json.parseToJsonElement(lage.kodiert()).jsonObject
        val p = json.getValue("patients").jsonArray.first().jsonObject
        assertEquals("AB12", p.getValue("number").jsonPrimitive.content)
        assertEquals("pat", p.getValue("number_kind").jsonPrimitive.content)
        assertNotNull(p["client_id"])
        val s = p.getValue("triages").jsonArray.first().jsonObject
        assertEquals("sk1", s.getValue("category").jsonPrimitive.content)
        assertNotNull(s["at"])
        assertEquals("S2", json.getValue("prefix").jsonPrimitive.content)
    }

    @Test
    fun `Bericht fuer das PDF`() {
        var lage = Sichtungslage.neu("S7", start).erfasse("1", Sichtungskategorie.SK2, start, von = "J. Muster").lage
        val a = lage.erfasse(null, Sichtungskategorie.SK3, start.plusSeconds(60))
        lage = a.lage.setzeNotiz(a.id(), "Bein", start.plusSeconds(90)).lage
        val bericht = lage.bericht(start.plusSeconds(120))
        assertEquals("Sichtung S7", bericht.titel)
        assertEquals(1, bericht.zaehler[Sichtungskategorie.SK2])
        assertEquals(2, bericht.patientenAnzahl)
        assertEquals(listOf("S7-001", "1"), bericht.zeilen.map { it.nummer })
        assertEquals("Bein", bericht.zeilen[0].notiz)
        assertEquals("J. Muster", bericht.zeilen[1].gesichtetVon)
        assertEquals(Anzeige.kategorie(Sichtungskategorie.SK3), bericht.zeilen[0].kategorie)
        assertEquals(Anzeige.NICHT_GESICHTET, Anzeige.kategorie(null))
        assertEquals(
            listOf("SK I", "SK II", "SK III", "SK IV", "tot", "unverletzt"),
            Sichtungskategorie.entries.map { Anzeige.kategorie(it) },
        )
    }

    @Test
    fun `Saetze und Anzahl der Sichtung`() {
        assertEquals("1 Patient", Anzeige.patientenAnzahl(1))
        assertEquals("8 Patienten", Anzeige.patientenAnzahl(8))
        assertEquals("akut", Anzeige.kategorieText(Sichtungskategorie.SK1))
        assertEquals(Anzeige.NUMMER_VERGEBEN, Anzeige.meldungSichtung(Sichtungsfehler.NUMMER_VERGEBEN))
        assertEquals(Anzeige.LAGE_VOLL, Anzeige.meldungSichtung(Sichtungsfehler.LAGE_VOLL))
        assertEquals(Anzeige.ZU_VIELE_SICHTUNGEN, Anzeige.meldungSichtung(Sichtungsfehler.ZU_VIELE_SICHTUNGEN))
        assertEquals(Anzeige.NUMMER_UNGUELTIG, Anzeige.meldungSichtung(Sichtungsfehler.UNBEKANNT))
    }
}

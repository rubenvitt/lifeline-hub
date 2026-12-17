package dev.rubeen.lifeline.helferkern

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

/**
 * „An Hub senden“ (LLH-2447) gegen `src-tauri/faelle/helfer-sichtung.json`: Body aus den offenen
 * Patienten, Entscheidung je Antwort, Stand danach, Frist mit Verbindung und Liste der Ziele.
 * Gegenstück: `ios/HelferKern/Tests/HelferKernTests/SichtungSendenTests.swift`; der Server prüft
 * jeden Body.
 */
class SichtungSendenFaelleTest {
    @Serializable
    private class Datei(
        val sendung: List<SendungFall>,
        val antwort_sendung: List<AntwortFall>,
        val frist_verbunden: List<FristFall>,
        val ziele: List<ZieleFall>,
    )

    @Serializable
    private class Antwort(val status: Int, val reason: String? = null, val patients: List<Quittungseingang>? = null)

    @Serializable
    private class Danach(val state: String? = null, val reason: String? = null, val offen: List<String>, val zeilen: Map<String, String>)

    @Serializable
    private class SendungFall(
        val beschreibung: String,
        val lage: JsonObject,
        val von: String? = null,
        val jetzt: String,
        val body: JsonObject? = null,
        val antwort: Antwort? = null,
        val folge: String? = null,
        val danach: Danach,
    )

    @Serializable
    private class AntwortFall(val weg: String, val status: Int, val reason: String? = null, val folge: String)

    @Serializable
    private class FristFall(val state: String, val offen: Boolean, val stunden_seit_aenderung: Double, val geloescht: Boolean)

    @Serializable
    private class Kopplung(val server: String, val einsatz_id: Long, val name: String)

    @Serializable
    private class Erwartet(
        val weg: String,
        val server: String,
        val einsatz_id: Long,
        val sendbar: Boolean,
        val vermittelt: Boolean = false,
        val erreichbar: Boolean = true,
    )

    @Serializable
    private class ZieleFall(
        val beschreibung: String,
        val kopplung: Kopplung? = null,
        val heimat: String? = null,
        val heimat_ziele: JsonArray,
        val erwartet: List<Erwartet>,
    )

    private val datei = GemeinsameFaelle.load("helfer-sichtung.json", Datei.serializer())

    /**
     * JSON ohne Felder mit `null` (sie dürfen im Body fehlen), Zahlen als Double (der Body hat keine
     * Wahrheitswerte), wie `ohneNull` im Swift-Test.
     */
    private fun ohneNull(wert: JsonElement): Any? = when (wert) {
        is JsonObject -> wert.filterValues { it != JsonNull }.mapValues { ohneNull(it.value) }
        is JsonArray -> wert.map { ohneNull(it) }
        JsonNull -> null
        is JsonPrimitive -> if (wert.isString) wert.content else wert.doubleOrNull ?: wert.booleanOrNull
    }

    @Test
    fun `Sendungen`() {
        assertTrue(datei.sendung.size >= 5)
        for (fall in datei.sendung) {
            val wo = fall.beschreibung
            var lage = Sichtungslage.dekodiert(fall.lage.toString())
            val auftrag = lage.sendeauftrag(Instant.parse(fall.jetzt), fall.von)
            when {
                auftrag == null && fall.body == null -> Unit
                auftrag != null && fall.body != null -> {
                    val ist = Json.parseToJsonElement(auftrag.kodiert())
                    assertEquals(ohneNull(fall.body), ohneNull(ist), wo)
                }
                else -> fail("$wo: Auftrag ${if (auftrag == null) "fehlt" else "unerwartet"}")
            }
            val antwort = fall.antwort
            if (antwort != null && auftrag != null) {
                val weg = assertNotNull(lage.verbindung?.weg, wo)
                val folge = entscheideSendung(weg, antwort.status, antwort.reason)
                assertEquals(fall.folge, folge.code, wo)
                lage = lage.nachSendung(auftrag, folge, antwort.patients.orEmpty())
            }
            assertEquals(fall.danach.state, lage.verbindung?.stand?.wert, wo)
            assertEquals(fall.danach.reason, lage.verbindung?.grund?.wert, wo)
            assertEquals(fall.danach.offen, lage.offene.map { it.nummer }, wo)
            assertEquals(fall.danach.zeilen, lage.patienten.associate { it.nummer to lage.zustellung(it).code }, wo)
            // Die Ablage behält Verbindung und Quittungen.
            assertEquals(lage, Sichtungslage.dekodiert(lage.kodiert()), wo)
        }
    }

    @Test
    fun `Antworten auf die Sendung`() {
        assertTrue(datei.antwort_sendung.isNotEmpty())
        for (fall in datei.antwort_sendung) {
            val weg = assertNotNull(Sendeweg.from(fall.weg), fall.weg)
            assertEquals(fall.folge, entscheideSendung(weg, fall.status, fall.reason).code, "${fall.weg} ${fall.status} ${fall.reason}")
        }
    }

    @Test
    fun `Frist mit Verbindung`() {
        val start = Instant.ofEpochSecond(1_796_000_000)
        assertTrue(datei.frist_verbunden.isNotEmpty())
        for (fall in datei.frist_verbunden) {
            var lage = Sichtungslage.neu("S7", start).erfasse("1", Sichtungskategorie.SK1, start).lage
            val ziel = Sendeziel(Sendeweg.GERAET, "https://hub.example", 7, "MANV", ort = null, gefuehrtVon = null, sendbar = true)
            lage = lage.verbinde(ziel, bestaetigt = fall.state != "pending", jetzt = start)
            if (!fall.offen) {
                val auftrag = assertNotNull(lage.sendeauftrag(start, null))
                lage = lage.nachSendung(
                    auftrag,
                    Sendefolge.Quittiert,
                    listOf(Quittungseingang(lage.patienten[0].clientId, "R-001", "new")),
                )
            }
            if (fall.state == "released") lage = lage.loese(Loesegrund.VON_HAND)
            assertEquals(fall.state, lage.verbindung?.stand?.wert)
            val jetzt = start.plusMillis((fall.stunden_seit_aenderung * 3_600_000).toLong())
            assertEquals(fall.geloescht, lage.isAbgelaufen(jetzt), "${fall.state} offen ${fall.offen} ${fall.stunden_seit_aenderung} h")
        }
    }

    @Test
    fun `Ziele`() {
        assertTrue(datei.ziele.isNotEmpty())
        for (fall in datei.ziele) {
            val heimatZiele = assertNotNull(Wire.sendeziele(fall.heimat_ziele.toString()), fall.beschreibung)
            val kopplung = fall.kopplung?.let { Kopplungsziel(it.server, it.einsatz_id, it.name) }
            val ziele = Sendeziel.liste(kopplung, fall.heimat, heimatZiele)
            assertEquals(
                fall.erwartet.map { "${it.weg} ${it.server} ${it.einsatz_id} ${it.sendbar} ${it.vermittelt} ${it.erreichbar}" },
                ziele.map { "${it.weg.wert} ${it.server} ${it.einsatzId} ${it.sendbar} ${it.vermittelt} ${it.erreichbar}" },
                fall.beschreibung,
            )
        }
    }
}

class SichtungSendenTest {
    private val start: Instant = Instant.ofEpochSecond(1_796_000_000)
    private val ziel = Sendeziel(Sendeweg.GERAET, "https://hub.example", 7, "MANV Bahnhof", ort = null, gefuehrtVon = "Hub", sendbar = true)

    private fun lageMitZwei(): Sichtungslage = Sichtungslage.neu("S7", start)
        .erfasse("111", Sichtungskategorie.SK1, start).lage
        .erfasse(null, null, start).lage

    private fun quittungen(lage: Sichtungslage, nr: (Int) -> String, ergebnis: String = "new") =
        lage.patienten.mapIndexed { i, p -> Quittungseingang(p.clientId, nr(i), ergebnis) }

    @Test
    fun `ohne Verbindung gibt es keinen Auftrag`() {
        assertNull(lageMitZwei().sendeauftrag(start, null))
    }

    @Test
    fun `Verbinden macht alle offen und wartet ohne Bestaetigung`() {
        val lage = lageMitZwei().verbinde(ziel, bestaetigt = false, jetzt = start)
        assertEquals(Verbindungsstand.VORGEMERKT, lage.verbindung?.stand)
        assertEquals(2, lage.offene.size)
        assertEquals(Hubband.Vorgemerkt, lage.band)
        assertNotNull(lage.sendeauftrag(start, null))
    }

    @Test
    fun `eine Aenderung waehrend der Sendung bleibt offen`() {
        var lage = lageMitZwei().verbinde(ziel, bestaetigt = true, jetzt = start)
        val auftrag = assertNotNull(lage.sendeauftrag(start, null))
        val erster = lage.patienten[0].clientId
        lage = lage.nachsichten(erster, Sichtungskategorie.SK2, start.plusSeconds(5)).lage
        lage = lage.nachSendung(auftrag, Sendefolge.Quittiert, quittungen(lage, { "R-00${it + 1}" }))
        assertEquals(listOf(erster), lage.offene.map { it.clientId })
        assertEquals(Hubband.Offen(1), lage.band)
        assertEquals(Zustellung.Quittiert("R-002"), lage.zustellung(lage.patienten[1]))
    }

    @Test
    fun `ein Fundort nach der Sendung macht den Patienten wieder offen ohne die Frist zu beruehren`() {
        var lage = lageMitZwei().verbinde(ziel, bestaetigt = true, jetzt = start)
        val auftrag = assertNotNull(lage.sendeauftrag(start, null))
        lage = lage.nachSendung(auftrag, Sendefolge.Quittiert, quittungen(lage, { "R-1" }, "matched"))
        assertTrue(lage.offene.isEmpty())
        assertEquals(Hubband.AllesUebermittelt, lage.band)
        val geaendert = lage.geaendert
        lage = lage.setzeFundort(lage.patienten[0].clientId, Fundort(1.0, 2.0, 5.0))
        assertEquals(1, lage.offene.size)
        assertEquals(geaendert, lage.geaendert)
    }

    @Test
    fun `ein anderer Einsatz vergisst die Quittungen`() {
        var lage = lageMitZwei().verbinde(ziel, bestaetigt = true, jetzt = start)
        val auftrag = assertNotNull(lage.sendeauftrag(start, null))
        lage = lage.nachSendung(auftrag, Sendefolge.Quittiert, quittungen(lage, { "R-1" }))
        lage = lage.verbinde(ziel, bestaetigt = true, jetzt = start)
        assertTrue(lage.offene.isEmpty(), "derselbe Einsatz behält die Quittungen")
        lage = lage.verbinde(ziel.copy(einsatzId = 8), bestaetigt = true, jetzt = start)
        assertEquals(2, lage.offene.size)
        assertNull(lage.verbindung?.grund)
    }

    @Test
    fun `die Antwort einer anderen Verbindung zaehlt nicht`() {
        var lage = lageMitZwei().verbinde(ziel, bestaetigt = true, jetzt = start)
        val auftrag = assertNotNull(lage.sendeauftrag(start, null))
        lage = lage.verbinde(ziel.copy(einsatzId = 8), bestaetigt = true, jetzt = start)
        lage = lage.nachSendung(auftrag, Sendefolge.Geloest(Loesegrund.EINSATZ_WEG), emptyList())
        assertEquals(Verbindungsstand.VERBUNDEN, lage.verbindung?.stand)
        assertEquals(8L, lage.verbindung?.einsatzId)
    }

    @Test
    fun `von Hand geloest sendet nichts mehr`() {
        val lage = lageMitZwei().verbinde(ziel, bestaetigt = true, jetzt = start).loese(Loesegrund.VON_HAND)
        assertNull(lage.sendeauftrag(start, null))
        assertEquals(Hubband.Geloest(Loesegrund.VON_HAND), lage.band)
        assertEquals(Zustellung.NichtZugestellt, lage.zustellung(lage.patienten[0]))
    }

    @Test
    fun `Uebergabeergebnis zaehlt neu, ergaenzt und mehrdeutig`() {
        var lage = Sichtungslage.neu("S7", start)
        lage = lage.erfasse("111", Sichtungskategorie.SK1, start, neueId = ids("a")).lage
        lage = lage.erfasse("222", Sichtungskategorie.SK2, start, neueId = ids("b")).lage
        lage = lage.erfasse("333", Sichtungskategorie.SK3, start, neueId = ids("c")).lage
        lage = lage.erfasse("444", Sichtungskategorie.SK3, start, neueId = ids("d")).lage
        val ergebnis = lage.uebergabeergebnis(
            listOf(
                Quittungseingang("a", "R-1", "new"),
                Quittungseingang("b", "R-2", "ambiguous"),
                Quittungseingang("c", "R-3", "matched"),
                Quittungseingang("d", "R-4", "cancelled"),
            ),
        )
        assertEquals(Uebergabeergebnis(neu = 2, ergaenzt = 1, mehrfach = listOf("222"), nichtUebernommen = 1), ergebnis)
        assertEquals("2 neu, 1 ergänzt, 1 nicht übernommen", Anzeige.uebergabe(ergebnis))
    }

    @Test
    fun `alte Ablage ohne Verbindung liest sich weiter`() {
        val alt = """
            {"changed_at":"2026-12-04T09:50:00Z","patients":[{"changed_at":"2026-12-04T09:50:00Z",
            "client_id":"p","number":"1","number_kind":"pat","triages":[{"at":"2026-12-04T09:50:00Z",
            "category":"sk1","client_id":"s"}]}],"prefix":"S7","provisional_count":0,
            "started_at":"2026-12-04T09:38:00Z"}
        """.trimIndent()
        val lage = Sichtungslage.dekodiert(alt)
        assertNull(lage.verbindung)
        assertNull(lage.patienten[0].quittung)
        assertEquals(Hubband.Keins, lage.band)
    }

    @Test
    fun `Zeiten im Body stehen auf die Sekunde`() {
        val genau = start.plusMillis(1_234)
        val lage = Sichtungslage.neu("S7", genau).erfasse("111", Sichtungskategorie.SK1, genau).lage
            .verbinde(ziel, bestaetigt = true, jetzt = genau)
        val text = assertNotNull(lage.sendeauftrag(genau.plusNanos(5), " J. Muster ")).kodiert()
        val sekunde = start.plusSeconds(1)
        assertTrue("\"sent_at\":\"$sekunde\"" in text, text)
        assertTrue("\"at\":\"$sekunde\"" in text, text)
        assertTrue(".234" !in text, text)
        assertTrue("\"triaged_by\":\"J. Muster\"" in text, text)
    }

    @Test
    fun `ein leerer Name fehlt im Body, eine Sichtung ohne Kategorie steht mit null`() {
        val lage = Sichtungslage.neu("S7", start).erfasse(null, null, start).lage.verbinde(ziel, bestaetigt = true, jetzt = start)
        val text = assertNotNull(lage.sendeauftrag(start, "  ")).kodiert()
        assertTrue("triaged_by" !in text, text)
        assertTrue("\"category\":null" in text, text)
        assertTrue("\"note\"" !in text && "\"lat\"" !in text, text)
    }

    @Test
    fun `eine unlesbare Antwort ist keine Sendeantwort`() {
        assertNull(Sendeantwort.dekodiert("<html>"))
        assertEquals(
            listOf(Quittungseingang("p", "R-1", "new")),
            Sendeantwort.dekodiert("""{"patients":[{"client_id":"p","person_id":3,"registration_number":"R-1","result":"new"}]}""")?.patients,
        )
    }

    private fun ids(vorne: String): NeueId {
        var n = 0
        return NeueId {
            n += 1
            if (n == 1) vorne else "$vorne-$n"
        }
    }
}

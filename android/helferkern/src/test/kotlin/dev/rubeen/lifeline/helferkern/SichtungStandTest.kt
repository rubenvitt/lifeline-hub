package dev.rubeen.lifeline.helferkern

import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/**
 * Rückkanal vom Hub (LLH-2451) gegen `src-tauri/faelle/helfer-sichtung.json` („stand“): Body aus den
 * quittierten Patienten, Stand danach, geltende Kategorie, Zähler, Storno und Verbleib. Gegenstück:
 * `ios/HelferKern/Tests/HelferKernTests/SichtungStandTests.swift`; der Server prüft jeden Body.
 */
class SichtungStandFaelleTest {
    @Serializable
    private class Datei(val stand: List<StandFall>)

    @Serializable
    private class Antwort(val status: Int, val reason: String? = null, val body: JsonObject? = null)

    @Serializable
    private class Zeile(
        val kategorie: String? = null,
        val vom_hub: Boolean,
        val storniert: Boolean,
        val verbleib: String? = null,
        val nimmt_sichtung: Boolean,
    )

    @Serializable
    private class Ziel(val eingabe: String, val ergebnis: String)

    @Serializable
    private class Nachsichtung(val nummer: String, val kategorie: String, val ergebnis: String)

    @Serializable
    private class Danach(
        val state: String? = null,
        val reason: String? = null,
        val changed_at: String,
        val hub_fetched_at: String? = null,
        val hub_zeit: Map<String, String> = emptyMap(),
        val zaehler: Map<String, Int>,
        val zeilen: Map<String, Zeile>,
        val offen: List<String>,
        val ziele: List<Ziel>,
        val nachsichten: List<Nachsichtung>,
    )

    @Serializable
    private class StandFall(
        val beschreibung: String,
        val lage: JsonObject,
        val jetzt: String,
        val body: JsonObject? = null,
        val antwort: Antwort? = null,
        val folge: String? = null,
        val danach: Danach,
    )

    private val datei = GemeinsameFaelle.load("helfer-sichtung.json", Datei.serializer())

    @Test
    fun `Stand vom Hub`() {
        assertTrue(datei.stand.size >= 5)
        for (fall in datei.stand) {
            val wo = fall.beschreibung
            val jetzt = Instant.parse(fall.jetzt)
            var lage = Sichtungslage.dekodiert(fall.lage.toString())
            val auftrag = lage.standauftrag()
            when {
                auftrag == null && fall.body == null -> Unit
                auftrag != null && fall.body != null ->
                    assertEquals(fall.body, Json.parseToJsonElement(auftrag.kodiert()), wo)
                else -> fail("$wo: Auftrag ${if (auftrag == null) "fehlt" else "unerwartet"}")
            }
            val antwort = fall.antwort
            if (antwort != null && auftrag != null) {
                val folge = entscheideSendung(auftrag.weg, antwort.status, antwort.reason)
                assertEquals(fall.folge, folge.code, wo)
                val inhalt = antwort.body?.let { assertNotNull(Standantwort.dekodiert(it.toString()), wo) }
                lage = lage.nachStand(auftrag, folge, inhalt, jetzt)
            }
            val d = fall.danach
            assertEquals(d.state, lage.verbindung?.stand?.wert, wo)
            assertEquals(d.reason, lage.verbindung?.grund?.wert, wo)
            // Abholen ist keine Änderung im Sinn der Frist (R7).
            assertEquals(Instant.parse(d.changed_at), lage.geaendert, wo)
            assertEquals(d.hub_fetched_at?.let(Instant::parse), lage.hubAbgeholt, wo)
            for ((nummer, zeit) in d.hub_zeit) {
                val p = assertNotNull(lage.patienten.firstOrNull { it.nummer == nummer }, wo)
                assertEquals(Instant.parse(zeit), p.hubstand?.gesichtet, "$wo: $nummer")
            }
            val z = lage.zaehler
            val zaehler = Sichtungskategorie.entries.associate { it.wert to z[it] } + ("nicht_gesichtet" to z.nichtGesichtet)
            assertEquals(d.zaehler, zaehler, wo)
            for ((nummer, erwartet) in d.zeilen) {
                val p = assertNotNull(lage.patienten.firstOrNull { it.nummer == nummer }, "$wo: $nummer")
                assertEquals(erwartet.kategorie, p.geltendeKategorie?.wert, "$wo: $nummer Kategorie")
                assertEquals(erwartet.vom_hub, p.isKategorieVomHub, "$wo: $nummer vom Hub")
                assertEquals(erwartet.storniert, p.isStorniert, "$wo: $nummer storniert")
                assertEquals(erwartet.verbleib, p.verbleib?.wert, "$wo: $nummer Verbleib")
                assertEquals(erwartet.nimmt_sichtung, p.nimmtSichtung, "$wo: $nummer nimmt Sichtung")
            }
            assertEquals(d.offen, lage.offene.map { it.nummer }, wo)
            // Die Ablage behält den Stand.
            assertEquals(lage, Sichtungslage.dekodiert(lage.kodiert()), wo)
            for (ziel in d.ziele) {
                assertEquals(ziel.ergebnis, lage.ziel(ziel.eingabe).code, "$wo: ${ziel.eingabe}")
            }
            for (n in d.nachsichten) {
                val p = assertNotNull(lage.patienten.firstOrNull { it.nummer == n.nummer }, "$wo: ${n.nummer}")
                val ergebnis = lage.nachsichten(p.clientId, Sichtungskategorie.from(n.kategorie), jetzt)
                assertEquals(n.ergebnis, ergebnis.ergebnis.code, "$wo: nachsichten ${n.nummer}")
                lage = ergebnis.lage
            }
        }
    }

    @Test
    fun `eine Hub-Sichtung wird nie zur eigenen und nie zurueckgesendet`() {
        val fall = datei.stand.first()
        var lage = Sichtungslage.dekodiert(fall.lage.toString())
        val auftrag = assertNotNull(lage.standauftrag())
        val antwort = assertNotNull(Standantwort.dekodiert(fall.antwort!!.body.toString()))
        lage = lage.nachStand(auftrag, Sendefolge.Quittiert, antwort, Instant.parse(fall.jetzt))
        val p = lage.patienten.first { it.nummer == "12345678" }
        assertTrue(p.isKategorieVomHub)
        assertEquals(1, p.sichtungen.size)
        assertEquals(Sichtungskategorie.SK2, p.kategorie)
        // Offen bleibt nur, was das Handy selbst geändert hat.
        assertFalse(lage.isOffen(p))
        val body = assertNotNull(lage.sendeauftrag(Instant.parse(fall.jetzt), null)).body
        assertEquals(listOf("77"), body.patienten.map { it.nummer })
    }

    @Test
    fun `der Bericht zeigt die geltende Kategorie und Stornierte als eigenen Block`() {
        val fall = datei.stand.first()
        var lage = Sichtungslage.dekodiert(fall.lage.toString())
        val auftrag = assertNotNull(lage.standauftrag())
        val antwort = assertNotNull(Standantwort.dekodiert(fall.antwort!!.body.toString()))
        val jetzt = Instant.parse(fall.jetzt)
        lage = lage.nachStand(auftrag, Sendefolge.Quittiert, antwort, jetzt)
        val b = lage.bericht(jetzt)
        assertEquals(3, b.patientenAnzahl)
        assertEquals(listOf("77", "S7-001", "12345678"), b.zeilen.map { it.nummer })
        val hub = b.zeilen.first { it.nummer == "12345678" }
        assertEquals(Anzeige.kategorie(Sichtungskategorie.SK1), hub.kategorie)
        assertTrue(hub.isVomHub)
        assertEquals(Anzeige.ABTRANSPORTIERT, b.zeilen.first { it.nummer == "S7-001" }.verbleib)
        assertEquals(listOf("AB12"), b.stornierte.map { it.nummer })
    }

    @Test
    fun `ein anderer Einsatz vergisst den Stand`() {
        val fall = datei.stand.first()
        var lage = Sichtungslage.dekodiert(fall.lage.toString())
        val auftrag = assertNotNull(lage.standauftrag())
        val antwort = assertNotNull(Standantwort.dekodiert(fall.antwort!!.body.toString()))
        val jetzt = Instant.parse(fall.jetzt)
        lage = lage.nachStand(auftrag, Sendefolge.Quittiert, antwort, jetzt)
        val gleich = Sendeziel(Sendeweg.GERAET, "https://hub.example/", 7, "MANV Bahnhof", null, null, true)
        assertEquals(lage.hubAbgeholt, lage.verbinde(gleich, true, jetzt).hubAbgeholt)
        val anders = gleich.copy(einsatzId = 8)
        val neu = lage.verbinde(anders, true, jetzt)
        assertNull(neu.hubAbgeholt)
        assertTrue(neu.patienten.all { it.hubstand == null && it.quittung == null })
        // Ein Auftrag des alten Einsatzes zählt nach dem Wechsel nicht.
        assertEquals(neu, neu.nachStand(auftrag, Sendefolge.Quittiert, antwort, jetzt))
    }

    @Test
    fun `eine unlesbare Antwort ist keine`() {
        assertNull(Standantwort.dekodiert("{}"))
        assertNull(Standantwort.dekodiert("""{"server_time":"gestern","patients":[]}"""))
        val unbekannt = assertNotNull(
            Standantwort.dekodiert(
                """{"server_time":"2026-12-04T10:00:00Z","patients":[{"client_id":"a","registration_number":"R-1",""" +
                    """"category":"sk9","triaged_at":null,"own":false,"cancelled":false,"whereabouts":"elsewhere",""" +
                    """"accepts_triage":true,"neu":1}]}""",
            ),
        )
        assertEquals("elsewhere", unbekannt.patienten.single().verbleib)
    }
}

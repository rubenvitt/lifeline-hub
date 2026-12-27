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
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

/**
 * Geführte Vorsichtung (LLH-2449) gegen `src-tauri/faelle/helfer-vorsichtung.json`; der iOS-Kern
 * (`VorsichtungTests`) und der Server (`crates/lifeline-fachmodule/src/helfer/vorsichtung.rs`) prüfen dieselben Fälle.
 */
class VorsichtungTest {
    @Serializable
    private class Datei(val ablauf: List<Fall>)

    @Serializable
    private class Fall(val name: String, val verfahren: String, val eingaben: List<String>, val erwartet: Erwartet)

    @Serializable
    private class Erwartet(
        val stand: String,
        val kategorie: String? = null,
        val grund: String? = null,
        val blutung: Boolean? = null,
        val schritt: String? = null,
    )

    @Test
    fun `gemeinsame Faelle`() {
        val datei = GemeinsameFaelle.load("helfer-vorsichtung.json", Datei.serializer())
        assertTrue(datei.ablauf.size > 20)
        for (fall in datei.ablauf) {
            val v = assertNotNull(Vorsichtungsverfahren.mit(fall.verfahren), fall.name)
            var gang = Vorsichtungsgang(v)
            for (e in fall.eingaben) {
                gang = when (e) {
                    "ja" -> gang.ja()
                    "nein" -> gang.nein()
                    "weiter" -> gang.weiter()
                    "zurueck" -> gang.zurueck() ?: gang
                    else -> fail("${fall.name}: unbekannte Eingabe $e")
                }
            }
            when (val s = gang.stand) {
                is Vorsichtungsgang.Stand.Vorschlag -> {
                    assertEquals("vorschlag", fall.erwartet.stand, fall.name)
                    assertEquals(fall.erwartet.kategorie, s.vorschlag.kategorie.wert, fall.name)
                    assertEquals(fall.erwartet.grund, s.vorschlag.vorsichtung.grund, fall.name)
                    assertEquals(fall.erwartet.blutung, s.vorschlag.vorsichtung.blutungGestoppt, fall.name)
                    assertEquals(v.kennung, s.vorschlag.vorsichtung.verfahren, fall.name)
                }
                is Vorsichtungsgang.Stand.Frage -> {
                    assertEquals("frage", fall.erwartet.stand, fall.name)
                    assertEquals(fall.erwartet.schritt, s.schritt.kennung, fall.name)
                }
                is Vorsichtungsgang.Stand.Massnahme -> {
                    assertEquals("massnahme", fall.erwartet.stand, fall.name)
                    assertEquals(fall.erwartet.schritt, s.schritt.kennung, fall.name)
                }
            }
        }
    }

    @Test
    fun `drei Verfahren ohne SK IV und unverletzt`() {
        assertEquals(listOf("mstart-by-2025", "prior-2018", "tacstart-2018"), Vorsichtungsverfahren.alle.map { it.kennung })
        for (v in Vorsichtungsverfahren.alle) {
            val kategorien = v.schritte.mapNotNull { it.kategorie } + v.sonst.kategorie
            assertFalse(Sichtungskategorie.SK4 in kategorien)
            assertFalse(Sichtungskategorie.UNVERLETZT in kategorien)
            assertTrue(v.lage.isNotEmpty())
        }
    }

    @Test
    fun `zurueck am Anfang fuehrt hinaus`() {
        val gang = Vorsichtungsgang(Vorsichtungsverfahren.alle[0])
        assertFalse(gang.kannZurueck)
        assertNull(gang.zurueck())
        val weiter = gang.nein()
        assertTrue(weiter.kannZurueck)
        assertEquals(gang, weiter.zurueck())
    }

    @Test
    fun beschreibung() {
        assertEquals(
            "PRIOR: Atemstörung · Blutung gestoppt",
            Vorsichtungsverfahren.beschreibung(Vorsichtung("prior-2018", "atmung", true)),
        )
        assertEquals("mSTaRT: Keiner der Punkte", Vorsichtungsverfahren.beschreibung(Vorsichtung("mstart-by-2025", "sonst", false)))
        assertNull(Vorsichtungsverfahren.beschreibung(Vorsichtung("x-1", "a", false)))
    }

    @Test
    fun einstellung() {
        var e = Vorsichtungseinstellung()
        assertTrue(e.mussFestlegen)
        assertTrue(e.zeigtGefuehrt)
        assertFalse(e.beginntGefuehrt)
        e = e.copy(eigenes = Vorsichtungseinstellung.OHNE)
        assertFalse(e.zeigtGefuehrt)
        e = e.copy(immerGefuehrt = true)
        assertFalse(e.beginntGefuehrt)
        e = e.copy(eigenes = "prior-2018")
        assertTrue(e.beginntGefuehrt)
        assertEquals("PRIOR", e.verfahren?.name)
        e = e.copy(vorgabe = "tacstart-2018")
        assertTrue(e.isGesperrt)
        assertEquals("tacstart-2018", e.verfahren?.kennung)
        e = e.copy(vorgabe = "neu-2030")
        assertFalse(e.isGesperrt)
        assertEquals("prior-2018", e.verfahren?.kennung)
    }

    @Test
    fun `nur der Vorschlag wird mitgeschrieben`() {
        val t = Instant.ofEpochSecond(1_800_000_000)
        var n = 0
        val id = NeueId { "id-${++n}" }
        val vorschlag = Vorsichtungsvorschlag(Sichtungskategorie.SK1, Vorsichtung("prior-2018", "atmung", true))
        var lage = Sichtungslage(kuerzel = "S1", begonnen = t, geaendert = t)
        lage = lage.erfasse("A1", Sichtungskategorie.SK1, t, vorschlag = vorschlag, neueId = id).lage
        lage = lage.erfasse("A2", Sichtungskategorie.SK2, t, vorschlag = vorschlag, neueId = id).lage
        assertEquals(vorschlag.vorsichtung, lage.patienten[0].sichtungen[0].vorsichtung)
        assertNull(lage.patienten[1].sichtungen[0].vorsichtung)
        lage = lage.nachsichten("id-3", Sichtungskategorie.SK1, t, vorschlag = vorschlag, neueId = id).lage
        assertEquals(vorschlag.vorsichtung, lage.patienten[1].sichtungen[1].vorsichtung)
        assertEquals("PRIOR: Atemstörung · Blutung gestoppt", lage.bericht(t).zeilen.first { it.nummer == "A1" }.grund)

        assertEquals(lage, Sichtungslage.dekodiert(lage.kodiert()))
        val json = Json.parseToJsonElement(lage.kodiert()).jsonObject
        val patienten = json["patients"]!!.jsonArray
        val mit = patienten[0].jsonObject["triages"]!!.jsonArray[0].jsonObject
        assertEquals("prior-2018", mit["method"]!!.jsonPrimitive.content)
        assertEquals("atmung", mit["reason"]!!.jsonPrimitive.content)
        assertTrue(mit["bleeding_controlled"]!!.jsonPrimitive.boolean)
        val ohne = patienten[1].jsonObject["triages"]!!.jsonArray[0].jsonObject
        assertNull(ohne["method"])
        assertNull(ohne["bleeding_controlled"])
    }

    @Test
    fun `Lagefragen einmal je Verfahren`() {
        val t = Instant.ofEpochSecond(1_800_000_000)
        val v = Vorsichtungsverfahren.alle[1]
        var lage = Sichtungslage(kuerzel = "S1", begonnen = t, geaendert = t)
        assertTrue(lage.brauchtLagefragen(v))
        lage = lage.merkeLagefragen(v).merkeLagefragen(v)
        assertFalse(lage.brauchtLagefragen(v))
        assertTrue(lage.brauchtLagefragen(Vorsichtungsverfahren.alle[0]))
        assertEquals(listOf("prior-2018"), lage.lagefragenGezeigt)
        assertEquals(lage, Sichtungslage.dekodiert(lage.kodiert()))
    }
}

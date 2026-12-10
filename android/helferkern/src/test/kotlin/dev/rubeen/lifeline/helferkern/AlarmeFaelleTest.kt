package dev.rubeen.lifeline.helferkern

import java.lang.reflect.Modifier
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement

/**
 * Alarme an Helfergeräte (ADR-0176) gegen `src-tauri/faelle/helfer-alarm.json`; `nutzlast` und
 * `meldung` gelten nur für iOS (Push). Der iOS-Kern prüft dieselben Abschnitte.
 */
class AlarmeFaelleTest {
    @Serializable
    private class Datei(
        val antwort: List<AntwortFall>,
        val minuten: List<Int>,
        val anmelden: List<AnmeldenFall>,
        val antwort_folge: List<FolgeFall>,
        val join_folge: List<JoinFall>,
        val sse: List<SseFall>,
        val mitteilung: List<MitteilungFall>,
        val erinnerung: Erinnerung,
        val texte: Map<String, String>,
    )

    @Serializable
    private class AntwortFall(val beschreibung: String, val wahl: String, val minuten: Int? = null, val erwartet: JsonElement? = null)

    @Serializable
    private class AnmeldenErwartung(val join: Boolean, val hinweis: String? = null)

    @Serializable
    private class AnmeldenFall(val beschreibung: String, val antwort: String, val kopplung: String, val erwartet: AnmeldenErwartung)

    @Serializable
    private class FolgeFall(val beschreibung: String, val status: Int, val grund: String? = null, val erwartet: String)

    @Serializable
    private class JoinErwartung(val folge: String, val hinweis: String? = null)

    @Serializable
    private class JoinFall(val beschreibung: String, val status: Int, val grund: String? = null, val erwartet: JoinErwartung)

    @Serializable
    private class SseEreignis(val art: String, val alarm_id: Long? = null)

    @Serializable
    private class SseFall(val beschreibung: String, val eingabe: String, val ereignisse: List<SseEreignis>)

    @Serializable
    private class MitteilungFall(val beschreibung: String, val alarm: HelferAlarm, val bereits_gemeldet: List<Long>, val erwartet: Boolean)

    @Serializable
    private class Erinnerung(val nach_s: List<Long>, val praefix: String, val faelle: List<ErinnerungFall>)

    @Serializable
    private class ErinnerungFall(
        val beschreibung: String,
        val alarm: HelferAlarm,
        val gemeldete_stufe: Int,
        val jetzt: String,
        val erwartet: Int? = null,
    )

    private fun datei() = GemeinsameFaelle.load("helfer-alarm.json", Datei.serializer())

    @Test
    fun `jeder gemeinsame Fall von antwort gilt`() {
        val faelle = datei().antwort
        assertTrue(faelle.size >= 6)
        for (fall in faelle) {
            val wahl = Alarmwahl.aus(fall.wahl, fall.minuten)
            val body = wahl?.let(Alarme::sendung)?.let { Json.parseToJsonElement(Wire.antwortsendung(it)) }
            assertEquals(fall.erwartet, body, fall.beschreibung)
        }
    }

    @Test
    fun `die Minuten sind die der Faelle`() {
        assertEquals(datei().minuten, Alarme.MINUTEN)
        for (m in Alarme.MINUTEN) assertEquals(Antwortsendung(Alarme.COMING_IN, m), Alarme.sendung(Alarmwahl.KommeIn(m)))
    }

    @Test
    fun `jeder gemeinsame Fall von anmelden gilt`() {
        val faelle = datei().anmelden
        assertTrue(faelle.size >= 6)
        for (fall in faelle) {
            val kopplung = Kopplungslage.entries.single { it.wire == fall.kopplung }
            val (join, hinweis) = Alarme.anmelden(fall.antwort, kopplung)
            assertEquals(fall.erwartet.join, join, fall.beschreibung)
            assertEquals(fall.erwartet.hinweis, hinweis, fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von antwort_folge gilt`() {
        val faelle = datei().antwort_folge
        assertTrue(faelle.size >= 10)
        for (fall in faelle) assertEquals(fall.erwartet, Alarme.antwortfolge(fall.status, fall.grund).wire, fall.beschreibung)
        assertEquals(Antwortfolge.entries.map { it.wire }.toSet(), faelle.map { it.erwartet }.toSet())
    }

    @Test
    fun `jeder gemeinsame Fall von join_folge gilt`() {
        val faelle = datei().join_folge
        assertTrue(faelle.size >= 7)
        for (fall in faelle) {
            val (folge, hinweis) = Alarme.anmeldefolge(fall.status, fall.grund)
            assertEquals(fall.erwartet.folge, folge.wire, fall.beschreibung)
            assertEquals(fall.erwartet.hinweis, hinweis, fall.beschreibung)
        }
        assertEquals(Anmeldefolge.entries.map { it.wire }.toSet(), faelle.map { it.erwartet.folge }.toSet())
    }

    @Test
    fun `jeder gemeinsame Fall von mitteilung gilt`() {
        val faelle = datei().mitteilung
        assertTrue(faelle.size >= 4)
        for (fall in faelle) {
            assertEquals(fall.erwartet, Alarme.sollMitteilen(fall.alarm, fall.bereits_gemeldet.toSet()), fall.beschreibung)
        }
    }

    @Test
    fun `jeder gemeinsame Fall von erinnerung gilt`() {
        val e = datei().erinnerung
        assertEquals(e.nach_s.map { it * 1_000 }, Alarme.ERINNERUNG_NACH_MS)
        assertEquals(e.praefix, Auftraege.ERINNERUNG)
        assertTrue(e.faelle.size >= 7)
        for (fall in e.faelle) {
            val jetzt = Wire.serverzeit(fall.jetzt) ?: error("jetzt unlesbar: ${fall.jetzt}")
            assertEquals(fall.erwartet, Alarme.erinnerungsstufe(fall.alarm, fall.gemeldete_stufe, jetzt.toEpochMilli()), fall.beschreibung)
        }
        val a = e.faelle.first().alarm
        assertEquals(a.keyword, Alarme.meldungTitel(a, 0))
        assertEquals(e.praefix + a.keyword, Alarme.meldungTitel(a, 1))
    }

    @Test
    fun `der Text der Meldung ist Ort und Text wie beim Server`() {
        val a = datei().mitteilung.first().alarm
        assertEquals("Musterstadt, Marktplatz\nSandsäcke füllen", Alarme.meldungText(a))
        assertEquals("Sandsäcke füllen", Alarme.meldungText(a.copy(location = " ")))
        assertEquals("", Alarme.meldungText(a.copy(location = null, text = null)))
    }

    @Test
    fun `die Liste von GET me alarms wird gelesen`() {
        val liste = Wire.alarme(
            """[{"id":3,"incident_id":42,"keyword":"Brand","location":null,"text":"x","triggered_at":"2026-12-10 10:00:00","response":"coming_in","minutes":10,"neu":1}]""",
        )
        assertEquals(listOf(HelferAlarm(3, 42, "Brand", null, "x", "2026-12-10 10:00:00", "coming_in", 10)), liste)
        assertEquals(null, Wire.alarme("kaputt"))
    }

    private fun SseEreignis.alsEreignis(): LiveEreignis = when (art) {
        "alarm" -> LiveEreignis.Alarm(alarm_id ?: error("alarm ohne alarm_id"))
        "probe" -> LiveEreignis.Probe
        "ende" -> LiveEreignis.AlarmEnde(alarm_id ?: error("ende ohne alarm_id"))
        "lebenszeichen" -> LiveEreignis.Lebenszeichen
        "unbekannt" -> LiveEreignis.Unbekannt
        else -> error("unbekannte Art $art")
    }

    @Test
    fun `jeder gemeinsame Fall von sse gilt im Geraetestrom`() {
        val faelle = datei().sse
        assertTrue(faelle.size >= 6)
        for (fall in faelle) {
            val erwartet = fall.ereignisse.map { it.alsEreignis() }
            assertEquals(erwartet, SseLeser(SseLeser.Strom.GERAET).text(fall.eingabe), fall.beschreibung)
        }
    }

    @Test
    fun `im Kopplungsstrom sind Alarme unbekannt`() {
        val text = "event: helfer_alarm\ndata: {\"alarm_id\":3}\n\nevent: helfer_alarm_ende\ndata: {\"alarm_id\":3}\n\n"
        assertEquals(listOf(LiveEreignis.Unbekannt, LiveEreignis.Unbekannt), SseLeser().text(text))
    }

    @Test
    fun `der Geraetestrom endet nur bei 401`() {
        assertEquals(Geraetestrom.Folge.VERBINDEN, Geraetestrom.nachAntwort(200))
        assertEquals(Geraetestrom.Folge.ENTZOGEN, Geraetestrom.nachAntwort(401))
        for (s in listOf(0, 302, 403, 404, 429, 500, 503)) assertEquals(Geraetestrom.Folge.WARTEN, Geraetestrom.nachAntwort(s), "$s")
    }

    @Test
    fun `die Dienstzeile ohne Kopplung nennt die Alarmierung`() {
        assertEquals(AlarmAnzeige.DIENST_BEREIT, Dienstanzeige.zeileAlarm(verbunden = true))
        assertEquals(AlarmAnzeige.DIENST_VERBINDET, Dienstanzeige.zeileAlarm(verbunden = false))
    }

    @Test
    fun `Selbststart nur mit Schalter an und freigeschaltet`() {
        assertEquals(false, Selbststart.soll(schalter = false, freigeschaltet = true))
        assertEquals(false, Selbststart.soll(schalter = true, freigeschaltet = false))
        assertEquals(false, Selbststart.soll(schalter = false, freigeschaltet = false))
        assertEquals(true, Selbststart.soll(schalter = true, freigeschaltet = true))
    }

    // Texte (AlarmAnzeige) in beiden Richtungen gegen `texte`, wie AnzeigeTexteTest für Anzeige.

    private fun konstanten(): Map<String, String> = AlarmAnzeige::class.java.declaredFields
        .filter { Modifier.isStatic(it.modifiers) && it.type == String::class.java }
        .associate { it.name.lowercase() to it.get(null) as String }

    @Test
    fun `jeder Text der Alarmierung steht mit gleichem Wortlaut in den Faellen und umgekehrt`() {
        val texte = datei().texte
        assertTrue(texte.size >= 30)
        assertEquals(texte, konstanten())
        assertEquals(texte, AlarmAnzeige.ALLE)
    }

    @Test
    fun `Komme in mit Minuten`() {
        assertEquals("Komme in 10 min", AlarmAnzeige.kommeIn(10))
        assertEquals("Komme in 5 min", AlarmAnzeige.kommeIn(5))
    }
}

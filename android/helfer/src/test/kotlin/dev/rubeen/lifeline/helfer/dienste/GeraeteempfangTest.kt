package dev.rubeen.lifeline.helfer.dienste

import dev.rubeen.lifeline.helfer.Probedienste
import dev.rubeen.lifeline.helferkern.HelferAlarm
import dev.rubeen.lifeline.helferkern.Wire
import dev.rubeen.lifeline.kern.ServerAdresse
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Der Gerätestrom des Helfer-Dienstes (ADR-0176, Review Focus des Plans): Neuverbinden mit Backoff
 * und danach `GET me/alarms`, kein Alarm doppelt, 401 schaltet ab; Probealarm ohne Zustellung,
 * Ende nimmt die Mitteilung weg, Erinnerung je Stufe einmal.
 */
class GeraeteempfangTest {
    private val dienste = Probedienste()
    private val heimat = dienste.verbindung(ServerAdresse.parse("https://heimat.example/"), null, "llh_hg_geheim")

    /** Was der Empfang dem System sagt. */
    private class Probeziel : Alarmziel {
        val gezeigt = mutableListOf<Pair<Long, Int>>()
        var proben = 0
        val entfernt = mutableListOf<Long>()
        val verbunden = mutableListOf<Boolean>()
        var entzogen = 0

        /** `false` spielt fehlendes Mitteilungsrecht: nichts gezeigt. */
        var erlaubt = true

        override fun zeige(a: HelferAlarm, stufe: Int): Boolean {
            if (erlaubt) gezeigt += a.id to stufe
            return erlaubt
        }

        override fun zeigeProbe() {
            proben += 1
        }

        override fun entferne(alarmId: Long) {
            entfernt += alarmId
        }

        override fun verbunden(an: Boolean) {
            verbunden += an
        }

        override fun entzogen() {
            entzogen += 1
        }
    }

    private val ziel = Probeziel()
    private val gewartet = mutableListOf<Long>()

    /** Ein Strom je Verbindung: Zeilen nach dem Aufbau, dann der Status. Ohne weiteren Strom 401. */
    private fun empfang(vararg stroeme: Pair<List<String>, Int>): Pair<Geraeteempfang, () -> Int> {
        val rest = ArrayDeque(stroeme.toList())
        var aufrufe = 0
        val e = Geraeteempfang(
            heimat,
            strom = { offen, zeile ->
                aufrufe += 1
                val (zeilen, status) = rest.removeFirstOrNull() ?: (emptyList<String>() to 401)
                if (status in 200..299) {
                    offen()
                    zeilen.forEach(zeile)
                }
                status
            },
            ziel = ziel,
            warte = { gewartet += it },
        )
        return e to { aufrufe }
    }

    private val alarm = HelferAlarm(3, 42, "ÜBUNG – Starkregen", "Marktplatz", "Sandsäcke", "2026-12-10 10:00:00")

    private fun liste(vararg a: HelferAlarm) {
        dienste.antworten["alarme"] = Rueckmeldung(200, "[" + a.joinToString(",") { alarmJson(it) } + "]")
        dienste.antworten["zugestellt"] = Rueckmeldung(204, "")
    }

    private fun alarmJson(a: HelferAlarm) = kotlinx.serialization.json.Json.encodeToString(HelferAlarm.serializer(), a)

    private fun zugestellt() = dienste.anfragen("zugestellt").map { it.body }

    @Before
    fun leer() = Alarmstand.vergessen()

    @Test
    fun `ein Alarm klingelt genau einmal und meldet die Zustellung einmal`() = runBlocking {
        liste(alarm)
        val (e, _) = empfang(
            listOf("event: helfer_alarm", "data: {\"alarm_id\":3}", "") to 200,
        )
        e.laufe()
        assertEquals(listOf(3L to 0), ziel.gezeigt)
        assertEquals(listOf<Any?>(3L), zugestellt())
        // Nach dem Aufbau und nach dem Ereignis geladen.
        assertEquals(2, dienste.anfragen("alarme").size)
        assertEquals(listOf(alarm), Alarmstand.liste.value)
    }

    @Test
    fun `nach einem Abbruch verbindet er mit Backoff neu, laedt und klingelt nicht doppelt`() = runBlocking {
        liste(alarm)
        val (e, aufrufe) = empfang(emptyList<String>() to 200, emptyList<String>() to 0, emptyList<String>() to 200)
        e.laufe()
        assertEquals(4, aufrufe())
        assertEquals(listOf(1_000L, 2_000L, 4_000L), gewartet)
        assertEquals(listOf(3L to 0), ziel.gezeigt)
        assertEquals(listOf<Any?>(3L), zugestellt())
        // Nach jedem gelungenen Verbinden geladen (zweimal), nicht nach dem Netzfehler.
        assertEquals(2, dienste.anfragen("alarme").size)
        assertEquals(listOf(true, false, false, true, false, false), ziel.verbunden)
    }

    @Test
    fun `ein 401 schaltet ab und verbindet nicht neu`() = runBlocking {
        val (e, aufrufe) = empfang(emptyList<String>() to 401)
        e.laufe()
        assertEquals(1, aufrufe())
        assertEquals(1, ziel.entzogen)
        assertTrue(gewartet.isEmpty())
        assertTrue(dienste.anfragen("alarme").isEmpty())
    }

    @Test
    fun `403, 404 und Serverfehler warten nur`() = runBlocking {
        val (e, aufrufe) = empfang(emptyList<String>() to 403, emptyList<String>() to 404, emptyList<String>() to 503)
        e.laufe()
        assertEquals(4, aufrufe())
        assertEquals(1, ziel.entzogen)
        assertEquals(3, gewartet.size)
    }

    @Test
    fun `der Probealarm klingelt ohne Zustellung und ohne Laden`() = runBlocking {
        liste()
        val (e, _) = empfang(listOf("event: helfer_alarm", "data: {\"alarm_id\":0}", "") to 200)
        e.laufe()
        assertEquals(1, ziel.proben)
        assertTrue(zugestellt().isEmpty())
        assertTrue(ziel.gezeigt.isEmpty())
        assertEquals(1, dienste.anfragen("alarme").size)
    }

    @Test
    fun `das Ende nimmt die Mitteilung weg und laesst den Alarm nicht wieder klingeln`() = runBlocking {
        liste(alarm)
        val (e, _) = empfang(
            listOf("event: helfer_alarm_ende", "data: {\"alarm_id\":3}", "") to 200,
            emptyList<String>() to 200,
        )
        e.laufe()
        assertEquals(listOf(3L), ziel.entfernt)
        // Der zweite Strom lädt den Alarm erneut: gemeldet bleibt gemeldet.
        assertEquals(listOf(3L to 0), ziel.gezeigt)
    }

    @Test
    fun `ein beantworteter oder verschwundener Alarm verliert seine Mitteilung`() {
        val jetzt = Wire.serverzeit("2026-12-10 10:00:10")!!.toEpochMilli()
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, jetzt, Alarmstand.beginneLauf())
        Geraeteempfang.uebernimm(heimat, listOf(alarm.copy(response = "coming")), ziel, jetzt, Alarmstand.beginneLauf())
        assertEquals(listOf(3L), ziel.entfernt)
        Geraeteempfang.uebernimm(heimat, emptyList(), ziel, jetzt, Alarmstand.beginneLauf())
        assertEquals(listOf(3L), ziel.entfernt)
        assertEquals(listOf(3L to 0), ziel.gezeigt)
    }

    @Test
    fun `die Erinnerung kommt je Stufe einmal und nie nach der Antwort`() {
        val t0 = Wire.serverzeit("2026-12-10 10:00:10")!!.toEpochMilli()
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, t0, Alarmstand.beginneLauf())
        Geraeteempfang.erinnere(ziel, t0 + 60_000)
        Geraeteempfang.erinnere(ziel, t0 + 115_000)
        Geraeteempfang.erinnere(ziel, t0 + 120_000)
        Geraeteempfang.erinnere(ziel, t0 + 295_000)
        assertEquals(listOf(3L to 0, 3L to 1, 3L to 2), ziel.gezeigt)
        Alarmstand.ersetze(alarm.copy(response = "not_coming"))
        Geraeteempfang.erinnere(ziel, t0 + 3_600_000)
        assertEquals(3, ziel.gezeigt.size)
    }

    @Test
    fun `ein Laden, das eine Antwort ueberholt, wird nachgeholt und verliert keinen neuen Alarm`() = runBlocking {
        val y = alarm.copy(id = 4, keyword = "ÜBUNG – Sturm")
        liste(alarm)
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, 0, Alarmstand.beginneLauf())
        liste(alarm, y)
        var erstes = true
        dienste.beiAnfrage = { route ->
            if (route == "alarme" && erstes) {
                erstes = false
                Alarmstand.ersetze(alarm.copy(response = "coming"))
            }
        }
        val (e, _) = empfang(emptyList<String>() to 200)
        e.laufe()
        assertEquals(2, dienste.anfragen("alarme").size)
        assertEquals(listOf(3L to 0, 4L to 0), ziel.gezeigt)
        assertEquals("coming", Alarmstand.liste.value.first { it.id == 3L }.response)
    }

    @Test
    fun `ohne Mitteilung keine Zustellung`() {
        liste(alarm)
        ziel.erlaubt = false
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, 0, Alarmstand.beginneLauf())
        assertTrue(zugestellt().isEmpty())
    }

    @Test
    fun `eine gescheiterte Zustellung geht beim naechsten Laden noch einmal`() {
        liste(alarm)
        dienste.antworten["zugestellt"] = Rueckmeldung(503, "")
        val alt = Alarmstand.beginneLauf()
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, 0, Alarmstand.beginneLauf())
        // Ein verworfener Lauf (etwa noch zur alten Heimat) sendet nichts nach.
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, 0, alt)
        assertEquals(listOf<Any?>(3L), zugestellt())
        dienste.antworten["zugestellt"] = Rueckmeldung(204, "")
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, 0, Alarmstand.beginneLauf())
        Geraeteempfang.uebernimm(heimat, listOf(alarm), ziel, 0, Alarmstand.beginneLauf())
        assertEquals(listOf<Any?>(3L, 3L), zugestellt())
        assertEquals("geklingelt hat er einmal", listOf(3L to 0), ziel.gezeigt)
    }
}

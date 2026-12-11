package dev.rubeen.lifeline.helfer

import android.os.Looper
import dev.rubeen.lifeline.helfer.dienste.Alarmstand
import dev.rubeen.lifeline.helfer.dienste.Heimat
import dev.rubeen.lifeline.helfer.dienste.Ortungsstand
import dev.rubeen.lifeline.helfer.dienste.Rueckmeldung
import dev.rubeen.lifeline.helfer.dienste.Sitzung
import dev.rubeen.lifeline.helferkern.AlarmAnzeige
import dev.rubeen.lifeline.helferkern.Alarmwahl
import dev.rubeen.lifeline.helferkern.Antwortsendung
import dev.rubeen.lifeline.helferkern.Beitreten
import dev.rubeen.lifeline.helferkern.Freischaltung
import dev.rubeen.lifeline.helferkern.HelferAlarm
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Profil
import dev.rubeen.lifeline.kern.ServerAdresse
import kotlinx.coroutines.Dispatchers
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Alarme im Modell (ADR-0176, Spec „Ablauf einer Antwort“): Karte „Alarmierung“, Antwort, Anmelden
 * aus dem Alarm mit `alarm_id`, ohne Ziel, Ortung nach dem schon erteilten Recht.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class HelferModellAlarmTest {
    private val heimatServer = ServerAdresse.parse("https://hub.musterstadt.example/")
    private val heimat = Heimat(heimatServer, Nutzung.EIGEN, "llh_hg_geheim", Freischaltung.FREIGESCHALTET)
    private val alarm = HelferAlarm(3, 42, "ÜBUNG – Starkregen", "Marktplatz", "Sandsäcke", "2026-12-10 10:00:00")

    private fun warte() = shadowOf(Looper.getMainLooper()).idle()

    private fun dienste(sitzung: Sitzung? = null, vararg alarme: HelferAlarm = arrayOf(alarm)) =
        Probedienste(heimat = heimat, profil = Profil("Max Mustermann"), sitzung = sitzung).apply {
            alarmierung = true
            antworten["einsaetze"] = Rueckmeldung(200, "[]")
            antworten["katalog"] = Rueckmeldung(200, "[]")
            antworten["alarme"] = Rueckmeldung(200, alarme.joinToString(",", "[", "]") { Json.encodeToString(HelferAlarm.serializer(), it) })
            antworten["antworten"] = Rueckmeldung(204, "")
            antworten["zugestellt"] = Rueckmeldung(204, "")
            antworten["beitreten"] = Rueckmeldung(201, zustand(42))
        }

    /** Modell mit geladenen Alarmen und geöffnetem Alarm [id]. */
    private fun geoeffnet(d: Probedienste, id: Long = alarm.id): HelferModell {
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        m.aktualisiereZuhause()
        warte()
        m.oeffneAlarm(id)
        return m
    }

    private fun gesendet(d: Probedienste) = d.anfragen("antworten").map { it.body as Pair<*, *> }

    @Before
    fun leer() = Alarmstand.vergessen()

    @Test
    fun `die Karte gibt es nur am freigeschalteten eigenen Handy mit Profil`() {
        assertTrue(HelferModell(dienste(), io = Dispatchers.Unconfined).zeigtAlarmierung)
        val ohneProfil = Probedienste(heimat = heimat)
        assertFalse(HelferModell(ohneProfil, io = Dispatchers.Unconfined).zeigtAlarmierung)
        val beantragt = Probedienste(heimat = heimat.copy(freischaltung = Freischaltung.BEANTRAGT), profil = Profil("Max"))
        assertFalse(HelferModell(beantragt, io = Dispatchers.Unconfined).zeigtAlarmierung)
        val geteilt = Probedienste(heimat = heimat.copy(nutzung = Nutzung.GETEILT))
        assertFalse(HelferModell(geteilt, io = Dispatchers.Unconfined).zeigtAlarmierung)
    }

    @Test
    fun `der Schalter speichert, startet und stoppt den Dienst`() {
        val d = dienste().apply { alarmierung = false }
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        assertFalse(m.alarmierungAn)
        m.setzeAlarmierung(true)
        assertTrue(d.alarmierung)
        assertEquals(1, d.alarmdienstGestartet)
        assertTrue("nach dem Einschalten einmal", AlarmAnzeige.HINWEIS_NEUSTART in m.alarmhinweise)
        m.setzeAlarmierung(false)
        assertFalse(d.alarmierung)
        assertEquals(1, d.alarmdienstGestoppt)
        assertTrue(m.alarmhinweise.isEmpty())
    }

    @Test
    fun `Hinweise nennen Mitteilungen, Akku, Vollbild und fehlende Verbindung`() {
        val d = dienste().apply {
            isAkkuOptimiert = true
            isVollbildErlaubt = false
        }
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        m.szene(aktiv = true)
        m.szene(aktiv = false)
        assertEquals(
            listOf(AlarmAnzeige.HINWEIS_AKKU, AlarmAnzeige.HINWEIS_VOLLBILD, AlarmAnzeige.HINWEIS_NICHT_VERBUNDEN),
            m.alarmhinweise,
        )
        assertFalse("Probealarm nur mit Verbindung", m.kannProbealarm)
        Alarmstand.verbunden.value = true
        warte()
        assertEquals(listOf(AlarmAnzeige.HINWEIS_AKKU, AlarmAnzeige.HINWEIS_VOLLBILD), m.alarmhinweise)
        assertTrue(m.kannProbealarm)
    }

    @Test
    fun `das Laden klingelt einmal und meldet die Zustellung, ohne Schalter laedt es nicht`() {
        val d = dienste()
        val m = geoeffnet(d)
        m.aktualisiereZuhause()
        warte()
        assertEquals(listOf(alarm.id to 0), d.alarmziel.gezeigt)
        assertEquals(listOf<Any?>(alarm.id), d.anfragen("zugestellt").map { it.body })
        assertEquals(listOf(alarm), m.offeneAlarme)
        assertEquals(alarm, m.geoeffneterAlarm)

        Alarmstand.vergessen()
        val aus = dienste().apply { alarmierung = false }
        HelferModell(aus, io = Dispatchers.Unconfined).aktualisiereZuhause()
        warte()
        assertTrue(aus.anfragen("alarme").isEmpty())
    }

    @Test
    fun `Komme ohne Kopplung antwortet und meldet mit alarm_id ohne Ziel an`() {
        val d = dienste()
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertEquals(listOf(alarm.id to Antwortsendung("coming")), gesendet(d))
        val anfrage = d.anfragen("beitreten").single()
        assertEquals("llh_hg_geheim", anfrage.schluessel)
        val body = anfrage.body as Beitreten
        assertEquals(alarm.id, body.alarmId)
        assertNull(body.target)
        assertTrue("Ortungsrecht schon erteilt", body.track)
        assertFalse(body.trackPerson)
        assertEquals("Max Mustermann", body.profile.name)
        assertEquals(Phase.Unbestaetigt, m.phase)
        assertEquals(AlarmAnzeige.ANGEMELDET, m.alarmMeldung)
        assertEquals("coming", m.geoeffneterAlarm?.response)
        assertTrue("Mitteilung weg", alarm.id in d.alarmziel.entfernt)
    }

    @Test
    fun `ohne Ortungsrecht meldet es ohne Ortung an und fragt nicht`() {
        val d = dienste().apply { isOrtungErlaubt = false }
        d.antworten["beitreten"] = Rueckmeldung(201, zustand(42, ortung = false))
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.KommeIn(10))
        warte()
        assertEquals(listOf(alarm.id to Antwortsendung("coming_in", 10)), gesendet(d))
        assertFalse((d.anfragen("beitreten").single().body as Beitreten).track)
        assertFalse(m.ortungVerweigert)
    }

    @Test
    fun `verbietet die Organisation Ortung, meldet es einmal ohne Ortung an`() {
        val d = dienste()
        d.antworten["beitreten"] = Rueckmeldung(422, """{"error":"unprocessable","reason":"tracking_not_allowed"}""")
        d.beiAnfrage = { route ->
            if (route == "beitreten" && d.anfragen("beitreten").size == 2) d.antworten["beitreten"] = Rueckmeldung(201, zustand(42))
        }
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertEquals(listOf(true, false), d.anfragen("beitreten").map { (it.body as Beitreten).track })
        assertEquals(Phase.Unbestaetigt, m.phase)
    }

    @Test
    fun `Komme nicht meldet nicht an`() {
        val d = dienste()
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.KommeNicht)
        warte()
        assertEquals(1, gesendet(d).size)
        assertTrue(d.anfragen("beitreten").isEmpty())
        assertEquals(Phase.Zuhause, m.phase)
        assertNull(m.alarmMeldung)
        assertEquals(AlarmAnzeige.KOMME_NICHT, m.geoeffneterAlarm?.let(AlarmAnzeige::antwort))
    }

    @Test
    fun `gekoppelt am selben Einsatz aendert eine zweite Antwort nur die Antwort`() {
        val d = dienste(Sitzung(heimatServer, "lifeline_sid=da"))
        d.antworten["zustand"] = Rueckmeldung(200, zustand(42, "aktiv"))
        val m = geoeffnet(d)
        assertTrue(m.phase.gekoppelt)
        m.antworte(Alarmwahl.KommeIn(15))
        warte()
        assertEquals(1, gesendet(d).size)
        assertTrue(d.anfragen("beitreten").isEmpty())
        assertNull(m.alarmMeldung)
    }

    @Test
    fun `gekoppelt an einem anderen Einsatz nur die Antwort und der Hinweis`() {
        val d = dienste(Sitzung(heimatServer, "lifeline_sid=da"))
        d.antworten["zustand"] = Rueckmeldung(200, zustand(99, "aktiv"))
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertTrue(d.anfragen("beitreten").isEmpty())
        assertEquals(AlarmAnzeige.SCHON_ANGEMELDET, m.alarmMeldung)
    }

    @Test
    fun `geschlossene Anmeldung nennt den Hinweis und bleibt Zuhause`() {
        val d = dienste()
        d.antworten["beitreten"] = Rueckmeldung(409, """{"error":"conflict","reason":"enrollment_closed"}""")
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertEquals(AlarmAnzeige.ANMELDUNG_GESCHLOSSEN, m.alarmMeldung)
        assertFalse(m.kannErneutAnmelden)
        assertEquals(Phase.Zuhause, m.phase)
        assertNull(d.sitzung)
    }

    @Test
    fun `ein Serverfehler beim Anmelden bietet Erneut anmelden ohne zweite Antwort`() {
        val d = dienste()
        d.antworten["beitreten"] = Rueckmeldung(503, "")
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertEquals(AlarmAnzeige.ANMELDEN_FEHLGESCHLAGEN, m.alarmMeldung)
        assertTrue(m.kannErneutAnmelden)
        d.antworten["beitreten"] = Rueckmeldung(201, zustand(42))
        m.erneutAnmelden()
        warte()
        assertEquals(1, gesendet(d).size)
        assertEquals(2, d.anfragen("beitreten").size)
        assertEquals(Phase.Unbestaetigt, m.phase)
        assertFalse(m.kannErneutAnmelden)
    }

    @Test
    fun `ein beendeter Alarm zeigt das Ende statt der Knoepfe`() {
        val d = dienste()
        d.antworten["antworten"] = Rueckmeldung(409, """{"error":"conflict","reason":"alarm_ended"}""")
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertTrue(m.alarmBeendet)
        assertTrue(d.anfragen("beitreten").isEmpty())
    }

    @Test
    fun `ein Netzfehler bei der Antwort nennt den Fehler`() {
        val d = dienste()
        d.antworten.remove("antworten")
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertEquals(AlarmAnzeige.ANTWORT_FEHLER, m.alarmMeldung)
        assertNull(m.geoeffneterAlarm?.response)
    }

    @Test
    fun `ein Doppeltipp sendet einmal`() {
        val d = dienste()
        val m = geoeffnet(d)
        d.beiAnfrage = { route -> if (route == "antworten") m.antworte(Alarmwahl.Komme) }
        m.antworte(Alarmwahl.Komme)
        warte()
        assertEquals(1, gesendet(d).size)
        assertEquals(1, d.anfragen("beitreten").size)
    }

    @Test
    fun `entzogen bei der Antwort schaltet die Alarmierung aus`() {
        val d = dienste()
        d.antworten["antworten"] = Rueckmeldung(401, "")
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertFalse(m.alarmierungAn)
        assertFalse(d.alarmierung)
        assertEquals(Freischaltung.ENTZOGEN, m.freischaltung)
    }

    @Test
    fun `der Wechsel auf ein geteiltes Geraet schaltet die Alarmierung aus`() {
        val d = dienste()
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        assertTrue(m.alarmierungAn)
        m.nutzungAendern(Nutzung.GETEILT)
        assertFalse(m.alarmierungAn)
        assertFalse(d.alarmierung)
        assertEquals(1, d.alarmdienstGestoppt)
    }

    @Test
    fun `ohne Profil geht ein gespeicherter Schalter aus, statt unsichtbar weiterzulaufen`() {
        val d = Probedienste(heimat = heimat).apply { alarmierung = true }
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        assertFalse(m.alarmierungAn)
        assertFalse(d.alarmierung)
        assertEquals(1, d.alarmdienstGestoppt)
    }

    @Test
    fun `Probealarm unterwegs oder einmal je Minute`() {
        val d = dienste()
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        Alarmstand.verbunden.value = true
        warte()
        d.antworten["probealarm"] = Rueckmeldung(202, "")
        m.probealarm()
        warte()
        assertEquals(AlarmAnzeige.PROBEALARM_UNTERWEGS, m.probeMeldung)
        d.antworten["probealarm"] = Rueckmeldung(429, "")
        m.probealarm()
        warte()
        assertEquals(AlarmAnzeige.PROBEALARM_WARTEN, m.probeMeldung)
        assertEquals(2, d.anfragen("probealarm").size)
    }

    @Test
    fun `der Probealarm oeffnet nur Titel und Text`() {
        val m = HelferModell(dienste(), io = Dispatchers.Unconfined)
        m.oeffneAlarm(0)
        assertTrue(m.probeGeoeffnet)
        assertNull(m.geoeffneterAlarm)
        m.schliesseAlarm()
        assertFalse(m.probeGeoeffnet)
    }

    // Reihenfolge im Netz (Review LLH-2568)

    @Test
    fun `vor dem Laden geoeffnet und der Alarm fehlt, ist er beendet statt beim Rueckfalltext`() {
        val d = dienste(null, *emptyArray<HelferAlarm>())
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        m.oeffneAlarm(alarm.id)
        warte()
        assertTrue("beim Öffnen geladen", d.anfragen("alarme").isNotEmpty())
        assertTrue(m.alarmBeendet)
    }

    @Test
    fun `ohne Netz beim Oeffnen ein Hinweis, mit dem Alarm verschwindet er`() {
        val d = dienste()
        val liste = d.antworten.remove("alarme")!!
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        m.oeffneAlarm(alarm.id)
        warte()
        assertEquals(AlarmAnzeige.HINWEIS_NICHT_VERBUNDEN, m.alarmMeldung)
        assertFalse(m.alarmBeendet)
        d.antworten["alarme"] = liste
        m.aktualisiereZuhause()
        warte()
        assertEquals(alarm, m.geoeffneterAlarm)
        assertNull(m.alarmMeldung)
    }

    @Test
    fun `ein Laden, das vor dem Oeffnen begann, beendet den Alarm nicht`() {
        val d = dienste()
        d.antworten.remove("alarme")
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        Alarmstand.uebernimm(listOf(alarm), 0, Alarmstand.beginneLauf())
        val vorher = Alarmstand.beginneLauf()
        m.oeffneAlarm(alarm.id)
        warte()
        assertEquals(alarm, m.geoeffneterAlarm)
        Alarmstand.uebernimm(emptyList(), 0, vorher)
        warte()
        assertFalse(m.alarmBeendet)
    }

    @Test
    fun `ein spaetes 401 nach dem Ausschalten entzieht die Freischaltung nicht`() {
        val d = dienste()
        d.antworten["alarme"] = Rueckmeldung(401, "")
        val m = HelferModell(d, io = Dispatchers.Unconfined)
        d.beiAnfrage = { route -> if (route == "alarme") m.setzeAlarmierung(false) }
        m.aktualisiereZuhause()
        warte()
        assertEquals(1, d.anfragen("alarme").size)
        assertEquals(Freischaltung.FREIGESCHALTET, m.freischaltung)
    }

    @Test
    fun `wieder da nimmt das Ende zurueck`() {
        val d = dienste()
        val m = geoeffnet(d)
        warte()
        Alarmstand.uebernimm(emptyList(), 0, Alarmstand.beginneLauf())
        warte()
        assertTrue(m.alarmBeendet)
        Alarmstand.uebernimm(listOf(alarm), 0, Alarmstand.beginneLauf())
        warte()
        assertFalse(m.alarmBeendet)
    }

    @Test
    fun `laeuft der Dienst nur fuer Alarme, gilt er fuer die Kopplung nicht als laufend`() {
        Ortungsstand.vergessen()
        val m = HelferModell(dienste(), io = Dispatchers.Unconfined)
        Ortungsstand.dienstLaeuft.value = true
        warte()
        assertFalse("sonst fehlt „Empfang starten“", m.dienstLaeuft)
        Ortungsstand.kopplungImDienst.value = true
        warte()
        assertTrue(m.dienstLaeuft)
        Ortungsstand.vergessen()
    }

    @Test
    fun `angemeldet, aber nicht zu uebernehmen, bietet Erneut anmelden`() {
        val d = dienste().apply { neuesCookie = null }
        val m = geoeffnet(d)
        m.antworte(Alarmwahl.Komme)
        warte()
        assertEquals(AlarmAnzeige.ANMELDEN_FEHLGESCHLAGEN, m.alarmMeldung)
        assertTrue(m.kannErneutAnmelden)
    }

    private companion object {
        fun zustand(einsatz: Long, state: String = "unbestaetigt", ortung: Boolean = true) = """
            {"state":"$state","incident":{"id":$einsatz,"name":"Stadtfest"},"is_tracker":true,
             "tracking_requested":$ortung,"paused":false,"expires_at":"2026-12-04 22:00:00",
             "server_time":"2026-12-04 14:00:00"}
        """.trimIndent()
    }
}

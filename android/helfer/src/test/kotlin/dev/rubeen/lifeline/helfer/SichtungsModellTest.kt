package dev.rubeen.lifeline.helfer

import android.os.Looper
import dev.rubeen.lifeline.helfer.dienste.Ablagestand
import dev.rubeen.lifeline.helfer.dienste.Rueckmeldung
import dev.rubeen.lifeline.helfer.dienste.Sichtungsdienste
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.Hubband
import dev.rubeen.lifeline.helferkern.Kopplungsziel
import dev.rubeen.lifeline.helferkern.Loesegrund
import dev.rubeen.lifeline.helferkern.Sendeweg
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Sichtungslage
import dev.rubeen.lifeline.helferkern.Testzustand
import dev.rubeen.lifeline.helferkern.Uebergabeergebnis
import dev.rubeen.lifeline.helferkern.Verbindungsstand
import dev.rubeen.lifeline.helferkern.Vorsichtung
import dev.rubeen.lifeline.helferkern.Vorsichtungseinstellung
import dev.rubeen.lifeline.helferkern.Vorsichtungsgang
import dev.rubeen.lifeline.helferkern.Zustellung
import dev.rubeen.lifeline.helferkern.band
import dev.rubeen.lifeline.helferkern.geltendeKategorie
import dev.rubeen.lifeline.helferkern.gezaehltePatienten
import dev.rubeen.lifeline.helferkern.isKategorieVomHub
import dev.rubeen.lifeline.helferkern.isStorniert
import dev.rubeen.lifeline.helferkern.nimmtSichtung
import dev.rubeen.lifeline.helferkern.offene
import dev.rubeen.lifeline.helferkern.zustellung
import dev.rubeen.lifeline.kern.ServerAdresse
import java.time.Duration
import java.time.Instant
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Sichtung am Handy (LLH-2446): das Modell führt aus, was die `Sichtungslage` im Kern entscheidet,
 * speichert nach jeder Änderung, misst den Fundort einmal und löscht nach der Frist. Gegenstück zu
 * `SichtungsModell.swift` (LLH-2445).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class SichtungsModellTest {
    /** Ablage und Fundort im Speicher. */
    private class Probe(var stand: Ablagestand = Ablagestand.Leer, var fundort: Fundort? = null) : Sichtungsdienste {
        val gespeichert = mutableListOf<Sichtungslage>()
        var geloescht = 0
        var speichernGeht = true

        override fun lesen(): Ablagestand = stand

        override fun speichern(lage: Sichtungslage): Boolean {
            if (!speichernGeht) return false
            gespeichert += lage
            stand = Ablagestand.Lage(lage)
            return true
        }

        override fun loeschen() {
            geloescht += 1
            stand = Ablagestand.Leer
        }

        override suspend fun messeFundort(): Fundort? = fundort

        var vorsichtung = Vorsichtungseinstellung()

        override fun vorsichtung() = vorsichtung

        override fun speichereVorsichtung(einstellung: Vorsichtungseinstellung) {
            vorsichtung = einstellung
        }
    }

    private val start: Instant = Instant.ofEpochSecond(1_796_000_000)
    private var uhr = start

    private fun modell(probe: Probe?) = SichtungsModell(probe, CoroutineScope(Dispatchers.Unconfined), jetzt = { uhr })

    @Test
    fun `Patient sichten beginnt eine Lage und oeffnet den Scanner`() {
        val m = modell(Probe())
        assertFalse(m.hatPatienten)
        m.sichtenStarten()
        assertEquals(SichtungsModell.Ansicht.SICHTEN, m.ansicht)
        assertEquals(SichtungsModell.Schritt.Nummer, m.schritt)
        val lage = checkNotNull(m.lage)
        assertTrue(lage.kuerzel.matches(Regex("S[1-9]")))
        assertEquals(start, lage.begonnen)
    }

    @Test
    fun `eine neue Nummer fuehrt zur Kategorie, ein Tipp speichert mit Fundort und Verfasser`() {
        val probe = Probe(fundort = Fundort(52.37, 9.73, 6.0))
        val m = modell(probe)
        m.verfasser = { "J. Muster" }
        m.sichtenStarten()
        m.nummer(" 1234-5678 ")
        assertEquals(SichtungsModell.Schritt.Kategorie("12345678"), m.schritt)
        uhr = start.plusSeconds(30)
        m.erfasse(Sichtungskategorie.SK2)
        val p = checkNotNull(m.lage?.patientZuNummer("12345678"))
        assertEquals(SichtungsModell.Schritt.Gespeichert(p.clientId), m.schritt)
        assertEquals(Sichtungskategorie.SK2, p.kategorie)
        assertEquals("J. Muster", p.gesichtetVon)
        assertEquals(Fundort(52.37, 9.73, 6.0), p.fundort)
        // Erst ohne Fundort gespeichert (sofort, E2), dann mit.
        assertEquals(2, probe.gespeichert.size)
        assertNull(probe.gespeichert.first().patienten.single().fundort)
        assertEquals(Fundort(52.37, 9.73, 6.0), probe.gespeichert.last().patienten.single().fundort)
        assertTrue(m.hatPatienten)
    }

    @Test
    fun `ohne Tasche bekommt die vorlaeufige Nummer, nicht gesichtet geht nur zuerst`() {
        val m = modell(Probe())
        m.sichtenStarten()
        val vorlaeufig = m.naechsteVorlaeufigeNummer
        m.ohneTasche()
        assertEquals(SichtungsModell.Schritt.Kategorie(null), m.schritt)
        m.erfasse(null)
        val p = checkNotNull(m.lage?.patientZuNummer(vorlaeufig))
        assertNull(p.kategorie)
    }

    @Test
    fun `eine bekannte Nummer oeffnet den Patienten, eine ungueltige meldet sich`() {
        val m = modell(Probe())
        m.sichtenStarten()
        m.nummer("11")
        m.erfasse(Sichtungskategorie.SK3)
        val id = checkNotNull(m.lage?.patientZuNummer("11")).clientId
        val runde = m.scanRunde
        m.nummer("  - ")
        assertEquals(Anzeige.NUMMER_UNGUELTIG, m.meldung)
        assertEquals(runde + 1, m.scanRunde)
        m.nummer("1-1")
        assertNull(m.meldung)
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, m.ansicht)
        assertEquals(id, m.offenerPatient)
    }

    @Test
    fun `nachsichten und Notiz speichern, eine gleiche Notiz nicht`() {
        val probe = Probe()
        val m = modell(probe)
        m.sichtenStarten()
        m.nummer("11")
        m.erfasse(Sichtungskategorie.SK3)
        val id = checkNotNull(m.lage?.patientZuNummer("11")).clientId
        m.nachsichtenFuer = id
        uhr = start.plusSeconds(60)
        m.nachsichten(id, Sichtungskategorie.SK1)
        assertNull(m.nachsichtenFuer)
        assertEquals(Sichtungskategorie.SK1, m.lage?.patient(id)?.kategorie)
        m.notiz(id, " eingeklemmt ")
        val vorher = probe.gespeichert.size
        m.notiz(id, "eingeklemmt")
        assertEquals(vorher, probe.gespeichert.size)
        assertEquals("eingeklemmt", m.lage?.patient(id)?.notiz)
    }

    @Test
    fun `beenden loescht alles vom Handy und schliesst`() {
        val probe = Probe()
        val m = modell(probe)
        m.sichtenStarten()
        m.ohneTasche()
        m.erfasse(Sichtungskategorie.SK4)
        m.beendenFragen = true
        m.beenden()
        assertEquals(1, probe.geloescht)
        assertNull(m.lage)
        assertNull(m.ansicht)
        assertFalse(m.beendenFragen)
    }

    @Test
    fun `nach der Frist loescht die App die Lage ohne Zutun`() {
        val probe = Probe()
        val m = modell(probe)
        m.sichtenStarten()
        m.ohneTasche()
        m.erfasse(Sichtungskategorie.SK4)
        uhr = start.plusSeconds(Sichtungslage.FRIST_S - 1)
        m.pruefeFrist()
        assertEquals(0, probe.geloescht)
        uhr = start.plusSeconds(Sichtungslage.FRIST_S)
        m.pruefeFrist()
        assertEquals(1, probe.geloescht)
        assertNull(m.lage)
    }

    @Test
    fun `beim Start liest das Modell die Ablage`() {
        val lage = Sichtungslage.neu("S3", start).erfasse("7", Sichtungskategorie.SK1, start).lage
        val m = modell(Probe(Ablagestand.Lage(lage)))
        assertEquals(lage, m.lage)
        assertTrue(m.hatPatienten)
    }

    @Test
    fun `eine gesperrte Ablage wird nie ueberschrieben`() {
        val probe = Probe(Ablagestand.Gesperrt)
        val m = modell(probe)
        m.sichtenStarten()
        m.ohneTasche()
        m.erfasse(Sichtungskategorie.SK2)
        assertTrue(probe.gespeichert.isEmpty())
        assertEquals(Anzeige.SICHTUNG_NICHT_GESPEICHERT, m.meldung)
    }

    @Test
    fun `eine gesperrte Ablage, die lesbar wird, gewinnt vor der neuen Lage`() {
        val alt = Sichtungslage.neu("S3", start).erfasse("7", Sichtungskategorie.SK1, start).lage
        val probe = Probe(Ablagestand.Gesperrt)
        val m = modell(probe)
        probe.stand = Ablagestand.Lage(alt)
        m.sichtenStarten()
        assertEquals(alt, m.lage)
    }

    @Test
    fun `wird die gesperrte Ablage spaeter lesbar, ersetzt sie die Lage im Speicher nicht`() {
        val alt = Sichtungslage.neu("S3", start).erfasse("7", Sichtungskategorie.SK1, start).lage
        val probe = Probe(Ablagestand.Gesperrt)
        val m = modell(probe)
        m.sichtenStarten()
        m.nummer("11")
        m.erfasse(Sichtungskategorie.SK2)
        val neu = checkNotNull(m.lage)
        probe.stand = Ablagestand.Lage(alt)
        m.nummer("12")
        m.erfasse(Sichtungskategorie.SK3)
        // Wie iOS: nichts überschrieben, nichts ersetzt, die Meldung bleibt.
        assertTrue(probe.gespeichert.isEmpty())
        assertEquals(2, m.lage?.patienten?.size)
        assertEquals(neu.kuerzel, m.lage?.kuerzel)
        assertEquals(Anzeige.SICHTUNG_NICHT_GESPEICHERT, m.meldung)
        // Ist sie leer (beendet), speichert es wieder.
        probe.stand = Ablagestand.Leer
        m.notiz(checkNotNull(m.lage?.patientZuNummer("12")).clientId, "x")
        assertEquals(1, probe.gespeichert.size)
    }

    @Test
    fun `scheitert das Speichern, meldet es sich`() {
        val probe = Probe().apply { speichernGeht = false }
        val m = modell(probe)
        m.sichtenStarten()
        m.ohneTasche()
        m.erfasse(Sichtungskategorie.SK2)
        assertEquals(Anzeige.SICHTUNG_NICHT_GESPEICHERT, m.meldung)
    }

    @Test
    fun `Fertig fuehrt mit Patienten zur Uebersicht, ohne zurueck`() {
        val m = modell(Probe())
        m.sichtenStarten()
        m.sichtenFertig()
        assertNull(m.ansicht)
        m.sichtenStarten()
        m.ohneTasche()
        m.erfasse(Sichtungskategorie.SK2)
        m.sichtenFertig()
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, m.ansicht)
    }

    @Test
    fun `Zurueck geht Schritt fuer Schritt`() {
        val m = modell(Probe())
        m.sichtenStarten()
        m.nummer("11")
        assertTrue(m.zurueck())
        assertEquals(SichtungsModell.Schritt.Nummer, m.schritt)
        m.nummer("11")
        m.erfasse(Sichtungskategorie.SK2)
        assertTrue(m.zurueck())
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, m.ansicht)
        m.offenerPatient = m.lage?.patienten?.first()?.clientId
        assertTrue(m.zurueck())
        assertNull(m.offenerPatient)
        assertTrue(m.zurueck())
        assertNull(m.ansicht)
        assertFalse(m.zurueck())
    }

    @Test
    fun `der Testzustand zeigt die Beispiel-Lage ohne Ablage`() {
        val m = modell(null)
        m.zeige(Testzustand.SICHTUNG_PATIENT)
        assertEquals(8, m.lage?.patienten?.size)
        val p = checkNotNull(m.offenerPatient?.let { m.lage?.patient(it) })
        assertEquals("12345678", p.nummer)
        assertTrue(p.isNachgesichtet)
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, m.ansicht)
    }

    // An Hub senden (LLH-2447): mit der Probeverbindung, Uhr des Hauptfadens von Hand.

    private val hauptfaden = shadowOf(Looper.getMainLooper())
    private val hub = ServerAdresse.parse("https://hub.musterstadt.example/")
    private val elw = ServerAdresse.parse("https://elw.local:8443/")

    private fun warte(ms: Long = 0) = if (ms > 0) hauptfaden.idleFor(Duration.ofMillis(ms)) else hauptfaden.idle()

    /** Für Anfragen auf einem echten Faden: den Hauptfaden laufen lassen, bis [bedingung] gilt (höchstens 5 s). */
    private fun warteBis(bedingung: () -> Boolean) {
        val bis = System.nanoTime() + 5_000_000_000L
        while (!bedingung() && System.nanoTime() < bis) {
            Thread.sleep(10)
            warte()
        }
    }

    /** Modell im Vordergrund auf dem Hauptfaden, Anfragen sofort; zwei Patienten erfasst. */
    private fun sender(probe: Probe, zugang: () -> Sendezugang): SichtungsModell {
        val m = SichtungsModell(probe, CoroutineScope(Dispatchers.Main), jetzt = { uhr }, io = Dispatchers.Unconfined)
        m.zugang = zugang
        m.vordergrund(true)
        m.sichtenStarten()
        m.nummer("111")
        m.erfasse(Sichtungskategorie.SK1)
        m.ohneTasche()
        m.erfasse(Sichtungskategorie.SK3)
        warte()
        return m
    }

    /** 200 mit einer Quittung je Patient der Lage (R-1, R-2 …), Ergebnis „new“. */
    private fun quittiert(m: SichtungsModell, ergebnis: (Int) -> String = { "new" }): Rueckmeldung {
        val patienten = checkNotNull(m.lage).patienten.mapIndexed { i, p ->
            """{"client_id":"${p.clientId}","person_id":${i + 10},"registration_number":"R-${i + 1}","result":"${ergebnis(i)}"}"""
        }
        return Rueckmeldung(200, """{"patients":[${patienten.joinToString(",")}]}""")
    }

    /** Die `client_id`s im Body einer Sendung. */
    private fun gesendet(body: Any?): List<String> {
        val text = when (body) {
            is Pair<*, *> -> body.second as String
            else -> body as String
        }
        return Json.parseToJsonElement(text).jsonObject.getValue("patients").jsonArray.map {
            it.jsonObject.getValue("client_id").jsonPrimitive.content
        }
    }

    @Test
    fun `an die Heimat gesendet, quittiert der Hub die Uebergabe`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(
            200,
            """[{"id":7,"keyword":"MANV Bahnhof","location":"Bahnhofstraße 1","started_at":"2026-12-04 09:30:00","sendable":true},
               {"id":9,"keyword":"Brand Lager","started_at":"2026-12-04 09:30:00","led_by":"ELW Nord","sendable":false}]""",
        )
        val probe = Probe()
        val m = sender(probe) { Sendezugang(heimat = heimat) }
        m.anHubSenden()
        warte()
        assertTrue(m.isSendenOffen)
        val ziele = checkNotNull(m.sendeziele)
        assertEquals(listOf(7L, 9L), ziele.map { it.einsatzId })
        m.waehle(ziele[1])
        assertNull("nicht sendbar: keine Rückfrage", m.sendenFrage)
        m.waehle(ziele[0])
        assertEquals(ziele[0], m.sendenFrage)

        dienste.antworten["sichtungSenden"] = quittiert(m) { if (it == 0) "ambiguous" else "matched" }
        m.senden(ziele[0])
        warte()
        val anfrage = dienste.anfragen("sichtungSenden").single()
        assertEquals("llh_hg_geheim", anfrage.schluessel)
        assertEquals(7L, (anfrage.body as Pair<*, *>).first)
        assertEquals(checkNotNull(m.lage).patienten.map { it.clientId }, gesendet(anfrage.body))
        assertFalse(m.isSendenOffen)
        assertNull(m.sendenFrage)
        val lage = checkNotNull(m.lage)
        assertTrue(lage.offene.isEmpty())
        assertEquals(Hubband.AllesUebermittelt, lage.band)
        assertEquals(Zustellung.Quittiert("R-1"), lage.zustellung(lage.patienten[0]))
        assertEquals(Uebergabeergebnis(1, 1, listOf("111"), 0), m.uebergabe)
        assertEquals("die Ablage hält Verbindung und Quittungen", lage, probe.gespeichert.last())
    }

    @Test
    fun `403 not_confirmed an der Kopplung bleibt vorgemerkt und geht nach der Bestaetigung`() {
        val dienste = Probedienste()
        val kopplung = dienste.verbindung(elw, "lifeline_sid=probe")
        var bestaetigt = false
        val probe = Probe()
        val m = sender(probe) {
            Sendezugang(kopplung = Kopplungszugang(kopplung, Kopplungsziel(elw.text, 42, "Stadtfest"), bestaetigt))
        }
        m.anHubSenden()
        warte()
        val ziel = checkNotNull(m.sendeziele).single()
        assertEquals(Sendeweg.KOPPLUNG, ziel.weg)
        assertTrue("die Kopplung braucht kein Netz für die Liste", dienste.anfragen("sendeziele").isEmpty())

        dienste.antworten["sichtungSendenKopplung"] =
            Rueckmeldung(403, """{"error":"Die Anmeldung ist noch nicht bestätigt.","reason":"not_confirmed"}""")
        m.senden(ziel)
        warte()
        assertEquals(1, dienste.anfragen("sichtungSendenKopplung").size)
        assertEquals(Verbindungsstand.VORGEMERKT, m.lage?.verbindung?.stand)
        assertEquals(2, m.lage?.offene?.size)
        assertNull(m.meldung)
        assertNull(m.uebergabe)
        // Die Kopplung bleibt: kein „Ich bin raus“, keine Abmeldung, und die Sichtung wartet ohne Plan.
        assertTrue(dienste.protokoll.none { it.route == "raus" || it.route == "abmelden" })
        warte(60_000)
        assertEquals(1, dienste.anfragen("sichtungSendenKopplung").size)

        bestaetigt = true
        dienste.antworten["sichtungSendenKopplung"] = quittiert(m)
        m.kopplungBestaetigt()
        warte()
        assertEquals(2, dienste.anfragen("sichtungSendenKopplung").size)
        assertEquals(Verbindungsstand.VERBUNDEN, m.lage?.verbindung?.stand)
        assertTrue(checkNotNull(m.lage).offene.isEmpty())
        assertEquals(Uebergabeergebnis(2, 0, emptyList(), 0), m.uebergabe)
    }

    @Test
    fun `eine laufende Sendung bricht weder der Hintergrund noch eine Aenderung ab`() {
        // Wie in der App: `viewModelScope` läuft auf `Main.immediate`, die Anfrage auf einem
        // eigenen Faden. Kommt während der Anfrage eine Änderung und das Handy geht in den
        // Hintergrund, gilt ihre Antwort trotzdem (die Patienten sind ja im Hub).
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        val m = SichtungsModell(Probe(), CoroutineScope(Dispatchers.Main.immediate), jetzt = { uhr }, io = Dispatchers.IO)
        m.zugang = { Sendezugang(heimat = heimat) }
        m.vordergrund(true)
        m.sichtenStarten()
        m.nummer("111")
        m.erfasse(Sichtungskategorie.SK1)
        warte()
        dienste.antworten["sichtungSenden"] = quittiert(m)
        m.anHubSenden()
        warteBis { m.sendeziele != null }
        val angekommen = CountDownLatch(1)
        val los = CountDownLatch(1)
        dienste.beiAnfrage = { route ->
            if (route == "sichtungSenden" && angekommen.count > 0) {
                angekommen.countDown()
                los.await(5, TimeUnit.SECONDS)
            }
        }
        m.senden(checkNotNull(m.sendeziele).single())
        assertTrue(angekommen.await(5, TimeUnit.SECONDS))
        uhr = uhr.plusSeconds(60)
        m.notiz(checkNotNull(m.lage).patienten[0].clientId, "eingeklemmt")
        m.vordergrund(false)
        los.countDown()
        warteBis { m.uebergabe != null }
        assertEquals(Uebergabeergebnis(1, 0, emptyList(), 0), m.uebergabe)
        assertEquals("die Notiz wartet auf den Vordergrund", 1, m.lage?.offene?.size)
        assertEquals(1, dienste.anfragen("sichtungSenden").size)
    }

    @Test
    fun `ohne Weg mit dem Geraeteschluessel loest sich die Verbindung, beantragt wartet sie`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        var zugang = Sendezugang(heimat = heimat)
        val m = sender(Probe()) { zugang }
        dienste.antworten["sichtungSenden"] = quittiert(m)
        m.anHubSenden()
        warte()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        val erster = checkNotNull(m.lage).patienten[0].clientId

        // Freischaltung neu beantragt: warten, nichts senden, nichts lösen.
        zugang = Sendezugang(isHeimatWartet = true)
        uhr = uhr.plusSeconds(60)
        m.nachsichten(erster, Sichtungskategorie.SK2)
        warte(SichtungsModell.LIVE_MS * 2)
        assertEquals(1, dienste.anfragen("sichtungSenden").size)
        assertEquals(Verbindungsstand.VERBUNDEN, m.lage?.verbindung?.stand)

        // Entzogen oder zurückgesetzt: gelöst, damit die Frist wieder läuft.
        zugang = Sendezugang()
        m.vordergrund(true)
        warte()
        assertEquals(1, dienste.anfragen("sichtungSenden").size)
        assertEquals(Hubband.Geloest(Loesegrund.ENTZOGEN), m.lage?.band)
    }

    @Test
    fun `ohne Kopplung loest sich eine Verbindung ueber sie, solange der Einsatz fehlt wartet sie`() {
        val dienste = Probedienste()
        val kopplung = dienste.verbindung(elw, "lifeline_sid=probe")
        val ziel = Kopplungsziel(elw.text, 42, "Stadtfest")
        var zugang = Sendezugang(kopplung = Kopplungszugang(kopplung, ziel, true))
        val m = sender(Probe()) { zugang }
        dienste.antworten["sichtungSendenKopplung"] = quittiert(m)
        m.anHubSenden()
        warte()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        val erster = checkNotNull(m.lage).patienten[0].clientId

        // Gekoppelt, der Einsatz ist nach dem Start noch nicht bekannt: warten.
        zugang = Sendezugang(isGekoppelt = true)
        uhr = uhr.plusSeconds(60)
        m.nachsichten(erster, Sichtungskategorie.SK2)
        warte(SichtungsModell.LIVE_MS * 2)
        assertEquals(1, dienste.anfragen("sichtungSendenKopplung").size)
        assertEquals(Verbindungsstand.VERBUNDEN, m.lage?.verbindung?.stand)

        // Keine Kopplung mehr: gelöst.
        zugang = Sendezugang()
        m.vordergrund(true)
        warte()
        assertEquals(Hubband.Geloest(Loesegrund.KOPPLUNG_BEENDET), m.lage?.band)
    }

    @Test
    fun `404 an der Heimat loest die Verbindung, Ungesendetes ist nicht zugestellt`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        dienste.antworten["sichtungSenden"] = Rueckmeldung(404, """{"error":"Einsatz nicht gefunden"}""")
        val probe = Probe()
        val m = sender(probe) { Sendezugang(heimat = heimat) }
        m.anHubSenden()
        warte()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        val lage = checkNotNull(m.lage)
        assertEquals(Hubband.Geloest(Loesegrund.EINSATZ_WEG), lage.band)
        assertEquals(Zustellung.NichtZugestellt, lage.zustellung(lage.patienten[0]))
        assertEquals(lage, probe.gespeichert.last())
        // Gelöst sendet nichts mehr, auch nach einer Änderung nicht.
        uhr = uhr.plusSeconds(60)
        m.nachsichten(lage.patienten[0].clientId, Sichtungskategorie.SK2)
        warte(SichtungsModell.LIVE_MS * 2)
        assertEquals(1, dienste.anfragen("sichtungSenden").size)
    }

    @Test
    fun `nach einer Aenderung geht nach zwei Sekunden nur der geaenderte Patient, im Hintergrund nichts`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        val m = sender(Probe()) { Sendezugang(heimat = heimat) }
        dienste.antworten["sichtungSenden"] = quittiert(m)
        m.anHubSenden()
        warte()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        assertEquals(1, dienste.anfragen("sichtungSenden").size)

        val erster = checkNotNull(m.lage).patienten[0].clientId
        uhr = uhr.plusSeconds(60)
        m.nachsichten(erster, Sichtungskategorie.SK2)
        assertEquals(1, m.lage?.offene?.size)
        warte(SichtungsModell.LIVE_MS - 100)
        assertEquals("noch nicht", 1, dienste.anfragen("sichtungSenden").size)
        warte(200)
        assertEquals(listOf(erster), gesendet(dienste.anfragen("sichtungSenden").last().body))
        assertTrue(checkNotNull(m.lage).offene.isEmpty())
        assertEquals("die Übergabe zeigt nur die erste Antwort", Uebergabeergebnis(2, 0, emptyList(), 0), m.uebergabe)

        // Im Hintergrund wartet die Änderung; zurück im Vordergrund geht sie sofort.
        m.vordergrund(false)
        uhr = uhr.plusSeconds(60)
        m.notiz(erster, "eingeklemmt")
        warte(SichtungsModell.LIVE_MS * 5)
        assertEquals(2, dienste.anfragen("sichtungSenden").size)
        m.vordergrund(true)
        warte()
        assertEquals(3, dienste.anfragen("sichtungSenden").size)
        assertEquals(listOf(erster), gesendet(dienste.anfragen("sichtungSenden").last().body))
    }

    @Test
    fun `ohne Netz wiederholt das Modell mit wachsendem Abstand`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        val m = sender(Probe()) { Sendezugang(heimat = heimat) }
        m.anHubSenden()
        warte()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        assertEquals(1, dienste.anfragen("sichtungSenden").size)
        assertEquals(Verbindungsstand.VERBUNDEN, m.lage?.verbindung?.stand)
        warte(5_000)
        assertEquals(2, dienste.anfragen("sichtungSenden").size)
        warte(9_000)
        assertEquals(2, dienste.anfragen("sichtungSenden").size)
        warte(1_000)
        assertEquals(3, dienste.anfragen("sichtungSenden").size)
        dienste.antworten["sichtungSenden"] = quittiert(m)
        warte(20_000)
        assertEquals(4, dienste.anfragen("sichtungSenden").size)
        assertTrue(checkNotNull(m.lage).offene.isEmpty())
    }

    @Test
    fun `eine abgewiesene Sendung meldet allgemein, bleibt offen, und die Quittung nimmt die Meldung weg`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        // Der Satz des Servers kann Kennungen der Patienten nennen: die App zeigt ihn nicht.
        dienste.antworten["sichtungSenden"] = Rueckmeldung(400, """{"error":"Patient 3f2a: Nummer fehlt."}""")
        val m = sender(Probe()) { Sendezugang(heimat = heimat) }
        m.anHubSenden()
        warte()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        assertEquals(Anzeige.HUB_NIMMT_NICHT, m.meldung)
        assertEquals(2, m.lage?.offene?.size)
        dienste.antworten["sichtungSenden"] = quittiert(m)
        uhr = uhr.plusSeconds(60)
        m.nachsichten(checkNotNull(m.lage).patienten[0].clientId, Sichtungskategorie.SK2)
        warte(SichtungsModell.LIVE_MS)
        assertNull(m.meldung)
        assertTrue(checkNotNull(m.lage).offene.isEmpty())
    }

    @Test
    fun `Nicht mehr senden loest nur die Verbindung, das Ende der Kopplung ebenso`() {
        val dienste = Probedienste()
        val kopplung = dienste.verbindung(elw, "lifeline_sid=probe")
        val zugang = Sendezugang(kopplung = Kopplungszugang(kopplung, Kopplungsziel(elw.text, 42, "Stadtfest"), true))
        dienste.antworten["sichtungSendenKopplung"] = Rueckmeldung(503, "")
        val probe = Probe()
        val m = sender(probe) { zugang }
        m.anHubSenden()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        m.nichtMehrSendenFragen = true
        m.nichtMehrSenden()
        assertFalse(m.nichtMehrSendenFragen)
        assertEquals(Hubband.Geloest(Loesegrund.VON_HAND), m.lage?.band)
        assertEquals(2, m.lage?.patienten?.size)
        assertEquals(m.lage, probe.gespeichert.last())
        warte(120_000)
        assertEquals("gelöst wiederholt nichts", 1, dienste.anfragen("sichtungSendenKopplung").size)

        // Erneut senden verbindet wieder; das Ende der Kopplung löst die Verbindung über sie.
        m.anHubSenden()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        m.kopplungBeendet()
        assertEquals(Hubband.Geloest(Loesegrund.KOPPLUNG_BEENDET), m.lage?.band)
    }

    @Test
    fun `ohne Heimat und Kopplung ist die Liste leer, ein Fehler der Heimat laesst die alte stehen`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        var zugang = Sendezugang()
        val m = sender(Probe()) { zugang }
        m.anHubSenden()
        assertEquals(emptyList<Any>(), m.sendeziele)
        assertFalse(m.hasZieleMitHeimat)
        zugang = Sendezugang(heimat = heimat)
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        m.anHubSenden()
        warte()
        assertEquals(listOf(7L), m.sendeziele?.map { it.einsatzId })
        dienste.antworten["sendeziele"] = Rueckmeldung.NETZFEHLER
        m.anHubSenden()
        warte()
        assertEquals(listOf(7L), m.sendeziele?.map { it.einsatzId })
        assertNotNull(m.zieleFehler)
        assertTrue(m.zurueck())
        assertFalse(m.isSendenOffen)
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, m.ansicht)
    }

    @Test
    fun `verbunden und offen loescht die Frist nicht`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        val probe = Probe()
        val m = sender(probe) { Sendezugang(heimat = heimat) }
        m.anHubSenden()
        warte()
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        m.vordergrund(false)
        uhr = uhr.plusSeconds(Sichtungslage.FRIST_S * 2)
        m.pruefeFrist()
        assertEquals(0, probe.geloescht)
        assertNotNull(m.lage)
    }

    @Test
    fun `die Testzustaende des Sendens zeigen Liste, Uebergabe, Vormerkung und Abbruch`() {
        val senden = modell(null).apply { zeige(Testzustand.SICHTUNG_SENDEN) }
        assertTrue(senden.isSendenOffen)
        // Der eigene Einsatz und zwei, die ein ELW führt (LLH-2450); eines davon meldet sich nicht.
        assertEquals(listOf(true, true, true), senden.sendeziele?.map { it.sendbar })
        assertEquals(listOf(false, true, true), senden.sendeziele?.map { it.vermittelt })
        assertEquals(listOf(true, true, false), senden.sendeziele?.map { it.erreichbar })
        assertNull(senden.lage?.verbindung)

        val verbunden = modell(null).apply { zeige(Testzustand.SICHTUNG_VERBUNDEN) }
        val lage = checkNotNull(verbunden.lage)
        assertEquals(Hubband.Offen(1), lage.band)
        assertEquals(Uebergabeergebnis(6, 2, listOf("12345655"), 0), verbunden.uebergabe)
        assertEquals(listOf("12345678"), lage.offene.map { it.nummer })
        assertEquals(Zustellung.Quittiert("R-001"), lage.zustellung(lage.patienten[0]))

        val vorgemerkt = modell(null).apply { zeige(Testzustand.SICHTUNG_VORGEMERKT) }
        assertEquals(Hubband.Vorgemerkt, vorgemerkt.lage?.band)
        assertEquals(Sendeweg.KOPPLUNG, vorgemerkt.lage?.verbindung?.weg)

        val weg = modell(null).apply { zeige(Testzustand.SICHTUNG_NICHT_ZUSTELLBAR) }
        val l = checkNotNull(weg.lage)
        assertEquals(Hubband.Geloest(Loesegrund.EINSATZ_WEG), l.band)
        assertEquals(1, l.patienten.count { l.zustellung(it) == Zustellung.NichtZugestellt })
        assertNull(weg.uebergabe)

        val elw = modell(null).apply { zeige(Testzustand.SICHTUNG_BEIM_ELW) }
        val e = checkNotNull(elw.lage)
        assertEquals(Hubband.BeimElw(e.patienten.size), e.band)
        assertTrue(e.patienten.all { e.zustellung(it) == Zustellung.BeimElw })
        assertEquals(true, e.verbindung?.vermittelt)
    }

    // Geführte Vorsichtung (LLH-2449)

    @Test
    fun `das erste Gefuehrt legt das Verfahren fest, dann Lagefragen, Fragen und Vorschlag`() {
        val probe = Probe()
        val m = modell(probe)
        m.sichtenStarten()
        m.nummer("11")
        assertTrue(m.vorsichtung.zeigtGefuehrt)
        assertNull(m.gang)
        m.gefuehrt()
        assertTrue(m.isFestlegen)
        assertFalse(m.zeigtFlaechen)
        m.waehleVerfahren("prior-2018")
        assertEquals("prior-2018", probe.vorsichtung.eigenes)
        assertFalse(m.isFestlegen)
        assertEquals("prior-2018", m.lagefragen?.kennung)
        m.lagefragenGeprueft()
        assertEquals(listOf("prior-2018"), m.lage?.lagefragenGezeigt)
        // Blutung: Ja, Maßnahme erledigt; A: Nein; B: Ja → SK I.
        m.antworte(true)
        assertTrue(m.gang?.stand is Vorsichtungsgang.Stand.Massnahme)
        m.massnahmeErledigt()
        m.antworte(false)
        assertFalse(m.zeigtFlaechen)
        m.antworte(true)
        assertTrue(m.zeigtFlaechen)
        assertEquals(Sichtungskategorie.SK1, m.gang?.vorschlag?.kategorie)
        m.erfasse(Sichtungskategorie.SK1)
        val p = checkNotNull(m.lage?.patientZuNummer("11"))
        assertEquals(Vorsichtung("prior-2018", "atmung", true), p.sichtungen.single().vorsichtung)
        assertNull("nach dem Speichern wieder die Flächen", m.gang)
    }

    @Test
    fun `eine andere Flaeche als der Vorschlag schreibt keinen Grund mit`() {
        val m = modell(Probe().apply { vorsichtung = Vorsichtungseinstellung(eigenes = "mstart-by-2025") })
        m.sichtenStarten()
        m.nummer("11")
        m.gefuehrt()
        m.lagefragenGeprueft()
        m.antworte(true)
        assertEquals(Sichtungskategorie.SK3, m.gang?.vorschlag?.kategorie)
        m.erfasse(Sichtungskategorie.SK2)
        assertNull(m.lage?.patientZuNummer("11")?.sichtungen?.single()?.vorsichtung)
    }

    @Test
    fun `immer gefuehrt beginnt die Erstsichtung mit den Fragen, zurueck fuehrt zur Nummer`() {
        val m = modell(Probe().apply { vorsichtung = Vorsichtungseinstellung(eigenes = "tacstart-2018", immerGefuehrt = true) })
        m.sichtenStarten()
        m.nummer("11")
        assertEquals("Lagefragen vor dem ersten Patienten", "tacstart-2018", m.lagefragen?.kennung)
        m.lagefragenGeprueft()
        m.erfasse(Sichtungskategorie.SK3)
        m.nummer("12")
        assertNotNull("ohne Lagefragen ab dem zweiten", m.gang)
        assertNull(m.lagefragen)
        m.antworte(false)
        assertTrue(m.zurueck())
        assertTrue(m.gang?.kannZurueck == false)
        assertTrue(m.zurueck())
        assertNull(m.gang)
        assertEquals(SichtungsModell.Schritt.Nummer, m.schritt)
    }

    @Test
    fun `Flaechen springt aus den Fragen, ohne immer gefuehrt fuehrt zurueck zu den Flaechen`() {
        val m = modell(Probe().apply { vorsichtung = Vorsichtungseinstellung(eigenes = "prior-2018") })
        m.sichtenStarten()
        m.nummer("11")
        assertNull(m.gang)
        m.gefuehrt()
        m.zurueck()
        assertNull(m.lagefragen)
        assertEquals(SichtungsModell.Schritt.Kategorie("11"), m.schritt)
        m.gefuehrt()
        m.lagefragenGeprueft()
        m.zuDenFlaechen()
        assertNull(m.gang)
        assertTrue(m.zeigtFlaechen)
    }

    @Test
    fun `Nachsichten fuehrt nur auf Wunsch und schreibt den Vorschlag mit`() {
        val m = modell(Probe().apply { vorsichtung = Vorsichtungseinstellung(eigenes = "prior-2018", immerGefuehrt = true) })
        m.sichtenStarten()
        m.nummer("11")
        m.zuDenFlaechen()
        m.erfasse(Sichtungskategorie.SK3)
        val id = checkNotNull(m.lage?.patientZuNummer("11")).clientId
        m.nachsichtenFuer = id
        assertNull(m.gang)
        m.gefuehrt()
        m.lagefragenGeprueft()
        m.antworte(false)
        m.antworte(true)
        assertTrue("zurück in der Nachsichtung: eine Frage zurück", m.zurueck())
        assertEquals(id, m.nachsichtenFuer)
        m.antworte(true)
        m.nachsichten(id, Sichtungskategorie.SK1)
        assertEquals(Vorsichtung("prior-2018", "atemweg", false), m.lage?.patient(id)?.sichtungen?.last()?.vorsichtung)
        assertNull(m.gang)
    }

    @Test
    fun `die Vorgabe der Organisation sperrt die eigene Wahl und bleibt gespeichert`() {
        val probe = Probe().apply { vorsichtung = Vorsichtungseinstellung(eigenes = "prior-2018", immerGefuehrt = true) }
        val m = modell(probe)
        m.setzeVorgabe("mstart-by-2025")
        assertEquals("mstart-by-2025", m.vorsichtung.verfahren?.kennung)
        assertEquals("mstart-by-2025", probe.vorsichtung.vorgabe)
        m.waehleVerfahren("tacstart-2018")
        assertEquals("prior-2018", m.vorsichtung.eigenes)
        m.setzeImmerGefuehrt(false)
        assertFalse(probe.vorsichtung.immerGefuehrt)
        m.setzeVorgabe(null)
        assertEquals("prior-2018", m.vorsichtung.verfahren?.kennung)
        // Beenden nimmt die Sichtung, nicht die Einstellung.
        m.sichtenStarten()
        m.beenden()
        assertEquals("prior-2018", modell(probe).vorsichtung.eigenes)
    }

    @Test
    fun `die Testzustaende der Vorsichtung zeigen Lagefragen, Frage, Vorschlag und die Seite`() {
        assertEquals("prior-2018", modell(null).apply { zeige(Testzustand.SICHTEN_LAGE) }.lagefragen?.kennung)
        val frage = modell(null).apply { zeige(Testzustand.SICHTEN_GEFUEHRT) }
        assertEquals("atmung", (frage.gang?.stand as? Vorsichtungsgang.Stand.Frage)?.schritt?.kennung)
        val vorschlag = modell(null).apply { zeige(Testzustand.SICHTEN_VORSCHLAG) }
        assertEquals(Sichtungskategorie.SK1, vorschlag.gang?.vorschlag?.kategorie)
        assertTrue(vorschlag.gang?.blutungGestoppt == true)
        assertTrue(modell(null).apply { zeige(Testzustand.SICHTUNG_VORSICHTUNG) }.isVorsichtungOffen)
    }

    // Stand vom Hub (LLH-2451)

    private fun standAntwort(server: Instant, vararg patienten: String) =
        Rueckmeldung(200, """{"server_time":"$server","patients":[${patienten.joinToString(",")}]}""")

    private fun standPatient(
        clientId: String,
        nr: String,
        kategorie: String,
        um: Instant,
        eigene: Boolean,
        storniert: Boolean = false,
        verbleib: String = "present",
    ) = """{"client_id":"$clientId","registration_number":"$nr","category":"$kategorie","triaged_at":"$um",""" +
        """"own":$eigene,"cancelled":$storniert,"whereabouts":"$verbleib","accepts_triage":${!storniert && verbleib == "present"}}"""

    @Test
    fun `nach der Quittung holt das Modell den Stand ab, Hub-Sichtung und Storno gelten`() {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(
            200,
            """[{"id":7,"keyword":"MANV Bahnhof","started_at":"2026-12-04 09:30:00","sendable":true}]""",
        )
        val probe = Probe()
        val m = sender(probe) { Sendezugang(heimat = heimat) }
        m.anHubSenden()
        warte()
        val ziel = checkNotNull(m.sendeziele).single()
        val (a, b) = checkNotNull(m.lage).patienten
        uhr = start.plusSeconds(300)
        // Die Uhr des Servers geht eine Minute nach: die Hub-Sichtung liegt auf dem Handy bei +240 s.
        val server = uhr.minusSeconds(60)
        dienste.antworten["sichtungSenden"] = quittiert(m)
        dienste.antworten["sichtungsstand:7"] = standAntwort(
            server,
            standPatient(a.clientId, "R-1", "sk2", server.minusSeconds(60), eigene = false),
            standPatient(b.clientId, "R-2", "sk3", start, eigene = true, storniert = true),
        )
        m.senden(ziel)
        warte()

        val anfrage = dienste.anfragen("sichtungsstand:7").single()
        assertEquals("llh_hg_geheim", anfrage.schluessel)
        assertEquals(listOf(a.clientId, b.clientId), gesendet(anfrage.body))
        val lage = checkNotNull(m.lage)
        val hubA = checkNotNull(lage.patient(a.clientId))
        assertEquals(Sichtungskategorie.SK2, hubA.geltendeKategorie)
        assertTrue(hubA.isKategorieVomHub)
        assertEquals(uhr.minusSeconds(60), hubA.hubstand?.gesichtet)
        assertEquals("die eigene Sichtung bleibt unberührt", 1, hubA.sichtungen.size)
        assertTrue(checkNotNull(lage.patient(b.clientId)).isStorniert)
        assertEquals(1, lage.gezaehltePatienten)
        assertEquals(uhr, lage.hubAbgeholt)
        assertEquals("abgeholt ist keine Änderung (R7)", a.geaendert, hubA.geaendert)
        assertEquals("die Ablage hält den Stand", lage, probe.gespeichert.last())
        assertTrue("Stand ist nichts zu senden", lage.offene.isEmpty())
    }

    @Test
    fun `abgeholt wird nur im Vordergrund und nur verbunden, 404 loest die Verbindung`() = runBlocking {
        val dienste = Probedienste()
        val heimat = dienste.verbindung(hub, null, "llh_hg_geheim")
        dienste.antworten["sendeziele"] = Rueckmeldung(
            200,
            """[{"id":7,"keyword":"MANV Bahnhof","started_at":"2026-12-04 09:30:00","sendable":true}]""",
        )
        val probe = Probe()
        val m = sender(probe) { Sendezugang(heimat = heimat) }
        m.holeStand()
        assertTrue("noch nicht verbunden: nichts abzuholen", dienste.anfragen("sichtungsstand:7").isEmpty())

        m.anHubSenden()
        warte()
        dienste.antworten["sichtungSenden"] = quittiert(m)
        m.senden(checkNotNull(m.sendeziele).single())
        warte()
        val nachSenden = dienste.anfragen("sichtungsstand:7").size

        m.vordergrund(false)
        m.holeStand()
        assertEquals("im Hintergrund kein Abholen", nachSenden, dienste.anfragen("sichtungsstand:7").size)

        m.vordergrund(true)
        warte()
        dienste.antworten["sichtungsstand:7"] = Rueckmeldung(404, """{"error":"Einsatz nicht gefunden"}""")
        m.holeStand()
        warte()
        assertTrue(dienste.anfragen("sichtungsstand:7").size > nachSenden)
        assertEquals(Verbindungsstand.GELOEST, m.lage?.verbindung?.stand)
    }

    @Test
    fun `die Testzustaende zeigen Hub-Stand und Storno`() {
        val hubstand = modell(null).apply { zeige(Testzustand.SICHTUNG_HUBSTAND) }
        val lage = checkNotNull(hubstand.lage)
        assertTrue(lage.patienten.any { it.isKategorieVomHub })
        assertTrue(lage.patienten.any { it.isStorniert })
        assertNotNull(lage.hubAbgeholt)
        assertEquals(SichtungsModell.Ansicht.UEBERSICHT, hubstand.ansicht)

        val storniert = modell(null).apply { zeige(Testzustand.SICHTUNG_STORNIERT) }
        val p = checkNotNull(storniert.offenerPatient?.let { storniert.lage?.patient(it) })
        assertTrue(p.isStorniert)
        assertFalse(p.nimmtSichtung)
    }
}

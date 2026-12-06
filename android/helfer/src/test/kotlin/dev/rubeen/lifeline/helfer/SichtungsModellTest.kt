package dev.rubeen.lifeline.helfer

import dev.rubeen.lifeline.helfer.dienste.Ablagestand
import dev.rubeen.lifeline.helfer.dienste.Sichtungsdienste
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Fundort
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Sichtungslage
import dev.rubeen.lifeline.helferkern.Testzustand
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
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
}

package dev.rubeen.lifeline.helferkern

import dev.rubeen.lifeline.kern.ServerAdresse
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Einrichten, Heimat, Profil und Zuhause (Spec Helfer-App eigenes Handy, „Die Helfer-App“); die
 * gemeinsamen Fälle stehen in `helfer-einrichtung.json`, hier die Angaben an den Phasen und die
 * Punkte 1 und 2 des Review-Fokus im Plan.
 */
class EinrichtungTest {
    private val einsatzQr = HelferZiel(ServerAdresse.parse("https://elw.local:8443"), "AB12CD34")
    private val tracker = Rolle(isTracker = true, personId = null)

    @Test
    fun `die Startphase folgt Heimat und Kopplung`() {
        assertEquals(Phase.Einrichten, startphase(eingerichtet = false, gekoppelt = false))
        assertEquals(Phase.Zuhause, startphase(eingerichtet = true, gekoppelt = false))
        assertEquals(Phase.Unbestaetigt, startphase(eingerichtet = true, gekoppelt = true))
        assertEquals(Phase.Unbestaetigt, startphase(eingerichtet = false, gekoppelt = true))
        assertEquals(
            Phase.ProfilBearbeiten(ersteinrichtung = true),
            startphase(eingerichtet = true, gekoppelt = false, antragOffen = true),
            "der Org-QR wartet auf das Profil",
        )
        assertEquals(Phase.Unbestaetigt, startphase(eingerichtet = true, gekoppelt = true, antragOffen = true))
    }

    @Test
    fun `Zurueck aus dem Pflichtprofil fuehrt zur Heimat`() {
        val a = Anmeldung(Phase.ProfilBearbeiten(ersteinrichtung = true))
        a.verarbeite(Ereignis.Zurueck)
        assertEquals(Phase.HeimatWaehlen(ersteinrichtung = true), a.phase)
        val b = Anmeldung.start(eingerichtet = true, gekoppelt = false, antragOffen = true)
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = true), b.phase)
        b.verarbeite(Ereignis.ProfilGespeichert)
        assertEquals(Phase.Zuhause, b.phase)
    }

    /** Review-Fokus 1: nach dem Update steht noch keine Heimat, aber eine Kopplung läuft. */
    @Test
    fun `ein Update mit laufender Kopplung ohne Heimat bleibt in der Anmeldung, die Einrichtung kommt erst nach dem Ende`() {
        val a = Anmeldung.start(eingerichtet = false, gekoppelt = true)
        assertTrue(a.phase.gekoppelt, "nicht „Willkommen“")
        assertFalse(a.eingerichtet)
        a.verarbeite(Ereignis.Zustand("unbestaetigt", null, tracker))
        assertEquals(Phase.Unbestaetigt, a.phase, "„Wartet“")
        a.verarbeite(Ereignis.Zustand("aktiv", null, tracker))
        assertEquals(Phase.Aktiv, a.phase, "„Angemeldet“")
        a.verarbeite(Ereignis.Weiter)
        assertEquals(Phase.Aktiv, a.phase, "Weiter gilt nur nach dem Ende")
        a.verarbeite(Ereignis.Abgemeldet)
        assertEquals(Phase.Beendet(Grund.ABGEMELDET), a.phase)
        a.verarbeite(Ereignis.Weiter)
        assertEquals(Phase.Einrichten, a.phase, "erst jetzt kommt die Einrichtung")
    }

    @Test
    fun `mit Heimat fuehrt das Ende einer wiederhergestellten Kopplung nach Zuhause`() {
        val a = Anmeldung.start(eingerichtet = true, gekoppelt = true)
        a.verarbeite(Ereignis.Zustand("beendet", "lead_changed", tracker))
        assertEquals(Phase.Beendet(Grund.ENTFERNT), a.phase, "unbekannter Grund: entfernt")
        a.verarbeite(Ereignis.Weiter)
        assertEquals(Phase.Zuhause, a.phase)
    }

    /** Review-Fokus 2: 401 an `/api/helper-devices/…` ist keine Antwort an die Kopplung. */
    @Test
    fun `401 an einer Route mit Geraeteschluessel entzieht nur die Freischaltung, die Kopplung laeuft weiter`() {
        val a = Anmeldung.start(eingerichtet = true, gekoppelt = true)
        a.verarbeite(Ereignis.Zustand("aktiv", null, tracker))
        val antwort = entscheideHeimat(401)
        assertEquals(HeimatAntwort.ENTZOGEN, antwort)
        assertEquals(Freischaltung.ENTZOGEN, Freischaltung.FREIGESCHALTET.nachAntwort(antwort))
        assertEquals(Phase.Aktiv, a.phase)
        assertTrue(a.ortet)
        assertEquals(Antwort.STOPPEN, entscheide(401), "nur 401 an der Kopplung beendet sie")
    }

    @Test
    fun `nur ENTZOGEN aendert die Freischaltung`() {
        for (antwort in HeimatAntwort.entries.filter { it != HeimatAntwort.ENTZOGEN }) {
            for (stand in Freischaltung.entries) assertEquals(stand, stand.nachAntwort(antwort), "$stand $antwort")
        }
        for (stand in Freischaltung.entries) {
            assertEquals(Freischaltung.ENTZOGEN, stand.nachAntwort(HeimatAntwort.ENTZOGEN))
        }
    }

    @Test
    fun `Freischaltung und Nutzung aus ihren Werten`() {
        assertEquals(Freischaltung.BEANTRAGT, Freischaltung.ausWire("pending"))
        assertEquals(Freischaltung.FREIGESCHALTET, Freischaltung.ausWire("approved"))
        assertEquals(Freischaltung.ENTZOGEN, Freischaltung.ausWire("blocked"))
        assertNull(Freischaltung.ausWire("keine"))
        assertNull(Freischaltung.ausWire(null))
        assertEquals(listOf("keine", "beantragt", "freigeschaltet", "entzogen"), Freischaltung.entries.map { it.wert })
        assertEquals(Nutzung.EIGEN, Nutzung.from("eigen"))
        assertEquals(Nutzung.GETEILT, Nutzung.from("geteilt"))
        assertNull(Nutzung.from("EIGEN"))
        assertNull(Nutzung.from(null))
    }

    @Test
    fun `Org-QR und Einsatz-QR schliessen sich aus`() {
        assertEquals("/helfer-org", HelferLink.ORG_PFAD)
        assertNull(deuteHelferLink("https://hub.example/helfer-org#K7RM4QX2"))
        assertNull(deuteOrgLink("https://hub.example/helfer#K7RM4QX2"))
        assertEquals(
            OrgEinladung(ServerAdresse.parse("https://hub.example"), "K7RM4QX2"),
            deuteOrgLink("https://hub.example/helfer-org#k7rm4qx2"),
        )
    }

    @Test
    fun `die Phasen der Einrichtung tragen ihre Angaben`() {
        val a = Anmeldung()
        assertEquals(Phase.Einrichten, a.phase)
        assertFalse(a.eingerichtet)
        a.verarbeite(Ereignis.Eingerichtet(Nutzung.EIGEN))
        assertEquals(Phase.HeimatWaehlen(ersteinrichtung = true), a.phase)
        assertFalse(a.eingerichtet, "erst die Heimat richtet ein")
        a.verarbeite(Ereignis.HeimatGesetzt(profilNoetig = true))
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = true), a.phase)
        assertTrue(a.eingerichtet)
        a.verarbeite(Ereignis.ProfilGespeichert)
        assertEquals(Phase.Zuhause, a.phase)
        a.verarbeite(Ereignis.ProfilOeffnen)
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = false), a.phase)
        a.verarbeite(Ereignis.Zurueck)
        a.verarbeite(Ereignis.HeimatAendern)
        assertEquals(Phase.HeimatWaehlen(ersteinrichtung = false), a.phase)
        a.verarbeite(Ereignis.Zurueck)
        a.verarbeite(Ereignis.DabeiGewaehlt(einsatzId = 7))
        assertEquals(Phase.Dabei(einsatzId = 7), a.phase)
        assertFalse(a.phase.gekoppelt)
        assertFalse(a.phase.ortet)
    }

    @Test
    fun `der Einsatz-QR vor dem Einrichten fuehrt zum Anmelden und richtet nicht ein`() {
        val a = Anmeldung()
        a.verarbeite(Ereignis.Gescannt(einsatzQr))
        assertEquals(Phase.Anmelden(einsatzQr), a.phase)
        assertFalse(a.eingerichtet)
        a.verarbeite(Ereignis.Abgemeldet)
        assertEquals(Phase.Einrichten, a.phase)
    }

    @Test
    fun `der Einsatz-QR bei der Ersteinrichtung richtet nicht ein`() {
        val a = Anmeldung()
        a.verarbeite(Ereignis.Eingerichtet(Nutzung.GETEILT))
        a.verarbeite(Ereignis.Gescannt(einsatzQr))
        assertEquals(Phase.Anmelden(einsatzQr), a.phase)
        assertFalse(a.eingerichtet)
    }

    @Test
    fun `Ich bin dabei ohne Ortungswunsch wartet, ortet aber nicht`() {
        val a = Anmeldung(Phase.Zuhause)
        a.verarbeite(Ereignis.DabeiGewaehlt(einsatzId = 3))
        a.verarbeite(Ereignis.Eingeloest(ortung = false))
        assertEquals(Phase.Unbestaetigt, a.phase)
        assertFalse(a.ortungGewuenscht)
        assertFalse(a.ortet)
        assertTrue(a.phase.gekoppelt)
    }
}

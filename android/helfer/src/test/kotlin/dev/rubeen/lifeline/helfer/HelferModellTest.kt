package dev.rubeen.lifeline.helfer

import android.os.Looper
import dev.rubeen.lifeline.helfer.dienste.Heimat
import dev.rubeen.lifeline.helfer.dienste.Rueckmeldung
import dev.rubeen.lifeline.helfer.dienste.Sitzung
import dev.rubeen.lifeline.helfer.dienste.geraetename
import dev.rubeen.lifeline.helferkern.Antrag
import dev.rubeen.lifeline.helferkern.Auftraege
import dev.rubeen.lifeline.helferkern.Anzeige
import dev.rubeen.lifeline.helferkern.Beitreten
import dev.rubeen.lifeline.helferkern.Einloesung
import dev.rubeen.lifeline.helferkern.Freischaltung
import dev.rubeen.lifeline.helferkern.Grund
import dev.rubeen.lifeline.helferkern.Hubband
import dev.rubeen.lifeline.helferkern.Loesegrund
import dev.rubeen.lifeline.helferkern.Nutzung
import dev.rubeen.lifeline.helferkern.OrgEinladung
import dev.rubeen.lifeline.helferkern.Phase
import dev.rubeen.lifeline.helferkern.Profil
import dev.rubeen.lifeline.helferkern.Profilpruefung
import dev.rubeen.lifeline.helferkern.Ruhegrund
import dev.rubeen.lifeline.helferkern.Sendeweg
import dev.rubeen.lifeline.helferkern.Sichtungskategorie
import dev.rubeen.lifeline.helferkern.Testzustand
import dev.rubeen.lifeline.helferkern.Verbindungsstand
import dev.rubeen.lifeline.helferkern.band
import dev.rubeen.lifeline.helferkern.offene
import dev.rubeen.lifeline.kern.ServerAdresse
import java.time.Duration
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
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
 * Das Modell führt aus, was die `Anmeldung` im Kern entscheidet (Spec „Ablauf“, Spec Helfer-App
 * eigenes Handy): Einrichten → Zuhause, Scan → Anmelden → Wartet, „Ich bin dabei“, „Ich bin raus“.
 * Ohne Dienste fragt es kein Netz und ortet nicht; mit [Probedienste] steht der Server als Tabelle.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class HelferModellTest {
    private val modell = HelferModell(dienste = null)
    private val link = "https://elw.local:8443/helfer#ab12cd34"
    private val heimatServer = ServerAdresse.parse("https://hub.musterstadt.example/")
    private val orgQr = "https://hub.musterstadt.example/helfer-org#org12345"

    private fun warte() = shadowOf(Looper.getMainLooper()).idle()

    private fun mit(dienste: Probedienste) = HelferModell(dienste, io = Dispatchers.Unconfined)

    private fun freigeschaltet(nutzung: Nutzung = Nutzung.EIGEN) =
        Heimat(heimatServer, nutzung, "llh_hg_geheim", Freischaltung.FREIGESCHALTET)

    // Einsatz-QR ohne Dienste

    @Test
    fun `ohne Heimat beginnt die App mit dem Willkommen`() {
        assertEquals(Phase.Einrichten, modell.phase)
        assertEquals(Phase.Einrichten, mit(Probedienste()).phase)
    }

    @Test
    fun `ein Scan fuehrt zum Anmelden mit Server, Code und Zielliste`() {
        assertTrue(modell.gescannt(link))
        warte()
        val phase = modell.phase
        assertTrue(phase is Phase.Anmelden)
        phase as Phase.Anmelden
        assertEquals("AB12CD34", phase.ziel.code)
        assertEquals("elw.local", modell.servername)
        assertEquals(Beispiel.zielliste, modell.zielliste)
        assertNull(modell.meldung)
    }

    @Test
    fun `ein fremder QR-Code bleibt mit Hinweis stehen`() {
        assertFalse(modell.gescannt("https://example.org/koppeln#X"))
        assertEquals(Phase.Einrichten, modell.phase)
        assertEquals(Anzeige.KEINE_EINLADUNG, modell.meldung)
    }

    @Test
    fun `der Deeplink fuehrt ebenso zum Anmelden`() {
        modell.oeffne("lifeline-helfer://anmelden?server=https%3A%2F%2Felw.local%3A8443#AB12CD34")
        assertTrue(modell.phase is Phase.Anmelden)
    }

    @Test
    fun `anmelden braucht Namen und Ziel und fuehrt dann zum Warten`() {
        modell.gescannt(link)
        warte()
        assertFalse(modell.kannAnmelden)
        modell.eingabeName = "Max M."
        assertFalse("ohne Ziel", modell.kannAnmelden)
        modell.gewaehltesZiel = Beispiel.zielliste.targets.first()
        assertTrue(modell.kannAnmelden)
        modell.anmelden()
        warte()
        assertEquals(Phase.Unbestaetigt, modell.phase)
        assertEquals("Max M.", modell.angemeldetAls)
    }

    @Test
    fun `Mich orten lassen ist anfangs aus`() {
        modell.gescannt(link)
        warte()
        assertFalse("die Spec gibt nichts vor: aus wie iOS", modell.ortenLassen)
    }

    @Test
    fun `ein Profil, das nicht passt, nennt den Satz des Kerns statt eines grauen Knopfs`() {
        modell.gescannt(link)
        warte()
        modell.eingabeName = "Max M."
        modell.eingabeTelefon = "(0151) 23456"
        modell.gewaehltesZiel = Beispiel.zielliste.targets.first()
        assertTrue("mit Namen ist der Knopf an", modell.kannAnmelden)
        modell.anmelden()
        warte()
        assertTrue(modell.phase is Phase.Anmelden)
        val fehler = Profil("Max M.", emptyList(), "(0151) 23456").pruefe() as Profilpruefung.Fehler
        assertEquals(fehler.text, modell.meldung)
        assertFalse(modell.pruefeAnmeldeprofil())
        modell.eingabeTelefon = "0151 23456"
        assertTrue(modell.pruefeAnmeldeprofil())
    }

    @Test
    fun `Code eingeben ohne https ergibt dieselbe Einladung`() {
        assertTrue(modell.eingegeben(" elw.local:8443/ ", "ab12 cd34"))
        assertEquals("AB12CD34", (modell.phase as Phase.Anmelden).ziel.code)
        assertFalse(modell.eingegeben("http://elw.local", "X"))
        assertEquals(Anzeige.EINGABE_UNGUELTIG, modell.meldung)
    }

    @Test
    fun `Abbrechen vor dem Einloesen fuehrt ohne Heimat zurueck zum Willkommen`() {
        modell.gescannt(link)
        modell.abbrechen()
        warte()
        assertEquals(Phase.Einrichten, modell.phase)
        assertNull(modell.einladung)
    }

    @Test
    fun `ein neuer Scan waehrend einer Anmeldung fragt erst`() {
        modell.gescannt(link)
        modell.eingabeName = "Max M."
        modell.gewaehltesZiel = Beispiel.zielliste.targets.first()
        modell.anmelden()
        warte()
        assertTrue(modell.gescannt("https://anderer.example/helfer#ZZ"))
        assertNotNull(modell.ausstehenderScan)
        assertEquals(Phase.Unbestaetigt, modell.phase)
        modell.bestaetigeNeuenScan(true)
        warte()
        assertNull(modell.ausstehenderScan)
        assertEquals("ZZ", (modell.phase as Phase.Anmelden).ziel.code)
    }

    @Test
    fun `Mich orten lassen nur mit Erlaubnis, auch als Person nur mit Ortung`() {
        modell.gescannt(link)
        warte()
        modell.setzePersonOrten(true)
        assertFalse("ohne Mich orten lassen", modell.personOrten)
        modell.setzeOrtenLassen(true)
        modell.setzePersonOrten(true)
        assertTrue(modell.personOrten)
        modell.setzeOrtenLassen(false)
        assertFalse("fällt mit Mich orten lassen", modell.personOrten)
    }

    @Test
    fun `der Testzustand beendet zeigt den Grund und Weiter fuehrt nach Zuhause`() {
        val beendet = HelferModell.start(Testzustand.BEENDET) { error("keine Dienste im Test") }
        assertEquals(Phase.Beendet(Grund.EINSATZ_BEENDET), beendet.phase)
        beendet.weiter()
        assertEquals(Phase.Zuhause, beendet.phase)
    }

    @Test
    fun `der Testzustand ruht bleibt angemeldet und ortet nicht`() {
        val ruht = HelferModell.start(Testzustand.RUHT) { error("keine Dienste im Test") }
        assertEquals(Phase.Ruht(Ruhegrund.KEINE_ROLLE), ruht.phase)
        assertTrue("die Kopplung bleibt", ruht.phase.gekoppelt)
        assertFalse(ruht.phase.ortet)
        assertFalse(ruht.ortungLaeuft)
    }

    // Einrichten mit Diensten

    @Test
    fun `Org-QR beantragt mit Profilname und Geraetename, der Schluessel liegt nur in der Heimat`() {
        val dienste = Probedienste(profil = Profil("Max Mustermann"))
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        assertTrue(m.heimatGescannt(orgQr))
        warte()
        val anfrage = dienste.anfragen("beantragen").single()
        assertEquals(Antrag("ORG12345", "Max Mustermann", "Pixel 9", shared = false), anfrage.body)
        assertNull("der Antrag geht ohne Schlüssel", anfrage.schluessel)
        assertEquals(heimatServer, anfrage.server)
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals("llh_hg_neu", dienste.heimat?.schluessel)
        assertEquals(Freischaltung.BEANTRAGT, m.freischaltung)
        assertNotNull(dienste.heimat?.beantragtAm)
    }

    @Test
    fun `Org-QR ohne Profil zeigt erst das Profil und beantragt mit Speichern`() {
        val dienste = Probedienste()
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        m.heimatGescannt(orgQr)
        warte()
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = true), m.phase)
        assertTrue(dienste.anfragen("beantragen").isEmpty())
        assertFalse("ungültiger Name", m.profilSpeichern(Profil(" ")))
        assertNotNull(m.meldung)
        assertTrue(m.profilSpeichern(Profil(" Erika Muster ", listOf("Sanitätshelfer/in"), "0151 1")))
        warte()
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals(Profil("Erika Muster", listOf("Sanitätshelfer/in"), "0151 1"), dienste.profil)
        assertEquals("Erika Muster", (dienste.anfragen("beantragen").single().body as Antrag).name)
        assertEquals(Freischaltung.BEANTRAGT, m.freischaltung)
    }

    @Test
    fun `der Org-QR ohne Profil bleibt ueber Zurueck und Neustart und wird mit Speichern eingeloest`() {
        val dienste = Probedienste()
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        m.heimatGescannt(orgQr)
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = true), m.phase)
        assertEquals("ORG12345", dienste.antrag?.code)
        m.zurueck()
        assertEquals("Zurück führt zur Heimat, nicht aus der App", Phase.HeimatWaehlen(ersteinrichtung = true), m.phase)
        assertNotNull("der Org-QR wartet weiter", dienste.antrag)
        // Neustart des Prozesses: die Seite „Profil“ der Ersteinrichtung kommt wieder.
        val neu = mit(dienste)
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = true), neu.phase)
        assertTrue(neu.profilSpeichern(Profil("Erika Muster")))
        warte()
        assertEquals("Erika Muster", (dienste.anfragen("beantragen").single().body as Antrag).name)
        assertNull("eingelöst und gelöscht", dienste.antrag)
        assertEquals(Freischaltung.BEANTRAGT, neu.freischaltung)
        assertEquals(Phase.Zuhause, mit(dienste).phase)
    }

    // Org-Link von außen (Weiche `/helfer-org`, LLH-2456)

    private val orgLink = "lifeline-helfer://heimat?server=https://hub.musterstadt.example#org12345"

    @Test
    fun `der Org-Link vor dem Einrichten gilt nach Los gehts wie gescannt`() {
        val dienste = Probedienste(profil = Profil("Max Mustermann"))
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.oeffne(orgLink)
        assertEquals("Willkommen bleibt: erst die Nutzung", Phase.Einrichten, m.phase)
        assertTrue(dienste.anfragen("beantragen").isEmpty())
        m.einrichten(Nutzung.EIGEN)
        warte()
        assertEquals("ORG12345", (dienste.anfragen("beantragen").single().body as Antrag).code)
        assertEquals(heimatServer, dienste.heimat?.server)
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `der Org-Link auf der Seite Heimat beantragt sofort`() {
        val dienste = Probedienste(profil = Profil("Max"))
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        m.oeffne(orgLink)
        warte()
        assertEquals(1, dienste.anfragen("beantragen").size)
        assertEquals(Phase.Zuhause, m.phase)
        assertNull(m.orgLinkFrage)
    }

    @Test
    fun `der Org-Link der eigenen freigeschalteten Heimat aendert nichts`() {
        val dienste = Probedienste(profil = Profil("Max"), heimat = freigeschaltet())
        val m = mit(dienste)
        assertEquals(Phase.Zuhause, m.phase)
        m.oeffne(orgLink)
        warte()
        assertNull(m.orgLinkFrage)
        assertTrue(dienste.anfragen("beantragen").isEmpty())
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `der Org-Link einer anderen Heimat fragt und beantragt erst mit Aendern`() {
        val alt = Heimat(ServerAdresse.parse("https://alt.example/"), Nutzung.EIGEN, "llh_hg_alt", Freischaltung.FREIGESCHALTET)
        val dienste = Probedienste(profil = Profil("Max"), heimat = alt)
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.oeffne(orgLink)
        assertEquals(OrgLinkFrage(OrgEinladung(heimatServer, "ORG12345"), angemeldet = false), m.orgLinkFrage)
        m.bestaetigeOrgLink(false)
        assertNull(m.orgLinkFrage)
        assertEquals("Abbrechen lässt alles", alt, dienste.heimat)
        assertEquals(Phase.Zuhause, m.phase)

        m.oeffne(orgLink)
        m.bestaetigeOrgLink(true)
        warte()
        assertEquals(heimatServer, dienste.anfragen("beantragen").single().server)
        assertEquals(heimatServer, dienste.heimat?.server)
        assertEquals(Freischaltung.BEANTRAGT, m.freischaltung)
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `Aendern fuehrt auch aus dem Anmelden zur Heimat`() {
        val alt = Heimat(ServerAdresse.parse("https://alt.example/"), Nutzung.EIGEN, "llh_hg_alt", Freischaltung.FREIGESCHALTET)
        val dienste = Probedienste(profil = Profil("Max"), heimat = alt)
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.oeffne(link)
        warte()
        assertTrue(m.phase is Phase.Anmelden)
        m.oeffne(orgLink)
        m.bestaetigeOrgLink(true)
        warte()
        assertEquals(1, dienste.anfragen("beantragen").size)
        assertEquals(heimatServer, dienste.heimat?.server)
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `der Org-Link waehrend einer Anmeldung sagt nur, dass es erst nach Ich bin raus geht`() {
        modell.gescannt(link)
        warte()
        modell.eingabeName = "Max M."
        modell.gewaehltesZiel = Beispiel.zielliste.targets.first()
        modell.anmelden()
        warte()
        assertEquals(Phase.Unbestaetigt, modell.phase)
        modell.oeffne(orgLink)
        assertEquals(true, modell.orgLinkFrage?.angemeldet)
        modell.bestaetigeOrgLink(true)
        assertNull(modell.orgLinkFrage)
        assertEquals(Phase.Unbestaetigt, modell.phase)
    }

    @Test
    fun `ein geteiltes Geraet beantragt als Geteiltes Geraet mit dem Modell und ohne Profil`() {
        val dienste = Probedienste(profil = Profil("Alt"))
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.GETEILT)
        assertNull("geteilt löscht das Profil", dienste.profil)
        m.heimatGescannt(orgQr)
        warte()
        assertEquals(Antrag("ORG12345", "Geteiltes Gerät", "Pixel 9", shared = true), dienste.anfragen("beantragen").single().body)
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals(Nutzung.GETEILT, dienste.heimat?.nutzung)
    }

    @Test
    fun `ein abgewiesener Code bleibt auf der Heimat mit der Meldung des Servers`() {
        val dienste = Probedienste(profil = Profil("Max"))
        dienste.antworten["beantragen"] = Rueckmeldung(401, """{"error":"Code ungültig"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        m.heimatGescannt(orgQr)
        warte()
        assertTrue(m.phase is Phase.HeimatWaehlen)
        assertNull(dienste.heimat)
        assertNotNull(m.meldung)
    }

    @Test
    fun `ein fremder QR-Code auf der Heimat sagt, dass er keiner der Organisation ist`() {
        val m = mit(Probedienste(profil = Profil("Max")))
        m.einrichten(Nutzung.EIGEN)
        assertFalse(m.heimatGescannt("https://example.org/koppeln#X"))
        assertEquals(Anzeige.KEIN_ORG_QR, m.meldung)
        assertTrue(m.phase is Phase.HeimatWaehlen)
    }

    @Test
    fun `Adresse eingeben speichert die Heimat ohne Freischaltung`() {
        val dienste = Probedienste(profil = Profil("Max"))
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        assertFalse(m.adresseEingegeben("http://hub.example"))
        assertEquals(Anzeige.ADRESSE_UNGUELTIG, m.meldung)
        assertTrue(m.adresseEingegeben("hub.musterstadt.example"))
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals(heimatServer, dienste.heimat?.server)
        assertNull(dienste.heimat?.schluessel)
        assertEquals(Freischaltung.KEINE, m.freischaltung)
        assertTrue(dienste.protokoll.isEmpty())
    }

    @Test
    fun `Adresse mit Org-Code beantragt wie der Org-QR (LLH-2530)`() {
        val dienste = Probedienste(profil = Profil("Max Mustermann"))
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        assertFalse(m.orgEingegeben("http://hub.musterstadt.example", "ORG12345"))
        assertEquals(Anzeige.ADRESSE_UNGUELTIG, m.meldung)
        assertTrue(dienste.protokoll.isEmpty())
        assertTrue(m.orgEingegeben(" hub.musterstadt.example/ ", "org1 2345"))
        warte()
        val anfrage = dienste.anfragen("beantragen").single()
        assertEquals(Antrag("ORG12345", "Max Mustermann", "Pixel 9", shared = false), anfrage.body)
        assertEquals(heimatServer, anfrage.server)
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals(Freischaltung.BEANTRAGT, m.freischaltung)
    }

    @Test
    fun `ein Bild auf der Heimat gilt wie gescannt, ohne QR-Code mit eigener Meldung (LLH-2530)`() {
        val dienste = Probedienste(profil = Profil("Max Mustermann"))
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        assertFalse(m.heimatAusBild(emptyList()))
        assertEquals(Anzeige.KEIN_QR_IM_BILD, m.meldung)
        assertFalse(m.heimatAusBild(listOf("https://example.org/")))
        assertEquals(Anzeige.KEIN_ORG_QR, m.meldung)
        assertTrue(m.heimatAusBild(listOf("https://example.org/", orgQr)))
        warte()
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals("ORG12345", (dienste.anfragen("beantragen").single().body as Antrag).code)
    }

    @Test
    fun `ein Bild am Scanner gilt wie der Einsatz-QR, ohne QR-Code mit eigener Meldung (LLH-2530)`() {
        val m = mit(Probedienste())
        assertFalse(m.ausBild(listOf("", " ")))
        assertEquals(Anzeige.KEIN_QR_IM_BILD, m.meldung)
        assertTrue(m.ausBild(listOf("WIFI:S:Gast;;", link)))
        assertTrue(m.phase is Phase.Anmelden)
    }

    // Geteiltes Bild (LLH-2531, ADR-0187): wie ein Deeplink von außen

    @Test
    fun `ein geteilter Org-QR auf der Seite Heimat beantragt sofort`() {
        val dienste = Probedienste(profil = Profil("Max Mustermann"))
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        assertTrue(m.geteilt(listOf("https://example.org/", orgQr)))
        warte()
        assertEquals("ORG12345", (dienste.anfragen("beantragen").single().body as Antrag).code)
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `ein geteilter Org-QR vor dem Einrichten wartet auf Los gehts`() {
        val dienste = Probedienste(profil = Profil("Max Mustermann"))
        val m = mit(dienste)
        assertTrue(m.geteilt(listOf(orgQr)))
        assertEquals(Phase.Einrichten, m.phase)
        assertTrue(dienste.anfragen("beantragen").isEmpty())
        assertNull(m.meldung)
    }

    @Test
    fun `ein geteilter Einsatz-QR waehrend einer Anmeldung fragt erst`() {
        modell.gescannt(link)
        modell.eingabeName = "Max M."
        modell.gewaehltesZiel = Beispiel.zielliste.targets.first()
        modell.anmelden()
        warte()
        assertTrue(modell.geteilt(listOf("https://anderer.example/helfer#ZZ")))
        assertNotNull(modell.ausstehenderScan)
        assertEquals(Phase.Unbestaetigt, modell.phase)
    }

    @Test
    fun `ein geteiltes Bild ohne passenden QR-Code meldet nur`() {
        val m = mit(Probedienste(heimat = freigeschaltet()))
        assertFalse(m.geteilt(emptyList()))
        assertEquals(Anzeige.KEIN_QR_IM_BILD, m.meldung)
        assertFalse(m.geteilt(listOf("WIFI:S:Gast;T:WPA;P:geheim;;")))
        assertEquals(Anzeige.KEINE_EINLADUNG, m.meldung)
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `ein Einsatz-QR auf der Heimat fuehrt zum Anmelden, ohne Heimat zu speichern`() {
        val dienste = Probedienste()
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        assertTrue(m.heimatGescannt(link))
        assertTrue(m.phase is Phase.Anmelden)
        assertNull(dienste.heimat)
    }

    @Test
    fun `der alte Anzeigename wird einmal zum Profilnamen und dann geloescht`() {
        val dienste = Probedienste(heimat = freigeschaltet(), anzeigename = " Max M., San-Trupp 2 ")
        val m = mit(dienste)
        assertEquals(Profil("Max M., San-Trupp 2"), dienste.profil)
        assertEquals("Max M., San-Trupp 2", m.profil?.name)
        assertEquals("", dienste.anzeigename)
        // Ein vorhandenes Profil bleibt.
        val zweite = Probedienste(profil = Profil("Erika"), anzeigename = "Max")
        mit(zweite)
        assertEquals(Profil("Erika"), zweite.profil)
        assertEquals("", zweite.anzeigename)
    }

    // Zuhause

    @Test
    fun `freigeschaltet laedt Katalog und Liste, ein Netzfehler laesst die Liste mit Stand`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        dienste.antworten["katalog"] = Rueckmeldung(200, """[{"id":1,"label":"Sanitätshelfer/in"}]""")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        assertEquals(1, m.katalog?.size)
        assertEquals(listOf(7L), m.einsaetze?.map { it.id })
        val stand = m.listeStand
        assertNotNull(stand)
        assertEquals("llh_hg_geheim", dienste.anfragen("einsaetze").single().schluessel)

        dienste.antworten["einsaetze"] = Rueckmeldung.NETZFEHLER
        m.aktualisiereZuhause()
        warte()
        assertEquals(listOf(7L), m.einsaetze?.map { it.id })
        assertEquals(stand, m.listeStand)
        assertEquals("der Katalog kommt einmal", 1, dienste.anfragen("katalog").size)
    }

    @Test
    fun `401 an der Liste entzieht die Freischaltung und leert die Liste`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        dienste.antworten["katalog"] = Rueckmeldung(200, "[]")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        dienste.antworten["einsaetze"] = Rueckmeldung(401, """{"error":"nicht freigeschaltet"}""")
        m.aktualisiereZuhause()
        warte()
        assertEquals(Freischaltung.ENTZOGEN, m.freischaltung)
        assertEquals(Freischaltung.ENTZOGEN, dienste.heimat?.freischaltung)
        assertEquals(emptyList<Any>(), m.einsaetze)
        assertEquals("llh_hg_geheim", dienste.heimat?.schluessel)
    }

    @Test
    fun `beantragt fragt nur den Stand, bis die Organisation freischaltet`() {
        val dienste = Probedienste(heimat = freigeschaltet().copy(freischaltung = Freischaltung.BEANTRAGT), profil = Profil("Max"))
        dienste.antworten["selbst"] = Rueckmeldung(200, """{"state":"pending","org_name":"DRK","shared":false}""")
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        assertTrue(dienste.anfragen("einsaetze").isEmpty())
        dienste.antworten["selbst"] = Rueckmeldung(200, """{"state":"approved","org_name":"DRK","shared":false}""")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        m.aktualisiereZuhause()
        warte()
        assertEquals(Freischaltung.FREIGESCHALTET, m.freischaltung)
        assertEquals(1, m.einsaetze?.size)
    }

    @Test
    fun `eine Antwort der alten Heimat gilt nicht fuer eine neue`() {
        val dienste = Probedienste(heimat = freigeschaltet().copy(freischaltung = Freischaltung.BEANTRAGT), profil = Profil("Max"))
        dienste.antworten["selbst"] = Rueckmeldung(200, """{"state":"approved","org_name":"DRK","shared":false}""")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        val m = mit(dienste)
        // Während GET …/me unterwegs ist, kommt eine andere Heimat (nur die Adresse, ohne Schlüssel).
        dienste.beiAnfrage = { route ->
            if (route == "selbst") {
                m.heimatAendern()
                assertTrue(m.adresseEingegeben("anderer.example"))
            }
        }
        m.aktualisiereZuhause()
        warte()
        assertEquals(ServerAdresse.parse("https://anderer.example"), dienste.heimat?.server)
        assertEquals("nicht FREIGESCHALTET ohne Schlüssel", Freischaltung.KEINE, m.freischaltung)
        assertEquals(Freischaltung.KEINE, dienste.heimat?.freischaltung)
        assertTrue(dienste.anfragen("einsaetze").isEmpty())
    }

    @Test
    fun `Adresse eingeben mit der Adresse der Heimat behaelt Schluessel und Freischaltung`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        val m = mit(dienste)
        m.heimatAendern()
        assertTrue(m.adresseEingegeben("hub.musterstadt.example"))
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals("llh_hg_geheim", dienste.heimat?.schluessel)
        assertEquals(Freischaltung.FREIGESCHALTET, m.freischaltung)
        m.heimatAendern()
        assertTrue(m.adresseEingegeben("anderer.example"))
        assertNull("eine andere Adresse vergisst den Schlüssel", dienste.heimat?.schluessel)
        assertEquals(Freischaltung.KEINE, m.freischaltung)
    }

    @Test
    fun `die Liste kommt alle 30 s, aber nur im Vordergrund`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        dienste.antworten["katalog"] = Rueckmeldung(200, "[]")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        val m = mit(dienste)
        val looper = shadowOf(Looper.getMainLooper())
        looper.idleFor(Duration.ofSeconds(65))
        assertTrue("im Hintergrund keine Liste", dienste.anfragen("einsaetze").isEmpty())
        m.szene(aktiv = true)
        looper.idle()
        assertEquals(1, dienste.anfragen("einsaetze").size)
        looper.idleFor(Duration.ofSeconds(31))
        assertEquals(2, dienste.anfragen("einsaetze").size)
        m.szene(aktiv = false)
        looper.idleFor(Duration.ofSeconds(95))
        assertEquals(2, dienste.anfragen("einsaetze").size)
    }

    @Test
    fun `Geraetenutzung geteilt loescht das Profil, zurueck auf eigen oeffnet das Profil`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        val m = mit(dienste)
        m.nutzungAendern(Nutzung.GETEILT)
        assertNull(dienste.profil)
        assertNull(m.profil)
        assertEquals(Nutzung.GETEILT, dienste.heimat?.nutzung)
        assertEquals(Phase.Zuhause, m.phase)
        m.nutzungAendern(Nutzung.EIGEN)
        assertTrue(m.phase is Phase.ProfilBearbeiten)
    }

    // Review Focus 3: Einsatz-QR eines anderen Servers

    @Test
    fun `ein Einsatz-QR eines anderen Servers laesst die Heimat stehen, nach Ich bin raus zeigt Zuhause sie wieder`() {
        val heimat = freigeschaltet()
        val dienste = Probedienste(heimat = heimat, profil = Profil("Max Mustermann", listOf("Sanitätshelfer/in")))
        dienste.antworten["ziele"] = Rueckmeldung(200, ZIELE)
        dienste.antworten["einloesen"] = Rueckmeldung(201, zustand("unbestaetigt"))
        dienste.antworten["raus"] = Rueckmeldung(204, "")
        val m = mit(dienste)
        assertEquals(Phase.Zuhause, m.phase)
        m.gescannt(link)
        warte()
        assertEquals("elw.local", m.servername)
        m.gewaehltesZiel = m.zielliste!!.targets.first()
        assertTrue("das Profil des Handys geht mit", m.kannAnmelden)
        m.anmelden()
        warte()
        assertEquals(Phase.Unbestaetigt, m.phase)
        val einloesung = dienste.anfragen("einloesen").single()
        assertEquals("elw.local", einloesung.server.host)
        assertNull("kein Geräteschlüssel an einen fremden Server", einloesung.schluessel)
        assertEquals("Max Mustermann", (einloesung.body as Einloesung).displayName)
        assertEquals(heimat, dienste.heimat)

        m.raus()
        warte()
        assertEquals(1, dienste.anfragen("raus").size)
        assertEquals(Phase.Zuhause, m.phase)
        assertEquals(heimat, dienste.heimat)
        assertEquals("hub.musterstadt.example", m.servername)
    }

    // Review Focus 4: geteiltes Gerät

    @Test
    fun `geteilt ist nach Ich bin raus im Blatt nichts vorbelegt und kein Profil gespeichert`() {
        val dienste = Probedienste(heimat = freigeschaltet(Nutzung.GETEILT))
        dienste.antworten["katalog"] = Rueckmeldung(200, "[]")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        dienste.antworten["heimatZiele"] = Rueckmeldung(200, ZIELE)
        dienste.antworten["beitreten"] = Rueckmeldung(201, zustand("unbestaetigt"))
        dienste.antworten["raus"] = Rueckmeldung(204, "")
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        val einsatz = m.einsaetze!!.first()
        m.dabei(einsatz)
        warte()
        assertEquals(Phase.Dabei(einsatz.id), m.phase)
        assertFalse(m.zeigtProfil)
        m.eingabeName = "Erika Muster"
        m.eingabeQualifikationen = listOf("Betreuungshelfer/in")
        m.eingabeTelefon = "0151 2"
        assertTrue("ohne Ortung ist kein Ziel nötig", m.kannBeitreten)
        m.beitreten()
        warte()
        assertEquals(Phase.Unbestaetigt, m.phase)
        val anfrage = dienste.anfragen("beitreten").single()
        assertEquals("llh_hg_geheim", anfrage.schluessel)
        val body = anfrage.body as Beitreten
        assertEquals("Erika Muster", body.profile.name)
        assertNull(dienste.profil)

        m.raus()
        warte()
        assertEquals(Phase.Zuhause, m.phase)
        m.dabei(einsatz)
        warte()
        assertEquals("", m.eingabeName)
        assertEquals(emptyList<String>(), m.eingabeQualifikationen)
        assertEquals("", m.eingabeTelefon)
        assertNull(m.gewaehltesZiel)
        assertNull(dienste.profil)
    }

    @Test
    fun `waehrend des Beitritts schliessen Zurueck und Abbrechen das Blatt nicht`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        dienste.antworten["katalog"] = Rueckmeldung(200, "[]")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        dienste.antworten["heimatZiele"] = Rueckmeldung(200, ZIELE)
        dienste.antworten["beitreten"] = Rueckmeldung(201, zustand("unbestaetigt"))
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        val einsatz = m.einsaetze!!.first()
        m.dabei(einsatz)
        warte()
        dienste.beiAnfrage = { route ->
            if (route == "beitreten") {
                assertTrue(m.beschaeftigt)
                m.zurueck()
                m.abbrechen()
                assertEquals(Phase.Dabei(einsatz.id), m.phase)
            }
        }
        m.beitreten()
        warte()
        assertEquals("die Kopplung des Servers kommt an", Phase.Unbestaetigt, m.phase)
        assertNotNull(dienste.sitzung)
    }

    @Test
    fun `passt die Phase nach dem Einloesen nicht mehr, endet die Kopplung am Server gleich wieder`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max Mustermann"))
        dienste.antworten["ziele"] = Rueckmeldung(200, ZIELE)
        dienste.antworten["einloesen"] = Rueckmeldung(201, zustand("unbestaetigt"))
        dienste.antworten["raus"] = Rueckmeldung(204, "")
        val m = mit(dienste)
        m.gescannt(link)
        warte()
        m.gewaehltesZiel = m.zielliste!!.targets.first()
        // Ein neuer Einsatz-QR, während das Einlösen läuft.
        dienste.beiAnfrage = { route -> if (route == "einloesen") m.gescannt("https://anderer.example/helfer#ZZ99") }
        m.anmelden()
        warte()
        assertEquals("ZZ99", (m.phase as Phase.Anmelden).ziel.code)
        assertNull("nichts gespeichert", dienste.sitzung)
        assertEquals(1, dienste.anfragen("raus").size)
        assertTrue(dienste.vorgaben.isEmpty())
    }

    @Test
    fun `im Blatt braucht Mich orten lassen ein Ziel`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        dienste.antworten["katalog"] = Rueckmeldung(200, "[]")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        dienste.antworten["heimatZiele"] = Rueckmeldung(200, ZIELE)
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        m.dabei(m.einsaetze!!.first())
        warte()
        assertTrue(m.kannBeitreten)
        m.setzeOrtenLassen(true)
        assertFalse(m.kannBeitreten)
        m.gewaehltesZiel = m.zielliste!!.targets.first()
        assertTrue(m.kannBeitreten)
        m.zurueck()
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `ohne Ortungswunsch startet der Dienst nur zum Empfang`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        dienste.antworten["katalog"] = Rueckmeldung(200, "[]")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        dienste.antworten["heimatZiele"] = Rueckmeldung(200, ZIELE)
        dienste.antworten["beitreten"] = Rueckmeldung(201, zustand("aktiv", ortungGewuenscht = false))
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        m.dabei(m.einsaetze!!.first())
        warte()
        m.beitreten()
        warte()
        assertEquals(Phase.Aktiv, m.phase)
        assertFalse(m.ortet)
        val vorgabe = dienste.vorgaben.last()
        assertFalse(vorgabe.orten)
        assertTrue(vorgabe.empfangen)
        assertFalse((dienste.anfragen("beitreten").single().body as Beitreten).track)
    }

    // Ende mit dem Grund der Heimat (LLH-2455)

    private fun selbstMitEnde(grund: String?) = Rueckmeldung(
        200,
        """{"state":"approved","org_name":"DRK","shared":false,"last_end_reason":${grund?.let { "\"$it\"" } ?: "null"}}""",
    )

    /** Über „Ich bin dabei“ gekoppelt, wartet auf die Bestätigung. */
    private fun dabeiGekoppelt(dienste: Probedienste): HelferModell {
        dienste.antworten["katalog"] = Rueckmeldung(200, "[]")
        dienste.antworten["einsaetze"] = Rueckmeldung(200, EINSAETZE)
        dienste.antworten["heimatZiele"] = Rueckmeldung(200, ZIELE)
        dienste.antworten["beitreten"] = Rueckmeldung(201, zustand("unbestaetigt"))
        val m = mit(dienste)
        m.aktualisiereZuhause()
        warte()
        m.dabei(m.einsaetze!!.first())
        warte()
        m.beitreten()
        warte()
        assertEquals(Phase.Unbestaetigt, m.phase)
        assertEquals(true, dienste.sitzung?.ueberHeimat)
        return m
    }

    @Test
    fun `endet eine Kopplung aus Ich bin dabei ohne Grund, nennt die Seite Beendet den Grund der Heimat`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
        val m = dabeiGekoppelt(dienste)
        dienste.antworten["selbst"] = selbstMitEnde("lead_changed")
        dienste.antworten["zustand"] = Rueckmeldung(401, "")
        val vorher = dienste.anfragen("selbst").size
        runBlocking { m.aktualisiereZustand() }
        warte()
        assertEquals(Phase.Beendet(Grund.FUEHRUNG_GEWECHSELT), m.phase)
        val frage = dienste.anfragen("selbst").drop(vorher).single()
        assertEquals("an der Heimat, mit dem Geräteschlüssel", heimatServer, frage.server)
        assertEquals("llh_hg_geheim", frage.schluessel)
        assertNull("die Kopplung ist abgeräumt", dienste.sitzung)
    }

    @Test
    fun `ohne gemerkten Grund oder ohne Antwort der Heimat bleibt das allgemeine Ende`() {
        for (selbst in listOf(selbstMitEnde(null), Rueckmeldung.NETZFEHLER, Rueckmeldung(401, ""))) {
            val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max"))
            val m = dabeiGekoppelt(dienste)
            dienste.antworten["selbst"] = selbst
            dienste.antworten["zustand"] = Rueckmeldung(401, "")
            runBlocking { m.aktualisiereZustand() }
            warte()
            assertEquals("$selbst", Phase.Beendet(Grund.ENTFERNT), m.phase)
        }
    }

    @Test
    fun `nach einem Neustart fragt die App die Heimat nur fuer eine Kopplung aus Ich bin dabei`() {
        for (ueberHeimat in listOf(true, false)) {
            val dienste = Probedienste(
                heimat = freigeschaltet(),
                profil = Profil("Max"),
                sitzung = Sitzung(heimatServer, "lifeline_sid=probe", ueberHeimat),
            )
            dienste.antworten["selbst"] = selbstMitEnde("incident_closed")
            dienste.antworten["zustand"] = Rueckmeldung(401, "")
            val m = mit(dienste)
            warte()
            val erwartet = if (ueberHeimat) Grund.EINSATZ_BEENDET else Grund.ENTFERNT
            assertEquals("über die Heimat: $ueberHeimat", Phase.Beendet(erwartet), m.phase)
            if (!ueberHeimat) assertTrue(dienste.anfragen("selbst").isEmpty())
        }
    }

    @Test
    fun `eine Kopplung aus dem Einsatz-QR fragt die Heimat nach dem Ende nicht`() {
        val dienste = Probedienste(heimat = freigeschaltet(), profil = Profil("Max Mustermann"))
        dienste.antworten["ziele"] = Rueckmeldung(200, ZIELE)
        dienste.antworten["einloesen"] = Rueckmeldung(201, zustand("unbestaetigt"))
        val m = mit(dienste)
        m.gescannt("https://hub.musterstadt.example/helfer#ab12cd34")
        warte()
        m.gewaehltesZiel = m.zielliste!!.targets.first()
        m.anmelden()
        warte()
        assertEquals(Phase.Unbestaetigt, m.phase)
        assertEquals(false, dienste.sitzung?.ueberHeimat)
        dienste.antworten["selbst"] = selbstMitEnde("lead_changed")
        dienste.antworten["zustand"] = Rueckmeldung(401, "")
        val vorher = dienste.anfragen("selbst").size
        runBlocking { m.aktualisiereZustand() }
        warte()
        assertEquals(Phase.Beendet(Grund.ENTFERNT), m.phase)
        assertEquals("die Heimat merkt sich womöglich eine ältere Kopplung", vorher, dienste.anfragen("selbst").size)
    }

    @Test
    fun `der Geraetename ist Hersteller und Modell, hoechstens 60 Zeichen`() {
        assertEquals("Google Pixel 9", geraetename(" Google ", "Pixel 9 "))
        assertEquals("Android", geraetename("", null))
        assertEquals(60, geraetename("X".repeat(40), "Y".repeat(40)).length)
    }

    // An Hub senden (LLH-2447)

    @Test
    fun `die Sichtung sendet ueber die Kopplung, 403 not_confirmed beendet sie nicht, die Bestaetigung sendet`() {
        val elw = ServerAdresse.parse("https://elw.local:8443/")
        val dienste = Probedienste(sitzung = Sitzung(elw, "probe"), sichtung = Probesichtung())
        dienste.antworten["zustand"] = Rueckmeldung(200, zustand("unbestaetigt"))
        val m = mit(dienste)
        warte()
        assertEquals(Phase.Unbestaetigt, m.phase)
        m.szene(aktiv = true)
        warte()
        val s = m.sichtung
        s.sichtenStarten()
        s.ohneTasche()
        s.erfasse(Sichtungskategorie.SK2)
        s.anHubSenden()
        val ziel = checkNotNull(s.sendeziele).single()
        assertEquals(Sendeweg.KOPPLUNG, ziel.weg)
        assertEquals(42L, ziel.einsatzId)
        assertEquals("Stadtfest", ziel.stichwort)

        dienste.antworten["sichtungSendenKopplung"] = Rueckmeldung(403, """{"error":"noch nicht bestätigt","reason":"not_confirmed"}""")
        s.senden(ziel)
        warte()
        assertEquals(1, dienste.anfragen("sichtungSendenKopplung").size)
        assertEquals(Verbindungsstand.VORGEMERKT, s.lage?.verbindung?.stand)
        assertEquals("die Kopplung bleibt", Phase.Unbestaetigt, m.phase)
        assertNotNull(dienste.sitzung)

        // Die Leitung bestätigt: die nächste Abfrage des Zustands sendet, was wartet.
        val clientId = checkNotNull(s.lage).patienten.single().clientId
        dienste.antworten["zustand"] = Rueckmeldung(200, zustand("aktiv"))
        dienste.antworten["sichtungSendenKopplung"] =
            Rueckmeldung(200, """{"patients":[{"client_id":"$clientId","person_id":3,"registration_number":"R-7","result":"new"}]}""")
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofSeconds(16))
        assertEquals(Phase.Aktiv, m.phase)
        assertEquals(2, dienste.anfragen("sichtungSendenKopplung").size)
        assertEquals(Verbindungsstand.VERBUNDEN, s.lage?.verbindung?.stand)
        assertTrue(checkNotNull(s.lage).offene.isEmpty())

        // „Ich bin raus“: die Verbindung über die Kopplung löst sich, die Sichtung bleibt.
        dienste.antworten["raus"] = Rueckmeldung(200, "")
        m.raus()
        warte()
        assertEquals(Hubband.Geloest(Loesegrund.KOPPLUNG_BEENDET), s.lage?.band)
        assertEquals(1, s.lage?.patienten?.size)
    }

    @Test
    fun `die Heimat geht nur freigeschaltet an die Sichtung, ohne Dienste gar nichts`() {
        val dienste = Probedienste(heimat = freigeschaltet().copy(freischaltung = Freischaltung.BEANTRAGT), sichtung = Probesichtung())
        val m = mit(dienste)
        m.sichtung.sichtenStarten()
        m.sichtung.ohneTasche()
        m.sichtung.erfasse(Sichtungskategorie.SK2)
        m.sichtung.anHubSenden()
        warte()
        assertEquals(emptyList<Any>(), m.sichtung.sendeziele)
        assertFalse(m.sichtung.hasZieleMitHeimat)
        assertTrue(dienste.anfragen("sendeziele").isEmpty())

        val frei = Probedienste(heimat = freigeschaltet(), sichtung = Probesichtung())
        frei.antworten["sendeziele"] = Rueckmeldung(200, """[{"id":7,"keyword":"MANV","started_at":"x","sendable":true}]""")
        val f = mit(frei)
        f.sichtung.sichtenStarten()
        f.sichtung.ohneTasche()
        f.sichtung.erfasse(Sichtungskategorie.SK2)
        f.sichtung.anHubSenden()
        warte()
        assertEquals(listOf(7L), f.sichtung.sendeziele?.map { it.einsatzId })
        assertEquals("llh_hg_geheim", frei.anfragen("sendeziele").single().schluessel)
    }

    private companion object {
        val EINSAETZE = """
            [{"id":7,"keyword":"ÜBUNG – Starkregen Musterstadt","location":"Musterstadt, Innenstadt",
              "started_at":"2026-12-04 07:15:00","led_by":"ELW 1","relayed":true,"reachable":true,
              "relay_supported":true}]
        """.trimIndent()

        val ZIELE = """
            {"targets":[{"kind":"unit","id":3,"name":"San-Trupp 2"}],"tracking_allowed":true,
             "person_tracking_allowed":true}
        """.trimIndent()

        fun zustand(state: String, ortungGewuenscht: Boolean = true) = """
            {"state":"$state","incident":{"id":42,"name":"Stadtfest"},"is_tracker":true,
             "tracking_requested":$ortungGewuenscht,"paused":false,"expires_at":"2026-12-04 22:00:00",
             "server_time":"2026-12-04 14:00:00"}
        """.trimIndent()
    }

    @Test
    fun `ein Profil, das der Keystore nicht ablegt, bleibt auf der Seite mit Meldung`() {
        val dienste = Probedienste()
        dienste.antworten["beantragen"] = Rueckmeldung(201, """{"key":"llh_hg_neu","state":"pending"}""")
        val m = mit(dienste)
        m.einrichten(Nutzung.EIGEN)
        m.heimatGescannt(orgQr)
        warte()
        dienste.profilAblegbar = false
        assertFalse(m.profilSpeichern(Profil("Erika Muster")))
        assertEquals(Anzeige.PROFIL_NICHT_GESPEICHERT, m.meldung)
        assertEquals(Phase.ProfilBearbeiten(ersteinrichtung = true), m.phase)
        assertNull(m.profil)
        assertTrue("ohne gespeichertes Profil kein Antrag", dienste.anfragen("beantragen").isEmpty())
        dienste.profilAblegbar = true
        assertTrue(m.profilSpeichern(Profil("Erika Muster")))
        warte()
        assertEquals(Phase.Zuhause, m.phase)
    }

    @Test
    fun `die Heimat nennt ihren Schluessel nie im Text`() {
        val heimat = Heimat(ServerAdresse.parse("https://elw.local:8443"), Nutzung.EIGEN, "llh_hg_geheim")
        assertFalse(heimat.toString().contains("llh_hg_geheim"))
        assertTrue(heimat.toString().contains("schluessel=***"))
    }

    // „Frei“ ohne Auftrag (LLH-2156)

    @Test
    fun `Frei meldet ueber die Kopplung, zeigt den Stand und sagt bei Fehler Funk`() {
        val elw = ServerAdresse.parse("https://elw.local:8443/")
        val dienste = Probedienste(sitzung = Sitzung(elw, "probe"))
        dienste.antworten["zustand"] = Rueckmeldung(200, zustand("aktiv"))
        dienste.antworten["auftraege"] = Rueckmeldung(200, """{"tasks":[]}""")
        val m = mit(dienste)
        warte()
        m.szene(aktiv = true)
        warte()
        assertEquals(Phase.Aktiv, m.phase)

        dienste.antworten["frei"] = Rueckmeldung(204, "")
        m.frei()
        warte()
        assertEquals(1, dienste.anfragen("frei").size)
        assertTrue(checkNotNull(m.freiStand).startsWith(Auftraege.FREI_GEMELDET))
        assertFalse(m.freiSendet)

        // Ein inzwischen angenommener Auftrag: Meldung des Servers, die Liste lädt neu.
        val vorher = dienste.anfragen("auftraege").size
        dienste.antworten["frei"] = Rueckmeldung(409, """{"error":"conflict","reason":"task_accepted"}""")
        m.frei()
        warte()
        assertEquals("Das geht im aktuellen Zustand der Anmeldung nicht.", m.freiStand)
        assertTrue(dienste.anfragen("auftraege").size > vorher)

        dienste.antworten["frei"] = Rueckmeldung.NETZFEHLER
        m.frei()
        warte()
        assertEquals(Auftraege.FREI_FEHLGESCHLAGEN, m.freiStand)
        assertNotNull(dienste.sitzung)
    }
}

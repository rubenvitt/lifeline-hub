package dev.rubeen.lifeline.helferkern

import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Texte der Seiten, die ohne Oberfläche feststehen (gleich wie in `ios/Helfer/App`). */
class AnzeigeTest {
    @Test
    fun `das Alter der letzten Sendung in Sekunden, Minuten und Stunden`() {
        assertEquals("vor 0 s", Anzeige.alter(-3))
        assertEquals("vor 59 s", Anzeige.alter(59))
        assertEquals("vor 1 min", Anzeige.alter(60))
        assertEquals("vor 59 min", Anzeige.alter(3599))
        assertEquals("vor 2 h", Anzeige.alter(7200))
    }

    @Test
    fun `abgewiesene Anfragen bekommen einen Satz`() {
        assertEquals(
            "Der Server ist nicht erreichbar. Prüfe die Verbindung und versuche es erneut.",
            Anzeige.meldung(0),
        )
        assertEquals("Der Code ist ungültig oder abgelaufen. Bitte den Code prüfen oder neu scannen.", Anzeige.meldung(401))
        assertEquals("Die Ortung ist für diese Organisation ausgeschaltet.", Anzeige.meldung(403, reason = "tracking_off"))
        assertEquals("Das ist mit dieser Anmeldung nicht erlaubt.", Anzeige.meldung(403))
        assertEquals("Das Ziel gibt es nicht mehr.", Anzeige.meldung(403, reason = "target_removed"))
        assertEquals("Dieses Gerät ortet weder ein Ziel noch eine Person.", Anzeige.meldung(403, reason = "no_role"))
        assertEquals(
            "Diese Einladung ist ausgeschöpft. Bitte die Einsatzleitung um einen neuen QR-Code.",
            Anzeige.meldung(422, reason = "invitation_exhausted", error = "ausgeschöpft"),
        )
        assertEquals("Name leer", Anzeige.meldung(400, error = "Name leer"))
        assertEquals("Auf diesem Gerät ist eine persönliche Anmeldung aktiv.", Anzeige.meldung(409, reason = "person_session"))
        assertEquals("Das geht im aktuellen Zustand der Anmeldung nicht.", Anzeige.meldung(409))
        assertEquals("Name zu lang", Anzeige.meldung(422, error = "Name zu lang"))
        assertEquals("Die Angaben passen nicht. Bitte prüfen.", Anzeige.meldung(422))
        assertEquals("Zu viele Versuche. Bitte kurz warten.", Anzeige.meldung(429))
        assertEquals("Unerwartete Antwort des Servers (500).", Anzeige.meldung(500))
    }

    @Test
    fun `Code eingeben ergibt den Link des QR-Codes`() {
        assertEquals("https://elw.local:8443/helfer#AB12CD34", Anzeige.eingabeLink(" elw.local:8443/ ", "AB12 CD34"))
        assertEquals("https://elw.example.org/helfer#X", Anzeige.eingabeLink("https://elw.example.org", "X"))
        assertEquals("HTTPS://a.b/helfer#X", Anzeige.eingabeLink("HTTPS://a.b//", "X"))
        assertNull(Anzeige.eingabeLink("elw.local", "  "))
    }

    @Test
    fun `eingegebene Links deutet der Kern wie einen QR-Code`() {
        val link = Anzeige.eingabeLink("elw.local:8443", "ab12cd34")!!
        assertEquals("AB12CD34", deuteHelferLink(link)?.code)
        assertNull(Anzeige.eingabeLink("http://elw.local", "X")?.let(::deuteHelferLink))
    }

    @Test
    fun `das taktische Zeichen als Text aus Organisation und Fachaufgabe`() {
        assertEquals("DRK · Sanitätsdienst", Anzeige.zeichen("DRK", "Sanitätsdienst"))
        assertEquals("Betreuung", Anzeige.zeichen(null, "Betreuung"))
        assertNull(Anzeige.zeichen("", null))
    }

    // Einrichten, Zuhause, Ich bin dabei, Ich bin raus (LLH-2394).

    private val berlin = ZoneId.of("Europe/Berlin")

    @Test
    fun `der Beginn am selben Tag nur mit Uhrzeit, sonst mit Datum, in Ortszeit`() {
        val jetzt = Instant.parse("2026-12-04T10:00:00Z")
        assertEquals("seit 08:15", Anzeige.beginn("2026-12-04 07:15:00", jetzt, berlin))
        assertEquals("seit 03.12. 22:40", Anzeige.beginn("2026-12-03 21:40:00", jetzt, berlin))
        assertEquals(
            "seit 00:30",
            Anzeige.beginn("2026-12-03 23:30:00", jetzt, berlin),
            "nach UTC am Vortag, in Ortszeit heute",
        )
        assertNull(Anzeige.beginn("gestern", jetzt, berlin))
    }

    @Test
    fun `gefuehrt von nur mit Namen`() {
        assertEquals("geführt von ELW 1", Anzeige.gefuehrtVon("ELW 1"))
        assertNull(Anzeige.gefuehrtVon(null))
        assertNull(Anzeige.gefuehrtVon("  "))
    }

    @Test
    fun `Saetze fuer die Antworten der Heimat`() {
        assertEquals(
            "Die Selbstanmeldung ist für diesen Einsatz geschlossen.",
            Anzeige.meldungHeimat(HeimatAntwort.GESCHLOSSEN),
        )
        assertEquals(
            "Das ELW ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.",
            Anzeige.meldungHeimat(HeimatAntwort.VOLL),
        )
        assertEquals("Nur vor Ort per QR", Anzeige.meldungHeimat(HeimatAntwort.NUR_VOR_ORT))
        assertEquals("Dieses Gerät ist nicht mehr freigeschaltet.", Anzeige.meldungHeimat(HeimatAntwort.ENTZOGEN))
        assertEquals("Name leer", Anzeige.meldungHeimat(HeimatAntwort.MELDUNG, "Name leer"))
        assertNull(Anzeige.meldungHeimat(HeimatAntwort.MELDUNG), "ohne Satz des Servers gilt meldung(status)")
        assertNull(Anzeige.meldungHeimat(HeimatAntwort.WEITER))
        assertNull(Anzeige.meldungHeimat(HeimatAntwort.WIEDERHOLEN, "egal"))
    }

    @Test
    fun `die Texte der Seiten aus dem Seitenentwurf`() {
        assertEquals("Lifeline Helfer auf deinem Handy", Anzeige.WILLKOMMEN)
        assertEquals("Los geht's", Anzeige.LOS_GEHTS)
        assertEquals("Das ist ein geteiltes Gerät", Anzeige.GETEILTES_GERAET)
        assertEquals("Org-QR scannen", Anzeige.ORG_QR_SCANNEN)
        assertEquals("QR-Code deiner Organisation", Anzeige.ORG_QR)
        assertEquals("Adresse eingeben", Anzeige.ADRESSE_EINGEBEN)
        assertEquals("Wer bist du?", Anzeige.PROFIL_FRAGE)
        assertEquals("Nur für die Einsatzleitung, wenn die App nicht erreichbar ist.", Anzeige.TELEFON_HINWEIS)
        assertEquals(
            "Dein Name geht an deine Organisation, damit sie dein Handy freischaltet. Qualifikationen und Telefon bleiben auf diesem Handy, bis du dich an einem Einsatz anmeldest.",
            Anzeige.PROFIL_HINWEIS,
        )
        assertEquals("Speichern", Anzeige.SPEICHERN)
        assertEquals("Wartet auf Freischaltung durch deine Organisation", Anzeige.WARTET_AUF_FREISCHALTUNG)
        assertEquals("Laufende Einsätze", Anzeige.LAUFENDE_EINSAETZE)
        assertEquals("ELW gerade nicht erreichbar", Anzeige.NICHT_ERREICHBAR)
        assertEquals("Ich bin dabei", Anzeige.ICH_BIN_DABEI)
        assertEquals("Nur vor Ort per QR", Anzeige.NUR_VOR_ORT)
        assertEquals("Einsatz-QR scannen", Anzeige.EINSATZ_QR_SCANNEN)
        assertEquals("Teilt mir die Einsatzleitung zu", Anzeige.ZIEL_VON_DER_LEITUNG)
        assertEquals("Mich orten lassen", Anzeige.MICH_ORTEN)
        assertEquals("… auch als Person", Anzeige.AUCH_ALS_PERSON)
        assertEquals(
            "Mit dem Anmelden gehen Name, Qualifikationen und Telefon an die Einsatzleitung dieses Einsatzes.",
            Anzeige.EINWILLIGUNG,
        )
        assertEquals("Anmelden", Anzeige.ANMELDEN)
        assertEquals("Ich bin raus", Anzeige.ICH_BIN_RAUS)
        assertEquals("Ich bin raus?", Anzeige.RAUS_FRAGE)
        assertEquals(
            "Die Ortung endet, und die Einsatzleitung entlässt dich aus dem Einsatz. Dein Profil bleibt auf diesem Handy.",
            Anzeige.RAUS_TEXT,
        )
        assertEquals("Weiter dabei", Anzeige.WEITER_DABEI)
        assertEquals(listOf("Profil", "Heimat ändern", "Gerätenutzung", "Code eingeben"), Anzeige.MENUE_ZUHAUSE)
    }

    @Test
    fun `Wartet nennt das ELW nur, wenn der Server es als nicht erreichbar meldet`() {
        assertEquals(
            "ELW gerade nicht erreichbar, Anmeldung wird zugestellt, sobald es sich meldet.",
            Anzeige.wartetHinweis(false),
        )
        assertNull(Anzeige.wartetHinweis(true))
        assertNull(Anzeige.wartetHinweis(null), "ohne Vermittlung oder bei einem älteren Server")
    }

    @Test
    fun `die Einwilligung nennt die Ortung nur mit Mich orten lassen`() {
        assertEquals(Anzeige.EINWILLIGUNG, Anzeige.einwilligung(false))
        assertEquals("${Anzeige.EINWILLIGUNG} ${Anzeige.EINWILLIGUNG_ORTUNG}", Anzeige.einwilligung(true))
        assertTrue(Anzeige.EINWILLIGUNG_ORTUNG.startsWith("Mit „${Anzeige.MICH_ORTEN}“"))
    }
}

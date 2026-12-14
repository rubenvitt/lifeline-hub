package dev.rubeen.lifeline.helferkern

import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Ordnung, Mitteilung und Texte der Aufträge über die gemeinsamen Fälle hinaus. */
class AuftraegeTest {
    private val berlin = ZoneId.of("Europe/Berlin")

    private fun auftrag(
        id: Long,
        issuedAt: String = "2026-11-25 10:00:00",
        cancelledAt: String? = null,
        recipients: List<HelperTaskRecipient> = listOf(zeile(100 + id)),
    ) = HelperTask(
        id = id,
        number = id,
        text = "Auftrag $id",
        priority = "normal",
        issuedAt = issuedAt,
        cancelledAt = cancelledAt,
        recipients = recipients,
    )

    private fun zeile(id: Long, kind: String = "unit", um: String? = null, von: String? = null) =
        HelperTaskRecipient(id, kind, "San-Trupp 2", um, von)

    @Test
    fun `ein Auftrag mit einer offenen von zwei Zeilen bleibt offen`() {
        val a = auftrag(1, recipients = listOf(zeile(1, um = "2026-11-25 10:01:00", von = "Max M."), zeile(2, kind = "person")))
        assertTrue(a.isOffen)
        val b = auftrag(2, issuedAt = "2026-11-25 10:05:00", recipients = listOf(zeile(3, um = "2026-11-25 10:06:00")))
        // Offen vor quittiert, obwohl älter.
        assertEquals(listOf(1L, 2L), Auftraege.ordnen(listOf(b, a)).map { it.id })
        assertEquals(1, Auftraege.offen(listOf(a, b)))
    }

    @Test
    fun `bei gleicher Zeit zuerst die hoehere Kennung`() {
        assertEquals(listOf(3L, 2L), Auftraege.ordnen(listOf(auftrag(2), auftrag(3))).map { it.id })
    }

    @Test
    fun `ohne lesbare Zeit keine Mitteilung`() {
        assertFalse(Auftraege.sollMitteilen(auftrag(1, issuedAt = "gestern"), emptySet(), 0))
    }

    @Test
    fun `der Quittungstext nennt den anderen, nicht sich selbst`() {
        // 10:01 UTC ist 11:01 in Berlin (Winterzeit).
        val stand = Quittungsstand.Quittiert("2026-11-25 10:01:00", "Max M.")
        assertEquals("Übernommen von Max M. um 11:01", Auftraege.quittungstext(stand, "Lisa K.", berlin))
        assertEquals("Übernommen um 11:01", Auftraege.quittungstext(stand, "Max M.", berlin))
        assertEquals("Übernommen um 11:01", Auftraege.quittungstext(Quittungsstand.Quittiert("2026-11-25 10:01:00", null), "Lisa K.", berlin))
        assertNull(Auftraege.quittungstext(Quittungsstand.Offen, "Lisa K.", berlin))
        assertNull(Auftraege.quittungstext(Quittungsstand.Aufgehoben, "Lisa K.", berlin))
    }

    @Test
    fun `eine Person als Empfaenger heisst an dich`() {
        assertEquals("an dich", Auftraege.empfaengertext(zeile(1, kind = "person")))
        assertEquals("San-Trupp 2", Auftraege.empfaengertext(zeile(1)))
    }

    @Test
    fun `die Liste liest den Body des Servers`() {
        val text = """{"tasks":[{"id":7,"number":3,"text":"Verletzte Person","location":"Zelt 3","location_lat":50.1,
            |"location_lon":8.6,"priority":"sofort","deadline_at":null,"issued_at":"2026-11-25 10:00:00","cancelled_at":null,
            |"recipients":[{"id":70,"kind":"vehicle","label":"72/83-1","acknowledged_at":null,"acknowledged_by":null}],
            |"neu":"egal"}]}""".trimMargin()
        val liste = Wire.auftraege(text)
        assertEquals(1, liste?.size)
        val a = liste!!.single()
        assertEquals("Zelt 3", a.location)
        assertEquals("sofort", a.priority)
        assertEquals("vehicle", a.recipients.single().kind)
        assertNull(Wire.auftraege("{\"kaputt\":1}"))
    }

    // Zeilenschritte (LLH-2154)

    private val alt = """{"id":7,"number":3,"text":"Verletzte Person","priority":"normal","issued_at":"2026-11-25 10:00:00",
        |"recipients":[{"id":70,"kind":"unit","label":"San-Trupp 2","acknowledged_at":null,"acknowledged_by":null}]}""".trimMargin()

    @Test
    fun `ein aelterer Server ohne neue Felder gilt als offen und neu`() {
        val a = Wire.auftrag(alt)!!
        assertEquals("open", a.execution)
        assertNull(a.situation)
        assertNull(a.recipients.single().acceptedAt)
        assertEquals(Zeilenstand.NEU, Auftraege.zeilenstand(a))
        assertTrue(a.isOffen)
        // `execution: null` wie fehlend.
        assertEquals("open", Wire.auftrag(alt.replace("\"priority\"", "\"execution\":null,\"priority\""))!!.execution)
    }

    @Test
    fun `die neuen Felder werden gelesen`() {
        val text = """{"id":7,"number":3,"text":"Verletzte Person versorgen","situation":"Person gestürzt","intent":"Erstversorgung",
            |"route":"Tor 2","time":"sofort","means":"San-Rucksack","communication":"Kanal 34","safety":"Rettungsweg frei",
            |"priority":"sofort","issued_at":"2026-11-25 10:00:00","execution":"in_progress",
            |"recipients":[{"id":70,"kind":"unit","label":"San-Trupp 2","acknowledged_at":"2026-11-25 10:01:00",
            |"acknowledged_by":"Max M.","accepted_at":"2026-11-25 10:01:00","declined_at":null,"decline_reason":null,
            |"done_at":null,"report":null}]}""".trimMargin()
        val a = Wire.auftrag(text)!!
        assertEquals("Person gestürzt", a.situation)
        assertEquals("Erstversorgung", a.intent)
        assertEquals("Tor 2", a.route)
        assertEquals("sofort", a.time)
        assertEquals("San-Rucksack", a.means)
        assertEquals("Kanal 34", a.communication)
        assertEquals("Rettungsweg frei", a.safety)
        assertEquals("in_progress", a.execution)
        assertEquals(Zeilenstand.ANGENOMMEN, Auftraege.zeilenstand(a))
        assertEquals(listOf(Zeilenschritt.ERLEDIGT), Auftraege.knoepfe(a, a.recipients.first()))
        assertFalse(a.isOffen)
    }

    @Test
    fun `Ablehnung und Erledigt schicken leer als null, ohne Rand und gekuerzt`() {
        assertEquals("""{"reason":null}""", Wire.ablehnung("   "))
        assertEquals("""{"reason":null}""", Wire.ablehnung(null))
        assertEquals("""{"reason":"Kein Material"}""", Wire.ablehnung("  Kein Material \n"))
        assertEquals("""{"report":null}""", Wire.erledigung(""))
        assertEquals("""{"report":"Person an UHS übergeben"}""", Wire.erledigung("Person an UHS übergeben"))
        assertEquals(Auftraege.GRUND_MAX, Auftraege.grund("x".repeat(600))?.length)
        assertEquals(Auftraege.RUECKMELDUNG_MAX, Auftraege.rueckmeldung("x".repeat(2500))?.length)
    }

    @Test
    fun `Annehmen fragt nicht, Ablehnen und Erledigt fragen mit Feld`() {
        assertNull(Auftraege.rueckfrage(Zeilenschritt.ANNEHMEN))
        assertEquals(Rueckfrage("Auftrag ablehnen?", "Grund", "Ablehnen", 500), Auftraege.rueckfrage(Zeilenschritt.ABLEHNEN))
        assertEquals(Rueckfrage("Auftrag erledigt?", "Rückmeldung", "Erledigt", 2000), Auftraege.rueckfrage(Zeilenschritt.ERLEDIGT))
    }

    @Test
    fun `der Stand nennt die Uhrzeit in der Zone des Geraets`() {
        val angenommen = zeile(1).copy(acknowledgedAt = "2026-11-25 10:01:00", acceptedAt = "2026-11-25 10:01:00")
        assertEquals("Angenommen · 11:01", Auftraege.standtext(auftrag(1, recipients = listOf(angenommen)), angenommen, berlin))
        val abgelehnt = zeile(1).copy(declinedAt = "2026-11-25 10:02:00", declineReason = " Kein Material ")
        val a = auftrag(1, recipients = listOf(abgelehnt))
        assertEquals("Abgelehnt · 11:02", Auftraege.standtext(a, abgelehnt, berlin))
        assertEquals("Kein Material", Auftraege.ablehnungsgrund(a, abgelehnt))
        val erledigt = angenommen.copy(doneAt = "2026-11-25 10:30:00")
        assertEquals("Erledigt · 11:30", Auftraege.standtext(auftrag(1, recipients = listOf(erledigt)), erledigt, berlin))
        assertEquals("Neu", Auftraege.standtext(auftrag(1), zeile(101), berlin))
        assertEquals("Aufgehoben", Auftraege.standtext(auftrag(1, cancelledAt = "2026-11-25 10:05:00", recipients = listOf(angenommen)), angenommen, berlin))
        assertEquals("Auftrag erledigt", Auftraege.standtext(auftrag(1, recipients = listOf(angenommen)).copy(execution = "done"), angenommen, berlin))
        // Ohne lesbare Zeit nur das Wort; ohne Grund kein Grund.
        val kaputt = zeile(1).copy(acceptedAt = "bald")
        assertEquals("Angenommen", Auftraege.standtext(auftrag(1, recipients = listOf(kaputt)), kaputt, berlin))
        assertNull(Auftraege.ablehnungsgrund(a, abgelehnt.copy(declineReason = " ")))
    }

    @Test
    fun `ein von der Leitung erledigter Auftrag ist nicht mehr offen`() {
        val a = auftrag(1).copy(execution = "approved")
        assertFalse(a.isOffen)
        assertFalse(Auftraege.sollMitteilen(a, emptySet(), 0))
        assertEquals(emptyList(), Auftraege.knoepfe(a, a.recipients.first()))
    }

    @Test
    fun `mit zwei Zeilen zaehlt die, die am meisten verlangt`() {
        val angenommen = zeile(1).copy(acknowledgedAt = "2026-11-25 10:01:00", acceptedAt = "2026-11-25 10:01:00")
        val neu = zeile(2, kind = "person")
        val a = auftrag(1, recipients = listOf(angenommen, neu))
        assertEquals(neu, Auftraege.eigeneZeile(a))
        val b = auftrag(2, recipients = listOf(zeile(3).copy(declinedAt = "2026-11-25 10:02:00"), angenommen))
        assertEquals(angenommen, Auftraege.eigeneZeile(b))
        assertNull(Auftraege.eigeneZeile(auftrag(3, recipients = emptyList())))
        // Je Zeile ihre Knöpfe (Entscheidung 5).
        assertEquals(listOf(Zeilenschritt.ERLEDIGT), Auftraege.knoepfe(a, angenommen))
        assertEquals(listOf(Zeilenschritt.ANNEHMEN, Zeilenschritt.ABLEHNEN), Auftraege.knoepfe(a, neu))
        assertEquals(emptyList(), Auftraege.knoepfe(a, null))
    }

    @Test
    fun `das Detail zeigt alle Angaben in fester Reihenfolge und laesst leere weg`() {
        val voll = auftrag(1).copy(
            situation = "Lage", intent = "Absicht", location = "Ort", route = "Weg", time = "Zeit", means = "Mittel",
            communication = "Verbindung", safety = "Sicherheit", deadlineAt = "2026-11-25 10:30:00", priority = "dringend",
        )
        assertEquals(
            listOf("Auftrag", "Lage", "Absicht", "Ort", "Weg", "Zeit", "Mittel", "Verbindung", "Sicherheit", "Frist", "Erteilt", "Priorität"),
            Auftraege.angaben(voll, berlin).map { it.bezeichnung },
        )
        assertEquals("11:30", Auftraege.angaben(voll, berlin).single { it.art == Angabe.Art.FRIST }.wert)
        assertEquals("Dringend", Auftraege.angaben(voll, berlin).last().wert)
        val knapp = auftrag(1).copy(situation = "  ", route = "")
        assertEquals(listOf("Auftrag", "Erteilt", "Priorität"), Auftraege.angaben(knapp, berlin).map { it.bezeichnung })
    }

    @Test
    fun `der Kopf der Liste nennt Nummer, Prioritaet und Frist`() {
        assertEquals("Nr. 1", Auftraege.listenkopf(auftrag(1), berlin))
        assertEquals("Nr. 1 · Sofort · Frist 11:30", Auftraege.listenkopf(auftrag(1).copy(priority = "sofort", deadlineAt = "2026-11-25 10:30:00"), berlin))
    }

    @Test
    fun `Frei ist sichtbar, solange kein eigener Auftrag angenommen ist (LLH-2156)`() {
        val angenommen = zeile(1).copy(acknowledgedAt = "2026-11-25 10:01:00", acceptedAt = "2026-11-25 10:01:00")
        assertTrue(Auftraege.freiSichtbar(emptyList()))
        assertTrue(Auftraege.freiSichtbar(listOf(auftrag(1))))
        assertFalse(Auftraege.freiSichtbar(listOf(auftrag(1), auftrag(2, recipients = listOf(angenommen)))))
        // Aufgehoben, von der Leitung erledigt oder selbst erledigt gibt „Frei“ wieder frei.
        assertTrue(Auftraege.freiSichtbar(listOf(auftrag(2, cancelledAt = "2026-11-25 10:05:00", recipients = listOf(angenommen)))))
        assertTrue(Auftraege.freiSichtbar(listOf(auftrag(2, recipients = listOf(angenommen)).copy(execution = "approved"))))
        assertTrue(Auftraege.freiSichtbar(listOf(auftrag(2, recipients = listOf(angenommen.copy(doneAt = "2026-11-25 10:09:00"))))))
    }

    @Test
    fun `der Frei-Stand nennt die Uhrzeit in der Zone des Geraets`() {
        assertEquals("Frei gemeldet · 15:32", Auftraege.freiGemeldet(Instant.parse("2026-12-14T14:32:00Z"), berlin))
    }
}

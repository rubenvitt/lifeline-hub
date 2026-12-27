package dev.rubeen.lifeline.helferkern

import java.time.Duration
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Wire-Format der Helfer-Routen (`crates/lifeline-fachmodule/src/helfer/anmeldung.rs`, `src/routes/helfer.rs`). */
class WireTest {
    @Test
    fun `der eigene Zustand wird gelesen, unbekannte Felder stoeren nicht`() {
        val zustand = Wire.zustand(
            """
            {"state":"aktiv","reason":null,"incident":{"id":42,"name":"Stadtfest"},
             "target":{"kind":"unit","id":1,"name":"San-Trupp 2"},"person":{"id":5,"name":"Max"},
             "is_tracker":true,"paused":false,"expires_at":"2026-11-25 22:00:00",
             "server_time":"2026-11-25 14:00:00","neu":1}
            """.trimIndent(),
        )!!
        assertEquals("aktiv", zustand.state)
        assertNull(zustand.reason)
        assertEquals("Stadtfest", zustand.incident.name)
        assertEquals("San-Trupp 2", zustand.target?.name)
        assertEquals("Max", zustand.person?.name)
        assertTrue(zustand.isTracker)
        assertFalse(zustand.paused)
        assertEquals(Rolle(isTracker = true, personId = 5), zustand.rolle)
    }

    @Test
    fun `ein Zustand ohne Ziel und Person`() {
        val zustand = Wire.zustand(
            """{"state":"beendet","reason":"incident_closed","incident":{"id":1,"name":"E"},
               "is_tracker":false,"paused":false,"expires_at":"x","server_time":"y"}""",
        )!!
        assertEquals("incident_closed", zustand.reason)
        assertNull(zustand.target)
        assertNull(zustand.person)
        assertFalse(zustand.rolle.darfOrten)
        assertNull(zustand.ablauf(Instant.EPOCH), "unlesbare Zeiten ergeben keinen Ablauf")
        assertNull(zustand.reachable, "ein älterer Server nennt reachable nicht")
    }

    @Test
    fun `eine vermittelte Kopplung nennt, ob ihr ELW erreichbar ist`() {
        val zustand = Wire.zustand(
            """{"state":"unbestaetigt","incident":{"id":1,"name":"E"},"is_tracker":false,
               "paused":false,"expires_at":"x","server_time":"y","relayed":true,"reachable":false}""",
        )!!
        assertEquals(false, zustand.reachable)
        assertEquals(Anzeige.WARTET_NICHT_ERREICHBAR, Anzeige.wartetHinweis(zustand.reachable))
    }

    @Test
    fun `kaputtes JSON ergibt null`() {
        assertNull(Wire.zustand("<html>"))
        assertNull(Wire.zielliste("{}"))
    }

    @Test
    fun `der Ablauf wird auf die Uhr des Geraets umgerechnet`() {
        val zustand = Wire.zustand(
            """{"state":"aktiv","incident":{"id":1,"name":"E"},"is_tracker":true,"paused":false,
               "expires_at":"2026-11-25 22:00:00","server_time":"2026-11-25 14:00:00"}""",
        )!!
        val jetzt = Instant.parse("2030-01-01T00:00:00Z")
        assertEquals(jetzt.plus(Duration.ofHours(8)), zustand.ablauf(jetzt))
    }

    @Test
    fun `die Zielliste mit Rufname und Zeichen`() {
        val liste = Wire.zielliste(
            """{"targets":[{"kind":"unit","id":1,"name":"San-Trupp 2","call_sign":"Rotkreuz 72/2",
               "sign_function":"Sanitätsdienst","sign_organization":"DRK"},
               {"kind":"vehicle","id":1,"name":"RTW"}],"person_tracking_allowed":true}""",
        )!!
        assertTrue(liste.personTrackingAllowed)
        assertEquals(2, liste.targets.size)
        assertEquals("Rotkreuz 72/2", liste.targets[0].callSign)
        assertTrue(liste.targets[1].isFahrzeug)
        assertNull(liste.targets[1].callSign)
        assertTrue(liste.targets[0].kennung != liste.targets[1].kennung, "Einheit und Fahrzeug mit derselben Zahl")
    }

    @Test
    fun `Bodies der App in snake_case`() {
        assertEquals(
            """{"code":"AB","display_name":"Max","profile":{"name":"Max","qualifications":["Sanitäter"]},""" +
                """"target":{"kind":"unit","id":1},"track":true,"track_person":true}""",
            Wire.einloesung(
                Einloesung(
                    "AB", "Max", Profilsendung("Max", listOf("Sanitäter")), ZielEingabe("unit", 1),
                    track = true, trackPerson = true,
                ),
            ),
        )
        assertEquals("""{"target":{"kind":"vehicle","id":7}}""", Wire.zielaenderung(ZielEingabe("vehicle", 7)))
        assertEquals("""{"paused":true}""", Wire.pause(true))
        assertEquals("""{"code":"AB12CD34"}""", Wire.zielanfrage("AB12CD34"))
        assertEquals(
            """{"lat":50.1,"lon":8.6,"accuracy_m":5.0,"recorded_at":"2026-11-25T14:00:00Z"}""",
            Wire.position(Position(50.1, 8.6, 5.0, Instant.parse("2026-11-25T14:00:00Z"))),
        )
        assertEquals(
            """{"lat":50.1,"lon":8.6,"recorded_at":"2026-11-25T14:00:00Z"}""",
            Wire.position(Position(50.1, 8.6, null, Instant.parse("2026-11-25T14:00:00Z"))),
        )
    }

    @Test
    fun `Fehler-Body mit error und reason`() {
        val fehler = Wire.fehler("""{"error":"Ortung aus","reason":"tracking_off"}""")
        assertEquals("Ortung aus", fehler.error)
        assertEquals("tracking_off", fehler.reason)
        val leer = Wire.fehler("")
        assertNull(leer.error)
        assertNull(leer.reason)
    }

    // Geräteschlüssel-Routen (`src/routes/helfer_geraet.rs`, LLH-2394).

    @Test
    fun `Antrag und Beitreten in snake_case`() {
        assertEquals(
            """{"code":"K7RM4QX2","name":"Max","device_name":"Pixel 8","shared":false}""",
            Wire.antrag(Antrag("K7RM4QX2", "Max", "Pixel 8", shared = false)),
        )
        assertEquals(
            """{"profile":{"name":"Max","qualifications":[],"phone":"0151 23"},"track":false,"track_person":false}""",
            Wire.beitreten(Beitreten(Profilsendung("Max", emptyList(), "0151 23"), null, track = false, trackPerson = false)),
            "ohne Ziel teilt die Einsatzleitung zu: target fehlt",
        )
        assertEquals(
            """{"profile":{"name":"Max","qualifications":["San"]},"target":{"kind":"vehicle","id":3},""" +
                """"track":true,"track_person":true}""",
            Wire.beitreten(Beitreten(Profilsendung("Max", listOf("San")), ZielEingabe("vehicle", 3), track = true, trackPerson = true)),
        )
    }

    @Test
    fun `Antworten der Geraeteschluessel-Routen werden gelesen`() {
        val antrag = Wire.antragAntwort("""{"key":"llh_hg_abc","state":"pending"}""")!!
        assertEquals("llh_hg_abc", antrag.key)
        assertEquals(Freischaltung.BEANTRAGT, antrag.freischaltung)

        val selbst = Wire.geraetSelbst(
            """{"state":"approved","org_name":"DRK Musterstadt","shared":true,"last_end_reason":"lead_changed"}""",
        )!!
        assertEquals(Freischaltung.FREIGESCHALTET, selbst.freischaltung)
        assertEquals("DRK Musterstadt", selbst.orgName)
        assertTrue(selbst.shared)
        assertEquals("lead_changed", selbst.lastEndReason)
        assertNull(Wire.geraetSelbst("""{"state":"blocked","org_name":"O","shared":false,"last_end_reason":null}""")!!.lastEndReason)

        assertEquals(
            listOf(Qualifikation(1, "Sanitäter"), Qualifikation(2, "Gruppenführer")),
            Wire.katalog("""[{"id":1,"label":"Sanitäter"},{"id":2,"label":"Gruppenführer"}]"""),
        )

        val einsaetze = Wire.heimatEinsaetze(
            """[{"id":4,"keyword":"ÜBUNG – Starkregen Musterstadt","location":"Marktplatz",
               "started_at":"2026-12-04 07:15:00","led_by":"ELW 1","relayed":true,"reachable":false,
               "relay_supported":true},
              {"id":5,"keyword":"Sanitätsdienst Stadtfest","started_at":"2026-12-03 21:40:00",
               "relayed":false,"reachable":true,"relay_supported":true}]""",
        )!!
        assertEquals(2, einsaetze.size)
        assertEquals("Marktplatz", einsaetze[0].location)
        assertEquals("ELW 1", einsaetze[0].ledBy)
        assertTrue(einsaetze[0].relayed)
        assertFalse(einsaetze[0].reachable)
        assertTrue(einsaetze[0].relaySupported)
        assertNull(einsaetze[1].location)
        assertNull(einsaetze[1].ledBy)
        assertEquals("2026-12-03 21:40:00", einsaetze[1].startedAt)
        assertNull(Wire.heimatEinsaetze("{}"))
    }

    @Test
    fun `Ortung in Zielliste und Zustand, ohne Angabe gilt sie`() {
        val ohne = Wire.zielliste("""{"targets":[],"person_tracking_allowed":false}""")!!
        assertTrue(ohne.trackingAllowed, "ein älterer Server nennt tracking_allowed nicht")
        assertFalse(Wire.zielliste("""{"targets":[],"tracking_allowed":false,"person_tracking_allowed":false}""")!!.trackingAllowed)

        val alt = Wire.zustand(
            """{"state":"aktiv","incident":{"id":1,"name":"E"},"is_tracker":true,"paused":false,
               "expires_at":"x","server_time":"y"}""",
        )!!
        assertTrue(alt.trackingRequested)
        assertTrue(alt.rolle.ortungGewuenscht)
        val ohneWunsch = Wire.zustand(
            """{"state":"aktiv","incident":{"id":1,"name":"E"},"is_tracker":false,"tracking_requested":false,
               "paused":false,"expires_at":"x","server_time":"y","relayed":false,"reachable":true}""",
        )!!
        assertEquals(Rolle(isTracker = false, personId = null, ortungGewuenscht = false), ohneWunsch.rolle)
    }
}

package dev.rubeen.lifeline.kern

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Meldungen bei geschlossener App (LLH-2633, ADR-0197): Strom, Anzeige, Ablage, Neuverbindung. */
class HintergrundempfangTest {
    private fun neu(id: Long = 7, einsatz: Long? = 3, alarm: Boolean = false) = Meldungsereignis.Neu(
        id = id,
        einsatz = einsatz,
        alarm = alarm,
        server = "ELW 1",
        titel = "Sofortmeldung eingegangen",
        detail = null,
        pfad = "/einsatz/3/benachrichtigungen",
        absender = null,
        wortlaut = null,
    )

    @Test
    fun `der Leser setzt Rahmen wie der Server sie schreibt zusammen`() {
        val strom = ": verbunden\n\n" +
            "retry: 5000\n\n" +
            "event: benachrichtigung\n" +
            "data: {\"v\":1,\"s\":\"ELW 1\",\"e\":3,\"b\":7,\"stufe\":\"alarm\",\"titel\":\"Sofortmeldung eingegangen\"," +
            "\"pfad\":\"/einsatz/3\",\"absender\":\"S2\",\"wortlaut\":\"Brand\"}\r\n" +
            "\r\n" +
            "event: stand\ndata: {\"bis\":9}\n\n" +
            "event: quittiert\ndata: {\"b\":7,\"e\":3,\"bis\":null}\n\n" +
            "event: heartbeat\ndata: {}\n\n"
        val ereignisse = Meldungsleser().text(strom)
        assertEquals(
            listOf(
                Meldungsereignis.Neu(7, 3, true, "ELW 1", "Sofortmeldung eingegangen", null, "/einsatz/3", "S2", "Brand"),
                Meldungsereignis.Stand(9),
                Meldungsereignis.Quittiert(7, 3, null),
                Meldungsereignis.Lebenszeichen,
            ),
            ereignisse,
        )
    }

    @Test
    fun `mehrere data-Zeilen gehören zu einem Rahmen`() {
        val leser = Meldungsleser()
        val e = leser.text("event: stand\ndata: {\"bis\":\ndata: 4}\n\n")
        assertEquals(listOf<Meldungsereignis>(Meldungsereignis.Stand(4)), e)
    }

    @Test
    fun `Kaputtes und Fremdes ist unbekannt, nie ein Absturz`() {
        val e = Meldungsleser().text(
            "event: benachrichtigung\ndata: kein json\n\n" +
                "event: benachrichtigung\ndata: {\"b\":\"7\",\"titel\":\"x\"}\n\n" +
                "event: neu_erfunden\ndata: {}\n\n" +
                "data: {}\n\n",
        )
        assertEquals(List(4) { Meldungsereignis.Unbekannt }, e)
    }

    @Test
    fun `ohne stufe alarm ist es eine einfache Meldung, ohne Einsatz fehlt e`() {
        val e = Meldungsleser().text("event: benachrichtigung\ndata: {\"b\":2,\"stufe\":\"hinweis\",\"titel\":\"t\",\"pfad\":\"/\"}\n\n")
        val n = e.single() as Meldungsereignis.Neu
        assertFalse(n.alarm)
        assertNull(n.einsatz)
    }

    @Test
    fun `der Text nennt Detail, Absender und Wortlaut und wird gekürzt`() {
        assertNull(Meldungsanzeige.text(neu()))
        assertEquals("Lagemeldung", Meldungsanzeige.text(neu().copy(detail = "Lagemeldung")))
        assertEquals("S2: Brand", Meldungsanzeige.text(neu().copy(absender = "S2", wortlaut = "Brand")))
        assertEquals("Brand", Meldungsanzeige.text(neu().copy(wortlaut = "Brand")))
        val lang = Meldungsanzeige.text(neu().copy(wortlaut = "x".repeat(1000)))!!
        assertEquals(600, lang.length)
        assertTrue(lang.endsWith("…"))
    }

    @Test
    fun `gezeigt wird nur Neues und nur, wenn die App nicht mit diesem Server vorn ist`() {
        assertTrue(Meldungsanzeige.zeigen(neu(id = 7), seit = null, vorn = false))
        assertTrue(Meldungsanzeige.zeigen(neu(id = 7), seit = 6, vorn = false))
        assertFalse(Meldungsanzeige.zeigen(neu(id = 7), seit = 7, vorn = false))
        assertFalse(Meldungsanzeige.zeigen(neu(id = 7), seit = null, vorn = true))
    }

    @Test
    fun `ein Tipp öffnet nur einen Pfad des eigenen Servers`() {
        val a = "https://elw.local:8443/"
        assertEquals("https://elw.local:8443/einsatz/3", Meldungsanzeige.ziel(a, "/einsatz/3"))
        assertEquals(a, Meldungsanzeige.ziel(a, "//boese.example/x"))
        assertEquals(a, Meldungsanzeige.ziel(a, "https://boese.example/"))
        assertEquals(a, Meldungsanzeige.ziel(a, "/\\boese.example"))
        assertEquals(a, Meldungsanzeige.ziel(a, null))
    }

    @Test
    fun `das Kennwort trägt Server, Einsatz und Meldung und räumt bei Quittung`() {
        val tag = Meldungsanzeige.tag("s1", 3, 7)
        val t = Meldungsanzeige.lesen(tag)!!
        assertEquals(Meldungsanzeige.Tag("s1", 3, 7), t)
        assertEquals(Meldungsanzeige.Tag("s1", null, 8), Meldungsanzeige.lesen(Meldungsanzeige.tag("s1", null, 8)))
        assertNull(Meldungsanzeige.lesen("helfer|1"))
        assertNull(Meldungsanzeige.lesen(null))

        assertTrue(Meldungsanzeige.raeumt(Meldungsereignis.Quittiert(7, 3, null), "s1", t))
        assertFalse(Meldungsanzeige.raeumt(Meldungsereignis.Quittiert(7, 3, null), "s2", t))
        assertFalse(Meldungsanzeige.raeumt(Meldungsereignis.Quittiert(8, 3, null), "s1", t))
        // „Alle gelesen“: alles dieses Einsatzes bis `bis`, kein anderer Einsatz.
        assertTrue(Meldungsanzeige.raeumt(Meldungsereignis.Quittiert(9, 3, 9), "s1", t))
        assertFalse(Meldungsanzeige.raeumt(Meldungsereignis.Quittiert(9, 4, 9), "s1", t))
        assertFalse(Meldungsanzeige.raeumt(Meldungsereignis.Quittiert(9, 3, 6), "s1", t))
    }

    @Test
    fun `die Ablage hält je Server einen Eintrag und rückt seit nur vor`() {
        val e = Hintergrundeintrag("s1", "https://elw.local/", "k1", "iv", "g")
        var liste = Hintergrundliste().mit(e).mit(e.copy(serverId = "s2", kennung = "k2"))
        liste = liste.mit(e.copy(kennung = "k1b"))
        assertEquals(2, liste.eintraege.size)
        assertEquals("k1b", liste.fuer("s1")!!.kennung)
        assertEquals(emptyList(), liste.aktive)

        liste = liste.aktiv("s1", true).seit("s1", 10).seit("s1", 4)
        assertEquals(listOf("s1"), liste.aktive.map { it.serverId })
        assertEquals(10L, liste.fuer("s1")!!.seit)

        val gelesen = Hintergrundliste.lesen(Hintergrundliste.schreiben(liste))
        assertEquals(liste, gelesen)
        assertEquals(listOf("s2"), liste.ohne("s1").eintraege.map { it.serverId })
        assertEquals(Hintergrundliste(), Hintergrundliste.lesen("kaputt"))
        assertEquals(Hintergrundliste(), Hintergrundliste.lesen(null))
    }

    @Test
    fun `Zugang und Stand gehen mit den Wire-Namen an die Seite`() {
        assertEquals(
            """{"registration_id":"k","secret":"g"}""",
            Hintergrundzugang("k", "g").json(),
        )
        assertEquals(
            """{"permission":"granted","registration_id":"k","active":true,"battery_optimized":false}""",
            Hintergrundstand(Meldungsfreigabe.ERLAUBT, "k", aktiv = true, akkuOptimiert = false).json(),
        )
        assertEquals(
            """{"permission":"undetermined","active":false,"battery_optimized":true}""",
            Hintergrundstand(Meldungsfreigabe.OFFEN, null, aktiv = false, akkuOptimiert = true).json(),
        )
    }

    @Test
    fun `Neuverbindung wartet erst kurz, dann länger, nach stabiler Verbindung wieder kurz`() {
        val w = Wiederverbindung()
        val folge = List(8) { w.naechsteWarteZeit() }
        assertEquals(listOf(1_000L, 3_000L, 10_000L, 30_000L, 60_000L, 120_000L, 120_000L, 120_000L), folge)
        assertTrue(folge.all { it <= Wiederverbindung.MAX_MS })
        w.stabil()
        assertEquals(1_000L, w.naechsteWarteZeit())
        assertTrue(Wiederverbindung.LESEFRIST_MS > 2 * 15_000L)
    }
}

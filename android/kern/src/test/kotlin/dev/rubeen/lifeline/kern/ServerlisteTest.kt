package dev.rubeen.lifeline.kern

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json

/** Serverliste der Android-App (Entwurf D3: ein WebView-Profil je Eintrag). */
class ServerlisteTest {
    private val elw = ServerAdresse.parse("https://elw.local:8443")
    private val fuekw = ServerAdresse.parse("https://fuekw.local")

    private fun ids(): () -> String {
        var zaehler = 0
        return { "id-${++zaehler}" }
    }

    @Test
    fun `der erste Server wird aktiv und heißt wie sein Host`() {
        val (liste, eintrag) = Serverliste().add(elw, neueId = ids())
        assertEquals("elw.local", eintrag.name)
        assertEquals(elw, eintrag.adresse)
        assertNull(eintrag.zuletztVerbunden)
        assertNull(eintrag.bestaetigterVertrag)
        assertFalse(eintrag.geladenImProfil)
        assertEquals(eintrag, liste.aktiv)
        assertEquals(listOf(eintrag), liste.eintraege)
    }

    @Test
    fun `ein weiterer Server lässt den aktiven aktiv`() {
        val neueId = ids()
        val (eins, erster) = Serverliste().add(elw, neueId = neueId)
        val (zwei, zweiter) = eins.add(fuekw, "FüKW", neueId)
        assertEquals("FüKW", zweiter.name)
        assertEquals(erster.id, zwei.aktiv?.id)
        assertEquals(listOf(erster.id, zweiter.id), zwei.eintraege.map { it.id })
    }

    @Test
    fun `dieselbe Adresse zweimal gibt keinen zweiten Eintrag`() {
        val neueId = ids()
        val (liste, erster) = Serverliste().add(elw, neueId = neueId)
        val (nochmal, eintrag) = liste.add(ServerAdresse.parse("https://ELW.local:8443/"), neueId = neueId)
        assertEquals(erster.id, eintrag.id)
        assertEquals(liste, nochmal)
        assertEquals(erster.id, liste.eintragFuer(elw)?.id)
        assertNull(liste.eintragFuer(fuekw))
    }

    @Test
    fun `umbenennen, und ein leerer Name fällt auf den Host zurück`() {
        val (liste, eintrag) = Serverliste().add(elw, neueId = ids())
        assertEquals("ELW 1", liste.rename(eintrag.id, "  ELW 1  ").aktiv?.name)
        assertEquals("elw.local", liste.rename(eintrag.id, "ELW 1").rename(eintrag.id, "   ").aktiv?.name)
        assertEquals(ListError.UNBEKANNT, assertFailsWith<ListException> { liste.rename("x", "y") }.error)
    }

    @Test
    fun `wechseln macht den gewählten aktiv`() {
        val neueId = ids()
        val (eins, _) = Serverliste().add(elw, neueId = neueId)
        val (zwei, zweiter) = eins.add(fuekw, neueId = neueId)
        assertEquals(zweiter.id, zwei.activate(zweiter.id).aktiv?.id)
        assertEquals(ListError.UNBEKANNT, assertFailsWith<ListException> { zwei.activate("x") }.error)
    }

    @Test
    fun `der aktive Server lässt sich erst nach einem Wechsel entfernen`() {
        val neueId = ids()
        val (eins, erster) = Serverliste().add(elw, neueId = neueId)
        val (zwei, zweiter) = eins.add(fuekw, neueId = neueId)
        assertEquals(
            ListError.AKTIV_NICHT_ENTFERNBAR,
            assertFailsWith<ListException> { zwei.remove(erster.id) }.error,
        )
        val danach = zwei.activate(zweiter.id).remove(erster.id)
        assertEquals(listOf(zweiter.id), danach.eintraege.map { it.id })
        assertEquals(ListError.UNBEKANNT, assertFailsWith<ListException> { danach.remove(erster.id) }.error)
    }

    @Test
    fun `verbunden merkt Zeitpunkt und bestätigten Vertrag`() {
        val (liste, eintrag) = Serverliste().add(elw, neueId = ids())
        val verbunden = liste.markVerbunden(eintrag.id, 1_800_000_000_000, 1)
        assertEquals(1_800_000_000_000, verbunden.aktiv?.zuletztVerbunden)
        assertEquals(1, verbunden.aktiv?.bestaetigterVertrag)
    }

    @Test
    fun `markGeladen merkt sich, dass das Profil diesen Server schon zeigte`() {
        val (liste, eintrag) = Serverliste().add(elw, neueId = ids())
        assertFalse(liste.aktiv!!.geladenImProfil)
        val geladen = liste.markGeladen(eintrag.id)
        assertTrue(geladen.aktiv!!.geladenImProfil)
        assertEquals(ListError.UNBEKANNT, assertFailsWith<ListException> { liste.markGeladen("x") }.error)
    }

    @Test
    fun `die Liste lässt sich speichern und wieder lesen`() {
        val neueId = ids()
        val (eins, erster) = Serverliste().add(elw, neueId = neueId)
        val liste = eins.add(fuekw, "FüKW", neueId).first.markVerbunden(erster.id, 1_800_000_000_000, 1).markGeladen(erster.id)
        val text = Json.encodeToString(Serverliste.serializer(), liste)
        assertEquals(liste, Json.decodeFromString(Serverliste.serializer(), text))
    }

    @Test
    fun `ein aktiver ohne Eintrag gilt als keiner`() {
        val liste = Json.decodeFromString(Serverliste.serializer(), """{"eintraege":[],"aktivId":"6f1c"}""")
        assertNull(liste.aktiv)
    }

    // Freigaben je Server (LLH-2207)

    @Test
    fun `Freigaben lassen sich setzen und zurücksetzen`() {
        val (eins, erster) = Serverliste().add(elw, neueId = ids())
        val (zwei, zweiter) = eins.add(fuekw, neueId = { "id-2" })
        val gesetzt = zwei
            .setFreigabe(zweiter.id, Recht.STANDORT, FreigabeZustand.ABGELEHNT)
            .setFreigabe(zweiter.id, Recht.KAMERA, FreigabeZustand.ERLAUBT)
        assertEquals(mapOf(Recht.STANDORT to FreigabeZustand.ABGELEHNT, Recht.KAMERA to FreigabeZustand.ERLAUBT), gesetzt.eintraege[1].freigaben)
        assertEquals(emptyMap(), gesetzt.eintraege[0].freigaben)
        val geaendert = gesetzt.setFreigabe(zweiter.id, Recht.STANDORT, FreigabeZustand.ERLAUBT)
        assertEquals(FreigabeZustand.ERLAUBT, geaendert.eintraege[1].freigaben[Recht.STANDORT])
        val zurueck = geaendert.resetFreigaben(zweiter.id)
        assertEquals(emptyMap(), zurueck.eintraege[1].freigaben)
        assertEquals(FreigabeErgebnis.FRAGEN, zurueck.freigabe(Recht.STANDORT, zweiter.id))
        assertEquals(FreigabeErgebnis.FRAGEN, zurueck.freigabe(Recht.STANDORT, erster.id))
        assertEquals(ListError.UNBEKANNT, assertFailsWith<ListException> { zurueck.setFreigabe("weg", Recht.KAMERA, FreigabeZustand.ERLAUBT) }.error)
        assertFailsWith<ListException> { zurueck.resetFreigaben("weg") }
    }

    /** Review-Fokus 2: der erste behält die im Einzelbetrieb festgehaltene Freigabe, der zweite fragt. */
    @Test
    fun `der erste behält seine Freigabe, wenn ein zweiter dazukommt`() {
        val (eins, erster) = Serverliste().add(elw, neueId = ids())
        assertEquals(FreigabeErgebnis.ERLAUBT_FESTHALTEN, eins.freigabe(Recht.KAMERA, erster.id))
        val festgehalten = eins.setFreigabe(erster.id, Recht.KAMERA, FreigabeZustand.ERLAUBT)
        val (zwei, zweiter) = festgehalten.add(fuekw, neueId = { "id-2" })
        assertEquals(FreigabeErgebnis.ERLAUBT, zwei.freigabe(Recht.KAMERA, erster.id))
        assertEquals(FreigabeErgebnis.FRAGEN, zwei.freigabe(Recht.STANDORT, erster.id))
        assertEquals(FreigabeErgebnis.FRAGEN, zwei.freigabe(Recht.KAMERA, zweiter.id))
        assertEquals(FreigabeErgebnis.ABGELEHNT, zwei.freigabe(Recht.KAMERA, "weg"))
    }

    /** Review-Fokus 5: abgelehnt bleibt abgelehnt, auch allein, bis „Freigaben zurücksetzen“. */
    @Test
    fun `abgelehnt bleibt abgelehnt bis zum Zurücksetzen`() {
        val (eins, erster) = Serverliste().add(elw, neueId = ids())
        val (zwei, zweiter) = eins.add(fuekw, neueId = { "id-2" })
        val allein = zwei.setFreigabe(zweiter.id, Recht.STANDORT, FreigabeZustand.ABGELEHNT).activate(zweiter.id).remove(erster.id)
        assertEquals(FreigabeErgebnis.ABGELEHNT, allein.freigabe(Recht.STANDORT, zweiter.id))
        assertEquals(FreigabeErgebnis.ERLAUBT_FESTHALTEN, allein.resetFreigaben(zweiter.id).freigabe(Recht.STANDORT, zweiter.id))
    }

    /** Die Entscheidung liegt am Eintrag und verschwindet mit ihm. */
    @Test
    fun `Entfernen nimmt die Freigaben mit`() {
        val (eins, _) = Serverliste().add(elw, neueId = ids())
        val (zwei, zweiter) = eins.add(fuekw, neueId = { "id-2" })
        val ohne = zwei.setFreigabe(zweiter.id, Recht.KAMERA, FreigabeZustand.ABGELEHNT).remove(zweiter.id)
        val (neu, wieder) = ohne.add(fuekw, neueId = { "id-3" })
        assertEquals(emptyMap(), wieder.freigaben)
        assertEquals(FreigabeErgebnis.FRAGEN, neu.freigabe(Recht.KAMERA, wieder.id))
    }

    /** Eine `server.json` von vor den Freigaben hat das Feld nicht: alle Rechte sind offen. */
    @Test
    fun `eine alte Datei ohne Freigaben liest sich mit leeren Freigaben`() {
        val json = """{"eintraege":[{"id":"id-1","name":"ELW 1","adresse":"https://elw.local:8443","bestaetigterVertrag":2}],"aktivId":"id-1"}"""
        val liste = Json.decodeFromString(Serverliste.serializer(), json)
        assertEquals(emptyMap(), liste.aktiv?.freigaben)
        assertEquals(2, liste.aktiv?.bestaetigterVertrag)
        assertEquals(FreigabeErgebnis.ERLAUBT_FESTHALTEN, liste.freigabe(Recht.STANDORT, "id-1"))
    }

    @Test
    fun `Freigaben stehen als Objekt mit den Rohwerten in der Datei`() {
        val (eins, erster) = Serverliste().add(elw, neueId = ids())
        val liste = eins.setFreigabe(erster.id, Recht.KAMERA, FreigabeZustand.ERLAUBT).setFreigabe(erster.id, Recht.STANDORT, FreigabeZustand.ABGELEHNT)
        val text = Json.encodeToString(Serverliste.serializer(), liste)
        assertTrue(""""freigaben":{"kamera":"erlaubt","standort":"abgelehnt"}""" in text, text)
        assertEquals(liste, Json.decodeFromString(Serverliste.serializer(), text))
    }
}

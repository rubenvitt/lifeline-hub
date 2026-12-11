package dev.rubeen.lifeline.helfer.dienste

import dev.rubeen.lifeline.helferkern.HelferAlarm
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/**
 * Reihenfolge der Läufe von `GET me/alarms` (Review LLH-2568): Dienst und Modell laden
 * gleichzeitig, ein spätes Laden mit älterem Stand gilt nicht mehr.
 */
class AlarmstandTest {
    private val x = HelferAlarm(3, 42, "ÜBUNG – Starkregen", "Marktplatz", "Sandsäcke", "2026-12-10 10:00:00")
    private val y = x.copy(id = 4, keyword = "ÜBUNG – Sturm")
    private val jetzt = 0L

    @Before
    fun leer() = Alarmstand.vergessen()

    @Test
    fun `ein spaetes leeres Laden nach einem neueren mit Alarm gilt nicht`() {
        val modell = Alarmstand.beginneLauf()
        val dienst = Alarmstand.beginneLauf()
        assertEquals(listOf(x), Alarmstand.uebernimm(listOf(x), jetzt, dienst).neu)
        val spaet = Alarmstand.uebernimm(emptyList(), jetzt, modell)
        assertTrue(spaet.neu.isEmpty() && spaet.weg.isEmpty())
        assertFalse("ein neuerer Lauf kam schon an", spaet.nachladen)
        assertEquals(listOf(x), Alarmstand.liste.value)
    }

    @Test
    fun `ein Laden von vor der Antwort setzt sie nicht zurueck und wird nachgeholt`() {
        Alarmstand.uebernimm(listOf(x), jetzt, Alarmstand.beginneLauf())
        val vorher = Alarmstand.beginneLauf()
        Alarmstand.ersetze(x.copy(response = "coming"))
        val spaet = Alarmstand.uebernimm(listOf(x, y), jetzt, vorher)
        assertTrue("verworfen", spaet.neu.isEmpty())
        assertTrue("ein neuer Alarm darin darf nicht verloren gehen", spaet.nachladen)
        assertEquals("coming", Alarmstand.liste.value.single().response)
        val neu = Alarmstand.uebernimm(listOf(x, y), jetzt, Alarmstand.beginneLauf())
        assertEquals(listOf(y), neu.neu)
        assertEquals("die gesetzte Antwort fällt nie auf null zurück", "coming", Alarmstand.liste.value.first { it.id == 3L }.response)
    }

    @Test
    fun `ein beendeter Alarm kommt nicht wieder`() {
        Alarmstand.uebernimm(listOf(x), jetzt, Alarmstand.beginneLauf())
        val vorher = Alarmstand.beginneLauf()
        Alarmstand.beende(x.id)
        assertTrue(Alarmstand.istBeendet(x.id))
        assertTrue(Alarmstand.uebernimm(listOf(x), jetzt, vorher).nachladen)
        Alarmstand.uebernimm(listOf(x), jetzt, Alarmstand.beginneLauf())
        assertTrue(Alarmstand.liste.value.isEmpty())
    }

    @Test
    fun `ein Laden von vor dem Vergessen gilt nicht und wird nicht nachgeholt`() {
        val vorher = Alarmstand.beginneLauf()
        Alarmstand.vergessen()
        val spaet = Alarmstand.uebernimm(listOf(x), jetzt, vorher)
        assertTrue(spaet.neu.isEmpty())
        assertFalse(spaet.nachladen)
        assertTrue(Alarmstand.liste.value.isEmpty())
    }

    @Test
    fun `der Stand nennt den Lauf der Liste`() {
        val lauf = Alarmstand.beginneLauf()
        Alarmstand.uebernimm(listOf(x), jetzt, lauf)
        assertEquals(lauf to listOf(x), Alarmstand.stand())
        assertTrue(Alarmstand.laeufe() >= lauf)
    }
}

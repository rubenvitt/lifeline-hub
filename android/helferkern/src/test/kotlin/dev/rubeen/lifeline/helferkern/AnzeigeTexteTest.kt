package dev.rubeen.lifeline.helferkern

import java.lang.reflect.Modifier
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.Serializable

/**
 * Wächter gegen Auseinanderlaufen (LLH-2394): jede Text-Konstante von [Anzeige] steht mit demselben
 * Wortlaut in `src-tauri/faelle/helfer-einrichtung.json` („texte“, Name in snake_case), und die Datei
 * kennt keinen Text, den [Anzeige] nicht hat. Der iOS-Kern prüft dieselbe Liste (`AnzeigeTexteTests`).
 */
class AnzeigeTexteTest {
    @Serializable
    private class Datei(val texte: Map<String, String>)

    /** Alle `const val`-Texte von [Anzeige]: Feldname (UPPER_SNAKE) → Wortlaut. */
    private fun konstanten(): Map<String, String> = Anzeige::class.java.declaredFields
        .filter { Modifier.isStatic(it.modifiers) && it.type == String::class.java }
        .associate { it.name to it.get(null) as String }

    private fun texte(): Map<String, String> = GemeinsameFaelle.load("helfer-einrichtung.json", Datei.serializer()).texte

    @Test
    fun `jede Konstante von Anzeige steht mit gleichem Wortlaut in den gemeinsamen Faellen`() {
        val konstanten = konstanten()
        assertTrue(konstanten.size >= 90, "gefundene Konstanten: ${konstanten.size}")
        val datei = texte()
        for ((name, wortlaut) in konstanten) {
            assertEquals(wortlaut, datei[name.lowercase()], "Anzeige.$name")
        }
    }

    @Test
    fun `die gemeinsamen Faelle kennen keinen Text ohne Konstante`() {
        assertEquals(konstanten().keys.map { it.lowercase() }.toSortedSet(), texte().keys.toSortedSet())
    }

    @Test
    fun `das Menue am Zuhause besteht aus den vier Eintraegen in dieser Reihenfolge`() {
        assertEquals(
            listOf("Profil", "Heimat ändern", "Gerätenutzung", "Code eingeben"),
            Anzeige.MENUE_ZUHAUSE,
        )
    }

    @Test
    fun `die Saetze der Heimat kommen aus den Konstanten`() {
        assertEquals(Anzeige.ENTZOGEN, Anzeige.meldungHeimat(HeimatAntwort.ENTZOGEN))
        assertEquals(Anzeige.SELBSTANMELDUNG_GESCHLOSSEN, Anzeige.meldungHeimat(HeimatAntwort.GESCHLOSSEN))
        assertEquals(Anzeige.ELW_VOLL, Anzeige.meldungHeimat(HeimatAntwort.VOLL))
    }

    @Test
    fun `die Saetze von An Hub senden kommen aus den Konstanten`() {
        assertEquals("An MANV Bahnhof senden?", Anzeige.sendenFrage("MANV Bahnhof"))
        assertEquals("Nicht mehr an MANV Bahnhof senden?", Anzeige.nichtMehrSendenFrage("MANV Bahnhof"))
        assertEquals("0 neu", Anzeige.uebergabe(Uebergabeergebnis(0, 0, emptyList(), 0)))
        assertEquals("1 ergänzt", Anzeige.uebergabe(Uebergabeergebnis(0, 1, emptyList(), 0)))
        assertEquals("6 neu, 2 ergänzt", Anzeige.uebergabe(Uebergabeergebnis(6, 2, listOf("12345655"), 0)))
        assertEquals(null, Anzeige.mehrfach(Uebergabeergebnis(1, 0, emptyList(), 0)))
        assertEquals(
            "Im Hub mehrfach: 12345678, AB12. Die Einsatzleitung ordnet sie zu.",
            Anzeige.mehrfach(Uebergabeergebnis(2, 0, listOf("12345678", "AB12"), 0)),
        )
        assertEquals(null, Anzeige.band(Hubband.Keins, "MANV"))
        assertEquals("An MANV" to "Alles übermittelt", Anzeige.band(Hubband.AllesUebermittelt, "MANV"))
        assertEquals("An MANV" to "2 offen, wird gesendet", Anzeige.band(Hubband.Offen(2), "MANV"))
        assertEquals("An MANV" to Anzeige.WARTET_AUF_BESTAETIGUNG, Anzeige.band(Hubband.Vorgemerkt, "MANV"))
        assertEquals(Anzeige.SENDEN_BEENDET to Anzeige.GRUND_VON_HAND, Anzeige.band(Hubband.Geloest(Loesegrund.VON_HAND), "MANV"))
        assertEquals(Anzeige.NICHT_ZUSTELLBAR to Anzeige.GRUND_EINSATZ_WEG, Anzeige.band(Hubband.Geloest(Loesegrund.EINSATZ_WEG), "MANV"))
        for (g in Loesegrund.entries) assertTrue(Anzeige.grund(g).isNotEmpty(), g.wert)
        assertEquals(null, Anzeige.zustellung(Zustellung.Keine))
        assertEquals("offen", Anzeige.zustellung(Zustellung.Offen))
        assertEquals("nicht zugestellt", Anzeige.zustellung(Zustellung.NichtZugestellt))
        assertEquals("R-012", Anzeige.zustellung(Zustellung.Quittiert("R-012")))
        assertEquals("Noch nicht beim Hub: 2 Patienten.", Anzeige.nochNichtBeimHubSatz(2))
        assertEquals("Noch nicht beim Hub: 1 Patient.", Anzeige.nochNichtBeimHubSatz(1))
    }
}

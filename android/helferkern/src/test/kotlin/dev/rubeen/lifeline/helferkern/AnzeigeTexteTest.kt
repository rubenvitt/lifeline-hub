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
}

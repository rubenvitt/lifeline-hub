package dev.rubeen.lifeline.kern

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** Freigaben je Server gegen die gemeinsamen Fälle (`src-tauri/faelle/freigaben.json`, LLH-2207). */
class FreigabenTest {
    @Serializable
    private class Datei(val faelle: List<Fall>)

    @Serializable
    private class Fall(
        val beschreibung: String,
        @SerialName("anzahl_server") val anzahlServer: Int,
        val zustand: String?,
        val recht: String,
        val erwartet: String,
    )

    private val faelle: List<Fall> by lazy { GemeinsameFaelle.load("freigaben.json", Datei.serializer()).faelle }

    /** Rohwerte wie in der JSON (`@SerialName`). */
    private inline fun <reified T> wert(text: String): T = Json.decodeFromString("\"$text\"")

    @Test
    fun `jeder gemeinsame Fall gilt`() {
        assertTrue(faelle.isNotEmpty())
        for (fall in faelle) {
            wert<Recht>(fall.recht)
            val zustand = fall.zustand?.let { wert<FreigabeZustand>(it) }
            assertEquals(wert<FreigabeErgebnis>(fall.erwartet), Serverfreigabe.freigabe(zustand, fall.anzahlServer), fall.beschreibung)
        }
    }

    @Test
    fun `die Fälle decken jedes Recht und jeden Zustand ab, mit einem und mit mehreren Servern`() {
        assertEquals(Recht.entries.toSet(), faelle.map { wert<Recht>(it.recht) }.toSet())
        for (zustand in listOf(null, "erlaubt", "abgelehnt")) {
            for (einer in listOf(true, false)) {
                assertTrue(faelle.any { it.zustand == zustand && (it.anzahlServer == 1) == einer }, "$zustand, ein Server: $einer")
            }
        }
    }

    @Test
    fun `die Fragen nennen das Recht`() {
        assertEquals("Kamera nutzen?", Recht.KAMERA.frage)
        assertEquals("Standort nutzen?", Recht.STANDORT.frage)
        assertEquals("Mitteilungen senden?", Recht.MITTEILUNGEN.frage)
        assertEquals("Erlauben", Serverfreigabe.ERLAUBEN)
        assertEquals("Nicht erlauben", Serverfreigabe.NICHT_ERLAUBEN)
        assertEquals("Standort nutzen?", Freigabefrage("lager", "Lager", Recht.STANDORT).frage)
    }
}

package dev.rubeen.lifeline.helfer.dienste

import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helferkern.Antwortsendung
import dev.rubeen.lifeline.kern.ServerAdresse
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URL
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Routen der Alarme (ADR-0176) an der Heimat: Methode, Pfad, Body, Geräteschlüssel nur als Bearer
 * und nur an `api/helper-devices/me…` (ADR-0153); der Probealarm (ID 0) meldet keine Zustellung.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class SerververbindungAlarmTest {
    /** Eine Verbindung ohne Netz: hält Methode, Köpfe und Body fest und antwortet mit [status] und [antwort]. */
    private class Probeleitung(url: URL, private val status: Int, private val antwort: String) : HttpURLConnection(url) {
        val body = ByteArrayOutputStream()

        override fun connect() = Unit

        override fun disconnect() = Unit

        override fun usingProxy() = false

        override fun getResponseCode(): Int = status

        override fun getOutputStream(): OutputStream = body

        override fun getInputStream(): InputStream = ByteArrayInputStream(antwort.toByteArray())

        override fun getErrorStream(): InputStream? = null
    }

    private val geoeffnet = mutableListOf<Probeleitung>()

    private fun verbindung(status: Int = 200, antwort: String = "", schluessel: String? = "llh_hg_geheim") = Serververbindung(
        ServerAdresse.parse("https://heimat.example/"),
        null,
        "LifelineHelfer/test",
        schluessel,
        oeffnen = { url -> Probeleitung(url, status, antwort).also { geoeffnet += it } },
    )

    private fun Probeleitung.bearer(): String? = getRequestProperty("Authorization")

    @Test
    fun `Alarme laden, antworten, zustellen und Probealarm gehen mit Bearer an die Heimat`() {
        val v = verbindung(antwort = "[]")
        v.alarme()
        v.antworten(3, Antwortsendung("coming_in", 10))
        v.zugestellt(3)
        v.probealarm()
        assertEquals(
            listOf(
                "GET https://heimat.example/api/helper-devices/me/alarms",
                "POST https://heimat.example/api/helper-devices/me/alarms/3/response",
                "POST https://heimat.example/api/helper-devices/me/alarms/3/delivered",
                "POST https://heimat.example/api/helper-devices/me/test-alarm",
            ),
            geoeffnet.map { "${it.requestMethod} ${it.url}" },
        )
        assertTrue(geoeffnet.all { it.bearer() == "Bearer llh_hg_geheim" })
        assertEquals("""{"response":"coming_in","minutes":10}""", geoeffnet[1].body.toString(Charsets.UTF_8))
    }

    @Test
    fun `der Probealarm meldet keine Zustellung`() {
        val v = verbindung()
        v.zugestellt(0)
        assertTrue(geoeffnet.isEmpty())
    }

    @Test
    fun `der Geraetestrom liest Zeilen mit Bearer und meldet den Aufbau`() {
        val v = verbindung(antwort = "event: helfer_alarm\ndata: {\"alarm_id\":3}\n\n")
        val zeilen = mutableListOf<String>()
        var offen = 0
        val status = v.geraeteLive(offen = { offen += 1 }) { zeilen += it }
        assertEquals(200, status)
        assertEquals(1, offen)
        assertEquals(listOf("event: helfer_alarm", "data: {\"alarm_id\":3}", ""), zeilen)
        val leitung = geoeffnet.single()
        assertEquals("https://heimat.example/api/helper-devices/me/live", leitung.url.toString())
        assertEquals("Bearer llh_hg_geheim", leitung.bearer())
        assertFalse(leitung.instanceFollowRedirects)
    }

    @Test
    fun `ein 401 des Geraetestroms kommt als Status zurueck, ohne zu lesen`() {
        val v = verbindung(status = 401)
        var offen = 0
        assertEquals(401, v.geraeteLive(offen = { offen += 1 }) { error("keine Zeile") })
        assertEquals(0, offen)
    }

    @Test
    fun `der Kopplungsstrom traegt nie den Geraeteschluessel`() {
        val v = verbindung()
        v.live(7, offen = {}) {}
        assertNull(geoeffnet.single().bearer())
    }

    @Test
    fun `der Schalter Alarmierung ist anfangs aus und bleibt ueber einen neuen Leser`() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        assertFalse(Heimatablage(context).alarmierung)
        Heimatablage(context).alarmierung = true
        assertTrue(Heimatablage(context).alarmierung)
        Heimatablage(context).alarmierung = false
        assertFalse(Heimatablage(context).alarmierung)
    }
}

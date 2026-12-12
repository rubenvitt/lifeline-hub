package dev.rubeen.lifeline.helfer.dienste

import dev.rubeen.lifeline.kern.ServerAdresse
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Das Sitzungs-Cookie unter TLS (LLH-2397, ADR-0180): die App schickt es unter beiden Namen und
 * nimmt aus `Set-Cookie` `__Host-lifeline_sid` vor `lifeline_sid` an.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class SerververbindungCookieTest {
    /** Eine Verbindung ohne Netz: antwortet mit [setCookie] und hält die Köpfe der Anfrage fest. */
    private class Probeleitung(url: URL, private val setCookie: List<String>) : HttpURLConnection(url) {
        override fun connect() = Unit

        override fun disconnect() = Unit

        override fun usingProxy() = false

        override fun getResponseCode(): Int = 200

        override fun getInputStream(): InputStream = ByteArrayInputStream("{}".toByteArray())

        override fun getErrorStream(): InputStream? = null

        override fun getHeaderFields(): Map<String?, List<String>> = mapOf("Set-Cookie" to setCookie)
    }

    private val geoeffnet = mutableListOf<Probeleitung>()

    private fun verbindung(cookie: String?, setCookie: List<String>) = Serververbindung(
        ServerAdresse.parse("https://hub.musterstadt.example/"),
        cookie,
        "LifelineHelfer/test",
        oeffnen = { url -> Probeleitung(url, setCookie).also { geoeffnet += it } },
    )

    @Test
    fun `die Sitzung geht unter beiden Namen an den Server`() {
        verbindung("sitzung", emptyList()).zustand()
        assertEquals(
            "__Host-lifeline_sid=sitzung; lifeline_sid=sitzung",
            geoeffnet.single().getRequestProperty("Cookie"),
        )
    }

    @Test
    fun `beim Umschreiben gilt das neue Cookie, das Loeschen des alten nicht`() {
        val v = verbindung(
            "alt",
            listOf(
                "__Host-lifeline_sid=neu; HttpOnly; SameSite=Lax; Secure; Path=/; Max-Age=604800",
                "lifeline_sid=; Path=/; Max-Age=0",
            ),
        )
        v.zustand()
        assertEquals("neu", v.cookie)
    }

    @Test
    fun `Set-Cookie nimmt das Praefix vor dem alten Namen`() {
        val neu = "__Host-lifeline_sid=neu; Secure; Path=/; Max-Age=604800"
        val altLoeschen = "lifeline_sid=; Path=/; Max-Age=0"
        assertEquals("neu", Serververbindung.sitzungAus(listOf(altLoeschen, neu), "alt"))
        assertEquals("neu", Serververbindung.sitzungAus(listOf(neu, altLoeschen), "alt"))
        // Server ohne Präfix (älterer Stand, Proxy ohne X-Forwarded-Proto) wie bisher.
        assertEquals("s", Serververbindung.sitzungAus(listOf("lifeline_sid=s; Path=/; HttpOnly"), null))
        // Abmelden unter TLS räumt das neue Cookie.
        assertNull(Serververbindung.sitzungAus(listOf("__Host-lifeline_sid=; Secure; Path=/; Max-Age=0"), "s"))
        // Fremde Cookies lassen die Sitzung stehen.
        assertEquals("s", Serververbindung.sitzungAus(listOf("anderes=1; Path=/"), "s"))
    }
}

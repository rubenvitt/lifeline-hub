package dev.rubeen.lifeline.android

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.android.meldungen.Geheimnisschutz
import dev.rubeen.lifeline.android.meldungen.Hintergrundablage
import dev.rubeen.lifeline.android.meldungen.Hintergrundempfang
import dev.rubeen.lifeline.kern.HINTERGRUND_FEHLT
import java.io.IOException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Meldungen bei geschlossener App (LLH-2633): Kennung und Geheimnis je Server, Schalter, Entfernen
 * eines Servers. Der Keystore fehlt in Robolectric; ein Doppel „verschlüsselt“ umkehrbar.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class HintergrundempfangTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    private class Doppelschutz : Geheimnisschutz {
        var kaputt = false

        override fun verschluesseln(klartext: String) = if (kaputt) null else "iv" to klartext.reversed()

        override fun entschluesseln(iv: String, daten: String) = if (kaputt) null else daten.reversed()
    }

    private val schutz = Doppelschutz()
    private val ablage = Hintergrundablage(context, schutz)
    private val abgemeldet = mutableListOf<Triple<String, String, String>>()
    private var anstoesse = 0
    private var serverWirft = false
    private val empfang = Hintergrundempfang(
        context,
        ablage = ablage,
        abmeldenBeimServer = { adresse, kennung, geheimnis ->
            if (serverWirft) throw IOException("offline")
            abgemeldet += Triple(adresse, kennung, geheimnis)
        },
        anstossen = { anstoesse += 1 },
    )

    @Before
    fun leeren() {
        context.getSharedPreferences("lifeline-meldungen", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test
    fun `je Server bleiben Kennung und Geheimnis, bis der Schalter aus ist`() {
        val a = empfang.zugang("s1", "https://elw.local/")
        assertEquals(a, empfang.zugang("s1", "https://elw.local/"))
        assertTrue(Regex("^[A-Za-z0-9_-]{43}$").matches(a.geheimnis))
        val b = empfang.zugang("s2", "https://hub.example/")
        assertNotEquals(a.kennung, b.kennung)

        // Abgelegt ist nur der Geheimtext.
        val roh = context.getSharedPreferences("lifeline-meldungen", Context.MODE_PRIVATE).all.values.joinToString()
        assertFalse(roh.contains(a.geheimnis))

        empfang.abmelden("s1")
        assertNotEquals(a.kennung, empfang.zugang("s1", "https://elw.local/").kennung)
    }

    @Test
    fun `starten verlangt einen Zugang und stößt den Dienst an`() {
        val fehler = assertThrows(IllegalStateException::class.java) { empfang.starten("s1") }
        assertEquals(HINTERGRUND_FEHLT, fehler.message)
        assertEquals(0, anstoesse)

        val z = empfang.zugang("s1", "https://elw.local/")
        assertEquals(z.kennung to false, empfang.stand("s1"))
        empfang.starten("s1")
        assertEquals(z.kennung to true, empfang.stand("s1"))
        assertEquals(1, anstoesse)
        assertEquals(listOf("s1"), ablage.liste().aktive.map { it.serverId })

        empfang.abmelden("s1")
        assertEquals(null to false, empfang.stand("s1"))
        assertEquals(2, anstoesse)
    }

    @Test
    fun `ohne sicheren Speicher gibt es keinen Zugang`() {
        schutz.kaputt = true
        val fehler = assertThrows(IllegalStateException::class.java) { empfang.zugang("s1", "https://elw.local/") }
        assertEquals(HINTERGRUND_FEHLT, fehler.message)
        assertTrue(ablage.liste().eintraege.isEmpty())
    }

    @Test
    fun `Entfernen eines Servers meldet beim Server ab und vergisst, auch ohne Netz`() = runBlocking {
        val z = empfang.zugang("s1", "https://elw.local/")
        empfang.starten("s1")
        empfang.entfernen("s1")
        assertEquals(listOf(Triple("https://elw.local/", z.kennung, z.geheimnis)), abgemeldet)
        assertNull(ablage.liste().fuer("s1"))

        empfang.zugang("s2", "https://hub.example/")
        serverWirft = true
        empfang.entfernen("s2")
        assertNull(ablage.liste().fuer("s2"))

        // Ein Server ohne Anmeldung: nichts zu tun.
        empfang.entfernen("s3")
        assertEquals(1, abgemeldet.size)
    }
}

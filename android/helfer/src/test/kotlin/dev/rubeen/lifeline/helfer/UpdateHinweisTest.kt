package dev.rubeen.lifeline.helfer

import android.content.Context
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollTo
import androidx.core.content.edit
import androidx.test.core.app.ApplicationProvider
import dev.rubeen.lifeline.helfer.dienste.Helferupdate
import dev.rubeen.lifeline.helfer.dienste.Sitzungsablage
import dev.rubeen.lifeline.helfer.seiten.AngemeldetSeite
import dev.rubeen.lifeline.helfer.seiten.ZuhauseSeite
import dev.rubeen.lifeline.helfer.ui.HelferThema
import dev.rubeen.lifeline.helferkern.Aktualisierung
import dev.rubeen.lifeline.helferkern.Testzustand
import dev.rubeen.lifeline.kern.Kanal
import dev.rubeen.lifeline.kern.Updatemanifest
import dev.rubeen.lifeline.kern.Updatestand
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Updater der Helfer-App (LLH-2373): Kanal aus dem Release des Baus, Manifest `helfer.json`,
 * neuer nach `versionCode`, keine Installation von selbst bei Kopplung, Hinweis auf „Zuhause“
 * (auch „Willkommen“) und „Angemeldet“.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class UpdateHinweisTest {
    @get:Rule
    val compose = createComposeRule()

    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun manifest(version: String, code: Int) =
        Updatemanifest(version, code, "https://github.com/rubenvitt/lifeline-hub/releases/download/x/y.apk", "0".repeat(64))

    @Test
    fun `der Kanal kommt aus dem Release des Baus, ohne Release keiner`() {
        assertEquals(Kanal.ALPHA, Helferupdate.kanal("1.0.0-alpha.211"))
        assertEquals(Kanal.BETA, Helferupdate.kanal("1.0.0-beta.2"))
        assertEquals(Kanal.STABIL, Helferupdate.kanal("1.0.0"))
        assertNull(Helferupdate.kanal(""))
        assertNull(Helferupdate.kanal("1.0.0-rc.1"))
        // Der Debug-Bau der Tests hat kein Release.
        assertNull(Helferupdate.profil().kanalBeimErstenStart)
    }

    @Test
    fun `das Profil liest helfer-json des Kanals und zaehlt nach versionCode`() {
        val profil = Helferupdate.profil(version = "0.1.0", code = 1100, release = "1.0.0-alpha.211")
        assertEquals(Kanal.ALPHA, profil.kanalBeimErstenStart)
        assertEquals(
            "https://github.com/rubenvitt/lifeline-hub/releases/download/android-helfer-alpha/helfer.json",
            profil.manifestUrl(Kanal.ALPHA),
        )
        assertTrue(profil.isNeuer(manifest("0.1.0", 1101)))
        assertFalse(profil.isNeuer(manifest("0.1.0", 1100)))
        assertFalse(profil.isNeuer(manifest("0.0.9", 1200)))
        assertEquals("helfer-aktualisierung", profil.einstellungen)
    }

    @Test
    fun `gekoppelt ist die App, solange eine Sitzung in der Ablage liegt`() {
        assertFalse(Sitzungsablage.isGekoppelt(context))
        context.getSharedPreferences("helfer-sitzung", Context.MODE_PRIVATE).edit(commit = true) { putString("cookie", "x") }
        assertTrue(Sitzungsablage.isGekoppelt(context))
        context.getSharedPreferences("helfer-sitzung", Context.MODE_PRIVATE).edit(commit = true) { clear() }
        assertFalse(Sitzungsablage.isGekoppelt(context))
    }

    @Test
    fun `der Updater der App hat im Debug-Bau keinen Kanal`() {
        assertNull((context as HelferApp).updater.kanal)
    }

    @Test
    fun `Zuhause zeigt ein bereites Update ohne Folgesatz und unten die Version`() {
        val modell = HelferModell.start(Testzustand.ZUHAUSE) { error("keine Dienste im Test") }
        modell.updatestand = Updatestand.BEREIT
        compose.setContent { HelferThema { ZuhauseSeite(modell, onScannen = {}, onBeitreten = {}) } }
        compose.onNodeWithTag("update").performScrollTo()
        compose.onNodeWithText(Aktualisierung.TITEL, useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Installieren", useUnmergedTree = true).assertExists()
        compose.onNodeWithText(Aktualisierung.FOLGE_ORTUNG, useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("version").performScrollTo()
        compose.onNodeWithText("Version ${BuildConfig.VERSION_NAME} · Build ${BuildConfig.VERSION_CODE}").assertExists()
    }

    @Test
    fun `ohne Update steht kein Hinweis`() {
        val modell = HelferModell.start(Testzustand.ZUHAUSE) { error("keine Dienste im Test") }
        compose.setContent { HelferThema { ZuhauseSeite(modell, onScannen = {}, onBeitreten = {}) } }
        compose.onNodeWithTag("update").assertDoesNotExist()
    }

    @Test
    fun `Angemeldet nennt vor dem Installieren die Folge fuer die Ortung`() {
        val modell = HelferModell.start(Testzustand.ANGEMELDET) { error("keine Dienste im Test") }
        modell.updatestand = Updatestand.BEREIT
        compose.setContent {
            HelferThema { AngemeldetSeite(modell, onFortsetzen = {}, onOrtungStarten = {}, onEinstellungen = {}) }
        }
        compose.onNodeWithTag("update").performScrollTo()
        compose.onNodeWithText(Aktualisierung.FOLGE_ORTUNG, useUnmergedTree = true).assertExists()
    }

    @Test
    fun `fehlt die Erlaubnis, bietet der Hinweis sie an`() {
        val modell = HelferModell.start(Testzustand.ZUHAUSE) { error("keine Dienste im Test") }
        modell.updatestand = Updatestand.ERLAUBNIS_FEHLT
        compose.setContent { HelferThema { ZuhauseSeite(modell, onScannen = {}, onBeitreten = {}) } }
        compose.onNodeWithTag("update").performScrollTo()
        compose.onNodeWithText("Installation erlauben", useUnmergedTree = true).assertExists()
    }
}

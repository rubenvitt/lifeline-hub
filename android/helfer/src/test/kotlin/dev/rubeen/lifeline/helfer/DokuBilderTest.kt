package dev.rubeen.lifeline.helfer

import android.content.Intent
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onRoot
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.captureRoboImage
import dev.rubeen.lifeline.helferkern.Testzustand
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

/**
 * Bilder der Helfer-App für die Anwenderdoku (LLH-2273, `docs/anwender/AGENTS.md`, „Bilder der
 * Helfer-App“): nur die Seiten, die das Kapitel `helfer-anmelden` zeigt, im Handy-Format der Doku
 * (390 breit wie das Handy der Web-Bilder, 920 hoch, damit „Anmelden und Ortung erlauben“ ganz im Bild steht; Faktor 1), hell als `<name>.png`, dunkel als `<name>.dunkel.png`. Die Android-Ansicht
 * steht im Kapitel für beide Plattformen.
 *
 * Läuft nur über `scripts/doku-helfer-bilder.sh`, das den Zielordner als Gradle-Eigenschaft
 * `dokuBilder` übergibt; im gewöhnlichen Testlauf überspringt er sich, damit kein Lauf die Doku
 * umschreibt.
 *
 * Gezeigte Seiten — wer sie umbaut, erzeugt die Bilder neu:
 *   anmelden.png      Testzustand ANMELDEN (seiten/AnmeldenSeite.kt)
 *   auftrag-offen.png Testzustand AUFTRAG_OFFEN (seiten/AuftragSeite.kt)
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class DokuBilderTest(private val bild: Bild, private val modus: Modus) {
    enum class Bild(val zustand: Testzustand, val datei: String) {
        ANMELDEN(Testzustand.ANMELDEN, "anmelden"),
        AUFTRAG_OFFEN(Testzustand.AUFTRAG_OFFEN, "auftrag-offen"),
    }

    enum class Modus(val endung: String, val qualifiers: String) {
        HELL("", "w390dp-h920dp-port-notnight-mdpi"),
        DUNKEL(".dunkel", "w390dp-h920dp-port-night-mdpi"),
    }

    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun `die Seite wird als Bild der Anwenderdoku aufgenommen`() {
        val ziel = System.getProperty("lifeline.doku.bilder")
        assumeTrue("nur über scripts/doku-helfer-bilder.sh", !ziel.isNullOrBlank())
        RuntimeEnvironment.setQualifiers(modus.qualifiers)
        val intent = Intent(ApplicationProvider.getApplicationContext(), MainActivity::class.java)
            .putExtra(Testzustand.EXTRA, bild.zustand.wert)
        ActivityScenario.launch<MainActivity>(intent).use {
            compose.waitForIdle()
            val datei = File(ziel, "${bild.datei}${modus.endung}.png")
            compose.onRoot().captureRoboImage(datei.path)
            check(datei.length() in 1..BILD_GRENZE) {
                "$datei wiegt ${datei.length() / 1024} KB, Grenze 300 KB"
            }
        }
    }

    companion object {
        /** Größte erlaubte Bilddatei, wie im Wächter `frontend/src/hilfe/anwenderdoku.guard.test.ts`. */
        private const val BILD_GRENZE = 300L * 1024

        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}-{1}")
        fun faelle(): List<Array<Any>> = Bild.entries.flatMap { bild -> Modus.entries.map { arrayOf(bild, it) } }
    }
}

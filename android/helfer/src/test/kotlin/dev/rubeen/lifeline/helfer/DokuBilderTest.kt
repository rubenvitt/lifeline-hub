package dev.rubeen.lifeline.helfer

import android.content.Intent
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onRoot
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import com.github.takahirom.roborazzi.ExperimentalRoborazziApi
import com.github.takahirom.roborazzi.captureRoboImage
import com.github.takahirom.roborazzi.captureScreenRoboImage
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
 * Helfer-App“): nur die Seiten, die die Kapitel `helfer-anmelden`, `sichtung-helfer-app`
 * (LLH-2448) und `helfer-alarmieren` (LLH-2570) zeigen, je in den Ordner ihres Kapitels unter `docs/anwender/bilder/`, im Handy-Format der Doku
 * (390 breit wie das Handy der Web-Bilder, 920 hoch, damit Einwilligung und „Anmelden“ ganz im
 * Bild stehen; Faktor 1), hell als `<name>.png`, dunkel als `<name>.dunkel.png`. Die
 * Android-Ansicht steht im Kapitel für beide Plattformen.
 *
 * Läuft nur über `scripts/helfer/doku-bilder.sh`, das `docs/anwender/bilder/` als Gradle-Eigenschaft
 * `dokuBilder` übergibt; im gewöhnlichen Testlauf überspringt er sich, damit kein Lauf die Doku
 * umschreibt.
 *
 * Gezeigte Seiten — wer sie umbaut, erzeugt die Bilder neu:
 *   profil.png        Testzustand PROFIL (seiten/ProfilSeite.kt, seiten/Profilfelder.kt)
 *   zuhause.png       Testzustand ZUHAUSE (seiten/ZuhauseSeite.kt)
 *   anmelden.png      Testzustand ANMELDEN (seiten/AnmeldenSeite.kt)
 *   raus.png          Testzustand RAUS (seiten/AngemeldetSeite.kt, Rückfrage „Ich bin raus?“)
 *   dabei-geteilt.png Testzustand DABEI_GETEILT (seiten/DabeiBlatt.kt, seiten/AnmeldenSeite.kt)
 *   auftrag-offen.png Testzustand AUFTRAG_OFFEN (seiten/AuftragSeite.kt)
 *   frei-gemeldet.png Testzustand FREI_GEMELDET (seiten/AngemeldetSeite.kt, LLH-2156)
 * Kapitel `sichtung-helfer-app` (alle aus seiten/SichtungSeiten.kt):
 *   sichten-kategorie.png   Testzustand SICHTEN_KATEGORIE
 *   sichtung-uebersicht.png Testzustand SICHTUNG_UEBERSICHT
 *   sichtung-senden.png     Testzustand SICHTUNG_SENDEN
 *   sichtung-verbunden.png  Testzustand SICHTUNG_VERBUNDEN
 *   sichtung-beim-elw.png   Testzustand SICHTUNG_BEIM_ELW (LLH-2450)
 *   sichten-vorschlag.png   Testzustand SICHTEN_VORSCHLAG (seiten/VorsichtungSeiten.kt, LLH-2449)
 *   sichtung-vorsichtung.png Testzustand SICHTUNG_VORSICHTUNG (seiten/VorsichtungSeiten.kt)
 *   sichtung-hubstand.png   Testzustand SICHTUNG_HUBSTAND (Stand vom Hub, LLH-2451)
 *   sichtung-storniert.png  Testzustand SICHTUNG_STORNIERT (LLH-2451)
 * Kapitel `helfer-alarmieren` (LLH-2570):
 *   alarmierung.png   Testzustand ALARMIERUNG (seiten/ZuhauseSeite.kt, seiten/AlarmSeite.kt Alarmkarte)
 *   alarm.png         Testzustand ALARM (seiten/AlarmSeite.kt, eigenes Fenster)
 */
@OptIn(ExperimentalRoborazziApi::class)
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36])
class DokuBilderTest(private val bild: Bild, private val modus: Modus) {
    /**
     * [kapitel]: Ordner unter `docs/anwender/bilder/`. [mitRueckfrage]: die Rückfrage liegt in einem
     * eigenen Fenster über der Seite (wie in `BilderTest`).
     */
    enum class Bild(
        val zustand: Testzustand,
        val datei: String,
        val kapitel: String = HELFER_ANMELDEN,
        val mitRueckfrage: Boolean = false,
    ) {
        PROFIL(Testzustand.PROFIL, "profil"),
        ZUHAUSE(Testzustand.ZUHAUSE, "zuhause"),
        ANMELDEN(Testzustand.ANMELDEN, "anmelden"),
        RAUS(Testzustand.RAUS, "raus", mitRueckfrage = true),
        DABEI_GETEILT(Testzustand.DABEI_GETEILT, "dabei-geteilt"),
        AUFTRAG_OFFEN(Testzustand.AUFTRAG_OFFEN, "auftrag-offen"),
        FREI_GEMELDET(Testzustand.FREI_GEMELDET, "frei-gemeldet"),
        SICHTEN_KATEGORIE(Testzustand.SICHTEN_KATEGORIE, "sichten-kategorie", SICHTUNG),
        SICHTUNG_UEBERSICHT(Testzustand.SICHTUNG_UEBERSICHT, "sichtung-uebersicht", SICHTUNG),
        SICHTUNG_SENDEN(Testzustand.SICHTUNG_SENDEN, "sichtung-senden", SICHTUNG),
        SICHTUNG_VERBUNDEN(Testzustand.SICHTUNG_VERBUNDEN, "sichtung-verbunden", SICHTUNG),
        SICHTUNG_BEIM_ELW(Testzustand.SICHTUNG_BEIM_ELW, "sichtung-beim-elw", SICHTUNG),
        SICHTEN_VORSCHLAG(Testzustand.SICHTEN_VORSCHLAG, "sichten-vorschlag", SICHTUNG),
        SICHTUNG_VORSICHTUNG(Testzustand.SICHTUNG_VORSICHTUNG, "sichtung-vorsichtung", SICHTUNG),
        SICHTUNG_HUBSTAND(Testzustand.SICHTUNG_HUBSTAND, "sichtung-hubstand", SICHTUNG),
        SICHTUNG_STORNIERT(Testzustand.SICHTUNG_STORNIERT, "sichtung-storniert", SICHTUNG),
        ALARMIERUNG(Testzustand.ALARMIERUNG, "alarmierung", ALARMIEREN),
        ALARM(Testzustand.ALARM, "alarm", ALARMIEREN, mitRueckfrage = true),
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
        assumeTrue("nur über scripts/helfer/doku-bilder.sh", !ziel.isNullOrBlank())
        RuntimeEnvironment.setQualifiers(modus.qualifiers)
        val intent = Intent(ApplicationProvider.getApplicationContext(), MainActivity::class.java)
            .putExtra(Testzustand.EXTRA, bild.zustand.wert)
        ActivityScenario.launch<MainActivity>(intent).use {
            val datei = File(File(ziel, bild.kapitel), "${bild.datei}${modus.endung}.png")
            if (bild.mitRueckfrage) {
                // Mit Dialog über der randlosen Activity wird Compose unter Robolectric nie „idle“;
                // die Uhr läuft von Hand, das Bild nimmt alle Fenster auf (wie `BilderTest`).
                compose.mainClock.autoAdvance = false
                compose.mainClock.advanceTimeBy(2_000)
                captureScreenRoboImage(datei.path)
            } else {
                compose.waitForIdle()
                compose.onRoot().captureRoboImage(datei.path)
            }
            check(datei.length() in 1..BILD_GRENZE) {
                "$datei wiegt ${datei.length() / 1024} KB, Grenze 300 KB"
            }
        }
    }

    companion object {
        private const val HELFER_ANMELDEN = "helfer-anmelden"
        private const val SICHTUNG = "sichtung-helfer-app"
        private const val ALARMIEREN = "helfer-alarmieren"

        /** Größte erlaubte Bilddatei, wie im Wächter `frontend/src/hilfe/anwenderdoku.guard.test.ts`. */
        private const val BILD_GRENZE = 300L * 1024

        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}-{1}")
        fun faelle(): List<Array<Any>> = Bild.entries.flatMap { bild -> Modus.entries.map { arrayOf(bild, it) } }
    }
}

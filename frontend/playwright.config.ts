import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { leseAnteil } from '../scripts/e2e-anteile.mjs';
import {
  backendBinaer,
  e2eGeheimnisSchluessel,
  fallbackChromiumPath,
  freiePorts,
  laufAblagen,
  type LaufAblagen,
  umgebungRaeumen,
  viteServer,
} from './e2e/lauf-kern';
import { createRunDir } from './e2e/run-dir';
import { ADMIN, ADMIN_START_PW } from './e2e/rollen-kern';

// Die Suite ist selbsttragend: `pnpm e2e` startet Backend UND Vite selbst.

const frontendVerzeichnis = fileURLToPath(new URL('.', import.meta.url));
// Binary aus `PW_BINAER` oder `cargo metadata`, geprüft auf Dasein und Ausführbarkeit; Herleitung
// in `e2e/lauf-kern.ts` (geteilt mit dem Bildlauf der Anwenderdoku, `playwright.doku.config.ts`).
const binaer = backendBinaer(frontendVerzeichnis);
// Ersatz-Chromium nur, wenn Playwrights eigener fehlt (Cloud-Sitzung, LLH-1439, `e2e/lauf-kern.ts`).
const fallbackChromium = fallbackChromiumPath();

// Playwright lädt diese Config in JEDEM Worker-Prozess erneut; ohne Stabilisierung zöge
// jeder Worker eigene Ports und ein eigenes Temp-Verzeichnis und liefe gegen Ports ohne
// Server. Der Hauptprozess entscheidet einmal und vererbt das Ergebnis über die Umgebung.
const ENV_SCHLUESSEL = 'LIFELINE_E2E_LAUF';
const vorbelegt = process.env[ENV_SCHLUESSEL];

// Env-Hygiene wie im Sammel-Gate (Herleitung in `e2e/lauf-kern.ts`).
umgebungRaeumen(ENV_SCHLUESSEL);

const lauf: { backendPort: number; frontendPort: number; datenbank: string } & LaufAblagen =
  vorbelegt
    ? JSON.parse(vorbelegt)
    : await (async () => {
        const [backendPort, frontendPort] = await freiePorts(2);
        // Temp-DB je Lauf: nichts im Repo-Baum, die Specs dürfen ihre `Date.now()`-Fixtures
        // behalten. Der Hauptprozess löscht das Verzeichnis bei seinem Ende, auch wenn Tests rot
        // sind oder schon der Webserver nicht startet; verwaiste räumt der nächste Lauf (LLH-1666,
        // `e2e/run-dir.ts`).
        const datenbank = join(
          createRunDir('lifeline-e2e-', { deleteOnExit: true }),
          'lifeline.db',
        );
        // Eigener Vite-Cache und eigene Ablage `test-results/e2e-…` (LLH-2387, `laufAblagen`):
        // sonst stieße der Lauf mit einem zweiten im selben Checkout, dem Bildlauf oder `pnpm dev`
        // zusammen.
        const neu = {
          backendPort,
          frontendPort,
          datenbank,
          ...laufAblagen(frontendVerzeichnis, 'e2e-'),
        };
        process.env[ENV_SCHLUESSEL] = JSON.stringify(neu);
        // Einmal im Hauptprozess, nicht je Worker: welches Backend der Lauf startet, steht damit im
        // Log. Dieselbe Zeile gibt Schritt 7 des Sammel-Gates aus (LFH-520).
        console.log(`Backend-Binary: ${binaer}`);
        console.log(`Ablage des Laufs: ${neu.ausgabe}`);
        if (fallbackChromium) console.log(`Chromium (Ersatz, LLH-1439): ${fallbackChromium}`);
        return neu;
      })();

/*
 * Firefox und WebKit fahren NUR die Druck-Specs (LFH-729): der Druck soll in allen drei Browsern
 * halten, und dort prüfen sie, ob ihre CSS-Engine die Druckmechanik unter Druckmedium genauso
 * anwendet (`:has()`, komplexe `:not()`, Wurzel im Fluss). Den Seitenumbruch selbst zeigt nur
 * `page.pdf()`, und das gibt es nur in Chromium — die Specs fragen dafür `browserName`.
 * Eine weitere Druck-Spec kommt hier hinein, nicht als eigenes Projekt. Die Druckfälle von
 * Meldebild, Funkplan und Führungsorganisation stehen deshalb in eigenen `*-druck.spec.ts`
 * (Hilfen in `*-kern.ts`): sonst liefe jeweils die ganze Spec dreifach (LFH-915). Die CI fährt
 * alle drei Projekte in jedem der vier Shards (`.github/workflows/e2e.yml`); in welchem
 * Anteil die Firefox- und WebKit-Fälle landen, entscheidet die Verteilung unten. Lokal wählt
 * `PW_PROJEKTE` in `scripts/check-all.sh` eine Teilmenge.
 */
const DRUCK_SPECS =
  /\/(druck-fluss|etb-druck|fernmeldeskizze-druck|meldebild-druck|funkplan-druck|fuehrungsorganisation-druck|dokument-anlage-druck|hilfe-druck|einsatzbericht-deckel-druck|koerperschema-druck|gefahren-druck|schichtplan-druck|registrierliste-druck|einsatzakte-druck|kopfhinweis-druck|regieplan-druck|auswertung-druck)\.spec\.ts$/;
/*
 * Druck-Specs, die eine Lagekarte zeichnen (LLH-1051): nur Chromium und WebKit. Die Karte braucht
 * WebGL2 (maplibre), und der headless Firefox hat keines, weder in der CI noch in der Cloud-Sitzung
 * (`getContext('webgl2')` und `'webgl'` liefern `null`, auch mit `webgl.force-enabled`): die
 * Lagekarte entsteht dort gar nicht (Fehlerseite der App), gemessen würde nur der fehlende
 * Grafiktreiber. Die übrigen Karten-Specs laufen ohnehin nur in Chromium; WebKit zeichnet die Karte
 * headless.
 */
const KARTEN_DRUCK_SPECS = /\/(lagekarte-druck)\.spec\.ts$/;
/*
 * Specs, die das Verhalten OHNE WebGL2 prüfen (LLH-1353, LLH-1370, LLH-1377): Chromium schaltet
 * es per Init-Skript ab, Firefox headless hat es ohnehin nicht. Dort belegen sie, dass Lagekarte,
 * kleine Kartenausschnitte und der Lagemonitor ohne Kartengrafik bedienbar bzw. sichtbar bleiben,
 * statt in die Fehlerseite der App zu fallen. Einzige Ausnahme von „Firefox fährt nur Druck-Specs“
 * oben.
 */
const OHNE_WEBGL_SPECS =
  /\/(lagekarte-ohne-grafik|kartenausschnitt-ohne-grafik|geraet-lagemonitor-ohne-grafik)\.spec\.ts$/;
/*
 * Der CSP-Prüflauf gegen den Prod-Bundle (LLH-2234, Spec D4) fährt in allen drei Browsern: jede
 * Engine setzt die Policy selbst durch. Seine Kartenschritte überspringt er in Firefox (kein WebGL2).
 */
const CSP_SPECS = /\/(csp-prod-bundle)\.spec\.ts$/;

/*
 * ANTEILE NACH LAUFZEIT (LFH-1117, je Test seit LLH-2484): `PW_SHARD=k/n` benennt hier nur den
 * Bericht des Anteils. WELCHE Tests er fährt, wählt `scripts/check-all.sh` (Schritt 7): es lässt
 * sich alle Tests nennen (`--list`), verteilt sie mit `scripts/e2e-anteile.mjs` nach den
 * Messwerten in `e2e/laufzeiten.json` und startet die Suite mit `--test-list`. Playwrights eigenes
 * `--shard` schnitte nach Testzahl und ließe jede Datei ganz.
 */
const anteilText = process.env.PW_SHARD;
const anteil = anteilText ? leseAnteil(anteilText) : undefined;
if (anteil && !vorbelegt && process.argv.some((a) => a.startsWith('--shard'))) {
  // Beides zusammen schnitte die Teilmenge ein zweites Mal: Tests fielen still heraus.
  throw new Error('PW_SHARD und --shard schließen sich aus; PW_SHARD verteilt nach Laufzeit.');
}
const projektMuster: Record<string, RegExp | undefined> = {
  chromium: undefined,
  firefox: new RegExp(`${DRUCK_SPECS.source}|${OHNE_WEBGL_SPECS.source}|${CSP_SPECS.source}`),
  webkit: new RegExp(`${DRUCK_SPECS.source}|${KARTEN_DRUCK_SPECS.source}|${CSP_SPECS.source}`),
};

const { backendPort, frontendPort, datenbank, viteCache, ausgabe } = lauf;
const backendUrl = `http://127.0.0.1:${backendPort}`;
// IPv4 durchgängig: Vite bindet ohne --host nur auf [::1], und Playwrights Health-Check gegen
// 127.0.0.1 liefe in den Timeout.
const baseURL = `http://127.0.0.1:${frontendPort}`;

export default defineConfig({
  testDir: './e2e',
  // Der Bildlauf der Anwenderdoku hat seine eigene Konfiguration (`playwright.doku.config.ts`,
  // LFH-1128): er spielt Demo-Daten ein, die jede Spec hier sähe. Seine Dateien heißen
  // `*.bilder.ts` und träfen das Spec-Muster ohnehin nicht; der Ausschluss hält das fest.
  testIgnore: '**/doku-bilder/**',
  // Ablage je Lauf (LLH-2387, `laufAblagen` in `e2e/lauf-kern.ts`); in der CI sammelt der
  // Blob-Bericht die Anhänge ein.
  outputDir: ausgabe,
  // Standard-Rufname des Admins für die ETB-Erfassung (LFH-894); läuft nach den Webservern.
  globalSetup: './e2e/globale-vorbereitung.ts',
  /**
   * Gedeckelte Worker-Zahl: mit Playwrights Vorgabe (`cpus / 2`) fielen unter Lastdruck
   * wandernde Tests mit Infrastruktur-Signaturen aus (goto-Timeout, ERR_CONNECTION_REFUSED),
   * nie an einer Zusicherung. Keine Toleranz an einer Zusicherung — es laufen nur weniger
   * gleichzeitig. Übersteuerbar: `PW_WORKERS=6 pnpm e2e` auf einer ruhigen Maschine.
   *
   * Der Deckel schützt nur vor der eigenen Last. Auf einer Maschine, die nebenher anderes
   * rechnet (Parallel-Session, Subagent, zweites Gate), liefert die Suite KEINE belastbare
   * Aussage (LFH-398). Gemessen am 29.09.2026 unter Load 40–150 auf 16 Kernen: 14 bzw. 16
   * rote Tests in zwei Läufen, jeweils andere, in 23–26 min statt ~18 min. So sieht das aus,
   * und es sieht nach einem kaputten Frontend aus:
   *   - die Fehler sind überwiegend das Test-Budget („Test timeout of … exceeded" an `goto`,
   *     `fill`, `mouse.move`), dazu `Protocol error … session closed` und
   *     `net::ERR_ABORTED; maybe frame was detached?`;
   *   - die Fehlermenge wandert zwischen Läufen, die Laufzeit liegt weit über der üblichen;
   *   - in der ersten Messung zu LFH-398 zusätzlich: Seiten-Snapshot nur mit dem Knopf „Open
   *     Tanstack query devtools", in der Vite-Ausgabe `Auth-Prüfung fehlgeschlagen NetzFehler:
   *     Keine Verbindung`.
   * Zeigt sich dieses Bild, zuerst die Last prüfen (`uptime`), nicht die Ursache im Code
   * suchen, und auf freier Maschine wiederholen. Eine Zusicherung, die über Läufe gleich rot
   * bleibt, ist dagegen kein Lastrauschen, sondern ein eigener Befund (in beiden Läufen:
   * `kopfzeile-schmal.spec.ts`, LFH-809). Keine Testfrist erhöhen, um Lastfehler zu
   * übertünchen: ein Test, der nur mit mehr Geduld grün wird, misst die Maschine, nicht die
   * Software.
   */
  workers: Number(process.env.PW_WORKERS ?? 3),
  /*
   * Längere Fristen NUR unter `CI`: auf 2-vCPU-Runnern übersetzt der Vite-DEV-Server jedes
   * Modul beim ersten Aufruf, und `page.goto`/`click` überschritten 30 s. Lokal bleiben 30 s,
   * damit ein echt hängender Test schnell auffällt.
   */
  timeout: process.env.CI ? 90_000 : 30_000,
  expect: { timeout: process.env.CI ? 25_000 : 10_000 },
  /*
   * EIN Wiederholungsversuch, nur unter CI: ein Test, der ZWEIMAL scheitert, bleibt rot — ein
   * deterministisch kaputter Test wird nicht grün gewaschen. Wer hier erhöht, verschiebt die
   * Grenze zwischen „flaky" und „kaputt".
   */
  retries: process.env.CI ? 1 : 0,
  /*
   * Unter CI nimmt Playwright sonst `dot` und schreibt keinen Bericht. `blob`, weil die Suite
   * auf mehrere Runner geteilt wird (`playwright merge-reports` führt sie zu EINEM
   * HTML-Bericht zusammen); `github` schreibt Fehler als Annotationen an die PR-Zeile.
   * Lokal `list`.
   */
  // Der Name trägt den Anteil wie bei `--shard` (`report-2.zip`): ohne ihn hießen alle vier
  // `report.zip` und überschrieben sich beim Einsammeln.
  reporter: process.env.CI
    ? [['blob', anteil ? { fileName: `report-${anteil.nummer}.zip` } : {}], ['github']]
    : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    /*
     * „Bewegung reduzieren“ (LLH-2439): darunter dauern antds Ein- und Ausblendungen 1 ms
     * (`antdThema`). Unter CI-Last fiel sonst immer wieder ein Klick in eine noch
     * zoomende oder aufklappende Fläche und ging verloren (LLH-2065, LLH-2089, #1962). Als
     * Kontextoption, nicht als Schlüssel in `use` (LLH-1458); gilt auch für `browser.newContext()`.
     */
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    {
      name: 'chromium',
      testMatch: projektMuster.chromium,
      use: {
        ...devices['Desktop Chrome'],
        ...(fallbackChromium ? { launchOptions: { executablePath: fallbackChromium } } : {}),
      },
    },
    { name: 'firefox', testMatch: projektMuster.firefox, use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: projektMuster.webkit, use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    {
      name: 'Backend',
      // `--kritis-extrakt false`: der KRITIS-Import lüde sonst nach 60 s den
      // Deutschland-Extrakt (mehrere GB je Lauf); die Specs brauchen keinen Bestand.
      // `--einwurf-allow-http`: der Test-Server spricht kein TLS; ohne den Schalter lehnte er
      // jeden Einwurf mit 403 ab (ADR-0023, `e2e/anbindungen.spec.ts`).
      // `--dokument-eingang-allow-http`: dasselbe für den QR-Eingang der Dokumente (ADR-0173,
      // `e2e/dokument-eingang.spec.ts`).
      // `--betreiber`: ohne Angabe ist der Admin nur an einer Ein-Org-Instanz Betreiber
      // (LLH-2222, ADR-0135). `e2e/einsatz-spiegel.spec.ts` legt eine zweite Org an; danach
      // verlöre der Admin Datenträger, Anmeldewege und Karten-Registry, je nach Reihenfolge
      // der Specs im Anteil.
      // `--wetter-doppel`: das Wetter am Einsatzort kommt fest aus dem Doppel (keine Warnung),
      // nicht von Bright Sky; sonst machte eine amtliche Warnung des Tages Tests rot (LLH-2523).
      // `--ohne-aussennetz`: kein Abruf des Servers geht nach draußen, jeder scheitert sofort wie
      // ohne Netz; Loopback bleibt (LLH-2616). Sonst hingen Seiten an Tagesdaten (Pegelonline,
      // Katalog-Manifest, NINA …).
      command: `${binaer} --db-path ${datenbank} --bind 127.0.0.1:${backendPort} --admin-password ${ADMIN_START_PW} --betreiber ${ADMIN} --kritis-extrakt false --einwurf-allow-http --dokument-eingang-allow-http --ausgang-testzusteller --wetter-doppel --ohne-aussennetz --lizenz-akzeptiert`,
      url: `${backendUrl}/api/health`,
      // Nie einen fremden Server übernehmen: ein laufender Dev-Stack hätte eine andere DB und ein
      // anderes Admin-Passwort.
      reuseExistingServer: false,
      timeout: 60_000,
      // Geheimnisspeicher für die Mail-Anbindung des Ausgangs (`e2e/ausgang.spec.ts`).
      env: { LIFELINE_GEHEIMNIS_SCHLUESSEL: e2eGeheimnisSchluessel() },
    },
    // Vite-Dev-Server samt Node-26-Schutz (Herleitung in `e2e/lauf-kern.ts`, LFH-659).
    viteServer(frontendPort, backendUrl, viteCache),
  ],
});

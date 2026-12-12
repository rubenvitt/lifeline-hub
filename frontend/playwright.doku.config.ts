import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { KONTEXTE } from './e2e/doku-bilder/kontexte';
import { ADMIN_START_PW } from './e2e/rollen-kern';
import {
  backendBinaer,
  fallbackChromiumPath,
  freiePorts,
  laufAblagen,
  type LaufAblagen,
  umgebungRaeumen,
  viteServer,
} from './e2e/lauf-kern';
import { createRunDir } from './e2e/run-dir';

/**
 * Bildlauf der Anwenderdokumentation (LFH-1128, `docs/anwender/AGENTS.md`, „Bilder“): fotografiert
 * die App für die Kapitel unter `docs/anwender/kapitel/`. Aufruf in `frontend/`:
 *
 *   mise exec -- pnpm doku:bilder                         alle Kapitel, je eines in eigenem Lauf
 *   mise exec -- pnpm doku:bilder --grep <kapitel>        nur ein Kapitel
 *
 * Kein Test: die Bilder sind Doku, ihre Frische trägt die Mitänderungsregel, kein Pixelvergleich.
 *
 * Getrennt vom e2e-Lauf (`playwright.config.ts` schließt `e2e/doku-bilder/` aus): das Backend
 * startet hier mit `--demo-daten`, und `e2e/doku-bilder/vorbereitung.ts` spielt den Übungseinsatz
 * ein. Jede e2e-Spec sähe sonst dessen Stammdaten.
 *
 * Parallel tauglich: jeder Lauf reserviert eigene Ports und legt eine eigene Temp-DB, einen eigenen
 * Vite-Cache und eine eigene Ablage `test-results/doku-…` an (`laufAblagen` in `e2e/lauf-kern.ts`,
 * LLH-2387). Mehrere Läufe fotografieren nebeneinander, auch im selben Checkout und neben
 * `pnpm dev`; dort nur verschiedene Kapitel, sonst schreiben beide dieselben Bilder. Die Bilder
 * landen im Checkout, in dem der Lauf startet
 * (`e2e/doku-bilder/kern.ts` schreibt relativ zur eigenen Datei). `PW_BINAER` übersteuert das
 * Backend-Binary wie im e2e-Lauf.
 *
 * Gleiche Aufnahmen: ein Worker, Chromium, Zeitzone Europe/Berlin, Gebietsschema de-DE, keine
 * Animationen, Gerätefaktor 1, Darstellung „System“ und Dichte `kompakt` im Speicher des Geräts, fester
 * Viewport (Fükw 1440×900; weitere Kontexte in `e2e/doku-bilder/kontexte.ts`). Die Browser-Uhr
 * hält jede Bilder-Spec selbst an (`uhrAnhalten`).
 */

const frontendVerzeichnis = fileURLToPath(new URL('.', import.meta.url));
const binaer = backendBinaer(frontendVerzeichnis);
// Ersatz-Chromium nur, wenn Playwrights eigener fehlt (Cloud-Sitzung, LLH-1439, `e2e/lauf-kern.ts`).
const fallbackChromium = fallbackChromiumPath();

// Wie im e2e-Lauf: der Hauptprozess entscheidet Ports und Temp-DB einmal und vererbt sie über die
// Umgebung an die Worker, die diese Config erneut laden. Eigener Schlüssel, damit ein e2e-Lauf
// im selben Terminal nichts erbt.
const ENV_SCHLUESSEL = 'LIFELINE_DOKU_LAUF';
const vorbelegt = process.env[ENV_SCHLUESSEL];
umgebungRaeumen(ENV_SCHLUESSEL);

const lauf: { backendPort: number; frontendPort: number; datenbank: string } & LaufAblagen =
  vorbelegt
    ? JSON.parse(vorbelegt)
    : await (async () => {
        const [backendPort, frontendPort] = await freiePorts(2);
        const datenbank = join(
          createRunDir('lifeline-doku-', { deleteOnExit: true }),
          'lifeline.db',
        );
        const neu = {
          backendPort,
          frontendPort,
          datenbank,
          ...laufAblagen(frontendVerzeichnis, 'doku-'),
        };
        process.env[ENV_SCHLUESSEL] = JSON.stringify(neu);
        console.log(`Backend-Binary: ${binaer}`);
        console.log(`Ablage des Laufs: ${neu.ausgabe}`);
        if (fallbackChromium) console.log(`Chromium (Ersatz, LLH-1439): ${fallbackChromium}`);
        return neu;
      })();

const { backendPort, frontendPort, datenbank, viteCache, ausgabe } = lauf;
const backendUrl = `http://127.0.0.1:${backendPort}`;
const baseURL = `http://127.0.0.1:${frontendPort}`;

export default defineConfig({
  testDir: './e2e/doku-bilder',
  testMatch: '**/*.bilder.ts',
  outputDir: ausgabe,
  globalSetup: './e2e/doku-bilder/vorbereitung.ts',
  // Ein Worker: die Bilder teilen sich den Demo-Einsatz, und gleichzeitige Aufnahmen sähen
  // einander (Live-Strom, Zähler).
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    ...(fallbackChromium ? { launchOptions: { executablePath: fallbackChromium } } : {}),
    baseURL,
    viewport: KONTEXTE.fuekw,
    deviceScaleFactor: 1,
    locale: 'de-DE',
    timezoneId: 'Europe/Berlin',
    // Keine Fixture-Option in `use`, nur als Kontextoption (LLH-1458): unter `use` übersah
    // Playwright den Schlüssel still. Gilt auch für `browser.newContext()` in den Specs.
    contextOptions: { reducedMotion: 'reduce' },
    colorScheme: 'light',
    // Darstellung „System“ und Dichte `kompakt` (Design LFH-1127, F1/F2): als gespeicherte Wahl
    // des Geräts. „System“, damit `fotografiere` jedes Motiv hell (colorScheme `light`) und gleich
    // danach dunkel aufnimmt, ohne neu zu laden (`e2e/doku-bilder/kern.ts`). Gilt auch für
    // Kontexte, die eine Spec selbst öffnet (`browser.newContext()` erbt die Optionen des Projekts).
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [
            { name: 'lifeline-hub.theme', value: 'system' },
            { name: 'lifeline-hub.dichte', value: 'kompakt' },
          ],
        },
      ],
    },
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'doku' }],
  webServer: [
    {
      name: 'Backend',
      // `--demo-daten` schaltet `/api/demo-data` frei (src/AGENTS.md, Demo-Daten);
      // `--kritis-extrakt false` wie im e2e-Lauf (kein Deutschland-Extrakt je Lauf);
      // `--dokument-eingang-allow-http`: der Lauf spricht kein TLS, ohne den Schalter wäre
      // „QR-Code für Externe“ gesperrt (ADR-0173).
      command: `${binaer} --db-path ${datenbank} --bind 127.0.0.1:${backendPort} --admin-password ${ADMIN_START_PW} --kritis-extrakt false --demo-daten --dokument-eingang-allow-http --lizenz-akzeptiert`,
      url: `${backendUrl}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    viteServer(frontendPort, backendUrl, viteCache),
  ],
});

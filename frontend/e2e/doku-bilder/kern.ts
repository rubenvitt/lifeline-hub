import {
  expect,
  request,
  test as basis,
  type APIRequestContext,
  type Locator,
  type Page,
} from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN, ADMIN_PW, type Konto } from '../rollen-kern';

/**
 * Helfer der Bilder-Specs (LFH-1128, `docs/anwender/AGENTS.md`, „Bilder“). Eine Bilder-Spec liegt
 * als `e2e/doku-bilder/<kapitel>.bilder.ts` neben diesem Kern und fotografiert, was das Kapitel
 * `docs/anwender/kapitel/<kapitel>.md` zeigt. Lauf: `playwright.doku.config.ts`.
 *
 * Ablauf einer Aufnahme:
 *   1. `anmelden(page)` — Admin per API im Kontext der Seite (Cookie gilt für Seite und
 *      `page.request`);
 *   2. Lücken der Demo-Daten füllen: `demoEinsatz(page)` und `fuelle(page, …)` (D3);
 *   3. `uhrAnhalten(page)` vor dem ersten `goto`;
 *   4. auf einen Inhaltsanker warten, nie auf `networkidle` (e2e/AGENTS.md, SSE);
 *   5. `fotografiere(locator, '<kapitel>', '<name>')` — hell und dunkel in einem Zug.
 */

export { expect };

/**
 * Das kopflose Chromium meldet `Notification.permission` als `'denied'`, auch mit der Berechtigung
 * `notifications`; die Kopfleiste zeigte dann in jedem Bild „Benachrichtigung blockiert“. Die
 * Aufnahmen zeigen den Zustand eines Geräts, auf dem die Benachrichtigung erlaubt ist. Gilt für
 * jede Seite des Kontexts; einen eigenen Kontext (`browser.newContext()`) deckt es nicht ab.
 */
export const test = basis.extend({
  context: async ({ context }, weiter) => {
    await context.addInitScript(() => {
      if (typeof Notification !== 'undefined') {
        Object.defineProperty(Notification, 'permission', {
          get: () => 'granted',
          configurable: true,
        });
      }
    });
    await weiter(context);
  },
});
export { KONTEXTE, type Kontext } from './kontexte';

/** `docs/anwender/` dieses Checkouts: relativ zur Datei, damit ein Worktree in sich schreibt. */
const ANWENDER = fileURLToPath(new URL('../../../docs/anwender/', import.meta.url));

/** Größte erlaubte Bilddatei, wie im Wächter (`hilfe/anwenderdoku.guard.test.ts`). */
const BILD_GRENZE = 300 * 1024;

/**
 * Was ein Bild nie zeigen soll: die Werkzeuge des Dev-Servers (TanStack-Devtools-Knopf). Gilt nur
 * während der Aufnahme (Playwright `style`), die Seite selbst bleibt unverändert.
 */
const AUFNAHME_STIL = '.tsqd-parent-container { display: none !important; }';

export type Modus = 'hell' | 'dunkel';

/**
 * Pfad eines Bildes in diesem Checkout: `docs/anwender/bilder/<kapitel>/<name>.png` (hell) bzw.
 * `<name>.dunkel.png` (dunkel). Das Kapitel verweist nur auf das helle; das dunkle gehört dazu.
 */
export function bildDatei(kapitel: string, name: string, modus: Modus = 'hell'): string {
  return join(ANWENDER, 'bilder', kapitel, `${name}${modus === 'dunkel' ? '.dunkel' : ''}.png`);
}

/** Wartet, bis die App den Modus angenommen und einmal gezeichnet hat. */
async function warteAufModus(seite: Page, modus: Modus) {
  const theme = modus === 'dunkel' ? 'dark' : 'light';
  await seite.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
  await seite.evaluate(
    () =>
      new Promise<void>((fertig) =>
        requestAnimationFrame(() => requestAnimationFrame(() => fertig())),
      ),
  );
}

/**
 * Wartet, bis keine Ein- oder Ausblendung von antd (rc-motion, `ant-zoom-appear`,
 * `ant-fade-leave` …) mehr läuft. `animations: 'disabled'` spult nur laufende Animationen vor;
 * in der Vorbereitung steht ein Dialog noch statisch auf `scale(0.2)` und käme in Fünftelgröße
 * ins Bild (LLH-1985: `auftrag-aufheben.png` 104×47 statt 520×231).
 */
async function warteAufRuhe(seite: Page) {
  await seite.waitForFunction(
    () =>
      !Array.from(
        document.querySelectorAll('[class*="-appear"], [class*="-enter"], [class*="-leave"]'),
      ).some((el) =>
        Array.from(el.classList).some((k) => /^ant-[a-z-]+-(appear|enter|leave)$/.test(k)),
      ),
  );
}

async function aufnehmen(ziel: Locator | Page, pfad: string) {
  await warteAufRuhe('goto' in ziel ? ziel : ziel.page());
  await ziel.screenshot({
    path: pfad,
    animations: 'disabled',
    caret: 'hide',
    scale: 'css',
    style: AUFNAHME_STIL,
  });
  const groesse = statSync(pfad).size;
  expect(
    groesse,
    `${pfad} wiegt ${Math.ceil(groesse / 1024)} KB, Grenze 300 KB`,
  ).toBeLessThanOrEqual(BILD_GRENZE);
}

/**
 * Fotografiert `ziel` (ein Element, sonst die sichtbare Seite) zweimal: hell als
 * `docs/anwender/bilder/<kapitel>/<name>.png`, dann dunkel als `<name>.dunkel.png`, und gibt den
 * Pfad des hellen zurück. Beide im selben Zustand: das Gerät steht auf „System“
 * (`playwright.doku.config.ts`), der Lauf schaltet nur die Systemfarbe um (`emulateMedia`), und
 * die App folgt live. Danach steht sie wieder hell.
 *
 * Rot, wenn es das Kapitel nicht gibt, der Name nicht der Form `[a-z0-9-]+` folgt oder ein Bild
 * über 300 KB wiegt (dann den Ausschnitt verkleinern: Maske, Liste oder Dialog statt ganzer Seite).
 */
export async function fotografiere(
  ziel: Locator | Page,
  kapitel: string,
  name: string,
): Promise<string> {
  expect(kapitel, 'Kapitel als Dateiname ohne .md').toMatch(/^[a-z0-9-]+$/);
  expect(name, 'Bildname aus Kleinbuchstaben, Ziffern und Bindestrich').toMatch(/^[a-z0-9-]+$/);
  expect(
    existsSync(join(ANWENDER, 'kapitel', `${kapitel}.md`)),
    `Kapitel docs/anwender/kapitel/${kapitel}.md fehlt`,
  ).toBe(true);
  const seite = 'goto' in ziel ? ziel : ziel.page();
  // Schriften nachgeladen (theme/schriften.ts lädt sie über die FontFace-API).
  await seite.evaluate(() => document.fonts.ready.then(() => undefined));
  const pfad = bildDatei(kapitel, name);
  mkdirSync(dirname(pfad), { recursive: true });
  await warteAufModus(seite, 'hell');
  await aufnehmen(ziel, pfad);
  await seite.emulateMedia({ colorScheme: 'dark' });
  try {
    await warteAufModus(seite, 'dunkel');
    await aufnehmen(ziel, bildDatei(kapitel, name, 'dunkel'));
  } finally {
    await seite.emulateMedia({ colorScheme: 'light' });
  }
  await warteAufModus(seite, 'hell');
  return pfad;
}

/**
 * Fotografiert die Skizze `docs/anwender/skizzen/<kapitel>/<name>.svg` als
 * `bilder/<kapitel>/skizze-<name>.png`, hell und dunkel (LLH-2273, `docs/anwender/AGENTS.md`,
 * „Skizzen“). Die Skizze färbt sich nur über die Rollen der App (`var(--lfh-…)`); sie wird darum
 * in die laufende App gesetzt, nicht in eine leere Seite: Rollen, Schriften und Modus sind dort
 * schon da, und `fotografiere` schaltet hell und dunkel wie bei jedem Bild. Die Hilfe braucht
 * keine Anmeldung. Gibt den Pfad des hellen Bildes zurück.
 */
export async function skizze(page: Page, kapitel: string, name: string): Promise<string> {
  expect(name, 'Skizzenname aus Kleinbuchstaben, Ziffern und Bindestrich').toMatch(/^[a-z0-9-]+$/);
  const quelle = join(ANWENDER, 'skizzen', kapitel, `${name}.svg`);
  expect(existsSync(quelle), `Skizze docs/anwender/skizzen/${kapitel}/${name}.svg fehlt`).toBe(
    true,
  );
  const svg = readFileSync(quelle, 'utf8');
  await page.goto('/hilfe');
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  await page.evaluate((inhalt) => {
    const rahmen = document.createElement('div');
    rahmen.dataset.lfh = 'doku-skizze';
    // Über der ganzen Seite, auf der Fläche der App; Breite gibt das SVG vor.
    rahmen.style.cssText =
      'position:fixed;inset:0 auto auto 0;z-index:2147483647;display:inline-block;' +
      'padding:24px;background:var(--lfh-flaeche);color:var(--lfh-text);' +
      'font-family:var(--lfh-schrift-text);line-height:0';
    rahmen.innerHTML = inhalt;
    document.body.append(rahmen);
  }, svg);
  const rahmen = page.locator('[data-lfh="doku-skizze"]');
  await expect(rahmen.locator('svg')).toBeVisible();
  return fotografiere(rahmen, kapitel, `skizze-${name}`);
}

/**
 * Meldet `konto` (Vorgabe: der Admin) per API im Kontext der Seite an. Danach sind Seite und
 * `page.request` angemeldet; das erste `goto` landet nicht auf der Anmeldeseite.
 */
export async function anmelden(
  page: Page,
  konto: Pick<Konto, 'benutzername' | 'passwort'> = { benutzername: ADMIN, passwort: ADMIN_PW },
) {
  const antwort = await page.request.post('/api/auth/login', {
    data: { benutzername: konto.benutzername, passwort: konto.passwort },
  });
  expect(antwort.ok(), `Anmeldung ${konto.benutzername}: ${antwort.status()}`).toBe(true);
}

/**
 * Eigener, als Admin angemeldeter API-Kontext, etwa für Füllungen in `beforeAll`. Der Aufrufer
 * räumt ihn mit `dispose()`.
 */
export async function apiAlsAdmin(): Promise<APIRequestContext> {
  const api = await request.newContext({ baseURL: test.info().project.use.baseURL });
  const antwort = await api.post('/api/auth/login', {
    data: { benutzername: ADMIN, passwort: ADMIN_PW },
  });
  expect(antwort.ok(), `Admin-Anmeldung: ${antwort.status()}`).toBe(true);
  return api;
}

export interface DemoEinsatz {
  id: number;
  bezeichnung: string;
  /** Zeitpunkt des Imports; die Szenariouhr legt die Demo-Ereignisse relativ dazu. */
  importiertAt: Date;
}

function apiVon(quelle: Page | APIRequestContext): APIRequestContext {
  return 'goto' in quelle ? quelle.request : quelle;
}

/** Der Übungseinsatz aus `POST /api/demo-data/starkregen` (eingespielt in `vorbereitung.ts`). */
export async function demoEinsatz(quelle: Page | APIRequestContext): Promise<DemoEinsatz> {
  const antwort = await apiVon(quelle).get('/api/demo-data');
  expect(antwort.ok(), `Demo-Daten: ${antwort.status()}`).toBe(true);
  const status = (await antwort.json()) as {
    lagen: {
      lage: string;
      importiert: boolean;
      import?: { einsatz_id: number; einsatz_bezeichnung: string; importiert_at: string };
    }[];
  };
  const lage = status.lagen.find((l) => l.lage === 'starkregen');
  expect(lage?.importiert && lage.import, 'Demo-Daten nicht eingespielt').toBeTruthy();
  const kopf = lage!.import!;
  return {
    id: kopf.einsatz_id,
    bezeichnung: kopf.einsatz_bezeichnung,
    // UTC ohne Zonenkennung (`YYYY-MM-DD HH:MM:SS`, crates/lifeline-fachmodule/src/demo/mod.rs).
    importiertAt: new Date(`${kopf.importiert_at.replace(' ', 'T')}Z`),
  };
}

/**
 * Füllt eine Lücke der Demo-Daten über die API (Design LFH-1127, D3) und gibt die Antwort zurück.
 * Rot mit Status und Text, wenn der Server ablehnt: eine still gescheiterte Füllung ergäbe ein
 * leeres Bild. Pfade wie im Frontend (`/api/incidents/<id>/…`).
 */
export async function fuelle<T = unknown>(
  quelle: Page | APIRequestContext,
  methode: 'post' | 'put' | 'patch' | 'delete',
  pfad: string,
  daten?: unknown,
): Promise<T> {
  const antwort = await apiVon(quelle)[methode](pfad, daten === undefined ? {} : { data: daten });
  expect(
    antwort.ok(),
    `${methode.toUpperCase()} ${pfad}: ${antwort.status()} ${await antwort.text()}`,
  ).toBe(true);
  const text = await antwort.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/**
 * Zeigt den Demo-Einsatz in der neuen Oberfläche: Schalter am angemeldeten Konto an, `aufnehmen`,
 * Schalter wieder aus, auch nach einem Fehler, denn alle übrigen Bilder zeigen die bisherige. Das
 * Wetter kommt ohne Warnung aus der Attrappe; ohne sie stünde „?“ an der Glocke.
 */
export async function mitNeuerOberflaeche(page: Page, aufnehmen: () => Promise<void>) {
  const { id } = (await (await page.request.get('/api/auth/me')).json()) as { id: number };
  await page.route('**/api/incidents/*/weather', (route) =>
    route.fulfill({
      json: {
        ort: { name: 'Musterstadt', kreis: 'Landkreis Musterland', land: 'Niedersachsen' },
        warnungen: { zustand: 'ok', abgerufen_at: new Date().toISOString(), daten: [] },
        vorhersage: { zustand: 'kein_ort' },
        aktuell: { zustand: 'kein_ort' },
      },
    }),
  );
  await fuelle(page, 'patch', `/api/users/${id}`, { neue_oberflaeche: true });
  try {
    await aufnehmen();
  } finally {
    await fuelle(page, 'patch', `/api/users/${id}`, { neue_oberflaeche: false });
  }
}

/** Einsatzort der Übungslage Starkregen als (lon, lat), wie in `crates/lifeline-fachmodule/src/demo/szenario.rs` (LLH-2316). */
const DEMO_EINSATZORT: [number, number] = [10.246, 50.954];

/**
 * Der verortete Einsatzort des Demo-Einsatzes als (lon, lat). Die Lage bringt ihn mit
 * (LLH-2316); nur wenn er fehlt, setzt der Lauf den Ort der Lage. Kein Kapitel überschreibt
 * oder löscht ihn (Regel „Daten:“ in `docs/anwender/AGENTS.md`, LLH-2513).
 */
export async function einsatzortDerLage(
  quelle: Page | APIRequestContext,
  einsatzId: number,
): Promise<[number, number]> {
  const pfad = `/api/incidents/${einsatzId}`;
  const antwort = await apiVon(quelle).get(pfad);
  expect(antwort.ok(), `Einsatz: ${antwort.status()}`).toBe(true);
  const einsatz = (await antwort.json()) as {
    einsatzort_lat?: number | null;
    einsatzort_lon?: number | null;
  };
  if (einsatz.einsatzort_lat != null && einsatz.einsatzort_lon != null) {
    return [einsatz.einsatzort_lon, einsatz.einsatzort_lat];
  }
  await fuelle(quelle, 'patch', pfad, {
    einsatzort_lat: DEMO_EINSATZORT[1],
    einsatzort_lon: DEMO_EINSATZORT[0],
  });
  return DEMO_EINSATZORT;
}

/**
 * Bezeichnung und Standort der eigenen Führungsstelle des Demo-Einsatzes (LFH-1181), nur wenn sie
 * fehlen. Eine Quelle für alle Kapitel, die sie zeigen (Einsatzdaten, Funkplan, Organigramm,
 * Lagekarte): der Lauf teilt eine Datenbank, und jedes Kapitel soll dieselbe Stelle
 * zeigen, gleich in welcher Reihenfolge die Kapitel laufen. Der ELW steht neben der Einsatzstelle.
 */
export async function fuehrungsstelleOrtFuellen(
  quelle: Page | APIRequestContext,
  einsatzId: number,
): Promise<void> {
  const pfad = `/api/incidents/${einsatzId}/command-post`;
  const fs = (await (await apiVon(quelle).get(pfad)).json()) as { bezeichnung?: string };
  if (fs.bezeichnung) return;
  await fuelle(quelle, 'patch', pfad, {
    art: 'mobil',
    bezeichnung: 'ELW 2 Musterstadt',
    standort_adresse: 'Musterstadt, Parkplatz Feuerwehrhaus Nord',
    standort_lat: 50.9531,
    standort_lon: 10.2452,
  });
}

/**
 * Wie weit ein nachgetragenes Eintreffen einer Einheit höchstens zurückliegt, in Minuten
 * (LLH-1913). Mit der Vorgabe des Demo-Einsatzes („12-h-Schicht Hochwasser“,
 * `crates/lifeline-fachmodule/src/demo/szenario.rs`: Wechsel 06:00 und 18:00, Mindestdauer 4 h, Vorwarnung 30 min) beginnt
 * die Einheit beim Eintreffen ihre Schicht selbst. Fällig ist sie zum ersten Wechsel ab
 * Eintreffen + 4 h, vorgewarnt 30 min davor, also frühestens 3 h 30 min nach dem Eintreffen.
 * Liegt das Eintreffen weiter zurück, stehen je nach Tageszeit des Laufs Zähler und Hinweis
 * „Ablösung fällig“ im Bild: die rechnet der Server mit seiner Uhr, `uhrAnhalten` hält nur die
 * des Browsers an. 180 min lassen dem Lauf eine halbe Stunde. Die Dauer „im Einsatz“ zählt ab
 * der Alarmierung; die darf weiter zurückliegen.
 */
export const EINTREFFEN_HOECHSTENS_VOR_MINUTEN = 180;

/**
 * Zeitpunkt eines nachgetragenen Eintreffens einer Einheit, `minuten` vor `jetzt`. Rot über
 * {@link EINTREFFEN_HOECHSTENS_VOR_MINUTEN}, auch für das Ziel einer Berichtigung.
 */
export function eintreffenVor(jetzt: Date, minuten: number): Date {
  expect(
    minuten,
    `Eintreffen vor höchstens ${EINTREFFEN_HOECHSTENS_VOR_MINUTEN} min, sonst hängt das Bild von der Tageszeit ab (LLH-1913)`,
  ).toBeLessThanOrEqual(EINTREFFEN_HOECHSTENS_VOR_MINUTEN);
  return new Date(jetzt.getTime() - minuten * 60_000);
}

/**
 * Hält die Browser-Uhr an (`page.clock.setFixedTime`), vor dem ersten `goto` aufrufen. Ohne
 * Zeitpunkt: die nächste volle Minute ab jetzt, also kurz nach dem Import und nach den eigenen
 * Füllungen (die der Server mit seiner Uhr stempelt; ein früherer Zeitpunkt zeigte sie in der
 * Zukunft). Timer laufen weiter, nur `Date` steht.
 *
 * Die Seite rechnet Zeiten nach der Serveruhr (`offline/serveruhr.ts`, LLH-2324/LLH-2417) und
 * misst sie am `Date`-Kopf jeder API-Antwort. Der trüge die echte Zeit und rechnete die angehaltene
 * Uhr auf sie zurück (LLH-2503). Im Bildlauf gilt deshalb die angehaltene Uhr auch als Serveruhr:
 * {@link angehalteneUhrAlsServeruhr} läuft vor jeder Seite und sofort in der offenen.
 */
export async function uhrAnhalten(page: Page, zeit?: Date): Promise<Date> {
  const jetzt = zeit ?? new Date(Math.ceil(Date.now() / 60_000) * 60_000);
  await page.clock.setFixedTime(jetzt);
  await page.addInitScript(angehalteneUhrAlsServeruhr);
  await page.evaluate(angehalteneUhrAlsServeruhr);
  return jetzt;
}

/**
 * Läuft in der Seite: der `Date`-Kopf jeder Antwort meldet die Uhr des Browsers. Der gemessene
 * Versatz bleibt so unter der Rauschgrenze der Serveruhr, und `serverJetzt()` ist die angehaltene
 * Uhr. Kein `page.route`: ein Umweg über Playwright überginge die eigenen Attrappen der
 * Bilder-Specs, die vor `uhrAnhalten` angemeldet sind. Den Kopf liest nur `serveruhr.ts`.
 */
function angehalteneUhrAlsServeruhr(): void {
  const w = window as unknown as { __lfhUhrAlsServeruhr?: boolean };
  if (w.__lfhUhrAlsServeruhr) return;
  w.__lfhUhrAlsServeruhr = true;
  const lesen = Headers.prototype.get;
  Headers.prototype.get = function (this: Headers, name: string): string | null {
    return name.toLowerCase() === 'date' ? new Date().toUTCString() : lesen.call(this, name);
  };
}

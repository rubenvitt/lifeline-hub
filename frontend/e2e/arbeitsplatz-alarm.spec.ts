import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

/**
 * Alarm einmal je Arbeitsplatz (LLH-2728, Epic LLH-2726 „Mehrere Bildschirme“): zwei Fenster
 * derselben Anmeldung, ein neuer Alarm. Nur der Browser zeigt zwei Fenster mit echtem Live-Strom,
 * Web Locks und BroadcastChannel zugleich. Wer den Ton spielt und wo die Alarmzeile steht, prüft
 * Vitest in `src/alarm/arbeitsplatzAlarm.test.tsx` und `src/arbeitsplatz/arbeitsplatz.test.tsx`.
 *
 * Der Ton wird gezählt, nicht gehört: Ein Ersatz für `AudioContext` zählt jeden gestarteten Ton
 * (Rechteckwelle; der stumme Einstiegstest ist eine Sinuswelle). Gesperrt steht er nur in einem
 * Fenster mit `tonGesperrt` (LLH-2678, lieber doppelt als stumm).
 */

declare global {
  interface Window {
    __lfhToene?: number[];
    /** Ton in diesem Fenster gesperrt (Autoplay), wie ohne Bediengeste (LLH-2678). */
    __lfhTonGesperrt?: boolean;
  }
}

function zaehleToene() {
  const toene: number[] = [];
  window.__lfhToene = toene;
  class ErsatzAudio {
    // Gesperrt: `resume()` antwortet nie, wie Chromium ohne Bediengeste.
    state = window.__lfhTonGesperrt ? 'suspended' : 'running';
    currentTime = 0;
    destination = {};
    resume() {
      return window.__lfhTonGesperrt ? new Promise<void>(() => {}) : Promise.resolve();
    }
    close() {
      return Promise.resolve();
    }
    createGain() {
      return { gain: { setValueAtTime() {} }, connect() {} };
    }
    createOscillator() {
      const osc = {
        type: 'sine',
        frequency: { value: 440 },
        connect() {},
        start() {
          if (osc.type === 'square') toene.push(osc.frequency.value);
        },
        stop() {},
      };
      return osc;
    }
  }
  Object.defineProperty(window, 'AudioContext', { value: ErsatzAudio, configurable: true });
}

async function addUebung(admin: Page, bezeichnung: string): Promise<string> {
  const angelegt = await admin.request.post('/api/incidents', {
    data: { bezeichnung, einsatzart: 'uebung' },
  });
  expect(angelegt.ok(), await angelegt.text()).toBe(true);
  return String(((await angelegt.json()) as { id: number }).id);
}

async function addS3(admin: Page, einsatzId: string): Promise<Konto> {
  const konto = await benutzerAnlegen(admin, 'fuehrungspersonal', 'E2E s3');
  await mitgliedEintragen(admin, einsatzId, konto.id, 'fuehrungspersonal');
  const stelle = await admin.request.put(`/api/incidents/${einsatzId}/members/${konto.id}`, {
    data: { einsatz_rolle: 'fuehrungspersonal', fuehrungsfunktion: 's3' },
  });
  expect(stelle.ok(), await stelle.text()).toBe(true);
  const schalter = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  await benachrichtigungenQuittieren(konto);
  return konto;
}

async function reportSofort(admin: Page, einsatzId: string, inhalt: string): Promise<void> {
  const gemeldet = await admin.request.post(`/api/incidents/${einsatzId}/reports`, {
    data: {
      absender: 'UHS Turnhalle',
      meldeweg: 'funk',
      inhalt,
      meldungsart: 'sofortmeldung',
      ereigniszeit: '2026-10-01 09:30:00',
    },
  });
  expect(gemeldet.ok(), await gemeldet.text()).toBe(true);
}

/**
 * Ein Fenster des Arbeitsplatzes, mit Live-Strom. `tonGesperrt`: Hier sperrt der Browser den Ton.
 * `friertEin`: Bekommt es die Sperre eines Tons, friert es ein, bevor es spielt; es hält die
 * Sperre und spielt nie. So nachgestellt, weil `Page.setWebLifecycleState` (CDP) Sperren-Rückrufe
 * weiterlaufen lässt und damit kein echtes Einfrieren zeigt.
 */
async function openFenster(
  kontext: BrowserContext,
  einsatzId: string,
  { tonGesperrt = false, friertEin = false } = {},
): Promise<Page> {
  const page = await kontext.newPage();
  if (tonGesperrt) {
    await page.addInitScript(() => {
      window.__lfhTonGesperrt = true;
    });
  }
  if (friertEin) {
    await page.addInitScript(() => {
      const locks = navigator.locks;
      const request = locks.request.bind(locks) as (...args: unknown[]) => Promise<unknown>;
      Object.defineProperty(locks, 'request', {
        configurable: true,
        value: (name: string, optionen: LockOptions, rueckruf: LockGrantedCallback<unknown>) =>
          name.includes(':ton:')
            ? request(name, optionen, (sperre: Lock | null) =>
                sperre ? new Promise(() => {}) : rueckruf(sperre),
              )
            : request(name, optionen, rueckruf),
      });
    });
  }
  const strom = page.waitForResponse(
    (r) => r.url().endsWith(`/api/incidents/${einsatzId}/live`) && r.status() === 200,
  );
  await page.goto(`/einsaetze/${einsatzId}/auftraege`);
  await strom;
  await expect(zeichen(page)).toHaveAccessibleName(/^Alarme, keiner offen/);
  return page;
}

const zeichen = (page: Page) =>
  page.locator('[data-lfh="ll-rahmen-kopf"]').getByRole('button', { name: /^Alarme/ });
const zeile = (page: Page) => page.locator('.ll-alarmzeile');
const toene = (page: Page) => page.evaluate(() => window.__lfhToene?.length ?? 0);

test('Zwei Fenster, ein Alarm: ein Ton, eine Alarmzeile; Gesehen gilt in beiden', async ({
  page: admin,
  browser,
}) => {
  await anmeldenAlsAdmin(admin, { startseite: false });
  const einsatzId = await addUebung(admin, `E2E Arbeitsplatz Alarm ${Date.now()}`);
  const konto = await addS3(admin, einsatzId);

  const kontext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await kontext.addInitScript(zaehleToene);
  const anmeldung = await kontext.newPage();
  await anmeldenAls(anmeldung, konto.benutzername, konto.passwort, { startseite: false });
  await anmeldung.close();
  const links = await openFenster(kontext, einsatzId);
  const rechts = await openFenster(kontext, einsatzId);
  // Links zuletzt bedient: dort steht die Zeile.
  await links.bringToFront();
  await links.keyboard.press('Shift');

  await reportSofort(admin, einsatzId, 'Turnhalle: Material kritisch');

  await expect(zeichen(links)).toHaveAccessibleName(/^Alarme, 1 offen/);
  await expect(zeichen(rechts)).toHaveAccessibleName(/^Alarme, 1 offen/);
  await expect(zeile(links)).toContainText('Material kritisch');
  // Beide haben den Alarm; einer klingt, einer zeigt die Zeile.
  await expect.poll(async () => (await toene(links)) + (await toene(rechts))).toBe(1);
  await expect(zeile(rechts)).toHaveCount(0);
  // oxlint-disable-next-line lfh/e2e-wartezeit -- kein zweiter Ton, auch nicht nach der Rückfall-Frist (LLH-2678)
  await rechts.waitForTimeout(2_000);
  expect((await toene(links)) + (await toene(rechts))).toBe(1);

  // Rechts gesehen (im Blatt): links geht die Zeile.
  await zeichen(rechts).click();
  const blatt = rechts.getByRole('complementary', { name: 'Alarme und Eingänge' });
  await expect(async () => {
    const gesehen = blatt.getByRole('button', { name: 'Gesehen' });
    if (await gesehen.count()) await gesehen.click({ timeout: 1_000 });
    await expect(zeile(links)).toHaveCount(0, { timeout: 1_000 });
  }).toPass();

  // Das Fenster mit dem Ton geht; der nächste Alarm klingt im verbliebenen.
  const mitTon = (await toene(links)) === 1 ? links : rechts;
  const bleibt = mitTon === links ? rechts : links;
  const vorher = await toene(bleibt);
  await mitTon.close();
  await reportSofort(admin, einsatzId, 'Sporthalle: Strom ausgefallen');
  await expect(zeile(bleibt)).toContainText('Strom ausgefallen');
  await expect.poll(() => toene(bleibt)).toBe(vorher + 1);
  await kontext.close();
});

/** Eine angemeldete S3 mit eigenem Einsatz in einem frischen Browser, Töne gezählt. */
async function arbeitsplatz(admin: Page, browser: Browser, bezeichnung: string) {
  await anmeldenAlsAdmin(admin, { startseite: false });
  const einsatzId = await addUebung(admin, `${bezeichnung} ${Date.now()}`);
  const konto = await addS3(admin, einsatzId);
  const kontext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await kontext.addInitScript(zaehleToene);
  const anmeldung = await kontext.newPage();
  await anmeldenAls(anmeldung, konto.benutzername, konto.passwort, { startseite: false });
  await anmeldung.close();
  return { einsatzId, kontext };
}

// LLH-2678: Lieber doppelt als stumm. Das zuletzt bediente Fenster bekäme den Vortritt; kann es
// nicht rufen, ruft das andere.
test('Ton im zuletzt bedienten Fenster gesperrt: das andere ruft', async ({
  page: admin,
  browser,
}) => {
  const { einsatzId, kontext } = await arbeitsplatz(admin, browser, 'E2E Ton gesperrt');
  const gesperrt = await openFenster(kontext, einsatzId, { tonGesperrt: true });
  const frei = await openFenster(kontext, einsatzId);
  await gesperrt.bringToFront();
  await gesperrt.keyboard.press('Shift');

  await reportSofort(admin, einsatzId, 'Turnhalle: Material kritisch');

  await expect(zeile(gesperrt)).toContainText('Material kritisch');
  await expect.poll(() => toene(frei)).toBe(1);
  expect(await toene(gesperrt)).toBe(0);
  await kontext.close();
});

test('Rufendes Fenster friert ein, bevor es spielt: das andere ruft', async ({
  page: admin,
  browser,
}) => {
  const { einsatzId, kontext } = await arbeitsplatz(admin, browser, 'E2E Fenster eingefroren');
  const eingefroren = await openFenster(kontext, einsatzId, { friertEin: true });
  const wach = await openFenster(kontext, einsatzId);
  await eingefroren.bringToFront();
  await eingefroren.keyboard.press('Shift');

  await reportSofort(admin, einsatzId, 'Sporthalle: Strom ausgefallen');

  await expect(zeile(eingefroren)).toContainText('Strom ausgefallen');
  await expect.poll(() => toene(wach)).toBe(1);
  expect(await toene(eingefroren)).toBe(0);
  await kontext.close();
});

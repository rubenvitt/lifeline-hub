import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  finishRedeem,
  generateKey,
  prepareRedeem,
  signRequest,
} from '../../docs/api/clients/typescript/machineClient';
import { bereiteMessungVor, ladeInUmstaenden, pruefeRueckfrage, sammle } from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Ungeprüfte Eingänge auf der Seite „Meldungen“, vom Fremdsystem bis zur Meldung: eingereicht über die
// öffentliche API mit einem echten Zugang. Was in welcher Gruppe steht und wie jeder Fall heißt, prüft
// Vitest (`src/lebenslinie/meldungen/VorschlagAkte.test.tsx`).

/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;
const HOECHSTENS = 300;

type Konto = { benutzername: string; passwort: string };
interface Eingang {
  text: string;
  sender_id: string;
  sender_name?: string;
  sent_at?: string;
}
let konten: [Konto, Konto];
let masse: string;
let zuZweit: string;
let flut: string;
/** Reicht als Fremdsystem in den Einsatz ein, für den der Zugang gerade freigegeben ist. */
let reicheEin: (e: Eingang) => Promise<void>;
let gibFrei: (id: string) => Promise<void>;

const FREMD =
  'x'.repeat(180) + '\n\n' + 'Brücke gesperrt, Umleitung über die Nordseite. '.repeat(12).trim();

test.beforeAll(async ({ browser, baseURL }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const send = async (art: 'post' | 'put' | 'patch', pfad: string, data: object = {}) => {
    const r = await page.request[art](pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return r.json();
  };
  const addKonto = async () => {
    const neu = await benutzerAnlegen(page, 'fuehrungskraft');
    await send('patch', `/api/users/${neu.id}`, { neue_oberflaeche: true });
    return neu;
  };
  const [eins, zwei] = [await addKonto(), await addKonto()];
  const addUebung = async (bezeichnung: string) => {
    const { id } = await send('post', '/api/incidents', { bezeichnung, einsatzart: 'uebung' });
    for (const k of [eins, zwei])
      await mitgliedEintragen(page, String(id), k.id, 'fuehrungspersonal');
    return String(id);
  };

  const { code, zugang: anbindung } = await send('post', '/api/admin/integrations', {
    name: `Meshbrücke Hafen ${Date.now() % 1000}`,
    scopes: ['meldungen:write'],
  });
  const schluessel = await generateKey();
  const { derivation, request } = await prepareRedeem(code, schluessel);
  const eingeloest = await send('post', '/api/v1/access/redeem', request);
  const zugang = await finishRedeem(derivation, schluessel, baseURL!, eingeloest);
  let nr = 0;
  reicheEin = async ({ text, sent_at, ...absender }) => {
    const pfad = '/api/v1/report-suggestions';
    const body = JSON.stringify({
      text,
      sent_at,
      external_id: `e2e-${Date.now()}-${++nr}`,
      source: { adapter: 'meshtastic', signed: false, ...absender },
    });
    const authorization = await signRequest(
      zugang,
      'POST',
      pfad,
      new TextEncoder().encode(body),
      Math.floor(Date.now() / 1000),
      `e2e-eingang-${Date.now()}-${nr}`,
    );
    const r = await page.request.post(pfad, {
      data: body,
      headers: { authorization, 'content-type': 'application/json' },
    });
    expect(r.ok(), await r.text()).toBe(true);
  };
  gibFrei = async (id) => {
    await send('put', `/api/incidents/${id}/integrations/${anbindung.id}/grant`);
  };

  masse = await addUebung('Übung Eingänge');
  zuZweit = await addUebung('Übung zu zweit');
  flut = await addUebung('Übung Flut');
  await send('post', `/api/incidents/${masse}/reports`, {
    absender: 'Florian Nord 11-1',
    inhalt: 'Straße am Hafen ist überflutet.',
    meldeweg: 'funk',
    ereigniszeit: new Date(Date.now() - 600_000).toISOString(),
  });
  for (const k of [eins, zwei]) await benachrichtigungenQuittieren(k);
  konten = [eins, zwei];
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

const seite = (id: string, ziel = 'meldungen') => `/einsaetze/${id}/${ziel}`;
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
/** Gleich nach dem Öffnen nimmt der Fuß noch keinen Druck an. */
// oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
const liesKurz = (page: Page) => page.waitForTimeout(600);
const melde = async (page: Page, konto: Konto) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
};
const gruppe = (page: Page) => page.getByRole('region', { name: /^Nicht geprüft/ });

test('ein Eingang passt in jede Hand, auch mit fremdem Namen und langem Text', async ({ page }) => {
  test.slow();
  await gibFrei(masse);
  await reicheEin({
    text: 'Brauchen Trinkwasser am Deich.',
    sender_id: '!a1b2',
    sender_name: 'Nord-1',
  });
  await reicheEin({ text: FREMD, sender_id: '!c3d4', sender_name: 'Einsatzleitung '.repeat(20) });
  await melde(page, konten[0]);
  for (const [hand, breite, fenster] of [
    ['hand', 390, null],
    ['hand', 390, { width: 360, height: 800 }],
    ['handschuh', 390, null],
    ['handschuh', 844, null],
    ['maus', 1440, null],
  ] as const) {
    const name = `${fenster?.width ?? breite}-${hand}`;
    const umstaende = { hand, licht: 'tag', breite } as const;
    const messe = async () => {
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
      if (!fenster)
        await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);
    };
    await test.step(name, async () => {
      await ladeInUmstaenden(page, seite(masse), umstaende);
      if (fenster) await page.setViewportSize(fenster);
      await expect(gruppe(page).getByRole('button')).toHaveCount(3);
      if (hand === 'hand') {
        const oben = await page
          .locator('.ll-zeilen-zeile')
          .first()
          .evaluate((e) => Math.round(e.getBoundingClientRect().top));
        expect(oben).toBeLessThanOrEqual(HOECHSTENS);
      }
      await bild(page, `liste-${name}`);
      await messe();
      await pruefeRueckfrage(page, gruppe(page).getByRole('button', { name: /^Alle 2 von/ }));
      await expect(page.getByText('2 Eingänge von', { exact: false })).toBeInViewport();
      await bild(page, `alle-${name}`);
      await messe();
      await page.getByRole('button', { name: 'Behalten' }).click();
      for (const [was, zeile] of [
        ['kurz', /Trinkwasser/],
        ['lang', /Einsatzleitung/],
      ] as const) {
        await gruppe(page).getByRole('button', { name: zeile }).click();
        const akte = page.getByRole('complementary');
        const tasten = page.locator('.ll-akte-fuss button');
        await expect(tasten).toHaveText(['Als Meldung übernehmen', 'Verwerfen']);
        await bild(page, `akte-${was}-${name}`);
        await messe();
        for (const taste of await tasten.all()) await expect(taste).toBeInViewport({ ratio: 1 });
        await akte.getByRole('button', { name: 'Verwerfen' }).click();
        await expect(page.getByText('Er lässt sich danach nicht mehr')).toBeInViewport({
          ratio: 1,
        });
        await expect(akte.getByRole('button', { name: 'Behalten' })).toBeInViewport({ ratio: 1 });
        await bild(page, `frage-${was}-${name}`);
        await messe();
        await akte.getByRole('button', { name: 'Behalten' }).click();
        await akte.getByRole('button', { name: /^(‹ )?(zurück|Schließen)$/ }).click();
      }
    });
  }
});

test('zwei prüfen denselben: Der Zweite sieht, was der Erste tat, und es bleibt bei einer Meldung', async ({
  page,
  browser,
}) => {
  await gibFrei(zuZweit);
  await reicheEin({
    text: 'Drei Personen auf dem Dach.',
    sender_id: '!e5f6',
    sender_name: 'Süd-3',
  });
  await reicheEin({ text: 'Boot wird gebraucht.', sender_id: '!e5f7', sender_name: 'Süd-4' });
  const anderer = await browser.newContext();
  const zweite = await anderer.newPage();
  await melde(page, konten[0]);
  await melde(zweite, konten[1]);
  for (const p of [page, zweite])
    await ladeInUmstaenden(p, seite(zuZweit), { hand: 'hand', licht: 'tag', breite: 390 });
  await page.getByRole('button', { name: /auf dem Dach/ }).click();
  await zweite.getByRole('button', { name: /auf dem Dach/ }).click();
  await liesKurz(page);
  // Zwei Griffe wie bisher: die Zeile, dann „Als Meldung übernehmen“.
  await page.getByRole('button', { name: 'Als Meldung übernehmen' }).click();
  await expect(page.getByRole('complementary', { name: 'Süd-3', exact: true })).toBeVisible();
  await bild(page, 'uebernommen-390');
  await expect(zweite.getByText(/Schon übernommen, steht als Nr\. \d+ da\./)).toBeVisible();
  await bild(zweite, 'schon-uebernommen-390');
  await liesKurz(zweite);
  await zweite.getByRole('button', { name: /^Nr\. \d+ öffnen$/ }).click();
  await expect(zweite.getByRole('complementary', { name: 'Süd-3', exact: true })).toBeVisible();

  // Nach „Gelesen“ geht es mit dem nächsten Eingang weiter.
  await liesKurz(page);
  await page.getByRole('button', { name: 'Gelesen, nächste' }).click();
  await expect(page.getByRole('complementary', { name: 'Knoten „Süd-4“' })).toBeVisible();
  await bild(page, 'naechster-390');
  await page.getByRole('button', { name: 'zurück', exact: true }).click();
  await zweite.getByRole('button', { name: 'zurück', exact: true }).click();
  await zweite.getByRole('button', { name: /Boot wird/ }).click();
  await page.getByRole('button', { name: /Boot wird/ }).click();
  await liesKurz(page);
  await page.getByRole('button', { name: 'Verwerfen' }).click();
  await liesKurz(page);
  await page.locator('.ll-rueckfrage-frage').getByRole('button', { name: 'Verwerfen' }).click();
  await expect(page.getByRole('complementary')).toHaveCount(0);
  await expect(zweite.getByText(/Eine Meldung dazu wurde nicht gefunden\./)).toBeVisible();
  await expect(zweite.getByText('Boot wird gebraucht.')).toBeVisible();
  await bild(zweite, 'verworfen-390');
  const meldungen = await page.request.get(`/api/incidents/${zuZweit}/reports`);
  expect(((await meldungen.json()) as unknown[]).length).toBe(1);
  await anderer.close();
});

test('eine Flut lässt „Neu“ im Bild, und „Alle verwerfen“ nimmt nur mit, was beim Fragen dastand', async ({
  page,
}) => {
  await gibFrei(flut);
  for (let i = 1; i <= 6; i++)
    await reicheEin({ text: `Test ${i}`, sender_id: '!0001', sender_name: 'West-1' });
  await melde(page, konten[0]);
  const neu = await page.request.post(`/api/incidents/${flut}/reports`, {
    data: {
      absender: 'Trupp Hafen',
      inhalt: 'Kai ist gesperrt.',
      meldeweg: 'funk',
      ereigniszeit: new Date(Date.now() - 60_000).toISOString(),
    },
  });
  expect(neu.ok(), await neu.text()).toBe(true);
  await ladeInUmstaenden(page, seite(flut), { hand: 'hand', licht: 'tag', breite: 390 });
  await expect(gruppe(page).locator('.ll-zeilen-zeile')).toHaveCount(3);
  await bild(page, 'flut-390-hand');
  for (const name of [/^Alle 6 von/, /Trupp Hafen/])
    await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: '3 weitere zeigen' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /Test 4/ })).toBeFocused();
  await bild(page, 'flut-offen-390-hand');
  await page.getByRole('button', { name: 'Nur drei zeigen' }).click();
  await ladeInUmstaenden(page, seite(flut), { hand: 'handschuh', licht: 'tag', breite: 390 });
  await bild(page, 'flut-390-handschuh');
  await page.getByRole('button', { name: /^Alle 6 von/ }).click();
  await reicheEin({ text: 'Doch ein Notfall', sender_id: '!0002', sender_name: 'West-2' });
  await expect(page.getByRole('button', { name: '4 weitere zeigen' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(/^6 Eingänge von/);
  await liesKurz(page);
  await page
    .locator('.ll-rueckfrage-frage')
    .getByRole('button', { name: /^Alle 6 von/ })
    .click();
  await expect(gruppe(page).locator('.ll-zeilen-zeile')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Doch ein Notfall/ })).toBeVisible();
  await expect(page.getByText(/^6 Eingänge von .+ verworfen$/).first()).toBeVisible();
  await bild(page, 'flut-verworfen-390-handschuh');
});

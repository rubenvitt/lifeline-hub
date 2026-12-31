import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  KOPF_BEI_360,
  ladeInUmstaenden,
  messeSeite,
  pruefeRueckfrage,
  sammle,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Die Sicht „Lage“ auf der Seite der Meldungen (`/lagemeldungen`) im echten Browser: Maße, einarbeiten
// mit einem Griff, die Rückfrage für alle, Text und Ort ändern, und die Seite für jemanden, der nur die
// Lagemeldungen lesen darf. Regeln und Texte prüft Vitest (`src/lebenslinie/meldungen/Lage*.test.tsx`).

const HOECHSTENS = 300;
/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;

type Konto = { id: number; benutzername: string; passwort: string };
let konto: Konto;
let nurLage: Konto;
let masse: string;
let leer: string;
let anlegen: (bezeichnung: string) => Promise<string>;
let bringeInDieLage: (
  id: string,
  vor: number,
  absender: string,
  inhalt: string,
  lage?: { text?: string; ort?: string; lat?: number; lon?: number },
) => Promise<number>;
let besprich: (id: string, vor: number) => Promise<void>;
let arbeiteEin: (id: string, meldungId: number) => Promise<void>;

const LANG =
  'Deich auf 40 m unterspült, Sandsäcke halten. Zufahrt nur über die Nordseite, Pumpe läuft durch, Ablösung um 1800 nötig.';
const vorMinuten = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  const send = async (art: 'post' | 'put' | 'patch', pfad: string, data: object = {}) => {
    const r = await page.request[art](pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return r.status() === 204 ? null : r.json();
  };
  await anmeldenAlsAdmin(page, { startseite: false });
  const addKonto = async () => {
    const neu = await benutzerAnlegen(page, 'fuehrungskraft');
    await send('patch', `/api/users/${neu.id}`, { neue_oberflaeche: true });
    return neu;
  };
  konto = await addKonto();
  const ohneMeldungen = await benutzerAnlegen(page, 'beobachter');
  await send('patch', `/api/users/${ohneMeldungen.id}`, { neue_oberflaeche: true });
  nurLage = ohneMeldungen;
  const rolle = (await send('post', '/api/incident-roles', {
    name: `Lage ${Date.now() % 100000}`,
    permissions: ['module:lagemeldungen:read', 'module:lagemeldungen:write'],
  })) as { id: number };
  anlegen = async (bezeichnung) => {
    const { id } = await send('post', '/api/incidents', { bezeichnung, einsatzart: 'uebung' });
    await mitgliedEintragen(page, String(id), konto.id, 'fuehrungspersonal');
    await send('put', `/api/incidents/${id}/members/${nurLage.id}`, { rolle_id: rolle.id });
    return String(id);
  };
  bringeInDieLage = async (id, vor, absender, inhalt, lage = {}) => {
    const m = await send('post', `/api/incidents/${id}/reports`, {
      absender,
      inhalt,
      meldeweg: 'funk',
      meldungsart: 'rueckmeldung',
      ereigniszeit: vorMinuten(vor),
    });
    await send('post', `/api/incidents/${id}/reports/${m.id}/situation-relevant`, lage);
    return m.id;
  };
  arbeiteEin = async (id, meldungId) =>
    void (await send('post', `/api/incidents/${id}/reports/${meldungId}/situation-seen`));
  besprich = async (id, vor) =>
    void (await send('post', `/api/incidents/${id}/briefings`, {
      entschluss: 'Lage unverändert',
      abgehalten_at: vorMinuten(vor),
    }));

  masse = await anlegen('Übung Lage');
  leer = await anlegen('Übung ohne Lage');
  await bringeInDieLage(masse, 50, 'Abschnitt Deich', LANG, {
    text: LANG,
    ort: 'Deich Nord, Kilometer 4',
    lat: 53.54,
    lon: 9.99,
  });
  await bringeInDieLage(masse, 40, 'Florian Nord 11-1', 'Straße am Hafen auf 200 m überflutet.');
  await bringeInDieLage(masse, 20, 'Betreuungsgruppe', 'Halle ist bezogen, 34 registriert.', {
    text: 'Notunterkunft Turnhalle belegt: 34 Personen',
    ort: 'Turnhalle Mühlbachweg',
  });
  const fertig = await bringeInDieLage(masse, 70, 'Trupp Süd', 'Pumpe steht am Schöpfwerk.');
  await arbeiteEin(masse, fertig);
  await benachrichtigungenQuittieren(konto);
  await benachrichtigungenQuittieren(nurLage);
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

const seite = (id: string, ziel = 'lagemeldungen') => `/einsaetze/${id}/${ziel}`;
const zeilen = (page: Page) => page.locator('.ll-zeilen-zeile');
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/lage-${name}.png` });
};
const melde = async (page: Page, wer: Konto) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, wer.benutzername, wer.passwort, { startseite: false });
};
/** Gleich nach dem Öffnen nimmt der Fuß noch keinen Druck an: So lange braucht der erste Blick. */
// oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
const liesKurz = (page: Page) => page.waitForTimeout(600);
const expectBefundfrei = async (page: Page, umstaende: Umstaende) =>
  expect
    .poll(async () =>
      (await sammle(page, umstaende)).befunde.filter(
        (b) => umstaende.breite !== 360 || !KOPF_BEI_360.test(b),
      ),
    )
    .toEqual([]);

for (const { hand, licht, breite } of [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'hand', licht: 'daemmerung', breite: 390 },
  { hand: 'handschuh', licht: 'daemmerung', breite: 390 },
  { hand: 'handschuh', licht: 'daemmerung', breite: 844 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
  { hand: 'maus', licht: 'daemmerung', breite: 1440 },
] satisfies Umstaende[])
  test(`Maße der Sicht „Lage“: ${breite}, ${hand}, ${licht}`, async ({ page }) => {
    const umstaende = { hand, licht, breite } as const;
    const name = `${breite}-${hand}-${licht}`;
    await melde(page, konto);
    await ladeInUmstaenden(page, seite(masse), umstaende);
    await expect(zeilen(page)).toHaveCount(4);
    await bild(page, `liste-${name}`);
    await messeSeite(page, umstaende, 'Lage');

    await pruefeRueckfrage(page, page.getByRole('button', { name: 'Bis hier eingearbeitet' }));
    await expect(page.getByText('3 Lagemeldungen als eingearbeitet eintragen?')).toBeInViewport();
    await bild(page, `bis-hier-${name}`);
    await expectBefundfrei(page, umstaende);
    await page.getByRole('button', { name: 'Abbrechen' }).click();

    await page.getByRole('button', { name: /Zeit, Ort, Quelle/ }).click();
    const zeitraum = page.getByRole('radiogroup', { name: 'Zeitraum' });
    await zeitraum.getByRole('radio', { name: 'Von, bis' }).click();
    await expect(page.getByRole('textbox', { name: 'Von' })).toBeVisible();
    await bild(page, `eingrenzen-${name}`);
    await expectBefundfrei(page, umstaende);

    await zeilen(page).first().click();
    const akte = page.getByRole('complementary', { name: 'Abschnitt Deich' });
    await expect(akte.getByRole('list', { name: 'Verlauf' })).toBeVisible();
    await bild(page, `akte-${name}`);
    await expectBefundfrei(page, umstaende);
    await akte.getByText('Text und Ort ändern').click();
    await expect(akte.getByRole('textbox', { name: 'Text für die Lage' })).toHaveValue(LANG);
    await akte.getByRole('button', { name: 'Ändern', exact: true }).scrollIntoViewIfNeeded();
    await bild(page, `aendern-${name}`);
    await expectBefundfrei(page, umstaende);
  });

test('die erste Zeile steht hoch im Bild, nichts rollt seitwärts, auch bei 360 px', async ({
  page,
}) => {
  await melde(page, konto);
  for (const [breite, hoehe] of [
    [390, 844],
    [360, 800],
  ])
    await test.step(`${breite}`, async () => {
      await ladeInUmstaenden(page, seite(masse), {
        hand: 'hand',
        licht: 'daemmerung',
        breite: 390,
      });
      await page.setViewportSize({ width: breite, height: hoehe });
      await expect(zeilen(page).first()).toBeVisible();
      const messe = () =>
        page.evaluate(() => ({
          oben: document.querySelector('.ll-zeilen-zeile')!.getBoundingClientRect().top,
          ueber: document.documentElement.scrollWidth - innerWidth,
        }));
      const { oben, ueber } = await messe();
      if (BILDER) console.log(`erste Zeile ${breite}: ${Math.round(oben)} px`);
      expect.soft(oben).toBeLessThanOrEqual(HOECHSTENS);
      expect(ueber).toBeLessThanOrEqual(0);
      await bild(page, `erste-${breite}`);
      await page.getByRole('button', { name: /Zeit, Ort, Quelle/ }).click();
      await zeilen(page).first().click();
      await page.getByText('Text und Ort ändern').click();
      await expect(page.getByRole('textbox', { name: 'Text für die Lage' })).toBeVisible();
      expect((await messe()).ueber).toBeLessThanOrEqual(0);
      await bild(page, `akte-${breite}-aendern`);
    });
});

for (const [breite, hand] of [
  [390, 'handschuh'],
  [1440, 'maus'],
] as const)
  test(`drei einarbeiten: ein Griff je Meldung, ein Doppeltipp trägt nur eine ein: ${breite}`, async ({
    page,
  }) => {
    const id = await anlegen(`Übung Einarbeiten ${breite}`);
    await bringeInDieLage(id, 30, 'Trupp Eins', 'Erste Meldung.');
    await bringeInDieLage(id, 20, 'Trupp Zwei', 'Zweite Meldung.');
    await bringeInDieLage(id, 10, 'Trupp Drei', 'Dritte Meldung.');
    await melde(page, konto);
    await ladeInUmstaenden(page, seite(id), { hand, licht: 'daemmerung', breite });
    await page.getByRole('button', { name: /Trupp Eins/ }).click();
    await liesKurz(page);
    await page.getByRole('button', { name: 'Eingearbeitet, nächste' }).dblclick();
    await expect(page.getByRole('complementary', { name: 'Trupp Zwei' })).toBeVisible();
    await liesKurz(page);
    await expect(page.getByRole('complementary', { name: 'Trupp Zwei' })).toBeVisible();
    await page.getByRole('button', { name: 'Eingearbeitet, nächste' }).click();
    await expect(page.getByRole('complementary', { name: 'Trupp Drei' })).toBeVisible();
    await liesKurz(page);
    await page.getByRole('button', { name: 'Eingearbeitet', exact: true }).click();
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expect(page).toHaveURL(/\/lagemeldungen$/);
    await expect(page.getByRole('region', { name: /^In der Lage/ })).toContainText('Trupp Drei');
    await bild(page, `eingearbeitet-${breite}`);
    // Gelesen hat sie damit niemand.
    await page.goto(seite(id, 'meldungen'));
    await expect(page.getByRole('region', { name: /^Neu/ }).getByRole('button')).toHaveCount(3);
  });

test('„Bis hier eingearbeitet“ lässt offen, was nach der Frage kam', async ({ page }) => {
  const id = await anlegen('Übung Bis hier');
  await bringeInDieLage(id, 30, 'Trupp Eins', 'Erste Meldung.');
  await bringeInDieLage(id, 20, 'Trupp Zwei', 'Zweite Meldung.');
  await melde(page, konto);
  await ladeInUmstaenden(page, seite(id), { hand: 'hand', licht: 'daemmerung', breite: 390 });
  const taste = page.getByRole('button', { name: 'Bis hier eingearbeitet' });
  await taste.click();
  await bringeInDieLage(id, 5, 'Trupp Drei', 'Kam dazwischen.');
  const offen = page.getByRole('region', { name: /^Noch einarbeiten/ });
  // Der Zeiger steht auf der Liste: Die dritte zählt schon, wartet aber noch.
  await expect(offen.getByRole('heading')).toHaveText('Noch einarbeiten 3');
  await expect(zeilen(page)).toHaveCount(2);
  await expect(page.getByRole('button', { name: '1 neue Lagemeldung' })).toBeVisible();
  await liesKurz(page);
  await taste.click();
  await expect(offen.locator('.ll-zeilen-zeile')).toHaveCount(1);
  await expect(offen).toContainText('Trupp Drei');
  await bild(page, 'bis-hier-danach');
});

test('Text und Ort einer übernommenen Meldung ändern', async ({ page }) => {
  const id = await anlegen('Übung Ändern');
  const m = await bringeInDieLage(id, 30, 'Trupp Eins', 'Wortlaut am Funk.', {
    text: 'Deich hält',
  });
  await arbeiteEin(id, m);
  await melde(page, konto);
  await ladeInUmstaenden(page, seite(id, `lagemeldungen?meldung=${m}`), {
    hand: 'hand',
    licht: 'daemmerung',
    breite: 390,
  });
  const akte = page.getByRole('complementary', { name: 'Trupp Eins' });
  await akte.getByText('Text und Ort ändern').click();
  await akte.getByRole('textbox', { name: 'Text für die Lage' }).fill('Deich bricht');
  await akte.getByRole('textbox', { name: 'Ort' }).fill('Deich Nord');
  await expect(akte).toContainText('Mit neuem Text ist sie wieder einzuarbeiten.');
  await akte.getByRole('button', { name: 'Ändern', exact: true }).click();
  await expect(akte.getByText('Noch nicht eingearbeitet.')).toBeVisible();
  await expect(akte.locator('.ll-meldung-wortlaut')).toHaveText('Deich bricht');
  await expect(akte.getByRole('region', { name: 'In der Lage' })).toContainText('Deich Nord');
  await expect(akte.getByRole('region', { name: 'In der Lage' })).toContainText(
    'Wortlaut am Funk.',
  );
  await bild(page, 'geaendert-390');
});

test('unter „Seit letzter Lagebesprechung“ fehlt ein Nachtrag nicht still', async ({ page }) => {
  const id = await anlegen('Übung Nachtrag');
  await besprich(id, 5);
  await bringeInDieLage(id, 20, 'Trupp Eins', 'Deich Unterstadt hält.');
  await bringeInDieLage(id, 2, 'Trupp Zwei', 'Pegel Mühlbach steigt.');
  await melde(page, konto);
  for (const [breite, hand] of [
    [390, 'hand'],
    [1440, 'maus'],
  ] as const) {
    const umstaende = { hand, licht: 'daemmerung', breite } as const;
    await ladeInUmstaenden(page, seite(id), umstaende);
    await page.getByRole('button', { name: /Zeit, Ort, Quelle/ }).click();
    await page.getByRole('radio', { name: 'Seit letzter Lagebesprechung' }).click();
    await expect(zeilen(page)).toHaveCount(1);
    await expect(page.getByText(/^1 Nachtrag fehlt hier/)).toBeInViewport({ ratio: 1 });
    await bild(page, `nachtrag-${breite}`);
    await expectBefundfrei(page, umstaende);
    await page.getByRole('button', { name: 'Nachtrag zeigen' }).click();
    await expect(zeilen(page)).toHaveCount(2);
  }
});

test('wer nur die Lagemeldungen darf, arbeitet hier und bekommt nichts abgewiesen', async ({
  page,
}) => {
  const abgewiesen: string[] = [];
  page.on('response', (r) => {
    if (r.status() === 403) abgewiesen.push(r.url());
  });
  await melde(page, nurLage);
  for (const [breite, hand] of [
    [390, 'hand'],
    [360, 'hand'],
    [390, 'handschuh'],
    [1440, 'maus'],
  ] as const) {
    const umstaende = { hand, licht: 'daemmerung', breite } as const;
    await ladeInUmstaenden(page, seite(masse), umstaende);
    await expect(zeilen(page)).toHaveCount(4);
    await bild(page, `nur-lage-liste-${breite}-${hand}`);
    await expectBefundfrei(page, umstaende);
    await zeilen(page).first().click();
    const akte = page.getByRole('complementary', { name: 'Abschnitt Deich' });
    await expect(akte.getByRole('button', { name: 'Eingearbeitet, nächste' })).toBeVisible();
    await bild(page, `nur-lage-akte-${breite}-${hand}`);
    await expectBefundfrei(page, umstaende);
  }
  expect(abgewiesen.filter((url) => /reports|report-suggestions/.test(url))).toEqual([]);
});

test('ohne eine einzige steht da, wie eine hierher kommt', async ({ page }) => {
  await melde(page, konto);
  for (const [breite, hand] of [
    [390, 'hand'],
    [1440, 'maus'],
  ] as const) {
    await ladeInUmstaenden(page, seite(leer), { hand, licht: 'daemmerung', breite });
    await expect(page.getByText(/^Noch keine Meldung in der Lage\./)).toBeVisible();
    await bild(page, `leer-${breite}`);
  }
});

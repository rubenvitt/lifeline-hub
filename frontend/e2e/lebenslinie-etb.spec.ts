import { mkdirSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  drueckeBis,
  KOPF_BEI_360,
  ladeInUmstaenden,
  liesKurz,
  messeSeite,
  messeStand,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Das Tagebuch des neuen Rahmens (`src/lebenslinie/etb/`) im echten Browser: Maße in jeder Hand, wie viel
// vom Strom zu sehen ist, die Sprünge und der Rückweg. Was in einer Zeile steht und wie jeder Zustand
// heißt, prüft Vitest.

/** Der erste Eintrag im Bild beginnt höchstens so weit unter dem oberen Rand (Handy, Finger). */
const HOECHSTENS = 300;
/** `BILDER=<Ordner>` legt von jedem gemessenen Stand ein Bild ab. */
const BILDER = process.env.BILDER;

const TEXTE = [
  'Pegel Hafenbrücke 3,10 m, steigt weiter um etwa 5 cm je Stunde.',
  'Sandsäcke am Deich Nord sind bis zur Krone verlegt, Abschnitt meldet dicht. Zwei Trupps bleiben zur Kontrolle, Ablösung ist für den Abend angefragt.',
  'Aggregat läuft.',
  'Zufahrt zur Verletztensammelstelle nur noch über die Nordseite. Zwei Fahrzeuge stehen fest, Besatzung ist wohlauf. Brauchen einen Schlepper und eine Umleitung für den Nachschub.',
];
const STELLEN = [
  ['Deichwache Nord', 'Einsatzleitung'],
  ['Technisches Hilfswerk Ortsverband Musterstadt, Fachgruppe Wasserschaden/Pumpen', 'S3'],
  ['EA Hafen', 'ELW 1'],
] as const;

let einsatzId: string;
let leer: string;
let konto: { benutzername: string; passwort: string };
/** Erfasst nur; berichtigen darf es nur Eigenes. */
let mitarbeit: { benutzername: string; passwort: string };
/** Drei Einträge sind darin neu. */
let halbGelesen: string;
let lebend: string;
/** Hier wird eingetragen, berichtigt und erinnert. */
let arbeit: string;
/** Zuletzt ein freigegebener Lagebericht. */
let mitBericht: string;
/** Nur kurze Namen: So viele Einträge passen höchstens ins Bild. */
let kurzeNamen: string;
type Eintrag = { id: number; lfd_nr: number };
/** Nr. 21, eine Anordnung mit Folgeauftrag, weit über dem Ende. */
let mitAuftrag: Eintrag;
let marke: Eintrag;
/** Zuletzt zwei Systemeinträge. */
let mitSystem: string;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungspersonal');
  const helfer = await benutzerAnlegen(page, 'mitarbeit');
  for (const { id } of [neu, helfer]) {
    const schalter = await page.request.patch(`/api/users/${id}`, {
      data: { neue_oberflaeche: true },
    });
    expect(schalter.ok(), await schalter.text()).toBe(true);
  }
  const post = async <T>(pfad: string, data: object): Promise<T> => {
    const r = await page.request.post(pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return (await r.json()) as T;
  };
  const addUebung = async (bezeichnung: string) => {
    const { id } = await post<{ id: number }>('/api/incidents', {
      bezeichnung,
      einsatzart: 'uebung',
    });
    await mitgliedEintragen(page, String(id), neu.id, 'fuehrungspersonal');
    return String(id);
  };
  const addEintrag = (einsatz: string, i: number, stelle: number = i % STELLEN.length) => {
    const [von, an] = STELLEN[stelle];
    return post<Eintrag>(`/api/incidents/${einsatz}/etb`, {
      typ: (['meldung', 'meldung', 'anordnung', 'lage', 'meldung', 'entscheidung'] as const)[i % 6],
      inhalt: `${TEXTE[i % TEXTE.length]} (${i + 1})`,
      von,
      an,
      meldeweg: i % 2 ? 'funk' : 'telefon',
    });
  };
  leer = await addUebung('Übung ohne Einträge');
  einsatzId = await addUebung('Übung Tagebuch');
  for (let i = 0; i < 60; i++) {
    const eintrag = await addEintrag(einsatzId, i);
    if (i === 20) mitAuftrag = eintrag;
  }
  await post(`/api/incidents/${einsatzId}/etb/${mitAuftrag.id}/task`, {
    auftrag_text: 'Schlepper stellen',
    empfaenger: [
      { empfaenger_typ: 'extern', extern_kategorie: 'andere_bos', extern_bezeichnung: 'THW' },
    ],
  });
  halbGelesen = await addUebung('Übung mit Lesemarke');
  for (let i = 0; i < 24; i++) {
    const eintrag = await addEintrag(halbGelesen, i);
    if (i === 20) marke = eintrag;
  }
  lebend = await addUebung('Übung, in der Neues kommt');
  for (let i = 0; i < 40; i++) await addEintrag(lebend, i);
  arbeit = await addUebung('Übung mit Arbeit');
  await mitgliedEintragen(page, arbeit, helfer.id, 'mitarbeit');
  for (let i = 0; i < 30; i++) await addEintrag(arbeit, i);
  mitBericht = await addUebung('Übung mit Lagebericht');
  for (let i = 0; i < 4; i++) await addEintrag(mitBericht, i);
  const berichte = `/api/incidents/${mitBericht}/situation-reports`;
  const bericht = await post<{ id: number }>(berichte, {
    vorlage: 'lagebericht',
    titel: 'Lagebericht Hafen',
    abschnitte: [
      {
        schluessel: 'gefahren_schadenlage',
        text: '- **Pegel** steigt weiter\n- Deich *Nord* weicht auf',
      },
    ],
  });
  await post(`${berichte}/${bericht.id}/release`, {});
  konto = neu;
  kurzeNamen = await addUebung('Übung mit kurzen Namen');
  for (let i = 0; i < 30; i++) await addEintrag(kurzeNamen, i, 2);
  mitSystem = await addUebung('Übung mit Systemeinträgen');
  await addEintrag(mitSystem, 0);
  for (const name of ['Florian 1', 'Florian 2'])
    await post(`/api/incidents/${mitSystem}/units`, { name });
  mitarbeit = helfer;
  await benachrichtigungenQuittieren(konto);
  await benachrichtigungenQuittieren(mitarbeit);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const zeilen = (page: Page) => page.locator('[data-zeile]');
const suche = (page: Page) => page.getByRole('textbox', { name: 'Suche' });
const filterTaste = (page: Page) =>
  page.getByRole('button', { name: /^(Filter(: .*)?|Zeitraum, Einheit)$/ });

async function open(page: Page, umstaende: Umstaende, ziel = 'etb', einsatz = einsatzId) {
  await ladeInUmstaenden(page, `/einsaetze/${einsatz}/${ziel}`, umstaende);
  await expect(suche(page)).toBeVisible();
  await ruhe(page);
}

/** Schrift, Zeitlinie und „Eintragen“ kommen nach; so lange rückt das Ende noch. */
const ruhe = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    const bild = () => new Promise((r) => requestAnimationFrame(r));
    for (let ruhig = 0, vorher = -1; ruhig < 20; ruhig++) {
      const jetzt = window.scrollY + document.documentElement.scrollHeight;
      if (jetzt !== vorher) ruhig = 0;
      vorher = jetzt;
      await bild();
    }
  });

/** Was zwischen dem, was oben, und dem, was unten klebt, ganz zu sehen ist. */
const messeStrom = (page: Page) =>
  page.evaluate(() => {
    const kante = (name: string) =>
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
    const koepfe = [...document.querySelectorAll('.ll-strom-kopf')]
      .filter((el) => getComputedStyle(el).position === 'sticky')
      .map((el) => el.getBoundingClientRect())
      .filter((r) => Math.abs(r.top - kante('--lfh-rahmen-oben')) < 2);
    const oben = Math.max(kante('--lfh-rahmen-oben'), ...koepfe.map((r) => r.bottom));
    const unten = Math.min(
      window.innerHeight,
      ...[...document.querySelectorAll('.ll-rahmen-unten, .ll-rahmen-unten > .ll-blatt-fuss')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.height > 0)
        .map((r) => r.top),
    );
    const im = [...document.querySelectorAll<HTMLElement>('[data-zeile]')]
      .map((el) => ({ key: el.dataset.zeile!, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.bottom > oben + 1 && r.top < unten - 1);
    const ganz = im.filter(({ r }) => r.top >= oben - 1 && r.bottom <= unten + 1);
    return {
      /** Wo der Strom unter allem Klebenden beginnt. */
      oben: Math.round(oben),
      ganz: ganz.length,
      letzte: ganz.length > 0 ? ganz[ganz.length - 1].key : null,
      erste: im[0] && { key: im[0].key, top: Math.round(im[0].r.top) },
    };
  });

const bild = async (page: Page, { breite, hand, licht }: Umstaende, name: string) => {
  if (!BILDER) return;
  mkdirSync(BILDER, { recursive: true });
  await page.screenshot({ path: `${BILDER}/${name}-${breite}-${hand}-${licht}.png` });
};

const erlaubtBei = ({ breite }: Umstaende) => (breite === 360 ? KOPF_BEI_360 : undefined);
const messe = (page: Page, umstaende: Umstaende, name: string) =>
  messeStand(page, umstaende, name, erlaubtBei(umstaende));

const SCHIRME = [
  { breite: 360, hoehe: 800, hand: 'hand', licht: 'tag' },
  { breite: 390, hand: 'hand', licht: 'tag' },
  { breite: 390, hand: 'handschuh', licht: 'tag' },
  { breite: 390, hand: 'hand', licht: 'nacht' },
  { breite: 844, hand: 'handschuh', licht: 'tag' },
  { breite: 820, hand: 'hand', licht: 'tag' },
  { breite: 1280, hoehe: 800, hand: 'handschuh', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'nacht' },
] as const satisfies Umstaende[];

for (const umstaende of SCHIRME) {
  const name = `${umstaende.breite} ${umstaende.hand} ${umstaende.licht}`;
  const isKlein = umstaende.breite < 500 && umstaende.hand === 'hand';

  test(`${name}: beginnt am Ende, die Maße stimmen`, async ({ page }) => {
    await open(page, umstaende);
    const strom = await messeStrom(page);
    test.info().annotations.push({ type: 'Strom', description: JSON.stringify(strom) });
    await bild(page, umstaende, 'ende');
    expect(strom.letzte, 'das Jüngste steht ganz im Bild').toBe(
      await zeilen(page).last().getAttribute('data-zeile'),
    );
    if (isKlein) expect(strom.oben).toBeLessThanOrEqual(HOECHSTENS);
    await messeSeite(page, umstaende, 'Tagebuch', erlaubtBei(umstaende));
  });

  test(`${name}: mit Lesemarke`, async ({ page }) => {
    const gesetzt = await page.request.post(`/api/incidents/${halbGelesen}/etb/read-marker`, {
      data: { bis_lfd_nr: marke.lfd_nr },
    });
    expect(gesetzt.ok(), await gesetzt.text()).toBe(true);
    await open(page, umstaende, 'etb', halbGelesen);
    await expect(page.getByText(/^Neu seit .+, 3 Einträge$/)).toBeVisible();
    await bild(page, umstaende, 'marke');
    await messe(page, umstaende, 'Lesemarke');
  });

  test(`${name}: leer und ohne Netz`, async ({ page }) => {
    await open(page, umstaende, 'etb', leer);
    await expect(page.getByText(/^Noch kein Eintrag\./)).toBeVisible();
    await bild(page, umstaende, 'leer');
    await messe(page, umstaende, 'leer');
    await open(page, umstaende);
    await page.context().setOffline(true);
    await expect(page.getByText(/^Stand .+, ohne Netz$/)).toBeVisible();
    await ruhe(page);
    await bild(page, umstaende, 'ohne-netz');
    if (isKlein) expect((await messeStrom(page)).oben).toBeLessThanOrEqual(HOECHSTENS);
    await messe(page, umstaende, 'ohne Netz');
    await expect(page.getByText(/^Noch kein/)).toHaveCount(0);
    await page.context().setOffline(false);
  });

  test(`${name}: mit Filter, Fläche und offenem Eintrag`, async ({ page }) => {
    await open(page, umstaende, 'etb?typ=anordnung');
    await expect(zeilen(page).first()).toBeVisible();
    const strom = await messeStrom(page);
    test.info().annotations.push({ type: 'Strom', description: JSON.stringify(strom) });
    await bild(page, umstaende, 'filter');
    expect(strom.ganz).toBeGreaterThanOrEqual(1);
    if (isKlein) expect(strom.oben).toBeLessThanOrEqual(HOECHSTENS);
    await messe(page, umstaende, 'mit Filter');
    await filterTaste(page).click();
    await expect(page.getByRole('radiogroup', { name: 'Zeitraum' })).toBeVisible();
    await bild(page, umstaende, 'flaeche');
    await messe(page, umstaende, 'Filterfläche');
    await page.keyboard.press('Escape');
    await zeilen(page).last().getByRole('button').first().click();
    await expect(page.getByText(/^Eingetragen von/)).toBeInViewport();
    await bild(page, umstaende, 'offen');
    await messe(page, umstaende, 'offener Eintrag');
  });
}

const HANDSCHUH_QUER: Umstaende = { breite: 844, hand: 'handschuh', licht: 'tag' };

test('844 mit Handschuh: Suche und Filter im Kopf, eine Zeile steht ganz im Bild', async ({
  page,
}) => {
  await open(page, HANDSCHUH_QUER);
  await expect(page.locator('.ll-ort').getByRole('textbox', { name: 'Suche' })).toBeVisible();
  expect((await messeStrom(page)).ganz).toBeGreaterThanOrEqual(1);
});

const HANDY: Umstaende = { breite: 390, hand: 'hand', licht: 'tag' };
const RECHNER: Umstaende = { breite: 1440, hand: 'maus', licht: 'tag' };
/** Die Zeile mit dieser Zahl am Ende ihres Textes. */
const zeile = (page: Page, nr: number) =>
  page
    .locator('[data-zeile]', { hasText: `(${nr})` })
    .getByRole('button')
    .first();

for (const umstaende of [HANDY, HANDSCHUH_QUER, RECHNER])
  for (const [fall, ziel] of [
    ['', 'etb'],
    [', gefiltert', 'etb?typ=anordnung'],
    [', nach Zeit', 'etb'],
  ] as const)
    test(`zurück aus dem Auftrag auf dieselbe Zeile: ${umstaende.breite}${fall}`, async ({
      page,
    }) => {
      await open(page, umstaende, ziel);
      if (fall === ', nach Zeit') {
        if (umstaende.breite < 1200) await filterTaste(page).click();
        await page.getByRole('radio', { name: 'nach Zeit' }).click();
        await ruhe(page);
      }
      const ziel21 = zeile(page, 21);
      await ziel21.scrollIntoViewIfNeeded();
      await ziel21.click();
      const link = page.getByRole('link', { name: /^Folgeauftrag/ });
      await link.scrollIntoViewIfNeeded();
      await ruhe(page);
      const vorher = (await ziel21.boundingBox())!.y;
      await link.click();
      await expect(page).toHaveURL(/auftraege/);
      await expect(page.locator('.ll-strom')).toHaveCount(0);
      await page.goBack();
      await expect(ziel21).toHaveAttribute('aria-expanded', 'true');
      await expect
        .poll(async () => Math.abs((await ziel21.boundingBox())!.y - vorher))
        .toBeLessThanOrEqual(1);
    });

for (const umstaende of [HANDY, RECHNER])
  test(`zurück nach „Zur Stelle“ und nach „Ansehen“ auf die Zeile davor: ${umstaende.breite}`, async ({
    page,
  }) => {
    const gesetzt = await page.request.post(`/api/incidents/${halbGelesen}/etb/read-marker`, {
      data: { bis_lfd_nr: marke.lfd_nr },
    });
    expect(gesetzt.ok(), await gesetzt.text()).toBe(true);
    const geheUndZurueck = async (gelesen: Locator, weiter: Locator) => {
      await expect(gelesen).toHaveAttribute('aria-expanded', 'true');
      await ruhe(page);
      const adresse = page.url();
      // Erst beim Tippen gemessen: Um eine Taste in einer klebenden Leiste zu treffen, rollt Playwright.
      const beimTippen = await gelesen.evaluateHandle((el) => {
        const lage = { y: NaN };
        const merke = () => (lage.y = el.getBoundingClientRect().top);
        window.addEventListener('pointerdown', merke, { capture: true, once: true });
        return lage;
      });
      await drueckeBis(weiter, () =>
        expect(page).not.toHaveURL(/typ=|q=|eintrag=/, { timeout: 1000 }),
      );
      const vorher = await beimTippen.evaluate(({ y }) => y);
      await expect(gelesen).toHaveAttribute('aria-expanded', 'false');
      await ruhe(page);
      expect(Math.abs((await gelesen.boundingBox())!.y - vorher)).toBeGreaterThan(10);
      await page.goBack();
      await expect(page).toHaveURL(adresse);
      await expect(gelesen).toHaveAttribute('aria-expanded', 'true');
      await expect
        .poll(async () => Math.abs((await gelesen.boundingBox())!.y - vorher))
        .toBeLessThanOrEqual(1);
    };

    await open(page, umstaende, 'etb?typ=meldung', halbGelesen);
    await zeile(page, 8).click();
    await geheUndZurueck(zeile(page, 8), page.getByRole('button', { name: 'Zur Stelle' }));

    await open(page, umstaende, 'etb?q=Nord', arbeit);
    await trageEin(page, umstaende, `Pumpe fünf läuft, ${umstaende.breite}`);
    await expect(quittung(page)).toHaveText(/außerhalb des Filters$/);
    await zeile(page, 16).click();
    await geheUndZurueck(zeile(page, 16), taste(page, 'Ansehen'));
    await bild(page, umstaende, 'zurueck');
  });

for (const umstaende of [HANDY, RECHNER])
  test(`ein begonnener Text übersteht den Weg fort und zurück: ${umstaende.breite}`, async ({
    page,
  }) => {
    await open(page, umstaende);
    const text = page.getByRole('textbox', { name: 'Text', exact: true });
    const openBlatt = async () => {
      if (umstaende.breite < 1200)
        await page
          .locator('.ll-rahmen-unten')
          .getByRole('button', { name: /^Eintragen/ })
          .click();
    };
    await openBlatt();
    await text.fill('Pumpe am Hafen fällt');
    if (umstaende.breite < 1200) await page.keyboard.press('Escape');
    await page.goto(`/einsaetze/${einsatzId}/etb/druck`);
    await expect(text).toHaveCount(0);
    await page.goBack();
    await expect(suche(page)).toBeVisible();
    await openBlatt();
    await expect(text).toHaveValue('Pumpe am Hafen fällt');
  });

test('wer oben liest, dem springt nichts weg; der Neue wartet hinter der Taste', async ({
  page,
}) => {
  await open(page, HANDY, 'etb', lebend);
  await page.mouse.move(195, 420);
  await page.mouse.wheel(0, -900);
  await ruhe(page);
  const { erste } = await messeStrom(page);
  const top = () =>
    page.evaluate(
      (key) => document.querySelector(`[data-zeile="${key}"]`)!.getBoundingClientRect().top,
      erste.key,
    );
  const vorher = await top();
  const neu = await page.request.post(`/api/incidents/${lebend}/etb`, {
    data: {
      typ: 'meldung',
      inhalt: 'Kaimauer gibt nach',
      von: 'EA Hafen',
      an: 'ELW 1',
      // Von einem anderen Gerät. Ohne Kennung gälte er als Folge des eigenen Tuns.
      client_id: crypto.randomUUID(),
    },
  });
  expect(neu.ok(), await neu.text()).toBe(true);
  await expect(page.getByRole('button', { name: '1 neuen zeigen' })).toBeVisible();
  expect(Math.abs((await top()) - vorher)).toBeLessThanOrEqual(1);
});

test('ein offener Systemeintrag bleibt offen, wenn ein dritter dazukommt', async ({
  page,
  browser,
}) => {
  const live = page.waitForResponse(
    (r) => r.url().endsWith(`/api/incidents/${mitSystem}/live`) && r.status() === 200,
  );
  await open(page, RECHNER, 'etb?system=an', mitSystem);
  await live;
  const zweiter = page
    .locator('[data-zeile]', { hasText: 'Florian 2' })
    .getByRole('button')
    .first();
  await zweiter.click();
  await expect(page.getByText(/^Eingetragen von/)).toBeVisible();
  const vorher = (await zweiter.boundingBox())!.y;
  // Von jemand anderem: Was man selbst auslöst, steht sofort da.
  const anderswo = await browser.newPage();
  await anmeldenAlsAdmin(anderswo, { startseite: false });
  const neu = await anderswo.request.post(`/api/incidents/${mitSystem}/units`, {
    data: { name: 'Florian 3' },
  });
  expect(neu.ok(), await neu.text()).toBe(true);
  await anderswo.close();
  await expect(page.getByRole('button', { name: '1 neuen zeigen' })).toBeVisible();
  await expect(zweiter).toHaveAttribute('aria-expanded', 'true');
  await expect(zweiter).toBeFocused();
  expect(Math.abs((await zweiter.boundingBox())!.y - vorher)).toBeLessThanOrEqual(1);
});

test('zwei Fenster: Was eins einträgt, steht im anderen einmal da, und wer dort liest, bleibt stehen', async ({
  page,
}) => {
  const inhalt = 'Pumpe zwei läuft wieder';
  const neu = (fenster: Page) => fenster.locator('[data-zeile]', { hasText: inhalt });
  await open(page, RECHNER, 'etb', lebend);
  const zweites = await page.context().newPage();
  await open(zweites, RECHNER, 'etb', lebend);
  const drittes = await page.context().newPage();
  await open(drittes, RECHNER, 'etb', lebend);
  await zeile(drittes, 40).click();
  await ruhe(drittes);
  const vorher = await drittes.evaluate(() => window.scrollY);

  await trageEin(page, RECHNER, inhalt);
  await expect(neu(page)).toBeInViewport();
  // Am Ende läuft es mit, neben einem offenen Eintrag wartet es.
  await expect(neu(zweites)).toBeInViewport();
  await expect(neu(zweites)).toHaveCount(1);
  await expect(drittes.getByRole('button', { name: '1 neuen zeigen' })).toBeVisible();
  await expect(neu(drittes)).toHaveCount(0);
  expect(await drittes.evaluate(() => window.scrollY)).toBe(vorher);
});

test('zum Druck und zurück: Der Filter geht mit, und die Seite steht wieder da', async ({
  page,
}) => {
  await open(page, RECHNER, 'etb?typ=anordnung');
  const anordnungen = zeilen(page);
  await expect(anordnungen).not.toHaveCount(0);
  await page.locator('.ll-ort').getByRole('button', { name: 'Mehr' }).click();
  // Eben geöffnet nimmt das Menü einen Augenblick lang nichts an.
  await expect(async () => {
    await page.getByRole('menuitem', { name: 'Druckansicht' }).click({ timeout: 500 });
    await expect(page).toHaveURL(/\/etb\/druck\?.*typ=anordnung/, { timeout: 500 });
  }).toPass();
  await expect(page.getByRole('button', { name: 'Drucken / als PDF' })).toBeEnabled();
  await expect(page.getByText(/\(21\)/)).toBeVisible();
  await expect(page.getByText(/\(22\)/)).toHaveCount(0);
  await page.goBack();
  await expect(zeile(page, 21)).toBeVisible();
  await expect(zeile(page, 22)).toHaveCount(0);
});

test('ein Verweis hierher zeigt seinen Eintrag offen, auch wenn der Filter ihn ausschließt', async ({
  page,
}) => {
  await open(page, HANDY, `etb?typ=lage&eintrag=${mitAuftrag.id}`);
  const ziel = zeile(page, 21);
  await expect(ziel).toHaveAttribute('aria-expanded', 'true');
  await expect(ziel).toBeInViewport({ ratio: 1 });
  await expect(page.getByText(/^Der Eintrag passt nicht zum Filter\./)).toBeVisible();
});

test('ein Verweis ohne Netz behauptet nichts und gilt, sobald es wieder da ist', async ({
  page,
}) => {
  await open(page, HANDY);
  await page.context().setOffline(true);
  const verweis = `etb?typ=anordnung&eintrag=${mitAuftrag.id}`;
  // Eine Ansicht, die dieses Gerät nie geladen hat. `goto` käme ohne Netz nicht an.
  await page.evaluate((ziel) => {
    window.history.pushState(null, '', ziel);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, verweis);
  await expect(page.getByText('Einträge auf diesem Gerät nicht geladen, ohne Netz.')).toBeVisible();
  await ruhe(page);
  await expect(page).toHaveURL(new RegExp(`typ=anordnung&eintrag=${mitAuftrag.id}$`));
  await expect(quittung(page)).toHaveText('');
  await page.context().setOffline(false);
  await expect(zeile(page, 21)).toHaveAttribute('aria-expanded', 'true');
  await expect(zeile(page, 21)).toBeInViewport({ ratio: 1 });
  await expect(page).toHaveURL(/\/etb\?typ=anordnung$/);
  await expect(quittung(page)).toHaveText('');
});

const text = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true });
const isRechner = ({ breite }: Umstaende) => breite >= 1200;
/** Klappt am Handy das Blatt auf; am Rechner steht die Schreibzeile immer da. */
const openBlatt = async (page: Page, umstaende: Umstaende) => {
  if (!isRechner(umstaende))
    await page
      .locator('.ll-rahmen-unten')
      .getByRole('button', { name: /^Eintragen/ })
      .click();
};
const trageEin = async (page: Page, umstaende: Umstaende, inhalt: string) => {
  await openBlatt(page, umstaende);
  await text(page).fill(inhalt);
  await text(page).press('Control+Enter');
  // Was fehlt, sagt die Zeile, und der Fokus steht dann schon dort.
  const da = quittung(page).filter({ hasText: /eingetragen|Vorgemerkt/ });
  for (const [seite, wer] of [
    ['Von', 'EA Hafen'],
    ['An', 'ELW 1'],
  ]) {
    const fehlt = page.getByText(`${seite} fehlt`, { exact: true });
    await expect(fehlt.or(da)).toBeVisible();
    if ((await da.count()) > 0) return;
    const feld = page.getByRole('combobox', { name: seite, exact: true });
    await feld.fill(wer);
    await feld.press('Control+Enter');
  }
};
const quittung = (page: Page) => page.getByRole('status', { name: 'Quittung' });
const openZeile = async (page: Page, nr: number) => {
  await zeile(page, nr).scrollIntoViewIfNeeded();
  await zeile(page, nr).click();
  await expect(page.getByRole('group', { name: /^Schritte an Nr\. / })).toBeVisible();
};
const taste = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Alles Genannte liegt ganz zwischen dem, was oben, und dem, was unten klebt. */
const expectFrei = (...ziele: Locator[]) =>
  expect(async () => {
    for (const ziel of ziele)
      expect(
        await ziel.evaluate((el) => {
          const { left, top, bottom } = el.getBoundingClientRect();
          return [top + 1, bottom - 1].map(
            (y) => el.contains(document.elementFromPoint(left + 4, y)) || Math.round(y),
          );
        }),
        String(ziel),
      ).toEqual([true, true]);
  }).toPass({ timeout: 5_000 });

for (const umstaende of [
  HANDY,
  { ...HANDY, hand: 'handschuh' },
  HANDSCHUH_QUER,
  { breite: 820, hand: 'hand', licht: 'tag' },
  RECHNER,
  { ...HANDY, licht: 'nacht' },
  { ...RECHNER, licht: 'nacht' },
] satisfies Umstaende[]) {
  const name = `${umstaende.breite} ${umstaende.hand} ${umstaende.licht}`;

  test(`${name}: Tasten und Erinnerung am offenen Eintrag`, async ({ page }) => {
    await open(page, umstaende, 'etb', arbeit);
    await openZeile(page, 30);
    await expectFrei(
      ...(['Berichtigen', 'Auftrag erteilen', 'Erinnerung'] as const).map((t) => taste(page, t)),
    );
    await bild(page, umstaende, 'tasten');
    await messe(page, umstaende, 'offener Eintrag mit Tasten');
    await taste(page, 'Erinnerung').click();
    const frist = taste(page, 'in 15 Minuten');
    await expect(frist).toBeInViewport({ ratio: 1 });
    await bild(page, umstaende, 'erinnerung');
    await messe(page, umstaende, 'Fristen');
    const gesendet = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url().endsWith('/reminders'),
    );
    await frist.click();
    expect((await gesendet).postDataJSON()).toMatchObject({ bezug_typ: 'etb' });
    await expect(quittung(page)).toHaveText(/^Erinnerung an Nr\. \d+ um /);
    await expect(zeile(page, 30)).toHaveAttribute('aria-expanded', 'true');
  });

  test(`${name}: Vorgemerktes, Abgelehntes erneut senden und verwerfen`, async ({ page }) => {
    const inhalt = `Kaimauer gibt nach, ${name}`;
    const li = page.locator('[data-zeile]', { hasText: inhalt });
    await open(page, umstaende, 'etb', arbeit);
    await page.context().setOffline(true);
    await trageEin(page, umstaende, inhalt);
    await expect(li).toContainText('vorgemerkt');
    await ruhe(page);
    await bild(page, umstaende, 'vorgemerkt');
    // Die Quittung steht 10 Sekunden über der Leiste und deckte so lange die Tasten.
    await expect(quittung(page)).toHaveText('', { timeout: 15_000 });

    const weg = `**/api/incidents/${arbeit}/etb`;
    await page.route(weg, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 422, json: { error: 'Die Zeit liegt in der Zukunft.' } })
        : route.continue(),
    );
    await page.context().setOffline(false);
    const erneut = li.getByRole('button', { name: 'Erneut senden' });
    await expect(erneut).toBeVisible({ timeout: 20_000 });
    await expect(li).toContainText('abgelehnt: Die Zeit liegt in der Zukunft.');
    // Wer am Ende steht, sieht sie ohne zu rollen.
    await expectFrei(erneut, li.getByRole('button', { name: 'Verwerfen' }));
    // Eben erschienene Tasten nehmen einen Augenblick lang nichts an.
    await expect(async () => {
      await erneut.click();
      await expect(li.getByRole('alert')).toHaveText(
        'Wieder abgelehnt: Die Zeit liegt in der Zukunft.',
        { timeout: 500 },
      );
    }).toPass();
    await expectFrei(erneut, li.getByRole('button', { name: 'Verwerfen' }), li.getByRole('alert'));
    await ruhe(page);
    await bild(page, umstaende, 'abgelehnt');
    await messe(page, umstaende, 'Abgelehntes');

    await li.getByRole('button', { name: 'Verwerfen' }).click();
    await expect(li.getByRole('alert').first()).toContainText('Eintrag verwerfen?');
    await bild(page, umstaende, 'verwerfen');
    if (umstaende.licht === 'nacht') {
      // Die Bestätigung nimmt erst nach der Sperre gegen Doppeldruck an.
      await expect(async () => {
        const ja = li.getByRole('button', { name: 'Verwerfen' });
        if ((await ja.count()) > 0) await ja.click();
        await expect(li).toHaveCount(0, { timeout: 500 });
      }).toPass();
      return;
    }
    await page.unroute(weg);
    await li.getByRole('button', { name: 'Behalten' }).click();
    await erneut.click();
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen, /);
    await expect(li).toHaveCount(1);
    await expect(erneut).toHaveCount(0);
  });
}

test('kommt die Ablehnung, während jemand weiter oben liest, rückt nichts', async ({ page }) => {
  const inhalt = 'Deichfuß weich, Antwort dauert';
  const li = page.locator('[data-zeile]', { hasText: inhalt });
  await open(page, HANDY, 'etb', arbeit);
  await page.context().setOffline(true);
  await trageEin(page, HANDY, inhalt);
  await expect(li).toContainText('vorgemerkt');
  let antworte: () => void = () => {};
  let halt = Promise.resolve();
  await page.route(`**/api/incidents/${arbeit}/etb`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    await halt;
    return route.fulfill({ status: 422, json: { error: 'Die Zeit liegt in der Zukunft.' } });
  });
  await page.context().setOffline(false);
  const erneut = li.getByRole('button', { name: 'Erneut senden' });
  await expect(erneut).toBeVisible({ timeout: 20_000 });
  halt = new Promise((r) => (antworte = r));
  await expect(async () => {
    await erneut.click();
    await expect(erneut).toHaveAttribute('aria-busy', 'true', { timeout: 500 });
  }).toPass();
  await page.mouse.move(195, 420);
  await page.mouse.wheel(0, -60);
  await ruhe(page);
  const vorher = await page.evaluate(() => window.scrollY);
  antworte();
  await expect(li.getByRole('alert')).toHaveText(/^Wieder abgelehnt: /);
  await ruhe(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(vorher);
});

for (const umstaende of [HANDY, RECHNER])
  test(`ein Auftrag aus dem Eintrag wird erteilt und steht danach an ihm: ${umstaende.breite}`, async ({
    page,
  }) => {
    const nr = umstaende === HANDY ? 27 : 29;
    await open(page, umstaende, 'etb', arbeit);
    await openZeile(page, nr);
    await expect(page.getByRole('link', { name: /^Folgeauftrag/ })).toHaveCount(0);
    await taste(page, 'Auftrag erteilen').click();
    const formular = page.getByRole('complementary', { name: 'Neuer Auftrag' });
    await expect(formular.getByRole('textbox', { name: 'Auftrag', exact: true })).toHaveValue(
      new RegExp(`\\(${nr}\\)$`),
    );
    await formular.getByRole('button', { name: 'Weitere Angaben' }).click();
    await formular.getByRole('button', { name: 'Externe Stelle', exact: true }).click();
    await formular.getByRole('textbox', { name: 'Externe Stelle' }).fill('THW Musterstadt');
    const erteilen = formular.getByRole('button', { name: 'An THW Musterstadt erteilen' });
    await liesKurz(erteilen);
    await erteilen.click();
    const auftrag = page.getByRole('complementary', { name: /^Auftrag \d+$/ });
    await expect(auftrag).toContainText('THW Musterstadt');
    await auftrag.getByRole('button', { name: /^(Schließen|zurück)$/ }).click();
    await expect(zeile(page, nr)).toHaveAttribute('aria-expanded', 'true');
    const verweis = page.getByRole('link', { name: /^Folgeauftrag/ });
    await expect(verweis).toBeVisible();
    // Der Eintrag zum Auftrag gilt als eigener, und der Strom führt zu ihm ans Ende.
    await verweis.scrollIntoViewIfNeeded();
    await bild(page, umstaende, 'auftrag-erteilt');
    // Auch am Server: Nach dem Neuladen nennt ihn die geschlossene Zeile.
    await page.reload();
    await expect(zeile(page, nr)).toContainText('Folgeauftrag');
  });

for (const umstaende of [HANDY, HANDSCHUH_QUER, RECHNER])
  test(`berichtigen lässt einen halb getippten Eintrag stehen: ${umstaende.breite}`, async ({
    page,
  }) => {
    await open(page, umstaende, 'etb', arbeit);
    await openBlatt(page, umstaende);
    await text(page).fill('Pumpe am Hafen fällt');
    if (!isRechner(umstaende)) await page.keyboard.press('Escape');
    await openZeile(page, 27);
    await taste(page, 'Berichtigen').click();
    await expect(text(page)).toBeFocused();
    await expect(text(page)).toHaveValue(/\(27\)$/);
    const neu = `Aggregat läuft wieder, ${umstaende.breite}`;
    await text(page).fill(neu);
    await text(page).press('Control+Enter');
    await expect(quittung(page)).toHaveText(/ berichtigt Nr\. /);
    await expect(page.locator('[data-zeile]', { hasText: neu })).toHaveCount(1);
    if (!(await text(page).isVisible())) await openBlatt(page, umstaende);
    await expect(text(page)).toHaveValue('Pumpe am Hafen fällt');
  });

for (const umstaende of [HANDY, HANDSCHUH_QUER, RECHNER])
  test(`?neu=1 öffnet „Eintragen“ einmal, mit dem Fokus im Text: ${umstaende.breite}`, async ({
    page,
  }) => {
    await open(page, umstaende, 'etb?neu=1', arbeit);
    await expect(text(page)).toBeFocused();
    await expect(page).toHaveURL(/\/etb$/);
    await bild(page, umstaende, 'neu');
    const zu = async () => {
      await expect(suche(page)).toBeVisible();
      await ruhe(page);
      if (isRechner(umstaende)) await expect(text(page)).not.toBeFocused();
      else await expect(text(page)).toHaveCount(0);
    };
    await page.reload();
    await zu();
    await page.goto(`/einsaetze/${arbeit}/etb/druck`);
    await expect(suche(page)).toHaveCount(0);
    await page.goBack();
    await zu();
  });

for (const umstaende of [
  HANDY,
  { ...HANDY, hand: 'handschuh' },
  HANDSCHUH_QUER,
  { breite: 820, hand: 'hand', licht: 'tag' },
  RECHNER,
  { ...HANDY, licht: 'nacht' },
] satisfies Umstaende[])
  test(`ein Lagebericht steht offen gegliedert, geschlossen ohne Zeichen: ${umstaende.breite} ${umstaende.hand} ${umstaende.licht}`, async ({
    page,
  }) => {
    await open(page, umstaende, 'etb', mitBericht);
    const li = page.locator('[data-zeile]', { hasText: 'Lagebericht Hafen' });
    await li.scrollIntoViewIfNeeded();
    await expect(li).not.toContainText(/[#*]/);
    await bild(page, umstaende, 'bericht-zu');
    await li.getByRole('button').first().click();
    await expect(li.getByRole('heading', { name: 'Lagebericht Hafen' })).toBeVisible();
    await expect(li.getByRole('listitem').first()).toHaveText('Pegel steigt weiter');
    await ruhe(page);
    await bild(page, umstaende, 'bericht-offen');
    await messe(page, umstaende, 'offener Lagebericht');
  });

for (const umstaende of [HANDY, HANDSCHUH_QUER, RECHNER]) {
  test(`der eigene Eintrag außerhalb des Filters: „Ansehen“ führt hin: ${umstaende.breite}`, async ({
    page,
  }) => {
    const inhalt = `Pumpe drei läuft, ${umstaende.breite}`;
    await open(page, umstaende, 'etb?typ=lage', arbeit);
    await trageEin(page, umstaende, inhalt);
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen, .+, außerhalb des Filters$/);
    await bild(page, umstaende, 'ausserhalb');
    await drueckeBis(taste(page, 'Ansehen'), () =>
      expect(quittung(page)).toHaveText('', { timeout: 1000 }),
    );
    const eigene = page.locator('[data-zeile]', { hasText: inhalt }).getByRole('button').first();
    await expect(eigene).toHaveAttribute('aria-expanded', 'true');
    await expect(eigene).toBeInViewport();
  });

  test(`Mitarbeit sieht an fremden Einträgen keine Tasten: ${umstaende.breite}`, async ({
    page,
  }) => {
    await anmeldenAls(page, mitarbeit.benutzername, mitarbeit.passwort, { startseite: false });
    await open(page, umstaende, 'etb', arbeit);
    await zeile(page, 29).scrollIntoViewIfNeeded();
    await zeile(page, 29).click();
    await expect(page.getByText(/^Eingetragen von/)).toBeVisible();
    await ruhe(page);
    await bild(page, umstaende, 'mitarbeit');
    await expect(page.getByRole('group', { name: /^Schritte an/ })).toHaveCount(0);
  });
}

test('„Ansehen“ nach dem Filtern wartet auf die Liste, statt etwas zu behaupten', async ({
  page,
}) => {
  const inhalt = 'Pumpe vier läuft';
  const eigene = page.locator('[data-zeile]', { hasText: inhalt }).getByRole('button').first();
  await open(page, RECHNER, 'etb', arbeit);
  await page.getByRole('radio', { name: /^Lage/ }).click();
  await expect(page).toHaveURL(/typ=lage/);
  // Die Adresse gilt vor dem Zeichnen. Trüge jemand schon dazwischen ein, holte sich die Liste von vorher
  // den Neuen, und hier gäbe es nichts zu warten (`EtbAusserSicht.test.tsx` prüft diese Lücke).
  await expect(zeile(page, 30)).toHaveCount(0);
  await trageEin(page, RECHNER, inhalt);
  await expect(quittung(page)).toHaveText(/außerhalb des Filters$/);
  let weiter: () => void = () => {};
  const halt = new Promise<void>((r) => (weiter = r));
  const ungefiltert = (url: URL) =>
    url.pathname === `/api/incidents/${arbeit}/etb` && !url.searchParams.has('typ');
  await page.route(ungefiltert, async (route) => {
    await halt;
    await route.continue();
  });
  const abruf = page.waitForRequest((r) => ungefiltert(new URL(r.url())));
  await drueckeBis(taste(page, 'Ansehen'), () =>
    expect(quittung(page)).toHaveText('', { timeout: 1000 }),
  );
  await abruf;
  // So lange steht die Liste von vorher da, ohne den Neuen.
  await expect(zeile(page, 30)).toBeVisible();
  await ruhe(page);
  await expect(eigene).toHaveCount(0);
  await expect(quittung(page)).not.toContainText('Systemeinträge');
  weiter();
  await expect(eigene).toHaveAttribute('aria-expanded', 'true');
  await expect(eigene).toBeInViewport();
  await expect(page).toHaveURL(/\/etb$/);
  await expect(quittung(page)).not.toContainText('Systemeinträge');
});

// Lange Namen brauchen höchstens zwei Zeilen, dann bestimmt der Text die Höhe. Hier ist jeder zweite
// zweizeilig; mit lauter einzeiligen wären es 16.
for (const [fall, getEinsatz, zahl] of [
  ['mit langen Namen', () => einsatzId, 11],
  ['mit kurzen Namen', () => kurzeNamen, 12],
] as const)
  test(`am Rechner stehen mindestens ${zahl} Einträge ganz im Bild, ${fall}`, async ({ page }) => {
    await open(page, RECHNER, 'etb', getEinsatz());
    await bild(page, RECHNER, `spalten-${fall.replace(/ /g, '-')}`);
    expect((await messeStrom(page)).ganz).toBeGreaterThanOrEqual(zahl);
  });

// Mit Handschuh steht die Auswahl auch hier hinter „Filter“. Mit der Auswahl darüber und dem Hinweis in
// eigener Zeile waren es bei 1280×800 zwei.
for (const [umstaende, zahl] of [
  [{ breite: 1280, hoehe: 800, hand: 'handschuh', licht: 'tag' }, 5],
  [{ breite: 1440, hand: 'handschuh', licht: 'tag' }, 5],
] as const satisfies [Umstaende, number][])
  test(`mit Handschuh stehen bei ${umstaende.breite} px mindestens ${zahl} Einträge ganz im Bild`, async ({
    page,
  }) => {
    await open(page, umstaende);
    await expect(page.getByRole('button', { name: 'Als gelesen merken' })).toBeVisible();
    await bild(page, umstaende, 'ende');
    expect((await messeStrom(page)).ganz).toBeGreaterThanOrEqual(zahl);
  });

const mitte = async (ziel: Locator) => {
  const r = (await ziel.boundingBox())!;
  return Math.round(r.y + r.height / 2);
};

for (const umstaende of [
  { breite: 820, hand: 'hand', licht: 'tag' },
  { breite: 820, hand: 'handschuh', licht: 'tag' },
  { breite: 1280, hoehe: 800, hand: 'handschuh', licht: 'tag' },
  { breite: 1440, hand: 'handschuh', licht: 'tag' },
] as const satisfies Umstaende[])
  test(`der Hinweis steht neben Suche und „Filter“: ${umstaende.breite} ${umstaende.hand}`, async ({
    page,
  }) => {
    for (const [pfad, name] of [
      ['etb', 'Als gelesen merken'],
      ['etb?typ=anordnung', 'Filter aufheben'],
    ] as const) {
      await open(page, umstaende, pfad);
      const taste = page.getByRole('button', { name });
      await expect(taste).toBeVisible();
      await bild(page, umstaende, name === 'Filter aufheben' ? 'filter' : 'ende');
      // Zwei Hinweise nebeneinander brauchen am Tablet ihre eigene Zeile.
      const ziel = umstaende.hand === 'hand' && pfad !== 'etb' ? 'Als gelesen merken' : undefined;
      if (ziel)
        expect(await mitte(taste)).toBe(await mitte(page.getByRole('button', { name: ziel })));
      else expect(await mitte(taste)).toBe(await mitte(filterTaste(page)));
    }
  });

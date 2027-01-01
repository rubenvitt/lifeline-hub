import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { erteile, sende } from './lebenslinie-auftraege-kern';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
  liesKurz,
  sammle,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
  type Konto,
} from './rollen-kern';

// Ein Auftrag vom Erteilen bis zur Abnahme in einem Zug, zu zweit, und über Zurück, Neuladen und Link. Maße
// und Zustände der einzelnen Schritte messen die anderen Specs `lebenslinie-auftraege*`.

/** `BILDER=<Ordner>` legt von jedem Schritt ein Bild ab. */
const BILDER = process.env.BILDER;
const WER = 'Florian Nord 41-1';
const TEXT = 'Zufahrt zur Verletztensammelstelle freiräumen.';
const SCHIRME = [
  { hand: 'hand', licht: 'tag', breite: 390 },
  { hand: 'handschuh', licht: 'nacht', breite: 390 },
  { hand: 'hand', licht: 'tag', breite: 844 },
  { hand: 'handschuh', licht: 'tag', breite: 844 },
  { hand: 'hand', licht: 'tag', breite: 820 },
  { hand: 'handschuh', licht: 'tag', breite: 820 },
  { hand: 'maus', licht: 'tag', breite: 1440 },
] as const satisfies Umstaende[];

let ich: Konto;
let zweiter: Konto;
/** Je Schirm ein Einsatz mit einer Einheit und noch keinem Auftrag. */
const leere: string[] = [];
let zuZweit: string;
let wege: { einsatz: string; auftrag: number; befehl: number };

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  ich = await benutzerAnlegen(page, 'fuehrungskraft');
  zweiter = await benutzerAnlegen(page, 'fuehrungskraft');
  for (const { id } of [ich, zweiter])
    await sende(page, `/api/users/${id}`, { neue_oberflaeche: true }, 'PATCH');
  const addUebung = async (bezeichnung: string) => {
    const { id } = await sende(page, '/api/incidents', { bezeichnung, einsatzart: 'uebung' });
    for (const wer of [ich, zweiter])
      await mitgliedEintragen(page, String(id), wer.id, 'fuehrungspersonal');
    return String(id);
  };
  for (const { breite, hand } of SCHIRME) {
    const id = await addUebung(`Übung Ablauf ${breite} ${hand}`);
    await sende(page, `/api/incidents/${id}/units`, { name: WER });
    leere.push(id);
  }
  zuZweit = await addUebung('Übung zu zweit');
  const einsatz = await addUebung('Übung Wege');
  const auftrag = await erteile(page, einsatz, 20, TEXT, { an: ['Bauhof'] });
  const { id: befehl } = await sende(page, `/api/incidents/${einsatz}/orders`, {
    vorlage: 'befehl_lad',
    titel: 'Räumung Unterstadt',
    abschnitte: [{ schluessel: 'auftrag', text: 'Unterstadt räumen.' }],
  });
  wege = { einsatz, auftrag, befehl };
  for (const wer of [ich, zweiter]) await benachrichtigungenQuittieren(wer);
  await page.close();
  if (BILDER) mkdirSync(BILDER, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, ich.benutzername, ich.passwort, { startseite: false });
});

const seite = (id: string, ziel = '') => `/einsaetze/${id}/auftraege${ziel}`;
const akteVon = (page: Page, nr = 1) =>
  page.getByRole('complementary', { name: `Auftrag ${nr}`, exact: true });
const bild = async (page: Page, name: string) => {
  if (BILDER) await page.screenshot({ path: `${BILDER}/${name}.png` });
};
const ladeAuftraege = async (page: Page, einsatz: string, frage = '') => {
  const r = await page.request.get(`/api/incidents/${einsatz}/tasks${frage}`);
  expect(r.ok()).toBe(true);
  return (await r.json()) as { bearbeitungsstatus: string; empfaenger: object[] }[];
};

for (const [i, umstaende] of SCHIRME.entries()) {
  const { hand, breite } = umstaende;
  test(`erteilen, quittieren, vollziehen, abnehmen: ${breite}, ${hand}`, async ({ page }) => {
    const einsatz = leere[i];
    const akte = akteVon(page);
    const fuss = akte.locator('.ll-akte-fuss');
    let griffe = 0;
    /** Drückt, sobald die Taste steht, und nur, wenn sie ganz im Bild ist. */
    const druecke = async (taste: ReturnType<Page['getByRole']>, was: string) => {
      await liesKurz(taste);
      await expectGanzImBild(taste);
      await taste.click();
      griffe += 1;
      await bild(page, `${breite}-${hand}-${String(griffe).padStart(2, '0')}-${was}`);
    };
    await ladeInUmstaenden(page, seite(einsatz), umstaende);

    await druecke(page.getByRole('button', { name: 'Auftrag erteilen', exact: true }), 'neu');
    const formular = page.getByRole('complementary', { name: 'Neuer Auftrag' });
    await formular.getByRole('checkbox', { name: WER, exact: true }).click();
    await formular.getByRole('textbox', { name: 'Auftrag', exact: true }).fill(TEXT);
    const erteilen = formular.getByRole('button', { name: `An ${WER} erteilen` });
    // Quer rollt der Fuß mit dem Formular mit.
    await erteilen.scrollIntoViewIfNeeded();
    await druecke(erteilen, 'erteilt');
    await expect(akte).toContainText(TEXT);

    await druecke(fuss.getByRole('button', { name: 'Quittung eintragen' }), 'quittiert');
    await expect(fuss.getByRole('button', { name: 'Quittung eintragen' })).toHaveCount(0);
    await druecke(fuss.getByRole('button', { name: 'Vollzug melden' }), 'vollzug');
    const meldung = akte.getByRole('textbox', { name: 'Vollzugsmeldung' });
    await expect(meldung).toBeFocused();
    await page.keyboard.type('Zufahrt ist frei.');
    await druecke(akte.getByRole('button', { name: 'Vollzug melden' }), 'vollzogen');
    await expect(akte.getByRole('region', { name: 'Vollzugsmeldung' })).toContainText(
      'Zufahrt ist frei.',
    );

    // Abgenommen wird er an seiner Zeile; offen ist danach nichts mehr.
    await druecke(
      page.getByRole('button', { name: breite < 1000 ? 'zurück' : 'Schließen', exact: true }),
      'liste',
    );
    await expect(akte).toHaveCount(0);
    const fehlt = page.getByRole('region', { name: 'Abnahme fehlt 1' });
    await druecke(fehlt.getByRole('button', { name: /^Abnehmen/ }), 'abgenommen');
    await expect(page.locator('.ll-quittung')).toContainText('Auftrag 1 abgenommen');
    await expect(fehlt).toHaveCount(0);
    expect(griffe).toBe(7);
    await expect.poll(async () => (await sammle(page, umstaende)).befunde).toEqual([]);

    await expect
      .poll(async () =>
        (await ladeAuftraege(page, einsatz, '?phase=abgeschlossen')).map(
          (a) => a.bearbeitungsstatus,
        ),
      )
      .toEqual(['abgenommen']);
  });
}

test('zu zweit am selben Auftrag: Der Zweite sieht, was der Erste tat, und nichts geschieht doppelt', async ({
  page,
  browser,
}) => {
  const drueben = await (await browser.newContext()).newPage();
  await bereiteMessungVor(drueben);
  await anmeldenAls(drueben, zweiter.benutzername, zweiter.passwort, { startseite: false });
  const id = await erteile(page, zuZweit, 20, TEXT, { an: ['Bauhof'] });
  await ladeInUmstaenden(page, seite(zuZweit), { hand: 'hand', licht: 'tag', breite: 390 });
  await ladeInUmstaenden(drueben, seite(zuZweit, `?auftrag=${id}`), {
    hand: 'maus',
    licht: 'tag',
    breite: 1440,
  });
  const akte = akteVon(drueben);
  const fuss = akte.locator('.ll-akte-fuss');
  const quittieren = fuss.getByRole('button', { name: 'Quittung eintragen' });
  await liesKurz(quittieren);

  // Der Erste quittiert an der Zeile. Drüben kommt davon noch nichts an, und der Zweite drückt auch.
  let gibFrei = () => {};
  const frei = new Promise<void>((r) => (gibFrei = r));
  let halten = true;
  await drueben.route('**/api/incidents/*/tasks**', async (route) => {
    if (halten && route.request().method() === 'GET') await frei;
    await route.fallback();
  });
  await page.getByRole('button', { name: /^Quittung eintragen an Auftrag 1/ }).click();
  await expect(page.locator('.ll-quittung')).toContainText('Auftrag 1, Bauhof quittiert');
  const [davor] = await ladeAuftraege(page, zuZweit);
  await quittieren.click();
  await expect(quittieren).toHaveCount(0);
  await expect(akte.getByRole('alert')).toHaveCount(0);
  await expect(akte.getByRole('region', { name: 'Empfänger' })).toContainText(/quittiert/);
  // Die Quittung ist vom Ersten: Der Zweite erfährt es und bekommt keinen Rückweg dafür.
  const meldung = drueben.locator('.ll-quittung');
  await expect(meldung).toContainText(/Auftrag 1, Bauhof inzwischen quittiert, \d+/);
  await expect(meldung.getByRole('button', { name: 'Zurücknehmen' })).toHaveCount(0);
  await expect(akte.locator('.ll-rueckweg')).toHaveCount(0);
  await bild(drueben, 'zu-zweit-inzwischen-quittiert-1440');
  halten = false;
  gibFrei();
  const [danach] = await ladeAuftraege(page, zuZweit);
  expect(danach.empfaenger, 'wann und von wem bleibt beim Ersten').toEqual(davor.empfaenger);

  // Der Zweite schreibt am Vollzug, der Erste ist schneller: Der Text bleibt, und es steht da, warum.
  const vollzug = fuss.getByRole('button', { name: 'Vollzug melden' });
  await liesKurz(vollzug);
  await vollzug.click();
  const text = akte.getByRole('textbox', { name: 'Vollzugsmeldung' });
  await text.fill('Zufahrt ist frei, sagt');
  await page.getByRole('button', { name: new RegExp(TEXT) }).click();
  const hier = akteVon(page);
  const melden = hier.locator('.ll-akte-fuss').getByRole('button', { name: 'Vollzug melden' });
  await liesKurz(melden);
  await melden.click();
  await hier.getByRole('textbox', { name: 'Vollzugsmeldung' }).fill('Zufahrt ist frei.');
  const senden = hier.getByRole('button', { name: 'Vollzug melden' });
  await liesKurz(senden);
  await senden.click();
  await expect(
    akte.getByText('Der Vollzug ist inzwischen gemeldet. Der Text ist nicht gesendet.'),
  ).toBeVisible();
  await expect(text).toHaveValue('Zufahrt ist frei, sagt');
  await bild(drueben, 'zu-zweit-vollzug-1440');

  // Der Zweite nimmt ab, beim Ersten steht es in der offenen Akte.
  const abnehmen = fuss.getByRole('button', { name: 'Abnehmen' });
  await liesKurz(abnehmen);
  await abnehmen.click();
  await expect(hier).toContainText('Abgenommen');
  await expect(hier.getByRole('button', { name: 'Abnehmen' })).toHaveCount(0);
  await bild(page, 'zu-zweit-abgenommen-390');
  await drueben.context().close();
});

for (const [breite, hand] of [
  [390, 'hand'],
  [1440, 'maus'],
] as const)
  test(`Zurück, Neuladen und Link führen zu Auftrag und Befehl: ${breite}`, async ({
    page,
    context,
  }) => {
    await ladeInUmstaenden(page, seite(wege.einsatz), { hand, licht: 'tag', breite });
    for (const [key, name] of [
      ['auftrag', 'Auftrag 1'],
      ['befehl', 'Befehl, Fassung 1'],
    ] as const)
      await test.step(key, async () => {
        const akteIn = (p: Page) => p.getByRole('complementary', { name, exact: true });
        const zeile = page.locator(`#${key}-${wege[key]}`);
        await zeile.click();
        await expect(akteIn(page)).toBeVisible();
        const link = page.url();
        expect(link).toContain(`/auftraege?${key}=${wege[key]}`);
        await page.goBack();
        await expect(akteIn(page)).toHaveCount(0);
        await expect(zeile).toBeInViewport();
        await page.goForward();
        await expect(akteIn(page)).toBeVisible();
        await page.reload();
        await expect(akteIn(page)).toBeVisible();
        expect(page.url()).toBe(link);
        await page.goBack();
        await expect(akteIn(page)).toHaveCount(0);
        await expect(zeile).toBeVisible();

        // Der Link in einem neuen Fenster: Dort führt „zurück“ zur Liste, auch ohne Verlauf davor.
        const neues = await context.newPage();
        await neues.setViewportSize(page.viewportSize()!);
        await neues.goto(link);
        await expect(akteIn(neues)).toBeVisible();
        await neues
          .getByRole('button', { name: breite === 390 ? 'zurück' : 'Schließen', exact: true })
          .click();
        await expect(akteIn(neues)).toHaveCount(0);
        await expect(neues.locator(`#${key}-${wege[key]}`)).toBeVisible();
        expect(new URL(neues.url()).pathname).toBe(seite(wege.einsatz));
        await neues.close();
      });
  });

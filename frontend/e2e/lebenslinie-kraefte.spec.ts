import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
  messeSeite,
  messeStand,
  trageEin,
  type Umstaende,
} from './lebenslinie-kern';
import { oeffneAbmeldenRueckfrage, oeffneMenue } from './menue-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  anmeldenImFormular,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';
import { seedeVorlage, type GesaeteVorlage } from './vorlage-kern';

// Die Kräftetafel des neuen Rahmens (`src/lebenslinie/kraefte/`) im echten Browser: Maße in jeder
// Hand, 60 Einheiten, ein Name mit 80 Zeichen, die Links der alten Seiten. Was in welchem Fall im
// Block steht, prüft Vitest.
//
// Mutationsproben, je einmal rot gesehen:
//  • Name in `EinheitBlock.css` 1 px niedriger → „Zielhöhe … 35 statt 36“
//  • ohne `overflow-wrap` an `.ll-einheit-zeilen` → „Ragt hinaus“
//  • ohne `min-width` an `.ll-ort-knopf` → „Zielbreite … „Kräfte“: 55 statt 72“
//  • ohne `padding-block-start` am Kopf der Akte → „Abstand … „‹ zurück“: 8.6 statt 10“
//  • ohne „Mehr“ am Gerippe → „Summe 0.11“ (Verschiebung, 390 mit Handschuh)
//  • ohne Anker in `Seite.tsx` → „Sie steht, wo sie stand … 65.5 statt höchstens 1“ (Handy, zurück)
//  • am Handy alle Fragen und je Einheit Auftrag und Fahrzeuge → „2 statt mindestens 4“ (erstes Bild)

// 80 Zeichen ohne Lücke: Nur so bricht nichts von selbst.
const LANG = 'KatastrophenschutzbetreuungsverpflegungsunterstützungseinsatzgruppeNordrheinWest';
const ABSCHNITTE = ['Sanitätsdienst', 'Betreuung', 'Technische Einsatzleitung und Logistik'];
let einsatzId: string;
let voll: string;
/** Mehr Abschnitte, als nebeneinander passen; im letzten ist niemand. */
let breit: string;
let letzter: number;
/** Einsatzbeginn: Die Abschnitte stehen, noch keine Einheit. */
let leer: string;
/** Wie `breit`; hier kommen im Test Einheiten dazu. */
let live: string;
/** Hier geht jemand mitten in einer Rückmeldung weiter; dabei entsteht ein Alarm. */
let entwurf: string;
/** Abschnitte mit rund 100 Zeichen im Namen. */
let lang: string;
/** Am Handy länger als ein Bild, mit zwei belegten Abschnitten; hier kommen im Test Einheiten dazu. */
let handy: { id: string; einheiten: number[] };
/** Im zweiten Abschnitt ist nur ein Auftrag überfällig, im dritten weicht ein Fahrzeug ab. */
let zuTun: string;
const LANGE_ABSCHNITTE = [1, 2, 3, 4, 5, 6, 7, 8].map(
  (nr) =>
    `Abschnitt ${nr}: Betreuung und Verpflegung der Betroffenen aus den geräumten Straßen am Hafen, Nordseite`,
);
let vorlage: GesaeteVorlage;
let konto: { benutzername: string; passwort: string };
let sanZug: number;
let langeEinheit: number;
let betreuung: number;
/** Je Einsatz die Einheit, deren Rückmeldung überfällig ist. */
const ueberfaellig = new Map<string, number>();

const wireAb = (minuten: number) =>
  new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await browser.newPage();
  const post = async (pfad: string, data: object) => {
    const r = await page.request.post(pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return ((await r.json()) as { id: number }).id;
  };
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungskraft');
  const addUebung = async (bezeichnung: string, abschnitte = ABSCHNITTE) => {
    const id = String(await post('/api/incidents', { bezeichnung, einsatzart: 'uebung' }));
    await mitgliedEintragen(page, id, neu.id, 'fuehrungspersonal');
    const sektoren: number[] = [];
    for (const name of abschnitte)
      sektoren.push(await post(`/api/incidents/${id}/sectors`, { name }));
    return { id, sektoren };
  };

  const klein = await addUebung('Übung Kräftetafel');
  einsatzId = klein.id;
  betreuung = klein.sektoren[1];
  const basis = `/api/incidents/${einsatzId}`;
  sanZug = await post(`${basis}/units`, { name: 'San-Zug 6', abschnitt_id: klein.sektoren[0] });
  await post(`${basis}/units/${sanZug}/timeline`, {
    art: 'eintreffen',
    zeitpunkt_at: wireAb(-180),
  });
  await post(`${basis}/units`, { name: 'Trupp Süd', ueber_einheit_id: sanZug });
  langeEinheit = await post(`${basis}/units`, { name: LANG, abschnitt_id: betreuung });
  await post(`${basis}/units`, { name: 'Rettungsstaffel' });
  const wagen = await post(`${basis}/vehicles`, { adhoc: { funkrufname: '83-1' } });
  const zugeordnet = await page.request.put(`${basis}/units/${sanZug}/vehicles/${wagen}`);
  expect(zugeordnet.ok(), await zugeordnet.text()).toBe(true);
  await post(`${basis}/tasks`, {
    auftrag_text: 'Zelte aufbauen und die Verletztensammelstelle an der Halle übernehmen',
    empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: sanZug }],
  });
  const nf = await post(`${basis}/resource-requests`, {
    art: 'RTW',
    anzahl: 2,
    adressat_kategorie: 'leitstelle',
  });
  await post(`${basis}/resource-requests/${nf}/commitment`, { rufnamen: ['83-7', '83-8'] });
  ueberfaellig.set(einsatzId, sanZug);

  const gross = await addUebung('Übung Kräftetafel voll');
  voll = gross.id;
  for (let nr = 1; nr <= 60; nr += 1) {
    const einheit = await post(`/api/incidents/${voll}/units`, {
      name: `Einheit ${nr}`,
      abschnitt_id: gross.sektoren[nr % 3],
    });
    if (nr === 17) ueberfaellig.set(voll, einheit);
    if (nr === 5)
      await post(`/api/incidents/${voll}/units`, { name: 'Trupp 5a', ueber_einheit_id: einheit });
    if (nr === 23)
      await post(`/api/incidents/${voll}/tasks`, {
        auftrag_text: 'Deich sichern',
        frist_at: wireAb(-20),
        empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: einheit }],
      });
  }

  const addBreit = async (bezeichnung: string) => {
    const { id, sektoren } = await addUebung(
      bezeichnung,
      [1, 2, 3, 4, 5].map((nr) => `Abschnitt ${nr}`),
    );
    for (const nr of [1, 2, 3, 4]) {
      const einheit = await post(`/api/incidents/${id}/units`, {
        name: `Trupp ${nr}`,
        abschnitt_id: sektoren[nr - 1],
      });
      if (nr === 1) ueberfaellig.set(id, einheit);
    }
    return { id, sektoren };
  };
  const viele = await addBreit('Übung Kräftetafel breit');
  breit = viele.id;
  letzter = viele.sektoren[4];
  live = (await addBreit('Übung Kräftetafel live')).id;
  entwurf = (await addBreit('Übung Kräftetafel Entwurf')).id;
  const stelle = await page.request.put(`/api/incidents/${entwurf}/members/${neu.id}`, {
    data: { einsatz_rolle: 'fuehrungspersonal', fuehrungsfunktion: 's3' },
  });
  expect(stelle.ok(), await stelle.text()).toBe(true);
  const langeNamen = await addUebung('Übung Kräftetafel lang', LANGE_ABSCHNITTE);
  lang = langeNamen.id;
  for (const [i, sektor] of langeNamen.sektoren.entries())
    await post(`/api/incidents/${lang}/units`, { name: `Trupp ${i + 1}`, abschnitt_id: sektor });
  for (let nr = 1; nr <= 5; nr += 1)
    await post(`/api/incidents/${lang}/units`, { name: `Einheit ${nr}` });

  const schmal = await addUebung('Übung Kräftetafel Handy');
  handy = { id: schmal.id, einheiten: [] };
  for (let nr = 11; nr <= 25; nr += 1) {
    const id = await post(`/api/incidents/${handy.id}/units`, {
      name: `Einheit ${nr}`,
      abschnitt_id: schmal.sektoren[nr < 23 ? 0 : 1],
    });
    handy.einheiten.push(id);
    if (nr === 11) ueberfaellig.set(handy.id, id);
  }

  const faellig = await addUebung('Übung Kräftetafel zu tun');
  zuTun = faellig.id;
  const [nord, sued, mitte] = await Promise.all(
    ['Zug Nord', 'Zug Süd', 'Zug Mitte'].map((name, i) =>
      post(`/api/incidents/${zuTun}/units`, { name, abschnitt_id: faellig.sektoren[i] }),
    ),
  );
  ueberfaellig.set(zuTun, nord);
  await post(`/api/incidents/${zuTun}/tasks`, {
    auftrag_text: 'Deich sichern',
    frist_at: wireAb(-20),
    empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: sued }],
  });
  const katalog = (await (await page.request.get('/api/vehicle-statuses')).json()) as {
    id: number;
    fms_anker: number | null;
  }[];
  for (const [nr, fms] of [4, 4, 3, 1].entries()) {
    const fahrzeug = `/api/incidents/${zuTun}`;
    const id = await post(`${fahrzeug}/vehicles`, { adhoc: { funkrufname: `84-${nr + 1}` } });
    for (const antwort of [
      await page.request.patch(`${fahrzeug}/vehicles/${id}`, {
        data: { status_id: katalog.find((s) => s.fms_anker === fms)!.id },
      }),
      await page.request.put(`${fahrzeug}/units/${mitte}/vehicles/${id}`),
    ])
      expect(antwort.ok(), await antwort.text()).toBe(true);
  }

  leer = (
    await addUebung(
      'Übung Kräftetafel leer',
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((nr) => `Abschnitt ${nr}`),
    )
  ).id;

  vorlage = await seedeVorlage(page, 'll-');

  const schalter = await page.request.patch(`/api/users/${neu.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  konto = neu;
  await benachrichtigungenQuittieren(konto);
  await page.close();
});

/** Rückmeldefristen entstehen mit der Zeit; hier steht je Einsatz eine abgelaufene da. */
test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await page.route('**/reports/check-ins', (route) => {
    const id = /incidents\/(\d+)\//.exec(route.request().url())![1];
    return route.fulfill({
      json: {
        abschnitte: [],
        einheiten: [
          {
            bezug_id: ueberfaellig.get(id),
            meldung_id: 1,
            lfd_nr: 1,
            ereigniszeit: wireAb(-130),
            faellig_at: wireAb(-10),
            inhalt: 'Lage unverändert',
            meldeweg: 'funk',
            ruht: false,
          },
        ],
        frist_min: 120,
        seit_eintreffen: [],
      },
    });
  });
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const kraefte = (id: string, rest = 'kraefteuebersicht') => `/einsaetze/${id}/${rest}`;
const einheit = (page: Page, name: string) =>
  page.locator('.ll-tafel').getByRole('button', { name, exact: true });
const spalte = (page: Page, titel: string) => page.locator('.ll-tafel').getByLabel(titel);
const klappe = (page: Page, titel: string) =>
  page.locator('.ll-tafel-klappe').filter({ hasText: titel });
/** Am Handy sind die Abschnitte Klappen: Öffnet den, in dem `name` steht. */
const openAbschnittVon = async (page: Page, name: string) => {
  const zeile = page.locator('.ll-einheit-name').filter({ hasText: name });
  await expect(zeile.first()).toBeAttached();
  const zu = page
    .locator('.ll-tafel-spalte')
    .filter({ has: zeile })
    .locator(".ll-tafel-klappe[aria-expanded='false']");
  if (await zu.count()) await zu.click();
};
/** Die Köpfe der Tafel, die ganz dastehen; ein angeschnittener trägt „…“. */
const sichtbareKoepfe = (page: Page) =>
  page.locator('.ll-kraefte .ll-tafel-flaeche').evaluate((f) => {
    const platz = f.getBoundingClientRect();
    return [...f.children].flatMap((s) => {
      const r = s.getBoundingClientRect();
      if (r.right <= platz.left + 1 || r.left >= platz.right - 1) return [];
      const isGanz = r.left >= platz.left - 1 && r.right <= platz.right + 1;
      return [s.querySelector('h2')!.textContent + (isGanz ? '' : '…')];
    });
  });
/** Nimmt die Taste oben und unten den Druck an, oder liegt etwas auf ihr? */
const expectTreffbar = async (taste: Locator) => {
  await expectGanzImBild(taste);
  const isFrei = await taste.evaluate((t) => {
    const { left, right, top, bottom } = t.getBoundingClientRect();
    return [top + 3, bottom - 3].every((y) =>
      t.contains(document.elementFromPoint((left + right) / 2, y)),
    );
  });
  expect(isFrei, 'Die Taste nimmt den Druck an').toBe(true);
};
const weiterTaste = (page: Page) => page.getByRole('button', { name: /^noch \d Abschnitte?: / });
/** Erst mit ihr stehen alle Listen, die Verschiebung zählt sonst das Gerippe mit. */
const waitForTafel = (page: Page) =>
  expect(page.getByText(/\d{4}, fällig seit/).first()).toBeVisible();

for (const u of [
  { breite: 390, hand: 'hand', licht: 'tag' },
  { breite: 390, hand: 'handschuh', licht: 'nacht' },
  { breite: 820, hand: 'hand', licht: 'daemmerung' },
  { breite: 1280, hand: 'handschuh', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'daemmerung' },
] satisfies Umstaende[])
  test(`Tafel und Akte halten ihre Maße: ${u.breite}, ${u.hand}, ${u.licht}`, async ({ page }) => {
    await ladeInUmstaenden(page, kraefte(einsatzId), u);
    await expect(einheit(page, 'San-Zug 6')).toBeVisible();
    await waitForTafel(page);
    await messeSeite(page, u, 'Kräftetafel');
    await openAbschnittVon(page, LANG);
    await messeStand(page, u, 'Kräftetafel, zwei Abschnitte offen');
    await einheit(page, LANG).click();
    await expect(page.locator('.ll-akte')).toContainText(LANG);
    await messeStand(page, u, 'Kräftetafel mit Akte');

    // Alles aufgeklappt, an einer leeren und an einer besetzten Einheit.
    for (const name of [LANG, 'San-Zug 6']) {
      await page.goto(
        kraefte(einsatzId, `kraefteuebersicht?einheit=${name === LANG ? langeEinheit : sanZug}`),
      );
      const akte = page.getByRole('complementary', { name });
      const zu = akte.locator('details:not([open]) > summary');
      await expect(akte.locator('summary', { hasText: /^Material/ })).toBeVisible();
      while ((await zu.count()) > 0) await zu.last().click();
      expect(
        await akte.locator('.ll-akte-inhalt').evaluate((f) => f.scrollWidth - f.clientWidth),
        'Die Akte rollt nicht quer',
      ).toBe(0);
      await messeStand(page, u, `Akte ${name}, aufgeklappt`);
    }
  });

// Jede Fläche frisch geladen, in jedem Licht: Verschiebung, Maße und Kontraste, Fokusweg. Und ohne zu
// rollen steht da, was als Nächstes zu tun ist. In vier Fällen maß die Tafel schon der Test darüber.
const TAFEL_GEMESSEN = [
  '390 hand tag',
  '390 handschuh nacht',
  '1280 handschuh tag',
  '1440 maus daemmerung',
];
const FLAECHEN = {
  Kräftetafel: { suche: () => '', taste: undefined },
  Akte: { suche: () => `?einheit=${sanZug}`, taste: 'Rückmeldung eintragen' },
  '„Einheit bilden“': { suche: () => '?bilden=neu', taste: 'Einheit bilden' },
} as const;
for (const mass of [
  { breite: 1440, hand: 'maus' },
  { breite: 1280, hand: 'handschuh' },
  { breite: 390, hand: 'hand' },
  { breite: 390, hand: 'handschuh' },
] as const)
  for (const licht of ['tag', 'daemmerung', 'nacht'] as const)
    for (const [name, { suche, taste }] of Object.entries(FLAECHEN))
      test(`${name} hält frisch geladen ihre Maße, der nächste Schritt steht im Bild: ${mass.breite}, ${mass.hand}, ${licht}`, async ({
        page,
      }) => {
        const u: Umstaende = { ...mass, licht };
        await ladeInUmstaenden(page, kraefte(einsatzId, `kraefteuebersicht${suche()}`), u);
        await expectTreffbar(
          taste
            ? page.locator('.ll-akte-fuss').getByRole('button', { name: taste })
            : page.locator('.ll-zuerst').getByRole('button').first(),
        );
        if (taste || !TAFEL_GEMESSEN.includes(`${u.breite} ${u.hand} ${licht}`))
          await messeSeite(page, u, name);
      });

test('60 Einheiten: kurz, nur wo etwas fällig ist ganz; keine Zahl steht vor den Daten da', async ({
  page,
}) => {
  const u: Umstaende = { breite: 1440, hand: 'maus', licht: 'tag' };
  await ladeInUmstaenden(page, kraefte(voll), u);
  await expect(einheit(page, 'Einheit 17')).toBeVisible();
  await waitForTafel(page);
  await expect(page.locator('.ll-einheit')).toHaveCount(61);
  const hoehe = async (name: string) =>
    (await page
      .locator('.ll-einheit')
      .filter({ has: page.getByRole('button', { name, exact: true }) })
      .boundingBox())!.height;
  expect(await hoehe('Einheit 17')).toBeGreaterThan((await hoehe('Einheit 20')) + 20);
  expect(await hoehe('Einheit 23')).toBeGreaterThan((await hoehe('Einheit 20')) + 20);
  await messeStand(page, u, 'Kräftetafel mit 60 Einheiten');
});

test('Öffnen und Schließen der Akte lässt die Tafel stehen und gibt den Fokus zurück', async ({
  page,
}) => {
  await ladeInUmstaenden(page, kraefte(voll), { breite: 1440, hand: 'maus', licht: 'tag' });
  await waitForTafel(page);
  const name = einheit(page, 'Einheit 40');
  await name.scrollIntoViewIfNeeded();
  const vorher = await page.evaluate(() => window.scrollY);
  await name.click();
  const akte = page.locator('.ll-akte');
  await expect(akte).toContainText('Einheit 40');
  // Tafel und Akte sind eine Seite an zwei Adressen: In der Ortszeile bleibt es „Kräfte“.
  const module = page.getByRole('navigation', { name: 'Module', exact: true });
  await expect(module.getByRole('link', { name: 'Kräfte' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(module.getByText('Einheiten')).toHaveCount(0);
  await akte.getByRole('button', { name: 'Schließen' }).click();
  await expect(akte).toHaveCount(0);
  await expect(name).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(vorher);
});

for (const [u, hasAkte] of [
  [{ breite: 1440, hand: 'maus', licht: 'tag' }, true],
  [{ breite: 1280, hand: 'handschuh', licht: 'tag' }, false],
] satisfies [Umstaende, boolean][])
  test(`Kein Abschnitt ist angeschnitten, am Rand steht der Weg zu den anderen: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(breit), u);
    await expect(einheit(page, 'Trupp 1')).toBeVisible();
    await waitForTafel(page);
    if (hasAkte) {
      await einheit(page, 'Trupp 2').click();
      await expect(page.locator('.ll-akte')).toContainText('Trupp 2');
    }
    const sichtbar = () => sichtbareKoepfe(page);
    const weiter = weiterTaste(page);
    const zurueck = page.getByRole('button', { name: /^zurück zu / });
    const anfang = ['Neu / ohne Abschnitt', 'Abschnitt 1', 'Abschnitt 2'];
    await expect.poll(sichtbar).toEqual(anfang);
    await expect(weiter).toHaveText('noch 3 Abschnitte: Abschnitt 3, Abschnitt 4, Abschnitt 5');
    await expect(zurueck).toHaveCount(0);
    await messeStand(page, u, 'Kräftetafel mit Taste am Rand');

    // Der Fokus geht mit: Die nächste Taste liegt im ersten neuen Abschnitt.
    await weiter.scrollIntoViewIfNeeded();
    const oben = await page.evaluate(() => window.scrollY);
    await weiter.click();
    await expect.poll(sichtbar).toEqual(['Abschnitt 3', 'Abschnitt 4', 'Abschnitt 5']);
    await expect(spalte(page, 'Abschnitt 3')).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(oben);
    await expect(weiter).toHaveCount(0);
    await page.keyboard.press('Tab');
    await expect(einheit(page, 'Trupp 3')).toBeFocused();

    await expect(zurueck).toHaveText('zurück zu Neu / ohne Abschnitt');
    await zurueck.click();
    await expect.poll(sichtbar).toEqual(anfang);
    await expect(spalte(page, 'Neu / ohne Abschnitt')).toBeFocused();

    // Mit der Tastatur weiter, ohne die Taste: Auch dann steht kein Abschnitt halb da.
    await einheit(page, 'Trupp 2').focus();
    await page.keyboard.press('Tab');
    await expect(einheit(page, 'Trupp 3')).toBeFocused();
    await expect.poll(sichtbar).toEqual(['Abschnitt 3', 'Abschnitt 4', 'Abschnitt 5']);
  });

for (const u of [
  { breite: 1440, hand: 'maus', licht: 'tag' },
  { breite: 1280, hand: 'handschuh', licht: 'tag' },
] satisfies Umstaende[])
  test(`Auch lauter leere Abschnitte stehen ganz da oder in der Taste: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(leer), u);
    await expect(page.locator('.ll-kraefte-start')).toBeVisible();
    const alle = [
      'Neu / ohne Abschnitt',
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((nr) => `Abschnitt ${nr}`),
    ];
    const weiter = weiterTaste(page);
    await expect(weiter).toBeVisible();
    await messeStand(page, u, 'Kräftetafel am Einsatzbeginn');
    // Von Halt zu Halt: Was dasteht und was die Taste zählt, sind zusammen alle.
    const gesehen: string[] = [];
    while (gesehen.length < alle.length) {
      const naechster = alle[gesehen.length];
      await expect.poll(async () => (await sichtbareKoepfe(page))[0]).toBe(naechster);
      gesehen.push(...(await sichtbareKoepfe(page)));
      expect(gesehen).toEqual(alle.slice(0, gesehen.length));
      const rest = alle.length - gesehen.length;
      await expect(weiter).toHaveCount(rest > 0 ? 1 : 0);
      if (rest === 0) break;
      await expect(weiter).toContainText(`noch ${rest} Abschnitt`);
      // Nach jedem Druck nimmt eine Taste 400 ms nichts an.
      const neu = page.getByRole('region', { name: alle[gesehen.length], exact: true });
      await expect(async () => {
        await weiter.click({ timeout: 1000 });
        await expect(neu).toBeFocused({ timeout: 200 });
      }).toPass();
    }
  });

for (const [u, ab] of [
  [{ breite: 1440, hand: 'maus', licht: 'tag' }, 3],
  [{ breite: 1280, hand: 'handschuh', licht: 'tag' }, 2],
] satisfies [Umstaende, number][])
  test(`Lange Namen machen die Tasten am Rand nicht hoch: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(lang), u);
    await expect(einheit(page, 'Einheit 1')).toBeVisible();
    const hoehe = async (ziel: Locator) => (await ziel.boundingBox())!.height;
    const drittel = (await hoehe(page.locator('.ll-kraefte .ll-tafel'))) / 3;
    const weiter = weiterTaste(page);
    expect(await hoehe(weiter)).toBeLessThan(drittel);
    // Gekürzt ist nur, was man sieht: Vorgelesen und beim Zeigen steht der Name ganz da.
    const dahinter = LANGE_ABSCHNITTE.slice(ab);
    const genannt = dahinter.slice(0, 3);
    await expect(weiter).toHaveAccessibleName(
      `noch ${dahinter.length} Abschnitte: ${genannt.join(', ')} und ${dahinter.length - 3} weitere`,
    );
    for (const name of genannt) await expect(weiter.getByTitle(name)).toBeVisible();
    await messeStand(page, u, 'Kräftetafel mit langen Namen');

    // Am letzten Halt führt auch „zurück“ zu einem langen Namen.
    await einheit(page, 'Trupp 8').focus();
    const zurueck = page.getByRole('button', { name: /^zurück zu / });
    await expect(zurueck).toHaveAccessibleName(`zurück zu ${LANGE_ABSCHNITTE[ab]}`);
    expect(await hoehe(zurueck)).toBeLessThan(drittel);
  });

test('Neues kommt sofort, solange der Fokus nur zeigt, wo man ist: nach der Taste am Rand und nach einem Klick auf Text', async ({
  page,
}) => {
  await ladeInUmstaenden(page, kraefte(live), { breite: 1440, hand: 'maus', licht: 'tag' });
  await waitForTafel(page);
  const bilde = async (name: string) => {
    const r = await page.request.post(`/api/incidents/${live}/units`, { data: { name } });
    expect(r.ok(), await r.text()).toBe(true);
  };
  const uebernehmen = page.getByRole('button', { name: /Änderung(en)? übernehmen/ });

  // Ohne Zeiger auf der Tafel: Er hielte sie mit Recht an.
  await weiterTaste(page).press('Enter');
  const ziel = page.locator('.ll-tafel-spalte:focus');
  await expect(ziel).toBeVisible();
  await bilde('Neu nach der Taste');
  await expect(einheit(page, 'Neu nach der Taste')).toBeAttached();
  await expect(ziel).toBeVisible();

  // Danach nimmt die Spalte keinen Fokus mehr an, auch nicht mit einem Klick.
  await page.keyboard.press('Tab');
  await expect(page.locator('.ll-tafel-spalte[tabindex]')).toHaveCount(0);
  await spalte(page, 'Abschnitt 4').getByRole('heading').click();
  await page.mouse.move(0, 0);
  await bilde('Neu nach dem Klick');
  await expect(einheit(page, 'Neu nach dem Klick')).toBeAttached();

  // Ein Ziel hält weiter an.
  await einheit(page, 'Trupp 4').focus();
  await bilde('Wartet');
  await expect(uebernehmen).toHaveText('1 Änderung übernehmen');
  await expect(einheit(page, 'Wartet')).toHaveCount(0);
});

for (const { mitAkte, ...u } of [
  { breite: 390, hand: 'hand', licht: 'tag', mitAkte: false },
  { breite: 390, hand: 'handschuh', licht: 'daemmerung', mitAkte: false },
  // Neben der Akte bleiben der Tafel 580 px.
  { breite: 1280, hand: 'handschuh', licht: 'tag', mitAkte: true },
] satisfies (Umstaende & { mitAkte: boolean })[])
  test(`„Änderungen übernehmen“ ist auch mit Frage und Suche zu sehen und zu treffen: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    const bilde = async (name: string) => {
      const r = await page.request.post(`/api/incidents/${live}/units`, { data: { name } });
      expect(r.ok(), await r.text()).toBe(true);
    };
    const marke = `${u.breite} ${u.hand}`;
    await ladeInUmstaenden(page, kraefte(live), u);
    await waitForTafel(page);
    // Wer eine Akte ansah, steht wieder auf ihrer Einheit; am Handy hält das die Tafel an.
    const besuche = async () => {
      await openAbschnittVon(page, 'Trupp 2');
      await einheit(page, 'Trupp 2').click();
      const akte = page.locator('[data-vorn] .ll-akte');
      await expect(akte).toContainText('Trupp 2');
      if (mitAkte) return einheit(page, 'Trupp 2').focus();
      await akte.getByRole('button', { name: /zurück/ }).click();
      await expect(einheit(page, 'Trupp 2')).toBeFocused();
    };
    const uebernehmen = page.getByRole('button', { name: '2 Änderungen übernehmen' });
    const kopf = page.locator('.ll-kraefte-kopf');
    const showKopf = async () => {
      await expect(uebernehmen).toBeAttached();
      await kopf.evaluate((k) => k.scrollIntoView({ block: 'center' }));
    };

    const alleFragen = page.getByRole('button', { name: 'Alle Fragen' });
    if (await alleFragen.isVisible()) await alleFragen.click();
    await page.getByRole('button', { name: /^ohne Auftrag/ }).click();
    await expect(kopf).toContainText(/Zeigt (\d+) von \1/);
    const hoehe = (await kopf.boundingBox())!.height;
    await besuche();
    await bilde(`Frage A ${marke}`);
    await bilde(`Frage B ${marke}`);
    await showKopf();
    await expectTreffbar(uebernehmen);
    await expect(kopf.getByText(/^Zeigt \d+ von \d+$/)).toBeInViewport({ ratio: 1 });
    expect((await kopf.boundingBox())!.height, 'Die Tafel rückt nicht').toBe(hoehe);
    await messeStand(page, u, 'Kräftetafel mit Frage und wartenden Änderungen');
    await uebernehmen.click();
    // Am Handy kann ihr Abschnitt zugeklappt sein.
    await expect(
      page.locator('.ll-einheit-name').filter({ hasText: `Frage B ${marke}` }),
    ).toBeAttached();
    // Am Handy stehen die Klappen danach wieder wie vor der Frage.
    const alleZeigen = page.getByRole('button', { name: 'Alle zeigen' });
    await alleZeigen.click();
    await expect(alleZeigen).toHaveCount(0);

    const suche = page.getByRole('textbox', { name: 'Suche' });
    await suche.fill(`Suche ${marke}`);
    await expect(page.getByText('kein Treffer', { exact: true })).toBeVisible();
    await besuche();
    await bilde(`Suche ${marke}`);
    await bilde(`Danach ${marke}`);
    await showKopf();
    await expectTreffbar(uebernehmen);
    await expect(page.getByText('kein Treffer', { exact: true })).toBeVisible();
    await uebernehmen.click();
    await expect(page.getByText('1 von 1', { exact: true })).toBeVisible();
    await expect(page.locator("[data-gefunden='aktuell']")).toContainText(`Suche ${marke}`);
  });

test('Geht die Akte auf, bleibt der Abschnitt der Einheit ganz im Bild; ein Link führt in jeden', async ({
  page,
}) => {
  const ganz = (titel: string) =>
    spalte(page, titel).evaluate((s) => {
      const r = s.getBoundingClientRect();
      const platz = s.parentElement!.getBoundingClientRect();
      return r.left >= platz.left - 1 && r.right <= platz.right + 1;
    });
  await ladeInUmstaenden(page, kraefte(breit), { breite: 1440, hand: 'maus', licht: 'tag' });
  await waitForTafel(page);
  await einheit(page, 'Trupp 4').click();
  await expect(page.locator('.ll-akte')).toContainText('Trupp 4');
  await expect.poll(() => ganz('Abschnitt 4')).toBe(true);
  await page.goto(kraefte(breit, `kraefteuebersicht?filter_abschnitt=${letzter}`));
  await expect(page).toHaveURL(/kraefteuebersicht$/);
  await expect.poll(() => ganz('Abschnitt 5')).toBe(true);
});

test('Aufgeklappte Untereinheiten bleiben offen, der Fokus kehrt zu der angetippten zurück', async ({
  page,
}) => {
  await ladeInUmstaenden(page, kraefte(voll), { breite: 1440, hand: 'maus', licht: 'tag' });
  await waitForTafel(page);
  const name = einheit(page, 'Trupp 5a');
  await page.locator('.ll-tafel').getByText('Untereinheiten').click();
  await name.click();
  const akte = page.locator('.ll-akte');
  await expect(akte).toContainText('Trupp 5a');
  await akte.getByRole('button', { name: 'Schließen' }).click();
  await expect(akte).toHaveCount(0);
  await expect(name).toBeVisible();
  await expect(name).toBeFocused();
});

/** Fünf überfällige Rückmeldungen: mehr, als in jeder Hand ohne Druck dastehen. */
async function stelleFuenfOffene(page: Page) {
  const einheiten = await page.request
    .get(`/api/incidents/${voll}/units`)
    .then(async (r) => (await r.json()) as { id: number }[]);
  await page.route('**/reports/check-ins', (route) =>
    route.fulfill({
      json: {
        abschnitte: [],
        einheiten: einheiten.slice(0, 5).map(({ id }, i) => ({
          bezug_id: id,
          meldung_id: i + 1,
          lfd_nr: i + 1,
          ereigniszeit: wireAb(-130),
          faellig_at: wireAb(-10),
          inhalt: 'Lage unverändert',
          meldeweg: 'funk',
          ruht: false,
        })),
        frist_min: 120,
        seit_eintreffen: [],
      },
    }),
  );
}

for (const { hoechstens, ...u } of [
  { breite: 1440, hand: 'maus', licht: 'tag', hoechstens: 360 },
  { breite: 1280, hand: 'handschuh', licht: 'daemmerung', hoechstens: 540 },
] satisfies (Umstaende & { hoechstens: number })[])
  test(`Die Tafel steht im ersten Bild, auch wenn viel offen ist: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await stelleFuenfOffene(page);
    await ladeInUmstaenden(page, kraefte(voll), u);
    await waitForTafel(page);
    await expect(page.getByRole('heading', { name: 'Offen 5' })).toBeVisible();
    const tafel = page.locator('.ll-kraefte .ll-tafel');
    const oberkante = async () => (await tafel.boundingBox())!.y;
    const vorher = await oberkante();
    expect(vorher).toBeLessThanOrEqual(hoechstens);
    // Nicht nur im Fenster, sondern über dem, was am unteren Rand steht.
    const rand = (await page.locator('.ll-rahmen-unten').boundingBox())!.y;
    const name = (await tafel.locator('.ll-einheit-name').first().boundingBox())!;
    expect(name.y + name.height).toBeLessThanOrEqual(rand);
    await page.getByRole('button', { name: /^ohne Rückmeldung/ }).click();
    await expect(page.getByText('Zeigt 5 von 61', { exact: true })).toBeVisible();
    await expectGanzImBild(page.getByRole('button', { name: 'Alle zeigen' }));
    expect(await oberkante()).toBe(vorher);
  });

for (const u of [
  { breite: 390, hand: 'hand', licht: 'tag' },
  { breite: 1280, hand: 'handschuh', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'tag' },
] satisfies Umstaende[])
  test(`Eine hängende Abfrage verbirgt die Tafel nicht, und sie springt nicht nach: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await stelleFuenfOffene(page);
    let antworte = () => {};
    const frei = new Promise<void>((r) => (antworte = r));
    await page.route('**/reports/check-ins', async (route) => {
      await frei;
      await route.fallback();
    });
    await page.route('**/resource-requests', async (route) => {
      await frei;
      await route.fallback();
    });
    await ladeInUmstaenden(page, kraefte(voll), u);
    // Am Handy steht schon ihr Abschnitt offen: Ihr Auftrag ist überfällig.
    await expect(einheit(page, 'Einheit 23')).toBeVisible();
    const zuerst = page.locator('.ll-zuerst');
    await expect(zuerst).toContainText('lädt');
    const oberkante = async () => (await page.locator('.ll-kraefte .ll-tafel').boundingBox())!.y;
    const vorher = await oberkante();
    antworte();
    await expect(page.getByRole('heading', { name: 'Offen 5' })).toBeVisible();
    // Ein langer Satz bricht am Handy anders um als das Gerippe.
    expect(Math.abs((await oberkante()) - vorher)).toBeLessThanOrEqual(u.breite < 768 ? 24 : 1);
  });

for (const u of [
  { breite: 390, hand: 'hand', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'tag' },
] satisfies Umstaende[])
  test(`„Noch einmal laden“ für eine Nebenliste rückt die Tafel nicht: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    let isKaputt = true;
    let antworte = () => {};
    const frei = new Promise<void>((r) => (antworte = r));
    await page.route('**/reports/check-ins', async (route) => {
      if (isKaputt) return route.fulfill({ status: 500, json: {} });
      await frei;
      await route.fulfill({
        json: { abschnitte: [], einheiten: [], frist_min: 120, seit_eintreffen: [] },
      });
    });
    await ladeInUmstaenden(page, kraefte(breit), u);
    await expect(einheit(page, 'Trupp 1')).toBeVisible();
    const taste = page.getByRole('button', { name: 'Noch einmal laden' });
    await expect(taste).toBeVisible();
    const zeile = page.locator('.ll-kraefte-zeile .ll-zustandszeile');
    // Es bleibt wirklich leer: Hier ist nichts offen, was Platz bräuchte.
    await expect(page.getByRole('heading', { name: /^Offen/ })).toHaveCount(0);
    const oberkante = async () => (await page.locator('.ll-kraefte .ll-tafel').boundingBox())!.y;
    const vorher = await oberkante();
    isKaputt = false;
    await taste.click();
    await expect(zeile).toHaveText('Rückmeldungen: lädt');
    expect(await oberkante()).toBe(vorher);
    antworte();
    await expect(zeile).toHaveText('Rückmeldungen: geladen');
    expect(await oberkante()).toBe(vorher);
  });

for (const u of [
  { breite: 390, hand: 'hand', licht: 'nacht' },
  { breite: 1280, hand: 'handschuh', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'daemmerung' },
] satisfies Umstaende[])
  test(`Eine Frage dämpft und lässt alles stehen, die Suche führt hin: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(voll), u);
    await waitForTafel(page);
    const alleFragen = page.getByRole('button', { name: 'Alle Fragen' });
    if (await alleFragen.isVisible()) await alleFragen.click();
    const lage = () =>
      page
        .locator('.ll-einheit, .ll-kraefte-kopf, .ll-fragen')
        .evaluateAll((alle) =>
          alle.map((e) => [e.getBoundingClientRect().top + window.scrollY, e.clientHeight]),
        );
    const vorher = await lage();
    await page.getByRole('button', { name: /^ohne Rückmeldung/ }).click();
    await expect(page.getByText('Zeigt 1 von 61', { exact: true })).toBeVisible();
    await expect(page.locator('.ll-einheit-zeilen:not([data-gedaempft])')).toHaveCount(1);
    expect(await lage()).toEqual(vorher);
    // Der Treffer hebt sich mit der Fläche ab, nicht nur durch die Schrift der anderen.
    const grund = (e: Locator) => e.evaluate((n) => getComputedStyle(n).backgroundColor);
    const treffer = page.locator('.ll-einheit-zeilen[data-treffer]');
    await expect(treffer).toHaveCount(1);
    expect(await grund(treffer)).toBe(await grund(page.locator('.ll-tafel-kopf').first()));
    expect(await grund(page.locator('.ll-einheit-zeilen[data-gedaempft]').first())).toBe(
      'rgba(0, 0, 0, 0)',
    );
    await messeStand(page, u, 'Kräftetafel mit Frage');
    await page.getByRole('button', { name: 'Alle zeigen' }).click();
    await expect(page.locator('[data-gedaempft]')).toHaveCount(0);

    const suche = page.getByRole('textbox', { name: 'Suche' });
    await suche.pressSequentially('einheit 5');
    await expect(page.getByText('1 von 15', { exact: true })).toBeVisible();
    await expect(suche).toBeInViewport();
    const aktuell = page.locator("[data-gefunden='aktuell']");
    const gezeigt: string[] = [];
    // Die Pfeile ziehen weiter; Enter öffnet den gezeigten Treffer.
    for (let nr = 0; nr < 4; nr += 1) {
      await suche.press('ArrowDown');
      await expectGanzImBild(aktuell, 1);
      gezeigt.push((await aktuell.locator('.ll-einheit-name').textContent())!);
    }
    expect(new Set(gezeigt).size).toBeGreaterThan(2);
    await expect(suche).toBeFocused();
    await messeStand(page, u, 'Kräftetafel mit Treffern');

    // Auch in einer zugeklappten Untereinheit.
    await suche.fill('trupp 5a');
    await suche.press('ArrowDown');
    await expect(einheit(page, 'Trupp 5a')).toBeVisible();
    await expectGanzImBild(aktuell, 1);
    await expect(page).toHaveURL(/kraefteuebersicht$/);
    await suche.press('Enter');
    await expect(page.locator('[data-vorn] .ll-akte')).toContainText('Trupp 5a');
  });

for (const u of [
  { breite: 390, hand: 'hand', licht: 'nacht' },
  { breite: 390, hand: 'handschuh', licht: 'tag' },
  { breite: 1280, hand: 'handschuh', licht: 'daemmerung' },
  { breite: 1440, hand: 'maus', licht: 'tag' },
] satisfies Umstaende[])
  test(`Rückmeldung und Eintreffen stehen neben der Tafel, ihre Taste ganz im Bild: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    const akte = page.locator('[data-vorn] .ll-akte');
    const gefuellt = page.locator(
      ".ll-taste-platz:not([data-zustand='gesperrt']) > .ll-taste-haupt:visible",
    );
    await ladeInUmstaenden(page, kraefte(einsatzId), u);
    await waitForTafel(page);
    await page.locator('.ll-zuerst').getByRole('button', { name: 'Rückmeldung eintragen' }).click();
    await expect(
      akte.getByText(
        /^wird Meldung und ETB-Eintrag, über Funk, \d{4}\. Lässt sich nicht zurücknehmen\.$/,
      ),
    ).toBeVisible();
    await expectGanzImBild(akte.getByRole('button', { name: 'Rückmeldung eintragen' }));
    await expect(gefuellt).toHaveCount(1);
    // Mit dem Finger geht sonst die Bildschirmtastatur auf, obwohl schon alles dasteht.
    const wortlaut = akte.getByRole('textbox', { name: 'Wortlaut' });
    await expect(wortlaut).toHaveValue('Lage unverändert');
    if (u.hand === 'maus') await expect(wortlaut).toBeFocused();
    else await expect(wortlaut).not.toBeFocused();
    await messeStand(page, u, 'Rückmeldung');
    await page.keyboard.press('Escape');

    const zuerst = page.locator('.ll-zuerst');
    const weitere = zuerst.getByRole('button', { name: /weitere$/ });
    if (await weitere.isVisible()) await weitere.click();
    await zuerst.getByRole('button', { name: 'Eintreffen eintragen' }).click();
    await expect(
      akte.getByText(
        /^wird 2 Einheiten im Einsatz und ETB-Eintrag, \d{4}\. Lässt sich nicht zurücknehmen\.$/,
      ),
    ).toBeVisible();
    await akte.getByText('Verbleib').click();
    await expectGanzImBild(akte.getByRole('button', { name: 'Eintreffen eintragen' }));
    await expect(gefuellt).toHaveCount(1);
    await messeStand(page, u, 'Eintreffen');
  });

/** Öffnet „Einheit bilden“ und wählt die gesäte Vorlage. */
const oeffneVorlage = async (page: Page, id: string, u: Umstaende) => {
  await ladeInUmstaenden(page, kraefte(id, 'kraefteuebersicht?bilden=vorlage'), u);
  const akte = page.locator('[data-vorn] .ll-akte');
  await akte.getByRole('radio', { name: vorlage.zug, exact: true }).click();
  await expect(akte.getByText('Wer ist wirklich dabei?')).toBeVisible();
  return akte;
};

for (const u of [
  { breite: 390, hand: 'hand', licht: 'tag' },
  { breite: 390, hand: 'handschuh', licht: 'nacht' },
  { breite: 1280, hand: 'handschuh', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'daemmerung' },
] satisfies Umstaende[])
  test(`„Einheit bilden“ steht im Platz, die Taste bleibt stehen, was auch gewählt ist: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(einsatzId), u);
    await waitForTafel(page);
    await page.getByRole('button', { name: 'Einheit bilden', exact: true }).click();
    const leeres = page.getByRole('complementary', { name: 'Einheit bilden' });
    await expectGanzImBild(leeres.getByRole('button', { name: 'Einheit bilden', exact: true }));
    await messeStand(page, u, 'Einheit bilden');

    const akte = await oeffneVorlage(page, einsatzId, u);
    // Die Auswahl ist zu: Der Name steht im Bild, „Kommt mit“ höchstens eine Bildhöhe der Akte darunter.
    await expect(akte.locator('summary', { hasText: vorlage.zug }).first()).toBeFocused();
    await expect(akte.getByRole('textbox', { name: 'Name' })).toBeInViewport({ ratio: 0.99 });
    const weg = await akte.getByRole('heading', { name: 'Kommt mit' }).evaluate((titel) => {
      let rollt = titel.parentElement!;
      while (!/auto|scroll/.test(getComputedStyle(rollt).overflowY)) rollt = rollt.parentElement!;
      const unten = rollt.getBoundingClientRect().bottom;
      return (titel.getBoundingClientRect().bottom - unten) / rollt.clientHeight;
    });
    expect(weg).toBeLessThanOrEqual(1);
    const taste = akte.locator('.ll-akte-fuss .ll-taste-haupt');
    await expect(taste).toHaveAccessibleName(/^Zug mit 1 Untereinheit und 3 Fahrzeugen bilden$/);
    await expectTreffbar(taste);
    const vorher = await taste.boundingBox();
    await akte.getByRole('button', { name: 'alle 5 übernehmen' }).click();
    await expect(taste).toHaveAccessibleName(/ 3 Fahrzeugen und 5 Kräften bilden$/);
    expect(await taste.boundingBox()).toEqual(vorher);
    const kommtMit = akte.getByRole('region', { name: 'Kommt mit' });
    await kommtMit.getByRole('button', { name: 'keine' }).click();
    await expect(taste).toHaveAccessibleName('Zug mit 1 Untereinheit und 5 Kräften bilden');
    expect(await taste.boundingBox()).toEqual(vorher);
    // Alles offen: So steht jede Zeile in der Messung.
    const zu = akte.locator('details:not([open]) > summary');
    while (await zu.count()) await zu.first().click();
    await messeStand(page, u, 'Einheit bilden aus Vorlage');
  });

test('Vergibt jemand ein Fahrzeug, während jemand bildet, entsteht nichts, und der Fokus steht an der Zeile', async ({
  page,
}) => {
  const u = { breite: 390, hand: 'hand', licht: 'tag' } satisfies Umstaende;
  const akte = await oeffneVorlage(page, breit, u);
  const taste = akte.locator('.ll-akte-fuss .ll-taste-haupt');
  const units = `/api/incidents/${breit}/units`;
  const zaehle = async () => ((await (await page.request.get(units)).json()) as object[]).length;
  const vorher = await zaehle();
  // Dazwischen: Die Nachricht des Servers kommt erst nach dem Druck an.
  await page.route('**/api/incidents/*/units/from-template', async (route) => {
    const fremd = await page.request.post(`/api/incidents/${breit}/vehicles`, {
      data: { fahrzeug_id: vorlage.fahrzeugIds.rtw1 },
    });
    expect(fremd.ok(), await fremd.text()).toBe(true);
    const { id } = (await fremd.json()) as { id: number };
    const an = await page.request.put(`${units}/${ueberfaellig.get(breit)}/vehicles/${id}`);
    expect(an.ok(), await an.text()).toBe(true);
    await route.continue();
  });
  await taste.click();
  const zeile = akte.getByRole('checkbox', { name: vorlage.fahrzeuge.rtw1 });
  await expect(zeile).toBeFocused();
  await expect(zeile).toHaveAttribute('aria-invalid', 'true');
  await expect(zeile).toBeInViewport({ ratio: 0.9 });
  await expect(zeile).not.toBeChecked();
  await expect(akte.getByRole('alert').filter({ hasText: 'Nichts gebildet' })).toBeVisible();
  expect(await zaehle()).toBe(vorher);
  await messeStand(page, u, 'Einheit bilden, abgelehnt');
});

for (const u of [
  { breite: 390, hand: 'hand', licht: 'tag' },
  { breite: 1280, hand: 'handschuh', licht: 'daemmerung' },
] satisfies Umstaende[])
  test(`Kommt keine Antwort, steht das im Bild, auch wenn die Liste unten steht: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    const akte = await oeffneVorlage(page, leer, u);
    await akte.getByText('Wer ist wirklich dabei?').scrollIntoViewIfNeeded();
    await page.route('**/api/incidents/*/units/from-template', (route) => route.abort());
    await akte.locator('.ll-akte-fuss .ll-taste-haupt').click();
    const hinweis = akte.getByText(/kam keine Antwort, ob es sie gibt, ist ungewiss/);
    await expect(hinweis).toBeInViewport({ ratio: 0.99 });
    await messeStand(page, u, 'Einheit bilden, ohne Antwort');
  });

test('Gebildet, aber die Antwort geht verloren: eine Einheit, ein Eintrag, und sie steht zum Öffnen da', async ({
  page,
}) => {
  const u = { breite: 1440, hand: 'maus', licht: 'tag' } satisfies Umstaende;
  await ladeInUmstaenden(page, kraefte(live, 'kraefteuebersicht?bilden=neu'), u);
  const akte = page.locator('[data-vorn] .ll-akte');
  await akte.getByRole('textbox', { name: 'Name' }).fill('Fachgruppe Licht');
  let gesendet = 0;
  await page.route('**/api/incidents/*/units', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    gesendet += 1;
    const gebucht = await page.request.post(route.request().url(), {
      data: route.request().postDataJSON() as object,
    });
    expect(gebucht.status(), await gebucht.text()).toBe(201);
    await route.abort();
  });
  await akte.getByRole('button', { name: 'Einheit bilden', exact: true }).click();
  await expect(akte.getByText(/kam keine Antwort. Jetzt gibt es „Fachgruppe Licht“/)).toBeVisible();
  await expect(akte.locator('.ll-akte-fuss')).toContainText('Erst klären');
  await messeStand(page, u, 'Einheit bilden, ungewiss');
  await akte.getByRole('button', { name: 'Ist die eigene' }).click();
  await expect(page.getByRole('complementary', { name: 'Fachgruppe Licht' })).toBeFocused();
  expect(gesendet).toBe(1);
  const etb = (await (await page.request.get(`/api/incidents/${live}/etb`)).json()) as {
    inhalt: string;
  }[];
  expect(etb.filter((e) => e.inhalt.includes('Fachgruppe Licht'))).toHaveLength(1);
});

test('Eine Rückmeldung geht hinaus, wird quittiert, und das Formular ist weg', async ({ page }) => {
  await ladeInUmstaenden(page, kraefte(live), { breite: 1440, hand: 'maus', licht: 'tag' });
  await waitForTafel(page);
  await page.locator('.ll-zuerst').getByRole('button', { name: 'Rückmeldung eintragen' }).click();
  const akte = page.getByRole('complementary', { name: 'Rückmeldung Trupp 1' });
  await trageEin(akte, 'Rückmeldung eintragen');
  await expect(page.getByText(/^Rückmeldung Trupp 1 eingetragen, Meldung \d+$/)).toBeVisible();
  await expect(akte).toHaveCount(0);
  const { inhalt, einheit_id } = await page.request
    .get(`/api/incidents/${live}/reports`)
    .then(async (r) => ((await r.json()) as { inhalt: string; einheit_id: number }[])[0]);
  expect({ inhalt, einheit_id }).toEqual({
    inhalt: 'Lage unverändert',
    einheit_id: ueberfaellig.get(live),
  });
});

for (const { height, ...u } of [
  { breite: 844, hand: 'hand', licht: 'tag', height: 390 },
  // So niedrig, dass weder Zeitlinie noch Schreibzeile unten stehen.
  { breite: 1280, hand: 'maus', licht: 'daemmerung', height: 480 },
] satisfies (Umstaende & { height: number })[])
  test(`Die nächste Akte beendet die Quittung, ihre Taste ist frei: ${u.breite}×${height}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(
      page,
      kraefte(live, 'kraefteuebersicht?rueckmeldung=') + ueberfaellig.get(live),
      u,
    );
    await page.setViewportSize({ width: u.breite, height });
    const akte = page.locator('[data-vorn] .ll-akte');
    await trageEin(akte, 'Rückmeldung eintragen');
    const quittung = page.getByRole('status', { name: 'Quittung' });
    await expect(quittung).toHaveText(/^Rückmeldung Trupp 1 eingetragen, Meldung \d+$/);
    await einheit(page, 'Trupp 2').click();
    const taste = akte.getByRole('button', { name: 'Rückmeldung eintragen' });
    await expect(taste).toBeVisible();
    await expect(quittung).toHaveText('', { timeout: 1_000 });
    await expectTreffbar(taste);
  });

/**
 * Sendet eine Rückmeldung zu Trupp 1, schließt das Formular und öffnet die nächste Einheit, bevor der
 * Server antwortet. `antworte` lässt die Antwort durch: die echte oder eine Ablehnung.
 */
const sendeUndOeffneNaechste = async (
  page: Page,
  u: Umstaende,
  height: number,
  einsatz = live,
  naechste = 'Trupp 2',
) => {
  let antworte: (isAbgelehnt: boolean) => void = () => {};
  const antwort = new Promise<boolean>((r) => (antworte = r));
  await page.route('**/api/incidents/*/reports', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    if (await antwort)
      return route.fulfill({ status: 422, json: { error: 'Einsatz ist beendet' } });
    await route.continue();
  });
  await ladeInUmstaenden(
    page,
    kraefte(einsatz, 'kraefteuebersicht?rueckmeldung=') + ueberfaellig.get(einsatz),
    u,
  );
  await page.setViewportSize({ width: u.breite, height });
  const akte = page.locator('[data-vorn] .ll-akte');
  await trageEin(akte, 'Rückmeldung eintragen');
  await akte.getByRole('button', { name: /^(Schließen|zurück)/ }).click();
  await openAbschnittVon(page, naechste);
  await einheit(page, naechste).click();
  await expect(akte).toContainText(naechste);
  const taste = akte.getByRole('button', { name: 'Rückmeldung eintragen' });
  await expect(taste).toBeVisible();
  return { akte, taste, antworte };
};

for (const { height, ...u } of [
  { breite: 390, hand: 'hand', licht: 'tag', height: 844 },
  { breite: 844, hand: 'hand', licht: 'tag', height: 390 },
  { breite: 1280, hand: 'maus', licht: 'daemmerung', height: 480 },
  { breite: 1440, hand: 'maus', licht: 'tag', height: 900 },
] satisfies (Umstaende & { height: number })[])
  test(`Eine Ablehnung nach dem Schließen bleibt stehen und verdeckt die nächste Akte nicht: ${u.breite}×${height}`, async ({
    page,
  }) => {
    const { akte, taste, antworte } = await sendeUndOeffneNaechste(page, u, height);
    antworte(true);
    const ablehnung = page.locator('.ll-rahmen-ablehnung');
    await expect(ablehnung.getByRole('alert')).toHaveText(
      'Rückmeldung Trupp 1 nicht eingetragen: Einsatz ist beendet',
    );
    await expectGanzImBild(ablehnung.getByRole('alert'));
    await expectTreffbar(taste);
    await expectTreffbar(ablehnung.getByRole('button', { name: 'Schließen' }));
    await expectTreffbar(ablehnung.getByRole('button', { name: 'Öffnen' }));
    await ablehnung.getByRole('button', { name: 'Öffnen' }).click();
    await expect(akte.getByRole('textbox', { name: 'Wortlaut' })).toHaveValue('Lage unverändert');
    await expect(ablehnung).toHaveCount(0);
  });

for (const { height, ...u } of [
  { breite: 844, hand: 'hand', licht: 'tag', height: 390 },
  { breite: 1280, hand: 'maus', licht: 'daemmerung', height: 480 },
] satisfies (Umstaende & { height: number })[])
  test(`Eine Quittung, die erst bei offener nächster Akte kommt, wird nur angesagt: ${u.breite}×${height}`, async ({
    page,
  }) => {
    const { akte, taste, antworte } = await sendeUndOeffneNaechste(page, u, height);
    antworte(false);
    const quittung = page.getByRole('status', { name: 'Quittung' });
    await expect(quittung).toHaveText(/^Rückmeldung Trupp 1 eingetragen, Meldung \d+$/);
    await expectTreffbar(taste);
    // Ist sie nicht mehr im Weg, steht sie da.
    await akte.getByRole('button', { name: /^(Schließen|zurück)/ }).click();
    await expect(akte).toHaveCount(0);
    await expectTreffbar(quittung);
  });

test('Das Einsatzmenü bleibt offen, wenn die Weiche erst danach zum Modul springt (LLH-2712)', async ({
  page,
}) => {
  const kopf = page.locator('[data-lfh="ll-rahmen-kopf"]');
  const name = kopf.getByRole('button', { name: /^Einsatz / });
  const menue = page.getByRole('navigation', { name: 'Einsatz wechseln' });
  await ladeInUmstaenden(page, kraefte(live), { breite: 1440, hand: 'maus', licht: 'tag' });
  // Langsames Laden: Die Einstellungen des Ziels kommen erst, wenn das Menü schon offen ist.
  let antworte = () => {};
  const antwort = new Promise<void>((r) => (antworte = r));
  await page.route(`**/api/incidents/${entwurf}/settings`, async (route) => {
    await antwort;
    await route.fallback();
  });
  await name.click();
  await menue.locator(`a[href^="/einsaetze/${entwurf}?"]`).click();
  // Der Wechsel selbst ist gedrückt und schließt es.
  await expect(menue).toBeHidden();
  await expect(name).toHaveAccessibleName(/^Einsatz Übung Kräftetafel Entwurf/);
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${entwurf}\\?`));
  await name.click();
  await expect(menue).toBeVisible();
  antworte();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${entwurf}/kraefteuebersicht`));
  await waitForTafel(page);
  await expect(menue).toBeVisible();
  // Ein bewusster Seitenwechsel schließt es weiterhin.
  await menue.locator(`a[href^="/einsaetze/${live}?"]`).click();
  await expect(menue).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${live}/kraefteuebersicht`));
  await expect(menue).toBeHidden();
});

test.describe('Wer mitten in einer Rückmeldung weitergeht', () => {
  const TEXT = 'Brauchen Wasser und zwei Tragen';
  const formular = (page: Page) => page.locator('[data-vorn] .ll-akte');
  const wortlaut = (page: Page) => formular(page).getByRole('textbox', { name: 'Wortlaut' });
  const beginne = async (page: Page, u: Umstaende) => {
    await ladeInUmstaenden(
      page,
      kraefte(entwurf, 'kraefteuebersicht?rueckmeldung=') + ueberfaellig.get(entwurf),
      u,
    );
    await wortlaut(page).fill(TEXT);
  };
  const gehZurLage = async (page: Page) => {
    await page
      .getByRole('navigation', { name: 'Bereiche' })
      .getByRole('link', { name: 'Lage', exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(`/einsaetze/${entwurf}/lage-dashboard`));
    await expect(page.locator('.ll-tafel')).toHaveCount(0);
  };
  const MAUS: Umstaende = { breite: 1440, hand: 'maus', licht: 'tag' };

  for (const u of [MAUS, { breite: 390, hand: 'hand', licht: 'tag' }] satisfies Umstaende[])
    test(`findet den Text nach „Lage“ und zurück: ${u.breite}`, async ({ page }) => {
      await beginne(page, u);
      if (u.breite < 768) await formular(page).getByRole('button', { name: 'zurück' }).click();
      await gehZurLage(page);
      await page.goBack();
      if (u.breite < 768) {
        await openAbschnittVon(page, 'Trupp 1');
        await einheit(page, 'Trupp 1').click();
        await formular(page).getByRole('button', { name: 'Rückmeldung eintragen' }).click();
      }
      await expect(wortlaut(page)).toHaveValue(TEXT);
      await expect(formular(page).getByText(/^Angefangen \d{4}$/)).toBeVisible();
      await expectTreffbar(formular(page).getByRole('button', { name: 'Verwerfen' }));
      await formular(page).getByRole('button', { name: 'Verwerfen' }).click();
      await expect(wortlaut(page)).toHaveCount(0);
    });

  test('liest nach einer Ablehnung über „Öffnen“ den Text und den Grund', async ({ page }) => {
    let antworte = () => {};
    const antwort = new Promise<void>((r) => (antworte = r));
    await page.route('**/api/incidents/*/reports', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await antwort;
      await route.fulfill({ status: 422, json: { error: 'Einsatz ist beendet' } });
    });
    await beginne(page, MAUS);
    await trageEin(formular(page), 'Rückmeldung eintragen');
    await gehZurLage(page);
    antworte();
    await page.locator('.ll-rahmen-ablehnung').getByRole('button', { name: 'Öffnen' }).click();
    await expect(wortlaut(page)).toHaveValue(TEXT);
    await expect(formular(page).getByRole('alert')).toHaveText(
      'Nicht eingetragen: Einsatz ist beendet',
    );
  });

  test('findet nach Einsatzwechsel und Abmelden ein leeres Formular', async ({ page }) => {
    const kopf = page.locator('[data-lfh="ll-rahmen-kopf"]');
    const wechsle = async (id: string, name: string) => {
      await kopf.getByRole('button', { name: /^Einsatz / }).click();
      await page
        .getByRole('navigation', { name: 'Einsatz wechseln' })
        .locator(`a[href^="/einsaetze/${id}?"]`)
        .click();
      // Der Weg führt über die Weiche der Module; ein Menü, das vorher aufgeht, bleibt offen
      // (LLH-2712). Auf die Tafel wartet erst `oeffne`.
      await expect(kopf.getByRole('button', { name: `Einsatz ${name}` })).toBeVisible();
    };
    const oeffne = async () => {
      await waitForTafel(page);
      await page
        .locator('.ll-zuerst')
        .getByRole('button', { name: 'Rückmeldung eintragen' })
        .click();
      await expect(wortlaut(page)).toBeVisible();
    };
    await beginne(page, MAUS);
    await wechsle(live, 'Übung Kräftetafel live');
    await wechsle(entwurf, 'Übung Kräftetafel Entwurf');
    await oeffne();
    await expect(wortlaut(page)).toHaveValue('Lage unverändert');

    await wortlaut(page).fill(TEXT);
    const rueckfrage = await oeffneAbmeldenRueckfrage(
      page,
      await oeffneMenue(page, kopf.getByRole('button', { name: 'Benutzermenü' })),
    );
    await rueckfrage.getByRole('button', { name: 'Abmelden', exact: true }).click();
    await expect(page).toHaveURL(/\/login/);
    // Ohne neu zu laden: Der Speicher des Tabs ist derselbe.
    await anmeldenImFormular(page, konto.benutzername, konto.passwort);
    await page.locator(`a[href^="/einsaetze/${entwurf}"]`).first().click();
    await expect(page).toHaveURL(new RegExp(`/einsaetze/${entwurf}/ueberblick`));
    await page
      .getByRole('navigation', { name: 'Bereiche' })
      .getByRole('link', { name: 'Kräfte', exact: true })
      .click();
    await oeffne();
    await expect(wortlaut(page)).toHaveValue('Lage unverändert');
  });

  test('behält den Text, wenn ein Alarm über „Öffnen“ woanders hinführt', async ({
    page,
    browser,
  }) => {
    await beginne(page, MAUS);
    // Eigene Meldungen alarmieren nicht.
    const andere = await browser.newPage();
    await anmeldenAlsAdmin(andere, { startseite: false });
    const gemeldet = await andere.request.post(`/api/incidents/${entwurf}/reports`, {
      data: {
        absender: 'UHS Turnhalle',
        meldeweg: 'funk',
        inhalt: 'Reanimation läuft',
        meldungsart: 'sofortmeldung',
        ereigniszeit: wireAb(0),
      },
    });
    expect(gemeldet.ok(), await gemeldet.text()).toBe(true);
    await andere.close();
    // Eine eben erschienene Zeile nimmt 400 ms lang nichts an.
    await expect(async () => {
      const oeffnen = page.locator('.ll-alarmzeile').getByRole('button', { name: 'Öffnen' });
      if (await oeffnen.count()) await oeffnen.click({ timeout: 1_000 });
      await expect(page).not.toHaveURL(/kraefteuebersicht/, { timeout: 1_000 });
    }).toPass();
    await expect(page.locator('.ll-tafel')).toHaveCount(0);
    await page.goBack();
    await expect(wortlaut(page)).toHaveValue(TEXT);
  });
});

test('Am Handy bricht die Quittung um, die Nummer der Meldung bleibt lesbar', async ({ page }) => {
  await ladeInUmstaenden(page, kraefte(einsatzId), { breite: 390, hand: 'hand', licht: 'nacht' });
  await waitForTafel(page);
  await openAbschnittVon(page, LANG);
  await einheit(page, LANG).click();
  const akte = page.locator('[data-vorn] .ll-akte');
  await akte.getByRole('button', { name: 'Rückmeldung eintragen' }).click();
  await trageEin(
    page.getByRole('complementary', { name: `Rückmeldung ${LANG}` }),
    'Rückmeldung eintragen',
  );
  const quittung = page.getByRole('status', { name: 'Quittung' });
  await expect(quittung).toHaveText(/eingetragen, Meldung \d+$/);
  await expectGanzImBild(quittung);
  expect(await quittung.evaluate((q) => q.scrollHeight - q.clientHeight)).toBeLessThanOrEqual(1);
  // Sie wächst nach oben: Der Weg in ein anderes Modul und „Eintragen“ bleiben frei.
  const reihe = (await page.locator('.ll-rahmen-quittung').boundingBox())!;
  const bereiche = (await page.getByRole('navigation', { name: 'Bereiche' }).boundingBox())!;
  expect(reihe.y + reihe.height).toBeLessThanOrEqual(bereiche.y + 1);
});

test('Am Handy deckt die Quittung die Tasten einer Ablehnung nicht zu', async ({ page }) => {
  const u = { breite: 390, hand: 'hand', licht: 'tag' } satisfies Umstaende;
  const { akte, antworte } = await sendeUndOeffneNaechste(page, u, 844, einsatzId, LANG);
  antworte(true);
  const ablehnung = page.locator('.ll-rahmen-ablehnung');
  await expect(ablehnung).toBeVisible();
  await page.unroute('**/api/incidents/*/reports');
  await akte.getByRole('button', { name: 'Rückmeldung eintragen' }).click();
  await trageEin(
    page.getByRole('complementary', { name: `Rückmeldung ${LANG}` }),
    'Rückmeldung eintragen',
  );
  const quittung = page.getByRole('status', { name: 'Quittung' });
  await expect(quittung).toHaveText(/eingetragen, Meldung \d+$/);
  await expect(akte).toHaveCount(0);
  await expectGanzImBild(quittung);
  await expectGanzImBild(ablehnung.getByRole('alert'));
  // Ganz, nicht nur in der Mitte: Die Quittung wuchs von unten über ihren Rand.
  const oben = (await ablehnung.boundingBox())!;
  const reihe = (await page.locator('.ll-rahmen-quittung').boundingBox())!;
  expect(Math.min(oben.y + oben.height, reihe.y + reihe.height)).toBeLessThanOrEqual(
    Math.max(oben.y, reihe.y) + 1,
  );
  for (const name of ['Öffnen', 'Schließen'])
    await expectTreffbar(ablehnung.getByRole('button', { name }));
});

test('Auf Papier steht das Meldeblatt, vom Rahmen und der Tafel nichts', async ({ page }) => {
  await ladeInUmstaenden(page, kraefte(einsatzId), { breite: 1440, hand: 'maus', licht: 'nacht' });
  await waitForTafel(page);
  const blatt = page.locator('[data-lfh="meldeblatt-druck"]');
  await expect(blatt).toBeHidden();
  await page.evaluate(() => {
    window.print = () => {
      window.dispatchEvent(new Event('beforeprint'));
      document.body.dataset.gedruckt = '';
    };
  });
  await page.getByRole('button', { name: 'Mehr', exact: true }).click();
  // Gleich nach dem Öffnen nimmt das Menü keinen Klick an (`ungewoehnlichRiegel.ts`).
  const drucken = page.getByRole('menuitem', { name: 'Drucken oder als PDF' });
  await expect(async () => {
    // Der Druck kann den Klick über seine Frist halten; das Menü ist dann schon zu.
    if (await drucken.isVisible()) await drucken.click({ timeout: 1000 });
    await expect(drucken).toHaveCount(0, { timeout: 200 });
  }).toPass();
  await expect(page.locator('body[data-gedruckt]')).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('[data-lfh="druckkopf"]')).toContainText('4 Einheiten');
  await expect(blatt.getByText('San-Zug 6', { exact: true })).toBeVisible();
  await expect(blatt.locator('thead')).toBeVisible();
  for (const teil of ['.ll-rahmen-oben', '.ll-ort', '.ll-seite', '.ll-rahmen-unten'])
    await expect(page.locator(teil).first(), teil).toBeHidden();
});

test('Am Handy stehen im ersten Bild, was zu tun ist, und mindestens vier Einheiten oder Abschnitte', async ({
  page,
}) => {
  for (const id of [einsatzId, breit, voll, handy.id]) {
    await ladeInUmstaenden(page, kraefte(id), { breite: 390, hand: 'hand', licht: 'tag' });
    await waitForTafel(page);
    await expect(page.locator('.ll-zuerst').getByRole('button').first()).toBeInViewport({
      ratio: 1,
    });
    const ganz = await page.evaluate(() => {
      const oben = document.querySelector('.ll-rahmen-oben')!.getBoundingClientRect().bottom;
      const unten = document.querySelector('.ll-rahmen-unten')!.getBoundingClientRect().top;
      return [...document.querySelectorAll('.ll-tafel-kopf, .ll-einheit > .ll-einheit-zeilen')]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.height > 0 && r.top >= oben && r.bottom <= unten).length;
    });
    expect(ganz, `Einsatz ${id}`).toBeGreaterThanOrEqual(4);
  }
});

for (const weg of ['„zurück“', 'Browser-Zurück'] as const)
  test(`Am Handy steht nach der Akte dieselbe Einheit an derselben Stelle, auch wenn über ihr Neues kam: ${weg}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(handy.id), { breite: 390, hand: 'hand', licht: 'tag' });
    await waitForTafel(page);
    await openAbschnittVon(page, 'Einheit 25');
    const ziel = einheit(page, 'Einheit 20');
    await ziel.evaluate((e) =>
      window.scrollBy(0, e.getBoundingClientRect().top - window.innerHeight / 2),
    );
    await expect(ziel).toBeInViewport({ ratio: 1 });
    const read = () =>
      ziel.evaluate((e) => {
        const { top } = e.getBoundingClientRect();
        return { imBild: top, inListe: top + window.scrollY };
      });
    const vorher = await read();
    await ziel.click();
    const akte = page.getByRole('complementary', { name: 'Einheit 20' });
    await expect(akte).toBeFocused();

    // Über ihr bekommt eine andere Einheit eine Untereinheit.
    const name = `Trupp ${weg}`;
    const ueber_einheit_id = handy.einheiten[weg === 'Browser-Zurück' ? 1 : 2];
    const neu = await page.request.post(`/api/incidents/${handy.id}/units`, {
      data: { name, ueber_einheit_id },
    });
    expect(neu.ok(), await neu.text()).toBe(true);
    await expect(page.locator('.ll-einheit-name').filter({ hasText: name })).toBeAttached();

    if (weg === 'Browser-Zurück') await page.goBack();
    else await akte.getByRole('button', { name: 'zurück', exact: true }).click();
    await expect(akte).toBeHidden();
    await expect(ziel).toBeFocused();
    const nachher = await read();
    expect(nachher.inListe - vorher.inListe, 'Die Liste ist gewachsen').toBeGreaterThan(20);
    expect(Math.abs(nachher.imBild - vorher.imBild), 'Sie steht, wo sie stand').toBeLessThanOrEqual(
      1,
    );
    for (const titel of ['Sanitätsdienst', 'Betreuung'])
      await expect(klappe(page, titel)).toHaveAttribute('aria-expanded', 'true');
  });

test('Am Handy steht die Seite nach der Akte auch ganz unten, wo sie stand', async ({ page }) => {
  await ladeInUmstaenden(page, kraefte(handy.id), { breite: 390, hand: 'hand', licht: 'tag' });
  await waitForTafel(page);
  await openAbschnittVon(page, 'Einheit 25');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const vorher = await page.evaluate(() => window.scrollY);
  expect(vorher, 'Die Seite rollt').toBeGreaterThan(200);
  const name = await page.evaluate(() => {
    const oben = document.querySelector('.ll-rahmen-oben')!.getBoundingClientRect().bottom;
    const unten = document.querySelector('.ll-rahmen-unten')!.getBoundingClientRect().top;
    const ganz = [...document.querySelectorAll('.ll-einheit-name')].filter((e) => {
      const { top, bottom } = e.getBoundingClientRect();
      return top >= oben && bottom <= unten;
    });
    return ganz[ganz.length - 1].lastElementChild!.textContent!;
  });
  const akte = page.getByRole('complementary', { name });
  // Beim zweiten Mal weiß die Seite schon vor dem Öffnen, dass die Akte an ihre Stelle tritt.
  for (const wie of ['beim ersten Mal', 'beim zweiten Mal']) {
    await einheit(page, name).click();
    await expect(akte).toBeFocused();
    await akte.getByRole('button', { name: 'zurück', exact: true }).click();
    await expect(einheit(page, name)).toBeFocused();
    expect(await page.evaluate(() => window.scrollY), wie).toBe(vorher);
  }
});

test('In der Akte am Handy steht die Zeit der letzten Rückmeldung ganz da, auch wenn keine erwartet wird', async ({
  page,
}) => {
  await ladeInUmstaenden(
    page,
    kraefte(live, 'kraefteuebersicht?einheit=') + ueberfaellig.get(live),
    { breite: 390, hand: 'hand', licht: 'tag' },
  );
  const rueckmeldung = page.locator('[data-vorn] .ll-einheit-angaben dd').first();
  // `innerText`: Verborgenes zählt nicht.
  // Liegt die letzte Rückmeldung vor Mitternacht, trägt die Zeit den Tag davor (TTHHMM).
  await expect(rueckmeldung).toHaveText(/^(\d{2})?\d{4}, fällig seit (\d{2})?\d{4}/, {
    useInnerText: true,
  });
  await page.locator('[data-vorn] .ll-akte').getByRole('button', { name: 'zurück' }).click();
  await openAbschnittVon(page, 'Trupp 2');
  await einheit(page, 'Trupp 2').click();
  await expect(rueckmeldung).toHaveText(/^Rückmeldung nicht erwartet/, { useInnerText: true });
});

for (const { width, height, ...u } of [
  // 1280×720 auf 200 %.
  { breite: 1280, hand: 'maus', licht: 'tag', width: 640, height: 360 },
  // Ein schmales Fenster: Neben dem Text steht das Kürzel.
  { breite: 390, hand: 'maus', licht: 'tag', width: 390, height: 844 },
  { breite: 390, hand: 'handschuh', licht: 'tag', width: 360, height: 640 },
  { breite: 390, hand: 'handschuh', licht: 'tag', width: 640, height: 360 },
] satisfies (Umstaende & { width: number; height: number })[])
  test(`Auf den Tasten im Fuß einer Akte bricht kein Wort: ${width}×${height}, ${u.hand}`, async ({
    page,
  }) => {
    await ladeInUmstaenden(
      page,
      kraefte(live, 'kraefteuebersicht?einheit=') + ueberfaellig.get(live),
      u,
    );
    await page.setViewportSize({ width, height });
    const fuss = page.locator('[data-vorn] .ll-akte-fuss');
    /** Wörter, die auf mehr als einer Zeile stehen, und Tasten, die aus dem Fuß ragen. */
    const findGetrennte = () =>
      fuss.evaluate((e) => {
        const rand = e.getBoundingClientRect();
        return [...e.querySelectorAll('.ll-taste')].flatMap((taste) => {
          const { left, right } = taste.getBoundingClientRect();
          const texte = document.createTreeWalker(taste, NodeFilter.SHOW_TEXT);
          const text = texte.nextNode() as Text;
          const getrennt = [...text.data.matchAll(/[^\s-]+-?/g)].filter((wort) => {
            const stelle = document.createRange();
            stelle.setStart(text, wort.index);
            stelle.setEnd(text, wort.index + wort[0].length);
            return new Set([...stelle.getClientRects()].map((r) => Math.round(r.top))).size > 1;
          });
          return [
            ...getrennt.map((wort) => wort[0]),
            ...(left < rand.left || right > rand.right ? [`ragt hinaus: ${text.data}`] : []),
          ];
        });
      });
    const taste = fuss.getByRole('button', { name: 'Rückmeldung eintragen' });
    await expect(taste).toBeVisible();
    expect(await findGetrennte()).toEqual([]);
    await expectTreffbar(taste);
    await taste.click();
    await expect(page.getByRole('textbox', { name: 'Wortlaut' })).toBeVisible();
    await expect(taste).toBeVisible();
    expect(await findGetrennte()).toEqual([]);
    // Mit einer Meldung steht „Ansehen“ neben ihr. Eben geöffnet nimmt das Formular noch nichts an.
    await page.getByRole('textbox', { name: 'Wortlaut' }).fill('');
    await expect(async () => {
      await taste.click({ timeout: 1_000 });
      await expect(fuss.getByRole('button', { name: 'Ansehen' })).toBeVisible({ timeout: 500 });
    }).toPass();
    expect(await findGetrennte()).toEqual([]);
  });

test('Am Handy bleibt ein überfälliger Auftrag sichtbar, ein ruhiger nicht', async ({ page }) => {
  const u: Umstaende = { breite: 390, hand: 'hand', licht: 'tag' };
  const auftrag = (name: string) =>
    page
      .locator('.ll-einheit-zeilen')
      .filter({ has: page.getByRole('button', { name, exact: true }) })
      .locator('.ll-einheit-auftrag');
  await ladeInUmstaenden(page, kraefte(voll), u);
  await waitForTafel(page);
  await expect(auftrag('Einheit 23')).toContainText('überfällig');
  await expect(auftrag('Einheit 23')).toBeVisible();
  await ladeInUmstaenden(page, kraefte(einsatzId), u);
  await waitForTafel(page);
  await expect(auftrag('San-Zug 6')).toContainText('Zelte aufbauen');
  await expect(auftrag('San-Zug 6')).toBeHidden();
});

for (const hand of ['hand', 'handschuh'] as const)
  test(`Am Handy sagt der Kopf eines Abschnitts, dass ein Auftrag überfällig ist, auch zugeklappt und bei einer Frage: ${hand}`, async ({
    page,
  }) => {
    const u: Umstaende = { breite: 390, hand, licht: 'tag' };
    const auftrag = page.locator('.ll-einheit-auftrag').filter({ hasText: 'Deich sichern' });
    await ladeInUmstaenden(page, kraefte(zuTun), u);
    await waitForTafel(page);
    // Nicht der erste, und doch offen: Hier ist etwas zu tun.
    const sued = klappe(page, 'Betreuung');
    await expect(sued).toHaveAttribute('aria-expanded', 'true');
    await expect(auftrag).toBeVisible();
    await expect(klappe(page, ABSCHNITTE[2])).toHaveAttribute('aria-expanded', 'false');

    await sued.click();
    await expect(auftrag).toBeHidden();
    const kopf = page
      .locator('.ll-tafel-kopf')
      .filter({ has: page.getByText('Betreuung', { exact: true }) });
    const offen = kopf.locator(".ll-stand[data-art='handeln']");
    await expect(offen).toHaveText('1 offen');
    await expectGanzImBild(offen);
    await messeStand(page, u, 'Abschnitt zu, Auftrag überfällig');

    await ladeInUmstaenden(page, kraefte(zuTun, 'kraefteuebersicht?frage=rueckmeldung'), u);
    await waitForTafel(page);
    await expect(kopf).toContainText('0 passen');
    await expect(offen).toHaveText('1 offen');
    await messeStand(page, u, 'Köpfe mit Frage');
  });

test('Am Handy bricht um, was von der Lage einer Einheit abweicht, statt gekürzt zu werden', async ({
  page,
}) => {
  await ladeInUmstaenden(page, kraefte(zuTun), { breite: 390, hand: 'hand', licht: 'tag' });
  await waitForTafel(page);
  await openAbschnittVon(page, 'Zug Mitte');
  const stand = page
    .locator('.ll-einheit-stand > span:first-child')
    .filter({ hasText: /1 Fahrzeug \S+/ });
  await expect(stand).toBeVisible();
  expect(await stand.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
});

test.describe('Links der alten Seiten', () => {
  const u: Umstaende = { breite: 390, hand: 'hand', licht: 'tag' };

  test('die Adresse einer Einheit öffnet ihre Akte, „zurück“ steht auf der Tafel', async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(einsatzId, `einheiten/${sanZug}`), u);
    const akte = page.locator('.ll-akte');
    await expect(akte).toContainText('San-Zug 6');
    await akte.getByRole('button', { name: /zurück/i }).click();
    await expect(einheit(page, 'San-Zug 6')).toBeInViewport({ ratio: 1 });
  });

  test('ein Link auf Reiter oder Feld öffnet den Teil der Akte und springt hin', async ({
    page,
  }) => {
    const akte = page.locator('.ll-akte');
    await ladeInUmstaenden(page, kraefte(einsatzId, `einheiten/${sanZug}?reiter=material`), u);
    const material = akte.locator('summary').filter({ hasText: /^Material/ });
    await expect(material).toBeFocused();
    await expect(material).toBeInViewport({ ratio: 1 });
    await expect(page).toHaveURL(new RegExp(`einheiten/${sanZug}$`));
    await page.goto(kraefte(einsatzId, `einheiten/${sanZug}?feld=funkrufname`));
    const funkrufname = akte.getByRole('button', { name: /^Funkrufname/ });
    await expect(funkrufname).toBeFocused();
    await expect(funkrufname).toBeInViewport({ ratio: 1 });
  });

  test('Abschnitt und erwartete Kräfte stehen unter dem Kopf im Bild', async ({ page }) => {
    for (const [suche, titel] of [
      [`filter_abschnitt=${betreuung}`, 'Betreuung'],
      ['erwartet=1', 'Neu / ohne Abschnitt'],
    ]) {
      await ladeInUmstaenden(page, kraefte(einsatzId, `kraefteuebersicht?${suche}`), u);
      await expect(page).toHaveURL(/kraefteuebersicht$/);
      const ziel = titel === 'Betreuung' ? spalte(page, titel) : page.locator('#kraefte-erwartet');
      await expect(ziel).toBeInViewport();
      const kopf = (await page.locator('.ll-rahmen-oben').boundingBox())!;
      const box = (await ziel.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(kopf.y + kopf.height - 1);
    }
  });

  test('eine Frage dämpft, was nicht zu ihr passt, und „Alle zeigen“ hebt es auf', async ({
    page,
  }) => {
    await ladeInUmstaenden(page, kraefte(einsatzId, 'kraefteuebersicht?frage=rueckmeldung'), u);
    await expect(page.getByText('Zeigt 1 von 4', { exact: true })).toBeVisible();
    await expect(
      page.locator('.ll-einheit-zeilen[data-gedaempft]').filter({ visible: true }).first(),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Alle zeigen' }).click();
    await expect(page.locator('[data-gedaempft]')).toHaveCount(0);
    await expect(page).toHaveURL(/kraefteuebersicht$/);
  });
});

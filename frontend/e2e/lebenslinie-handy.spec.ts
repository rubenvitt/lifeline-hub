import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  bereiteMessungVor,
  expectGanzImBild,
  ladeInUmstaenden,
  messeStand,
  STAFFEL_LL,
  type HandLL,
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
import { seedeVorlage, type GesaeteVorlage } from './vorlage-kern';

// Die Kräfteseite am Handy und mit Handschuh: was von Akte und Formular ohne Rollen dasteht, wie hoch
// Kopf und Fuß werden, und was mit offener Bildschirmtastatur zu sehen bleibt. Maße, Abstände und
// Kontraste misst `messeStand`; was gesendet wird, prüft Vitest.
//
// Rot gesehen: alle Tests außer der Kante quer und „Browser-Zurück“ auf dem Stand vor der Handy-Fassung
// der Akte (fcd6f0ba34), dort mit negativem Rand an `.ll-tafel-flaeche` auch „Ragt hinaus … (+4 px)“.

let einsatz: string;
let trupp: number;
/** Nur hier wird wirklich eingetragen: Bei 83-1 stünde es danach in jedem Formular. */
let meldender: number;
let konto: Konto;
let vorlage: GesaeteVorlage;

test.beforeAll(async ({ browser }) => {
  const admin = await browser.newPage();
  await anmeldenAlsAdmin(admin, { startseite: false });
  konto = await benutzerAnlegen(admin, 'fuehrungskraft');
  const post = async (pfad: string, data: object) => {
    const r = await admin.request.post(pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return ((await r.json()) as { id: number }).id;
  };
  einsatz = String(
    await post('/api/incidents', { bezeichnung: 'Übung Handy', einsatzart: 'uebung' }),
  );
  await mitgliedEintragen(admin, einsatz, konto.id, 'fuehrungspersonal');
  const basis = `/api/incidents/${einsatz}`;
  for (const [i, name] of ['Sanitätsdienst', 'Betreuung', 'Logistik'].entries()) {
    const abschnitt_id = await post(`${basis}/sectors`, { name });
    const id = await post(`${basis}/units`, { name: `Rettungsstaffel 83-${i + 1}`, abschnitt_id });
    if (i === 0) trupp = id;
    if (i === 2) meldender = id;
  }
  const schalter = await admin.request.patch(`/api/users/${konto.id}`, {
    data: { neue_oberflaeche: true },
  });
  expect(schalter.ok(), await schalter.text()).toBe(true);
  vorlage = await seedeVorlage(admin, 'handy-');
  await benachrichtigungenQuittieren(konto);
  await admin.close();
});

test.beforeEach(async ({ page }) => {
  await bereiteMessungVor(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

interface Schirm extends Umstaende {
  hoehe: number;
}
const schirm = (breite: number, hoehe: number, hand: HandLL, licht: Umstaende['licht'] = 'tag') =>
  ({ breite, hoehe, hand, licht }) satisfies Schirm;
const isQuer = (s: Schirm) => s.hoehe < 500;
const nameVon = (s: Schirm) => `${s.breite}×${s.hoehe}, ${s.hand}`;

const open = async (page: Page, s: Schirm, rest = '') => {
  await ladeInUmstaenden(page, `/einsaetze/${einsatz}/kraefteuebersicht${rest}`, s);
  await page.setViewportSize({ width: s.breite, height: s.hoehe });
};
const kasten = async (ziel: Locator) => {
  await expect(ziel).toBeVisible();
  const b = (await ziel.boundingBox())!;
  return { ...b, unten: b.y + b.height, rechts: b.x + b.width };
};

/**
 * Wie `messeStand`. Bei 360 px stoßen Alarme und Eingänge im Kopf aneinander, sonst verschwände der Name
 * des Einsatzes (`lebenslinie/AGENTS.md`, `--ll-kopf-luecke`). Nur dieses Paar, und nur genau aneinander:
 * Lägen sie übereinander, stünde dort eine Zahl unter 0.
 */
const messe = (page: Page, s: Schirm, name: string) =>
  messeStand(
    page,
    s,
    name,
    s.breite === 360
      ? /^Abstand button\.ll-kopf-taste „Alarme[^“]*“ neben button\.ll-kopf-taste „[^“]*Eingänge[^“]*“: 0 statt 10$/
      : undefined,
  );

for (const s of [schirm(390, 844, 'hand'), schirm(844, 390, 'hand')])
  test(`Kopf, Suche und Abschnitte beginnen an einer Kante, ohne Lücke darüber: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s);
    await expect(page.locator('.ll-tafel-kopf').first()).toBeVisible();
    await expect(page.getByText('3 Einheiten').first()).toBeAttached();
    // Solange „Als Nächstes“ lädt, steht quer sein Titel vor den Zahlen.
    await expect(page.locator('.ll-zuerst-laedt')).toHaveCount(0);
    const zeilen = await page.evaluate(() => {
      const text = (e: Element) => {
        const bereich = document.createRange();
        bereich.selectNodeContents(e);
        return bereich.getBoundingClientRect();
      };
      const kopf = document.querySelector('.ll-kraefte-kopf')!;
      return {
        kanten: [
          ...document.querySelectorAll(
            '.ll-kraefte-kopf, .ll-kraefte .ll-tafel-spalte:first-child .ll-tafel-kopf',
          ),
        ].map((e) => e.getBoundingClientRect().left),
        darueber:
          text(kopf).top - document.querySelector('.ll-ort')!.getBoundingClientRect().bottom,
        hoehe: text(kopf).height,
      };
    });
    expect(zeilen.kanten).toHaveLength(2);
    for (const kante of zeilen.kanten)
      expect(kante, 'Linke Kanten').toBeCloseTo(zeilen.kanten[0], 0);
    // Die Zeile ist so hoch wie ein Ziel, darüber steht der Abstand der Hand wie zwischen allen Zeilen.
    const { ziel, abstand } = STAFFEL_LL[s.hand];
    expect(zeilen.darueber).toBeLessThanOrEqual((ziel - zeilen.hoehe) / 2 + abstand + 1);
    await messe(page, s, 'Tafel');
  });

/** 390 und 360 hoch, 844 quer, in beiden Händen, die ein Handy kennt. */
const HANDYS = [
  schirm(390, 844, 'hand'),
  schirm(390, 844, 'handschuh', 'nacht'),
  schirm(360, 640, 'hand', 'daemmerung'),
  schirm(844, 390, 'hand'),
  schirm(844, 390, 'handschuh', 'nacht'),
];
const akteVon = (page: Page) => page.locator('[data-vorn] .ll-akte');
/** Kopf, Inhalt und Fuß der offenen Akte zwischen Kopf und unterem Rand des Rahmens. */
const messeAkte = (page: Page) =>
  page.evaluate(() => {
    const akte = document.querySelector('[data-vorn] .ll-akte')!;
    const hoehe = (e: Element | null | undefined) => e?.getBoundingClientRect().height ?? 0;
    const inhalt = akte.querySelector('.ll-akte-inhalt')!;
    const oben = document.querySelector('.ll-rahmen-oben')!.getBoundingClientRect().bottom;
    return {
      /** Vom Kopf des Rahmens bis zum Inhalt der Akte. */
      kopf: inhalt.getBoundingClientRect().top - oben,
      fuss: hoehe(akte.querySelector('.ll-akte-fuss')),
      akte: hoehe(akte),
      inhalt: hoehe(inhalt),
      rahmenUnten: hoehe(document.querySelector('.ll-rahmen-unten')),
      unten: akte.getBoundingClientRect().bottom,
    };
  });

for (const s of HANDYS)
  test(`Die Akte am Handy: eine Zeile oben, höchstens zwei Tasten unten: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s, `?einheit=${trupp}`);
    const akte = akteVon(page);
    const zurueck = akte.getByRole('button', { name: 'zurück' });
    const mehr = akte.getByRole('button', { name: 'Mehr', exact: true });
    const titel = akte.getByRole('heading', { name: 'Rettungsstaffel 83-1' });
    await expect(akte.getByText('Sanitätsdienst').first()).toBeVisible();
    await expect(page.locator('.ll-ort')).toBeHidden();
    await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeHidden();

    const [z, t, m] = [await kasten(zurueck), await kasten(titel), await kasten(mehr)];
    expect(z.rechts).toBeLessThanOrEqual(t.x + 1);
    expect(t.rechts).toBeLessThanOrEqual(m.x + 1);
    expect(t.y).toBeGreaterThanOrEqual(z.y - 1);
    expect(t.unten).toBeLessThanOrEqual(z.unten + 1);

    const tasten = akte.locator('.ll-akte-fuss').getByRole('button');
    await expect(tasten).toHaveText(['Rückmeldung eintragen', 'Verschieben']);
    await expect(akte.getByRole('button', { name: 'Rückmeldung eintragen' })).toHaveCount(1);
    const [links, rechts] = [await kasten(tasten.first()), await kasten(tasten.last())];
    if (!isQuer(s)) expect(links.y).toBeCloseTo(rechts.y, 0);

    const mass = await messeAkte(page);
    test.info().annotations.push({ type: nameVon(s), description: JSON.stringify(mass) });
    expect(mass.rahmenUnten).toBe(0);
    expect(mass.unten).toBeGreaterThanOrEqual(s.hoehe - 1);
    expect(mass.unten).toBeLessThanOrEqual(s.hoehe + 1);
    if (s.hand === 'hand') expect(mass.kopf, 'Festes unter dem Kopf').toBeLessThanOrEqual(104);
    // Quer steht der Fuß neben dem Inhalt; dort zählt, was dem Inhalt bleibt.
    if (isQuer(s)) expect(mass.inhalt).toBeGreaterThanOrEqual(s.hoehe * 0.4);
    else expect(mass.fuss).toBeLessThanOrEqual(mass.akte / 3);
    await messe(page, s, 'Akte');

    await mehr.click();
    const entlassen = page.getByRole('menuitem', { name: 'Rettungsstaffel 83-1 entlassen' });
    await expectGanzImBild(entlassen);
    await messe(page, s, 'Akte, Mehr offen');
  });

/** Die Schirme des Formulars: alle Handys und der Rechner mit Handschuh. */
const FORMULARE = [...HANDYS, schirm(1280, 800, 'handschuh')];
/** Der Fuß nimmt nie mehr als ein Drittel. Quer steht er daneben; dort zählt, was dem Inhalt bleibt. */
const expectFussKlein = async (page: Page, s: Schirm, name: string) => {
  const mass = await messeAkte(page);
  test
    .info()
    .annotations.push({ type: `${nameVon(s)}, ${name}`, description: JSON.stringify(mass) });
  if (isQuer(s)) expect.soft(mass.inhalt, name).toBeGreaterThanOrEqual(s.hoehe * 0.4);
  else expect.soft(mass.fuss, name).toBeLessThanOrEqual(mass.akte / 3);
};
/** Neben der Meldung: Der Druck auf die Haupttaste sendet, also steht dabei, dass er endgültig ist. */
const expectEndgueltig = async (page: Page) => {
  const satz = fussVon(page)
    .getByText(/Lässt sich nicht zurücknehmen\.$/)
    .filter({ visible: true });
  await expect(satz).toHaveCount(1);
  await expectGanzImBild(satz, 1);
  await expectGanzImBild(hauptVon(page), 1);
};
const fussVon = (page: Page) => akteVon(page).locator('.ll-akte-fuss');
const hauptVon = (page: Page) => fussVon(page).locator('.ll-taste-haupt');
/**
 * Die Rückmeldung einer Einheit, die schon sendet. Eben geöffnet nimmt sie 400 ms lang nichts an
 * (`useFormular`, `isEbenGeoeffnet`: der zweite Tipp eines Doppeltipps); so schnell tippt nur der Test.
 * Gefragt wird ohne Text und mit dem Kürzel: Die Taste nähme nach einem Druck selbst kurz keinen zweiten an.
 */
const openAnnehmend = async (page: Page, s: Schirm, einheit: number) => {
  await open(page, s, `?rueckmeldung=${einheit}`);
  const wortlaut = akteVon(page).getByRole('textbox', { name: 'Wortlaut' });
  await wortlaut.fill('');
  await expect(async () => {
    await wortlaut.press('Control+Enter');
    await expect(fussVon(page)).toContainText('Text fehlt', { timeout: 500 });
  }).toPass();
};
/** Mit allem, was die Vorlage hat, und zwei Zeilen, die der Server ablehnt. */
const lehneAb = (page: Page) =>
  page.route('**/units/from-template', (route) =>
    route.fulfill({
      status: 422,
      json: {
        error: 'Nicht alles kann mitkommen',
        zeilen: [
          { art: 'fahrzeug', id: vorlage.fahrzeugIds.rtw1, grund: 'in «Betreuungsgruppe»' },
          { art: 'fahrzeug', id: vorlage.fahrzeugIds.rtw2, grund: 'außer Dienst' },
        ],
      },
    }),
  );

for (const s of FORMULARE)
  test(`„Einheit bilden“: ein Titel, ein kleiner Fuß, die Gründe mit einem Griff: ${nameVon(s)}`, async ({
    page,
  }) => {
    test.slow();
    await open(page, s, '?bilden=vorlage');
    const akte = akteVon(page);
    await expect(page.getByRole('heading', { name: 'Einheit bilden' })).toHaveCount(1);
    await expect(page.locator('.ll-ort-haupt')).toBeHidden();
    await expectFussKlein(page, s, 'leer');

    await akte.getByRole('radio', { name: vorlage.zug, exact: true }).click();
    const kommtMit = akte.getByRole('heading', { name: 'Kommt mit' });
    await expect(kommtMit).toBeVisible();
    // Einmal gerollt, höchstens eine Sichthöhe, und „Kommt mit“ steht mit seiner ersten Zeile da.
    await akte.locator('.ll-akte-inhalt').evaluate((f) => {
      f.scrollTop = 0;
    });
    const wege = await akte.locator('.ll-akte-inhalt').evaluate((f) => {
      const zeile = f.querySelector('[data-teil] .ll-klappe, .ll-akte-teil .ll-klappe');
      const titel = [...f.querySelectorAll('h3')].find((h) => h.textContent === 'Kommt mit')!;
      const ziel = zeile?.querySelector('summary') ?? titel;
      return (
        (ziel.getBoundingClientRect().bottom - f.getBoundingClientRect().bottom) / f.clientHeight
      );
    });
    test.info().annotations.push({ type: `${nameVon(s)}, Kommt mit`, description: String(wege) });
    if (!isQuer(s))
      expect.soft(wege, 'So oft rollen, bis „Kommt mit“ dasteht').toBeLessThanOrEqual(1);
    await expectFussKlein(page, s, 'gewählt');
    await messe(page, s, 'Einheit bilden');

    await lehneAb(page);
    await hauptVon(page).click();
    await expect(fussVon(page)).toContainText('Nichts gebildet: 2 Gründe');
    await expect(akte.getByRole('alert').first()).toContainText('Nicht alles kann mitkommen');
    await expectFussKlein(page, s, 'abgelehnt');
    await expectEndgueltig(page);
    const zeile = (name: string) => akte.getByRole('checkbox', { name });
    const ansehen = fussVon(page).getByRole('button', { name: 'Ansehen' });
    for (const ziel of [zeile(vorlage.fahrzeuge.rtw1), zeile(vorlage.fahrzeuge.rtw2)]) {
      await ansehen.click();
      await expect(ziel).toBeFocused();
      await expect(ziel).toBeInViewport({ ratio: 0.9 });
    }
    await expect(akte.getByText('außer Dienst')).toBeInViewport({ ratio: 0.9 });
    await ansehen.click();
    await expect(akte.getByText('Nicht alles kann mitkommen')).toBeInViewport({ ratio: 0.9 });
    await messe(page, s, 'Einheit bilden, abgelehnt');

    // Der Fuß folgt dem, was noch offen ist.
    await zeile(vorlage.fahrzeuge.rtw1).click();
    await expect(fussVon(page)).toContainText('Nichts gebildet: 1 Grund');
    await ansehen.click();
    await expect(zeile(vorlage.fahrzeuge.rtw2)).toBeFocused();
    await zeile(vorlage.fahrzeuge.rtw2).click();
    await expect(fussVon(page)).not.toContainText('Nichts gebildet');
    await expectEndgueltig(page);
  });

for (const s of FORMULARE)
  test(`Rückmeldung und Entlassen: Fuß, Grund und „Behalten“ im Bild: ${nameVon(s)}`, async ({
    page,
  }) => {
    test.slow();
    await open(page, s, `?rueckmeldung=${trupp}`);
    await expect(hauptVon(page)).toBeVisible();
    await expectFussKlein(page, s, 'Rückmeldung');
    const wortlaut = akteVon(page).getByRole('textbox', { name: 'Wortlaut' });
    await wortlaut.fill('');
    // Eben geöffnet nimmt das Formular noch nichts an.
    await expect(async () => {
      await hauptVon(page).click({ timeout: 1_000 });
      await expect(fussVon(page)).toContainText('Text fehlt', { timeout: 500 });
    }).toPass();
    await expect(wortlaut).toBeFocused();
    await expectFussKlein(page, s, 'Rückmeldung ohne Text');
    await expectEndgueltig(page);
    await messe(page, s, 'Rückmeldung ohne Text');
    // Was der Fuß dabei kürzt, steht am Ende des Formulars.
    const ansehen = fussVon(page).getByRole('button', { name: 'Ansehen' });
    await ansehen.click();
    await ansehen.click();
    const folge = akteVon(page).getByText(/^wird Meldung und ETB-Eintrag, über Funk, /);
    await expect(folge).toHaveCount(1);
    await expect(folge).toBeInViewport({ ratio: 0.9 });

    await open(page, s, `?einheit=${trupp}`);
    const entlassen = akteVon(page).getByRole('button', { name: 'Rettungsstaffel 83-1 entlassen' });
    await entlassen.click();
    await expect(akteVon(page).getByRole('alert')).toContainText('entlassen?');
    await expect(akteVon(page).getByText('Wer mit ihr geht, wird geladen')).toHaveCount(0);
    await expectGanzImBild(akteVon(page).getByRole('button', { name: 'Behalten' }), 1);
    await expect(akteVon(page).getByRole('alert')).toBeInViewport({ ratio: 0.9 });
    await messe(page, s, 'Entlassen');
  });

for (const s of [...HANDYS, schirm(1280, 800, 'handschuh')])
  test(`Verschieben: Ziele in voller Breite mit Stärke, das heutige gekennzeichnet: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s, `?einheit=${trupp}`);
    await akteVon(page).getByRole('button', { name: 'Verschieben' }).click();
    const abschnitte = akteVon(page).getByRole('radiogroup', { name: 'In einen Abschnitt' });
    const heute = abschnitte.getByRole('radio', { name: 'Sanitätsdienst', exact: true });
    await expect(heute).toBeChecked();
    await expect(heute).toHaveAttribute('aria-disabled', 'true');
    await expect(abschnitte.getByText('steht schon hier')).toBeVisible();
    const ziel = abschnitte.getByRole('radio', { name: 'Betreuung', exact: true });
    await expect(ziel).toHaveAccessibleDescription(/1 Einheit/);
    const einheit = akteVon(page).getByRole('radio', { name: 'Rettungsstaffel 83-2', exact: true });
    await expect(einheit).toHaveAccessibleDescription(/^Betreuung, /);
    const breite = await akteVon(page)
      .locator('.ll-akte-inhalt')
      .evaluate((f) => {
        const { paddingLeft, paddingRight } = getComputedStyle(f);
        return f.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      });
    // Quer steht am heutigen der Grund daneben.
    for (const z of isQuer(s) ? [ziel, einheit] : [heute, ziel, einheit])
      expect((await kasten(z)).width).toBeGreaterThanOrEqual(breite - 1);
    // Ohne zu rollen stehen mindestens zwei ganz da.
    await expectGanzImBild(heute, 1);
    await expectGanzImBild(ziel, 1);
    await messe(page, s, 'Verschieben');
    await ziel.click();
    await expect(page.getByRole('status', { name: 'Quittung' })).toContainText('→ Betreuung');
    // Zurück, damit der nächste Schirm denselben Stand vorfindet.
    await akteVon(page).getByRole('button', { name: 'Zurücknehmen' }).click();
    await expect(akteVon(page).locator('.ll-akte-lage, .ll-akte-name').first()).toContainText(
      'Sanitätsdienst',
    );
  });

/** Chromium zeigt hier keine Bildschirmtastatur: Sie verkleinert nur den sichtbaren Ausschnitt. */
const mockTastatur = (page: Page) =>
  page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: vv });
  });
const showTastatur = (page: Page, hoehe: number) =>
  page.evaluate((h) => {
    const vv = window.visualViewport as unknown as { height: number } & EventTarget;
    vv.height = innerHeight - h;
    vv.dispatchEvent(new Event('resize'));
  }, hoehe);

// Hier verkleinert das System das Fenster selbst (Android): Es deckt nichts ab, der Platz ist kürzer.
for (const s of [schirm(360, 640, 'hand'), schirm(390, 844, 'handschuh', 'nacht')])
  test(`Wird das Fenster beim Tippen niedrig, weicht der Kopf der Akte, sonst nicht: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s, `?rueckmeldung=${trupp}`);
    const akte = akteVon(page);
    const zurueck = akte.getByRole('button', { name: 'zurück' });
    const zeit = akte.getByRole('textbox', { name: 'Zeit' });
    const inhalt = akte.locator('.ll-akte-inhalt');
    const setHoehe = (height: number) => page.setViewportSize({ width: s.breite, height });
    const niedrig = s.hand === 'hand' ? 340 : 400;
    await expect(hauptVon(page)).toBeVisible();

    // Ohne Fokus im Feld ist es nur ein niedriges Fenster.
    await setHoehe(niedrig);
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(niedrig);
    await expect(zurueck).toBeVisible();
    await setHoehe(s.hoehe);

    await akte.getByRole('textbox', { name: 'Wortlaut' }).fill('Lage ruhig');
    await zeit.fill('abc');
    await setHoehe(niedrig);
    await expect(zurueck).toBeHidden();
    await hauptVon(page).click();
    const grund = akte.getByRole('alert').filter({ hasText: 'Zeit nicht lesbar' });
    await expect(zeit).toBeFocused();
    for (const ziel of [zeit, grund])
      await expect
        .poll(async () => {
          const [k, platz] = [await kasten(ziel), await kasten(inhalt)];
          return k.y >= platz.y - 1 && k.unten <= platz.unten + 1;
        })
        .toBe(true);
    await expectEndgueltig(page);

    await setHoehe(s.hoehe);
    await expect(zurueck).toBeVisible();
  });

/** 360×400 ist ein geteilter Bildschirm: So niedrig ist das Fenster auch ohne Tastatur. */
const NIEDRIG = [schirm(360, 400, 'hand'), schirm(390, 440, 'handschuh', 'nacht')];
for (const s of NIEDRIG)
  test(`Im niedrigen Fenster steht „zurück“ nach dem Tippen wieder da: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s, `?rueckmeldung=${trupp}`);
    const akte = akteVon(page);
    const zurueck = akte.getByRole('button', { name: 'zurück' });
    await expect(zurueck).toBeVisible();
    await akte.getByRole('textbox', { name: 'Wortlaut' }).fill('Lage ruhig');
    await expect(zurueck).toBeHidden();
    const weg = akte.getByRole('radio', { name: 'Persönlich' });
    await weg.click();
    await expect(weg).toBeChecked();
    await expect(zurueck).toBeVisible();
    await expectGanzImBild(hauptVon(page), 1);
    await zurueck.click();
    await expect(akte).toHaveCount(0);
  });

test.describe('mit dem Finger', () => {
  test.use({ hasTouch: true });
  for (const s of NIEDRIG)
    test(`Im niedrigen Fenster trifft ein Druck auf die Haupttaste gleich nach dem Tippen: ${nameVon(s)}`, async ({
      page,
    }) => {
      const wortlaut = akteVon(page).getByRole('textbox', { name: 'Wortlaut' });
      const quittung = page.getByRole('status', { name: 'Quittung' });
      const eingetragen = /Rückmeldung Rettungsstaffel 83-3 eingetragen/;

      await openAnnehmend(page, s, meldender);
      await wortlaut.tap();
      await wortlaut.fill('Lage ruhig');
      await hauptVon(page).tap();
      await expect(quittung).toContainText(eingetragen);

      // Liegt der Zeiger lange auf, rückt so lange nichts.
      await openAnnehmend(page, s, meldender);
      await wortlaut.fill('Lage weiter ruhig');
      const vorher = await kasten(hauptVon(page));
      await page.mouse.move(vorher.x + vorher.width / 2, vorher.y + 4);
      await page.mouse.down();
      await expect(wortlaut).not.toBeFocused();
      await page.evaluate(
        () => new Promise((fertig) => requestAnimationFrame(() => requestAnimationFrame(fertig))),
      );
      expect(await kasten(hauptVon(page))).toEqual(vorher);
      await page.mouse.up();
      await expect(quittung).toContainText(eingetragen);
    });
});

test('Schließt die Tastatur, während der Fokus im Feld bleibt, steht der Kopf der Akte wieder da', async ({
  page,
}) => {
  await mockTastatur(page);
  await mockAlarm(page);
  await open(page, schirm(390, 844, 'handschuh'), `?rueckmeldung=${trupp}`);
  // Seit die Alarmzeile am Handy eine Zeile ist, braucht es dafür etwas weniger Höhe.
  await page.setViewportSize({ width: 375, height: 540 });
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(540);
  await showTastatur(page, 0);
  const rahmen = await kasten(page.locator('.ll-rahmen-oben'));
  expect(540 - rahmen.unten, 'So wenig bleibt auch ohne Tastatur').toBeLessThan(380);
  const zurueck = akteVon(page).getByRole('button', { name: 'zurück' });
  const wortlaut = akteVon(page).getByRole('textbox', { name: 'Wortlaut' });
  await expect(zurueck).toBeVisible();
  await wortlaut.fill('Lage ruhig');
  await showTastatur(page, 260);
  await expect(zurueck).toBeHidden();
  await showTastatur(page, 0);
  await expect(zurueck).toBeVisible();
  await expect(wortlaut).toBeFocused();
});

test('Mit Handschuh weicht beim Tippen nur die Meldung, die am Feld selbst steht', async ({
  page,
}) => {
  await page.route(`**/api/incidents/${einsatz}/reports`, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 422, json: { error: 'Einsatz ist beendet' } })
      : route.fallback(),
  );
  await openAnnehmend(page, schirm(390, 440, 'handschuh', 'nacht'), trupp);
  const zeit = akteVon(page).getByRole('textbox', { name: 'Zeit' });
  const meldung = fussVon(page).locator('.ll-akte-ablehnung');
  await akteVon(page).getByRole('textbox', { name: 'Wortlaut' }).fill('Lage ruhig');
  await zeit.fill('abc');
  await hauptVon(page).click();
  await expect(zeit).toBeFocused();
  await expect(meldung).toContainText('Zeit nicht lesbar');
  await expect(meldung).toBeHidden();

  await zeit.fill('31.12.2099 12:00');
  await expect(async () => {
    await hauptVon(page).click();
    await expect(meldung).toHaveText('Nicht eingetragen', { timeout: 500 });
  }).toPass();
  await zeit.focus();
  await expect(zeit).toHaveAttribute('aria-invalid', 'true');
  await expect(meldung).toBeVisible();
  await expectEndgueltig(page);
});

const mockAlarm = (page: Page) =>
  page.route(`**/api/incidents/${einsatz}/alarms`, (route) =>
    route.fulfill({
      json: {
        entries: [
          {
            notification: {
              id: 1,
              einsatz_id: Number(einsatz),
              art: 'sofortmeldung',
              stufe: 'alarm',
              bezug_typ: 'meldung',
              bezug_id: 9001,
              erstellt_at: '2026-01-01 08:00:00',
              titel: 'Sofortmeldung',
              detail: 'UHS Turnhalle: Material kritisch',
              pfad: `/einsaetze/${einsatz}/meldungen/9001`,
            },
            older_unseen_ids: [],
            takeover_references: [],
          },
        ],
        total: 1,
        unseen: 1,
      },
    }),
  );

for (const { s, tastatur, mitAlarm = false } of [
  { s: schirm(390, 844, 'hand'), tastatur: 336 },
  { s: schirm(390, 844, 'hand'), tastatur: 336, mitAlarm: true },
  { s: schirm(390, 844, 'handschuh', 'nacht'), tastatur: 336 },
  { s: schirm(390, 844, 'handschuh', 'nacht'), tastatur: 336, mitAlarm: true },
  { s: schirm(360, 640, 'hand', 'daemmerung'), tastatur: 260 },
  { s: schirm(844, 390, 'hand'), tastatur: 190 },
])
  test(`Tastatur offen: Feld, Grund und Haupttaste stehen über ihr, zu springt nichts: ${nameVon(s)}${mitAlarm ? ', mit Alarm' : ''}`, async ({
    page,
  }) => {
    await mockTastatur(page);
    if (mitAlarm) await mockAlarm(page);
    await openAnnehmend(page, s, trupp);
    const akte = akteVon(page);
    const alarm = page.locator('.ll-rahmen-oben').getByText('UHS Turnhalle: Material kritisch');
    await expect(alarm).toHaveCount(mitAlarm ? 1 : 0);
    await expect(hauptVon(page)).toBeVisible();
    await showTastatur(page, 0);
    const kante = s.hoehe - tastatur;
    const zeit = akte.getByRole('textbox', { name: 'Zeit' });
    const inhalt = akte.locator('.ll-akte-inhalt');
    await akte.getByRole('textbox', { name: 'Wortlaut' }).fill('Lage ruhig');
    await zeit.fill('abc');
    const stand = async () => ({
      haupt: await kasten(hauptVon(page)),
      rollt: await inhalt.evaluate((f) => f.scrollTop),
      kopf: await page.locator('.ll-rahmen-oben').boundingBox(),
    });
    const vorher = await stand();

    await showTastatur(page, tastatur);
    await hauptVon(page).click();
    const grund = akte.getByRole('alert').filter({ hasText: 'Zeit nicht lesbar' });
    await expect(grund).toBeVisible();
    await expect(zeit).toBeFocused();
    // Feld und Grund zwischen Kopf und Fuß der Akte, die Taste über der Tastatur.
    for (const ziel of [zeit, grund])
      await expect
        .poll(async () => {
          const [k, platz] = [await kasten(ziel), await kasten(inhalt)];
          return k.y >= platz.y - 1 && k.unten <= platz.unten + 1;
        })
        .toBe(true);
    expect((await kasten(inhalt)).y).toBeGreaterThanOrEqual(
      (await kasten(page.locator('.ll-rahmen-oben'))).unten - 1,
    );
    expect((await kasten(hauptVon(page))).unten).toBeLessThanOrEqual(kante + 1);
    await expectEndgueltig(page);
    if (mitAlarm) await expect(alarm).toBeInViewport({ ratio: 0.9 });
    // Eine Taste, die den Fokus nimmt, rückt nicht unter dem Finger weg.
    const mitTastatur = (await stand()).haupt;
    await hauptVon(page).focus();
    expect((await stand()).haupt).toEqual(mitTastatur);

    await zeit.fill('jetzt');
    await showTastatur(page, 0);
    await expect.poll(async () => (await stand()).haupt).toEqual(vorher.haupt);
    expect((await stand()).kopf).toEqual(vorher.kopf);
  });

for (const s of [schirm(390, 844, 'handschuh'), schirm(1280, 800, 'handschuh')])
  test(`„Weitere Qualifikation“ sagt vor der Auswahl, was sie bewirkt: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s, `?einheit=${trupp}`);
    const akte = akteVon(page);
    await akte.locator('summary').filter({ hasText: 'Angaben' }).click();
    await akte.getByRole('button', { name: /^Weitere Qualifikation/ }).click();
    const wahl = akte.getByRole('radiogroup', { name: 'Weitere Qualifikation' });
    await expect(wahl.getByRole('radio').first()).toBeVisible();
    const satz = akte.getByText('Gilt sofort, mit Soll 1. Zurück geht es mit Soll 0.');
    await expect(satz).toBeInViewport({ ratio: 0.99 });
    expect((await kasten(satz)).unten).toBeLessThanOrEqual(
      (await kasten(wahl.getByRole('radio').first())).y,
    );
  });

test('Browser-Zurück schließt das Formular am Handy, und der Entwurf steht beim Öffnen wieder da', async ({
  page,
}) => {
  await open(page, schirm(390, 844, 'hand'));
  const bilden = page.locator('.ll-ort').getByRole('button', { name: 'Einheit bilden' });
  await bilden.click();
  const name = akteVon(page).getByRole('textbox', { name: 'Name' });
  await name.fill('Fachgruppe Licht');
  await page.goBack();
  await expect(name).toBeHidden();
  await expect(bilden).toBeFocused();
  // Dieselbe Taste nimmt 400 ms nach ihrem letzten Druck nichts an (`ungewoehnlichRiegel.ts`).
  await expect(async () => {
    if (await bilden.isVisible()) await bilden.click({ timeout: 1_000 });
    await expect(name).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await expect(name).toHaveValue('Fachgruppe Licht');
});

test('Am Handy schließt „zurück“ zur Liste, und die Taste der Seite nimmt den Fokus wieder an', async ({
  page,
}) => {
  await open(page, schirm(390, 844, 'hand'));
  const bilden = page.locator('.ll-ort').getByRole('button', { name: 'Einheit bilden' });
  await bilden.click();
  const akte = akteVon(page);
  await expect(akte.getByRole('heading', { name: 'Einheit bilden' })).toBeVisible();
  await expect(page.locator('.ll-ort')).toBeHidden();
  await akte.getByRole('button', { name: 'zurück' }).click();
  await expect(akte).toHaveCount(0);
  await expect(bilden).toBeFocused();
});

for (const s of [schirm(1280, 800, 'handschuh'), schirm(1440, 900, 'maus', 'nacht')])
  test(`„Einheit bilden“ steht nur einmal da, solange das Formular offen ist: ${nameVon(s)}`, async ({
    page,
  }) => {
    await open(page, s);
    const bilden = page.locator('.ll-ort').getByRole('button', { name: 'Einheit bilden' });
    const mehr = page.locator('.ll-ort').getByRole('button', { name: 'Mehr', exact: true });
    const vorher = await kasten(mehr);
    await bilden.click();
    await expect(akteVon(page).getByRole('heading', { name: 'Einheit bilden' })).toBeVisible();
    await expect(page.locator('.ll-ort-haupt')).toBeHidden();
    expect(await kasten(mehr)).toEqual(vorher);
    await akteVon(page)
      .getByRole('button', { name: /^(Schließen|zurück)/ })
      .click();
    await expect(bilden).toBeFocused();
  });

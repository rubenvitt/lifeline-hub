import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { ohneDevtoolsKnopf } from './fokus-kern';
import { E2E_STANDARD_RUFNAME } from './globale-vorbereitung';
import { drueckeBis, expectGanzImBild, measureFestes } from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';
import { ladeInDichte, SUBPIXEL } from './trefflaeche-kern';

// Die Schreibzeile am Schirm: wo „Eintragen“ steht, wie viel Platz es nimmt, dass ein Eintrag im
// Tagebuch ankommt. Regeln, Entwurf und Fokus prüft Vitest (`src/lebenslinie/rahmen/
// Schreibzeile.test.tsx`, `schreibzeileKern.test.ts`).
//
// Mutationsproben, je einmal rot gesehen:
//  • `RECHNER_AB.maus.linie: 500` → „niedriger Rechner“
//  • „Eintragen“ bei den Bereichen nur mit Zeitlinie → „niedriges Handy“, „niedriges Tablet“, „quer“
//  • ohne `[data-platz='reihe']` in `Rahmen.css` → „Rechner“ (die Zeile rückt)
//  • die Quittung ohne Linie und Zeile im Fluss (`position: relative`) → „niedriges Handy“ (der Rand rückt)
//  • … auf dem Rand statt darüber (`inset-block-end: 0`) → „niedriges Handy“ (Bereiche verdeckt)
//  • ihr Text ohne `-webkit-line-clamp` → „spät abgelehnt mit langem Grund“
//  • der Name am Benutzermenü bleibt (`Kopf.css`) → „Rechner, Handschuh, sehr niedrig“
//  • Eintrag zweimal gesendet → „ohne Netz vorgemerkt“
//  • Entwurf ohne seinen Einsatz → „der Entwurf bleibt bei seinem Einsatz“
//  • `TastenRuheContext` immer aus → „höchstens eine Taste blau“
//  • `.ll-schreibfeld-stapel` im Fluss → „ein langer Text wächst nach oben“
//  • `outline-offset: 2px` auch im Kopf mit Handschuh (`Kopf.css`) → „frei vom Fokusrahmen“
//  • Bereiche bleiben mit `data-tastatur` → „über der Bildschirmtastatur“
//  • ohne `isFlach` (Taste im Fuß) → „flaches Fenster“ (zwei Zeilen Text fehlen)
//  • Bereiche mit `display: none` statt `visibility: hidden` → „flaches Fenster“ (der Rand rückt)
//  • Namen mit Handschuh über den Feldern → „flaches Fenster, Handschuh“ (Zeit rollt weg)
//  • die Reihe Zeit bis An bricht um → „flaches Fenster“ (Zeit rollt weg)
//  • `.ll-schreibfeld-stapel` im Fluss → auch „„Dazu“ geht auf: Rechner“ (der Rand rückt)
//  • `SchreibDazu.css` ohne den Teil für das flache Fenster → „„Dazu“ geht auf: Handy quer“ (eine Zeile Text)
//  • der Halt mit Dateien ohne Netz fehlt (`useSchreibzeile.ts`) → „mit Dateien, ohne Netz hält es an“
//  • der Halt bei offener Lücke fehlt → „ein Textbaustein geht nicht mit offener Lücke hinaus“
//  • der Halt bei fehlender Datei fehlt → „nach dem Neuladen fehlt die Datei“
//  • die Liste „beiseite“ fehlt im flachen Fenster in `SchreibDazu.css` → „mehrere beiseite“ (liegt auf dem Text)
//  • `.ll-quittung` am Handy mit ganzem Abstand → „Handy“ (drei Zeilen neben „Berichtigen“)
//  • „Neuer Eintrag“ schließt den Entwurf, statt ihn beiseitezulegen → „von der Quittung aus berichtigt“
//  • `.ll-schreibfeld-nah` ohne `min-height` → „„Dazu“ geht auf: Rechner“ (liegt auf der Zeitlinie)
//  • … mit, aber ohne `pointer-events` → derselbe (die Zeitlinie nimmt keinen Druck an)
//  • „Dazu“ ohne `max-height` → „niedriger Rechner: „Dazu“ mit Textbausteinen“ (unter dem Kopf)
//  • `order: 1` an der Liste der Textbausteine → „nur mit der Tastatur“ (Tab springt zurück)
//  • `useUnterwegs` in `EtbEntwurfsTabs.tsx` immer leer → „mit Datei unterwegs, währenddessen ins ETB“
//  • `uploadAnhaenge` ohne `onHochgeladen` → „neu geladen, bevor die Antwort da war“
//  • `isDateiwahlOffen` immer falsch → „am Handy die Dateiwahl offen“
//  • `isGesehen` in `entwurfStore.ts` immer wahr → „zwei Fenster am selben Entwurf“
//  • die Dateien gehen hoch, der Eintrag aber ohne ihre Nummern → „Meldeweg, Datei und Veranlassung“

interface Fall {
  name: string;
  width: number;
  height: number;
  dichte: 'kompakt' | 'komfortabel' | 'handschuh';
  /** Wo man einträgt: ständige Zeile, Zeile auf Druck oder Blatt. */
  form: 'zeile' | 'auf Druck' | 'Blatt';
  linie: boolean;
}

const RECHNER: Fall = {
  name: 'Rechner',
  width: 1440,
  height: 900,
  dichte: 'kompakt',
  form: 'zeile',
  linie: true,
};
const TABLET: Fall = {
  name: 'Tablet',
  width: 1280,
  height: 720,
  dichte: 'komfortabel',
  form: 'auf Druck',
  linie: true,
};
const HANDY: Fall = {
  name: 'Handy',
  width: 390,
  height: 844,
  dichte: 'komfortabel',
  form: 'Blatt',
  linie: true,
};
const OHNE_LINIE = { linie: false, form: 'Blatt' } as const;
const FAELLE: Fall[] = [
  RECHNER,
  { ...RECHNER, name: 'Rechner, kleinste Höhe mit Linie', width: 1366, height: 640 },
  { ...RECHNER, name: 'niedriger Rechner', width: 1366, height: 500, linie: false },
  { ...RECHNER, ...OHNE_LINIE, name: 'sehr niedriger Rechner', width: 1366, height: 480 },
  { ...RECHNER, name: 'Rechner, Hand', width: 1366, height: 720, dichte: 'komfortabel' },
  {
    ...RECHNER,
    name: 'Rechner, Hand, niedrig',
    width: 1366,
    height: 640,
    dichte: 'komfortabel',
    linie: false,
  },
  { ...RECHNER, name: 'Rechner, Handschuh', width: 1920, height: 1000, dichte: 'handschuh' },
  {
    ...RECHNER,
    name: 'Rechner, Handschuh, niedrig',
    width: 1366,
    height: 720,
    dichte: 'handschuh',
    linie: false,
  },
  {
    ...RECHNER,
    ...OHNE_LINIE,
    name: 'Rechner, Handschuh, sehr niedrig',
    width: 1366,
    height: 700,
    dichte: 'handschuh',
  },
  TABLET,
  { ...TABLET, name: 'Tablet hochkant', width: 768, height: 1024, form: 'Blatt' },
  { ...TABLET, name: 'Tablet, kleinste Höhe', width: 1024, height: 768 },
  { ...TABLET, ...OHNE_LINIE, name: 'Tablet, Handschuh', dichte: 'handschuh' },
  { ...TABLET, ...OHNE_LINIE, name: 'niedriges Tablet', height: 640 },
  HANDY,
  { ...HANDY, name: 'Handy, kleinste Höhe mit Linie', height: 760 },
  { ...HANDY, ...OHNE_LINIE, name: 'niedriges Handy', height: 664 },
  { ...HANDY, ...OHNE_LINIE, name: 'kleines Handy', width: 360, height: 640 },
  { ...HANDY, ...OHNE_LINIE, name: 'Handy quer', width: 844, height: 390 },
  { ...HANDY, ...OHNE_LINIE, name: 'Handy, Handschuh', dichte: 'handschuh' },
];
const ZIEL = { kompakt: 36, komfortabel: 48, handschuh: 72 };

let einsatzId: string;
let andereId: string;
let konto: { benutzername: string; passwort: string };
/** Ohne eigenen Rufnamen: Die Zeile fragt Von und An. */
let ohneRufname: { benutzername: string; passwort: string };

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await anmeldenAlsAdmin(page, { startseite: false });
  const neu = await benutzerAnlegen(page, 'fuehrungspersonal');
  const addUebung = async (bezeichnung: string) => {
    const angelegt = await page.request.post('/api/incidents', {
      data: { bezeichnung, einsatzart: 'uebung' },
    });
    expect(angelegt.ok(), await angelegt.text()).toBe(true);
    const id = String(((await angelegt.json()) as { id: number }).id);
    await mitgliedEintragen(page, id, neu.id, 'fuehrungspersonal');
    return id;
  };
  const zweiter = await benutzerAnlegen(page, 'fuehrungspersonal');
  einsatzId = await addUebung('Übung Schreibzeile');
  andereId = await addUebung('Übung nebenan');
  await mitgliedEintragen(page, einsatzId, zweiter.id, 'fuehrungspersonal');
  for (const { id } of [neu, zweiter]) {
    const schalter = await page.request.patch(`/api/users/${id}`, {
      data: { neue_oberflaeche: true },
    });
    expect(schalter.ok(), await schalter.text()).toBe(true);
  }
  konto = neu;
  ohneRufname = zweiter;
  await benachrichtigungenQuittieren(konto);
  await benachrichtigungenQuittieren(ohneRufname);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
  const rufname = await page.request.put('/api/user-settings/etb_standard_rufname', {
    data: { wert: JSON.stringify(E2E_STANDARD_RUFNAME) },
  });
  expect(rufname.ok(), await rufname.text()).toBe(true);
  await page.close();
});

test.beforeEach(async ({ page }) => {
  // Er läge genau über „Eintragen“.
  await ohneDevtoolsKnopf(page);
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
});

const text = (page: Page) => page.getByRole('textbox', { name: 'Text', exact: true });
const von = (page: Page) => page.getByRole('combobox', { name: 'Von', exact: true });
const oeffner = (page: Page) => page.locator('[data-ll-oeffnet="eintragen"]');
/** Die Taste, die den Eintrag sendet, nicht die, die die Felder aufklappt. */
const senden = (page: Page) =>
  page.locator('.ll-rahmen-unten .ll-taste').filter({ hasText: /eintragen/i });
const quittung = (page: Page) => page.getByRole('status', { name: 'Quittung' });

async function open(page: Page, modul: string, fall: Fall, einsatz = einsatzId) {
  await page.setViewportSize({ width: fall.width, height: fall.height });
  await ladeInDichte(page, `/einsaetze/${einsatz}/${modul}`, fall.dichte);
  await expect(page.locator('[data-lfh="ll-rahmen-kopf"] .ll-rahmen-einsatz')).toHaveAttribute(
    'title',
    /^Übung/,
  );
}

/** Die Felder stehen da, von selbst oder auf Druck. */
async function openFelder(page: Page, fall: Fall) {
  if (fall.form !== 'zeile') {
    await oeffner(page).click();
    await expect(text(page)).toBeFocused();
  }
  await expect(text(page)).toBeVisible();
}

const box = async (ziel: Locator) => {
  const b = await ziel.boundingBox();
  if (!b) throw new Error('ohne Kasten');
  return { ...b, unten: b.y + b.height, rechts: b.x + b.width };
};

/** So viele Zeilen Text zeigt das Feld, ohne zu rollen. */
const countZeilen = (page: Page) =>
  text(page).evaluate((feld) => {
    const stil = getComputedStyle(feld);
    const innen =
      feld.clientHeight - parseFloat(stil.paddingBlockStart) - parseFloat(stil.paddingBlockEnd);
    return innen / parseFloat(stil.lineHeight);
  });

/** Was sich mit der Quittung nie bewegt: der Rand unten, die Seite und was auf den Rand klebt. */
const readLage = (page: Page) =>
  page.evaluate(() => ({
    unten: document.querySelector('.ll-rahmen-unten')!.getBoundingClientRect().top,
    seite: document.querySelector('.ll-rahmen-inhalt')!.getBoundingClientRect().top,
    fuss: document.documentElement.style.getPropertyValue('--lfh-rahmen-unten'),
  }));

/** Ein Entwurf ist an der Taste zu sehen: am Rahmen um das Zeichen, abgelehnt in der Störungsfarbe. */
const readMarke = (page: Page) =>
  oeffner(page).evaluate((taste) => {
    const lies = (rolle: string) => {
      const probe = document.createElement('i');
      taste.append(probe);
      probe.style.color = `var(${rolle})`;
      const farbe = getComputedStyle(probe).color;
      probe.remove();
      return farbe;
    };
    const bild = taste.querySelector('.lfh-icon svg')!;
    const { outlineStyle, outlineColor, color, outlineWidth, outlineOffset } =
      getComputedStyle(bild);
    const { width, height, left } = bild.getBoundingClientRect();
    const ring = parseFloat(outlineWidth) + parseFloat(outlineOffset);
    return {
      zumRand: left - ring - taste.getBoundingClientRect().left,
      rahmen: outlineStyle,
      isStoerung: [outlineColor, color].every((f) => f === lies('--ll-rottext')),
      isText: outlineColor === lies('--ll-text'),
      zeichen: [width, height],
    };
  });

/** Chromium zeigt hier keine Bildschirmtastatur: Sie verkleinert nur den sichtbaren Ausschnitt. */
const mockTastatur = (page: Page) =>
  page.addInitScript(() => {
    const vv = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0 });
    Object.defineProperty(window, 'visualViewport', { value: vv });
  });
const showTastatur = (page: Page, hoehe: number) =>
  page.evaluate((h) => {
    const vv = window.visualViewport as unknown as { height: number } & EventTarget;
    vv.height = innerHeight - h;
    vv.dispatchEvent(new Event('resize'));
  }, hoehe);

/** „Material“ ist hier die Musterseite. */
const mockSeite = (page: Page) =>
  page.route('**/src/pages/MaterialPage.tsx*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "export { default } from '/e2e/lebenslinie-seite-probe.tsx';",
    }),
  );

/** Jeder Bereich nimmt den Druck selbst an: Der Weg in ein anderes Modul ist frei. */
const expectBereicheFrei = (page: Page) =>
  expect
    .soft(
      page.evaluate(() =>
        [...document.querySelectorAll('.ll-rahmen-unten .ll-bereich')]
          .filter((ziel) => {
            const { left, right, top, bottom } = ziel.getBoundingClientRect();
            return [top + 3, bottom - 3].some(
              (y) => !ziel.contains(document.elementFromPoint((left + right) / 2, y)),
            );
          })
          .map((ziel) => ziel.textContent),
      ),
    )
    .resolves.toEqual([]);

/** Lehnt den nächsten Eintrag ab, sobald der Test es freigibt. */
async function holdAblehnung(page: Page, error: string) {
  let release = () => {};
  const warten = new Promise<void>((r) => (release = r));
  const isGefragt = page.waitForRequest(
    (r) => r.method() === 'POST' && /\/incidents\/\d+\/etb$/.test(r.url()),
  );
  await page.route(`**/api/incidents/${einsatzId}/etb`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await warten;
    await route.fulfill({ status: 422, json: { error } });
  });
  return { isGefragt, release };
}

const mockAlarm = (page: Page) =>
  page.route(`**/api/incidents/${einsatzId}/alarms`, (route) =>
    route.fulfill({
      json: {
        entries: [
          {
            notification: {
              id: 1,
              einsatz_id: Number(einsatzId),
              art: 'sofortmeldung',
              stufe: 'alarm',
              bezug_typ: 'meldung',
              bezug_id: 9001,
              erstellt_at: '2026-01-01 08:00:00',
              titel: 'Sofortmeldung',
              detail: 'UHS Turnhalle: Material kritisch',
              pfad: `/einsaetze/${einsatzId}/meldungen/9001`,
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

const readEintraege = async (page: Page, inhalt: string) => {
  const r = await page.request.get(`/api/incidents/${einsatzId}/etb`);
  expect(r.ok(), await r.text()).toBe(true);
  return ((await r.text()).match(new RegExp(inhalt, 'g')) ?? []).length;
};

/** Die Dateien an genau dem Eintrag mit diesem Text. */
const readDateinamen = async (page: Page, inhalt: string) => {
  const r = await page.request.get(`/api/incidents/${einsatzId}/etb`);
  const eintraege = (await r.json()) as { inhalt: string; anhaenge: { dateiname: string }[] }[];
  return eintraege.find((e) => e.inhalt === inhalt)?.anhaenge.map((a) => a.dateiname);
};

for (const fall of FAELLE)
  test(`${fall.name}: „Eintragen“ ist da, Festes bleibt klein, der Eintrag steht im ETB`, async ({
    page,
  }) => {
    // Ohne „Eintragen“ und Linie: So hoch ist Festes hier ohnehin.
    await open(page, 'einstellungen', fall);
    await expect(oeffner(page)).toHaveCount(0);
    const sonst = await measureFestes(page);

    await open(page, 'einsatzdaten', fall);
    await expectGanzImBild(fall.form === 'zeile' ? text(page) : oeffner(page));
    await expect(page.getByRole('region', { name: 'Zeitlinie' })).toHaveCount(fall.linie ? 1 : 0);
    await expect(oeffner(page)).toHaveCount(fall.form === 'zeile' ? 0 : 1);
    const ruhig = await measureFestes(page);
    if (fall.linie || fall.form === 'zeile')
      expect.soft(ruhig, 'Festes').toBeLessThanOrEqual(fall.height / 4);
    else expect.soft(ruhig, 'Festes ohne Linie').toBe(sonst);
    const quer = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    expect.soft(await quer(), 'rollt quer').toBeLessThanOrEqual(0);
    // Kein Wort der Leiste ist angeschnitten oder läuft in das nächste.
    const worte = page.locator(
      '.ll-rahmen-unten :is(.ll-bereich-text, .ll-eintragen > span:last-child)',
    );
    const kaesten: Awaited<ReturnType<typeof box>>[] = [];
    if (fall.form !== 'zeile') for (const wort of await worte.all()) kaesten.push(await box(wort));
    for (const a of kaesten) {
      expect.soft(a.x, 'links im Bild').toBeGreaterThanOrEqual(0);
      expect.soft(a.rechts, 'rechts im Bild').toBeLessThanOrEqual(fall.width);
      for (const b of kaesten)
        if (a !== b && Math.abs(a.y - b.y) < 5)
          expect.soft(a.rechts <= b.x - 2 || b.rechts <= a.x - 2, 'Abstand').toBe(true);
    }

    if (fall.width >= 1366) {
      const marke = await box(page.locator('.ll-kopf-marken'));
      const bereich = await box(page.locator('.ll-kopf .ll-bereich').first());
      expect.soft(marke.rechts, 'Übungsmarke frei').toBeLessThanOrEqual(bereich.x);
    }

    if (fall.form !== 'zeile') {
      expect.soft((await readMarke(page)).rahmen, 'ohne Entwurf').toBe('none');
      const taste = await box(oeffner(page));
      expect.soft(taste.height, 'Höhe').toBeGreaterThanOrEqual(ZIEL[fall.dichte]);
      expect.soft(taste.width, 'Breite').toBeGreaterThanOrEqual(ZIEL[fall.dichte]);
    }
    await openFelder(page, fall);
    if (fall.form === 'auf Druck')
      expect.soft(await measureFestes(page), 'Festes, offen').toBeLessThanOrEqual(fall.height / 4);
    expect.soft(await quer(), 'offen rollt quer').toBeLessThanOrEqual(0);
    const inhalt = `Pumpe läuft an ${fall.width}x${fall.height}${fall.dichte}`;
    await von(page).fill('EA Nord');
    await text(page).fill(inhalt);
    // Quer am Handy rollt das Blatt; Text und Taste stehen auch dort.
    await expectGanzImBild(text(page), fall.height < 500 ? 1 : undefined);
    if (fall.height >= 500) await expectGanzImBild(von(page));
    await expectGanzImBild(senden(page));
    for (const ziel of [text(page), von(page), senden(page)])
      expect.soft((await box(ziel)).height, 'Ziel').toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);

    // Erst jetzt: Playwrights `click()` rollt die Seite, bevor es den Öffner drückt; ein Finger nicht.
    const vorher = await readLage(page);
    await senden(page).click();
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen, \d{4,6}$/);
    await expectGanzImBild(quittung(page));
    if (fall.form !== 'zeile') await expect(text(page)).toHaveCount(0);
    // Unter dem Finger bewegt sich nichts, auch nicht, was eine Seite auf den Rand klebt.
    expect(await readLage(page)).toEqual(vorher);
    // Sie liegt über Feldern oder Linie. Wo beides fehlt, kommt genau eine Reihe dazu.
    const isEigen = !fall.linie && fall.form !== 'zeile';
    // Mit zweistelliger Nummer: Mit einer Ziffer bräche der Text am Handy anders um.
    await quittung(page).evaluate((ziel) => {
      const text = ziel.querySelector('.ll-quittung-text') ?? ziel;
      text.textContent = text.textContent!.replace(/^Nr\. \d+/, 'Nr. 48');
    });
    expect
      .soft(await measureFestes(page), 'Festes mit Quittung')
      .toBe(ruhig + (isEigen ? ZIEL[fall.dichte] : 0));
    await expectBereicheFrei(page);
    // Im ersten Augenblick nimmt sie keinen Druck an: Er wäre der Rest eines Doppeltipps.
    await drueckeBis(quittung(page), () =>
      expect(quittung(page)).toHaveText('', { timeout: 1000 }),
    );
    expect.soft(await measureFestes(page), 'Festes danach').toBe(ruhig);

    await open(page, 'etb', fall);
    await expect(page.getByText(inhalt)).toBeVisible();
    expect(await readEintraege(page, inhalt)).toBe(1);
    // Auch am Tagebuch selbst steht „Eintragen“, wo es überall steht.
    await expect(fall.form === 'zeile' ? text(page) : oeffner(page)).toBeVisible();
  });

// Jede Größe, an der Zeile oder Linie gerade noch stehen, und die üblichen.
for (const fall of FAELLE.filter((f) => f.linie || f.form === 'zeile')) {
  // Am Handy gilt nur die Hälfte (Regel 25), am üblichen hält auch das Drittel.
  const isHaelfte = fall.width < 768 && fall.height < HANDY.height;
  const teil = isHaelfte ? 'die Hälfte' : 'ein Drittel';
  test(`mit Alarm nimmt Festes höchstens ${teil}: ${fall.name}`, async ({ page }) => {
    await mockAlarm(page);
    await open(page, 'einsatzdaten', fall);
    await expect(page.locator('.ll-alarmzeile')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Zeitlinie' })).toHaveCount(fall.linie ? 1 : 0);
    await expect(fall.form === 'zeile' ? text(page) : oeffner(page)).toBeVisible();
    expect(await measureFestes(page)).toBeLessThanOrEqual(fall.height / (isHaelfte ? 2 : 3));
  });
}

for (const fall of FAELLE.filter((f) =>
  ['Handy', 'niedriges Handy', 'Tablet, Handschuh', 'sehr niedriger Rechner'].includes(f.name),
))
  test(`spät abgelehnt mit langem Grund, eine Reihe, danach steht es an der Taste: ${fall.name}`, async ({
    page,
  }) => {
    const grund = `Der Einsatz ist abgeschlossen, ${'neue Einträge nimmt er nicht mehr an, '.repeat(5)}Ende`;
    await open(page, 'einsatzdaten', fall);
    const ruhig = await measureFestes(page);
    await openFelder(page, fall);
    await von(page).fill('EA Nord');
    await text(page).fill('Zu spät');
    const { isGefragt, release } = await holdAblehnung(page, grund);
    await senden(page).click();
    await isGefragt;
    await page.keyboard.press('Escape');
    await expect(text(page)).toHaveCount(0);
    const vorher = await readLage(page);
    release();
    // Der ganze Text ist da, für jeden, der vorlesen lässt; zu sehen ist sein Anfang.
    await expect(quittung(page)).toHaveText(`Nicht eingetragen: ${grund}`);
    expect(await readLage(page)).toEqual(vorher);
    const reihe = await box(page.locator('.ll-rahmen-quittung'));
    expect(reihe.height).toBeLessThanOrEqual(ZIEL[fall.dichte]);
    expect(reihe.rechts).toBeLessThanOrEqual(fall.width);
    if (!fall.linie) expect(await measureFestes(page)).toBe(ruhig + ZIEL[fall.dichte]);
    await expectBereicheFrei(page);
    // Von selbst geht sie nach zehn Sekunden; die Taste sagt es weiter.
    await expect(quittung(page)).toHaveText('', { timeout: 15_000 });
    expect(await measureFestes(page)).toBe(ruhig);
    expect(await readLage(page)).toEqual(vorher);
    await expect(oeffner(page)).toHaveAccessibleName('Eintragen, Entwurf nicht eingetragen');
    expect.soft(await readMarke(page)).toMatchObject({ rahmen: 'solid', isStoerung: true });
    await oeffner(page).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Nicht eingetragen' })).toBeVisible();
    // Geändert ist er wieder ein begonnener, auch zugeklappt zu sehen.
    await text(page).fill('Noch einmal');
    await page.keyboard.press('Escape');
    await expect(oeffner(page)).toHaveAccessibleName('Eintragen, Entwurf begonnen');
    const marke = await readMarke(page);
    expect.soft(marke).toMatchObject({ rahmen: 'solid', isText: true, isStoerung: false });
    // Unter den Bereichen ist es so groß wie deren Zeichen, neben Linie und Suche wie die Schrift.
    if (!fall.linie && fall.width < 1366) expect.soft(marke.zeichen, 'Zeichen').toEqual([23, 23]);
  });

test('im Kopf steht der Rahmen am begonnenen Entwurf frei vom Fokusrahmen der Taste', async ({
  page,
}) => {
  for (const fall of FAELLE.filter((f) => /^(Rechner, Handschuh, )?sehr niedrig/.test(f.name))) {
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    await text(page).fill('Begonnen');
    await page.keyboard.press('Escape');
    await expect(oeffner(page)).toHaveAccessibleName('Eintragen, Entwurf begonnen');
    // Der Fokusrahmen liegt innen und ist 2 px breit.
    expect.soft((await readMarke(page)).zumRand, fall.name).toBeGreaterThanOrEqual(4);
  }
});

test('abgelehnt, während das ETB offen ist: Danach steht es an der Taste', async ({ page }) => {
  await open(page, 'einsatzdaten', TABLET);
  await openFelder(page, TABLET);
  await von(page).fill('EA Nord');
  await text(page).fill('Zu spät');
  const { isGefragt, release } = await holdAblehnung(page, 'Der Einsatz ist abgeschlossen');
  await senden(page).click();
  await isGefragt;
  await page.locator('.ll-ort').getByRole('link', { name: 'ETB', exact: true }).click();
  await expect(page.locator('.ll-etb-seite')).toBeVisible();
  // Solange er unterwegs ist, steht er dort nicht: Von da ginge er ein zweites Mal hinaus.
  await expect(oeffner(page)).toHaveAccessibleName('Eintragen, neuer Eintrag');
  release();
  await expect(quittung(page)).toHaveText('Nicht eingetragen: Der Einsatz ist abgeschlossen');
  await expect(oeffner(page)).toHaveAccessibleName('Eintragen, Entwurf nicht eingetragen');
  await oeffner(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Nicht eingetragen' })).toBeVisible();
  await expect(text(page)).toHaveValue('Zu spät');
});

/** Schreibt einen Eintrag mit einer Datei, ohne ihn zu senden. */
async function writeMitDatei(page: Page, inhalt: string) {
  await von(page).fill('EA Nord');
  await text(page).fill(inhalt);
  await page.getByRole('button', { name: 'Dazu', exact: true }).click();
  const auswahl = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei wählen' }).click();
  await (await auswahl).setFiles([jpg('Pegel.jpg')]);
  await expect(page.getByRole('list', { name: 'Dateien' })).toContainText('Pegel.jpg');
}
/**
 * Bis zum Neuladen: Der Server nimmt den Eintrag an, die Seite erfährt es nicht. In der Seite statt mit
 * `route.fetch()`, dessen Anfrage der Server als fremd abweist (`src/AGENTS.md`, Herkunftsprüfung).
 */
const dropAntwort = (page: Page) =>
  page.evaluate(() => {
    const send = window.fetch;
    window.fetch = async (ziel, init) => {
      const antwort = await send(ziel, init);
      const isEintrag = init?.method === 'POST' && /\/incidents\/\d+\/etb$/.test(antwort.url);
      return isEintrag ? new Promise(() => {}) : antwort;
    };
  });
/** Hält Anfragen an `pfad` am Einsatz fest: `vor` läuft, bevor der Browser eine Antwort bekommt. */
const holdAnfrage = (page: Page, pfad: string, vor: (route: Route) => Promise<void>) =>
  page.route(`**/api/incidents/${einsatzId}/${pfad}`, (route) =>
    route.request().method() === 'POST' ? vor(route) : route.fallback(),
  );

test('mit Datei unterwegs, währenddessen ins ETB: Er steht einmal im Tagebuch, mit seiner Datei', async ({
  page,
}) => {
  const inhalt = 'Pegel unterwegs zum Tagebuch';
  await open(page, 'einsatzdaten', RECHNER);
  await writeMitDatei(page, inhalt);
  let release = () => {};
  const warten = new Promise<void>((r) => (release = r));
  await holdAnfrage(page, 'etb/attachments', async (route) => {
    await warten;
    await route.continue();
  });
  const upload = page.waitForRequest((r) => r.url().endsWith('/etb/attachments'));
  await senden(page).click();
  await upload;
  await page.locator('.ll-ort').getByRole('link', { name: 'ETB', exact: true }).click();
  await expect(page.locator('.ll-etb-seite')).toBeVisible();
  const feld = text(page);
  await expect(feld).toHaveValue('');
  release();
  await expect.poll(() => readEintraege(page, inhalt)).toBe(1);
  await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
  expect(await readDateinamen(page, inhalt)).toEqual(['Pegel.jpg']);
  const zeile = page.locator('[data-zeile]').filter({ hasText: inhalt });
  await expect(zeile).toHaveCount(1);
  await page.reload();
  await expect(zeile).toHaveCount(1);
  await expect(feld).toHaveValue('');
  expect(await readEintraege(page, inhalt)).toBe(1);
});

test('eingetragen, aber neu geladen, bevor die Antwort da war: noch einmal gesendet bleibt es einer', async ({
  page,
}) => {
  const inhalt = 'Pegel vor dem Neuladen';
  await open(page, 'einsatzdaten', RECHNER);
  await writeMitDatei(page, inhalt);
  await dropAntwort(page);
  await senden(page).click();
  await expect.poll(() => readEintraege(page, inhalt)).toBe(1);
  await page.reload();
  await expect(text(page)).toHaveValue(inhalt);
  await expect(page.getByRole('list', { name: 'Dateien' })).toContainText('Pegel.jpg');
  await expect(page.getByText(/fehlt/)).toHaveCount(0);
  await senden(page).click();
  await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
  await expect(text(page)).toHaveValue('');
  expect(await readEintraege(page, inhalt)).toBe(1);
  expect(await readDateinamen(page, inhalt)).toEqual(['Pegel.jpg']);
});

for (const antwort of ['angenommen', 'abgelehnt'] as const)
  test(`am Handy die Dateiwahl offen, während der vorige ${antwort} wird: Die Datei bleibt bei ihrem Eintrag`, async ({
    page,
  }) => {
    const [erster, zweiter] = [`Damm Nord ${antwort}`, `Damm Süd ${antwort}`];
    await open(page, 'einsatzdaten', HANDY);
    await openFelder(page, HANDY);
    await von(page).fill('EA Nord');
    await text(page).fill(erster);
    let release = () => {};
    const warten = new Promise<void>((r) => (release = r));
    await holdAnfrage(page, 'etb', async (route) => {
      await warten;
      if (antwort === 'angenommen') await route.continue();
      else await route.fulfill({ status: 422, json: { error: 'Meldeweg unbekannt' } });
    });
    await senden(page).click();
    await expect(text(page)).toHaveValue('');
    await page.getByRole('button', { name: 'Dazu', exact: true }).click();
    const auswahl = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Datei wählen' }).click();
    const wahl = await auswahl;
    release();
    await (antwort === 'angenommen'
      ? expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/)
      : expect(page.getByText(/^Vorheriger Eintrag nicht eingetragen/)).toBeVisible());
    await expect(text(page)).toBeVisible();
    await wahl.setFiles([jpg('Süd.jpg')]);
    await expect(text(page)).toHaveValue('');
    await expect(page.getByRole('list', { name: 'Dateien' })).toContainText('Süd.jpg');
    await page.unroute(`**/api/incidents/${einsatzId}/etb`);
    await von(page).fill('EA Süd');
    await text(page).fill(zweiter);
    await senden(page).click();
    await expect.poll(() => readDateinamen(page, zweiter)).toEqual(['Süd.jpg']);
    expect(await readDateinamen(page, erster)).toEqual(antwort === 'angenommen' ? [] : undefined);
  });

test('ohne Netz vorgemerkt, nach der Rückkehr einmal im ETB', async ({ page, context }) => {
  const inhalt = 'Damm hält ohne Netz';
  await open(page, 'einsatzdaten', RECHNER);
  await von(page).fill('EA Nord');
  await context.setOffline(true);
  await text(page).fill(inhalt);
  await text(page).press('Enter');
  await expect(quittung(page)).toHaveText('Vorgemerkt, noch nicht gesendet');
  await expect(text(page)).toHaveValue('');
  await context.setOffline(false);
  await expect.poll(() => readEintraege(page, inhalt)).toBe(1);
  // So steht es im Kopf erst, wenn nichts mehr zu senden ist.
  await expect(page.locator('[data-lfh="kopf-sync"]')).toHaveAttribute('data-zustand', 'verbunden');
  expect(await readEintraege(page, inhalt)).toBe(1);
});

test('der Entwurf bleibt bei seinem Einsatz, auch über Einsatzmenü, Zurück und Neuladen', async ({
  page,
}) => {
  await open(page, 'einsatzdaten', RECHNER);
  await text(page).fill('Nur für diesen Einsatz');
  await page.getByRole('button', { name: 'Einsatz Übung Schreibzeile' }).click();
  await page
    .getByRole('navigation', { name: 'Einsatz wechseln' })
    .locator(`a[href^="/einsaetze/${andereId}?"]`)
    .click();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${andereId}/`));
  await expect(text(page)).toHaveValue('');
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/einsaetze/${einsatzId}/`));
  await expect(text(page)).toHaveValue('Nur für diesen Einsatz');
  await page.reload();
  await expect(text(page)).toHaveValue('Nur für diesen Einsatz');
  // Im Tagebuch ist es derselbe Entwurf, kein zweiter.
  await open(page, 'etb', RECHNER);
  await expect(page.locator('.ll-strom, .ll-etb-stand').first()).toBeVisible();
  await expect(text(page)).toHaveValue('Nur für diesen Einsatz');
});

test('neben einer offenen Akte ist höchstens eine Taste blau', async ({ page }) => {
  await mockSeite(page);
  await open(page, 'material?einheit=6', RECHNER);
  const blau = () =>
    page.evaluate(() => {
      const probe = document.createElement('i');
      document.querySelector('.ll-platz')!.append(probe);
      probe.style.color = 'var(--ll-taste)';
      const farbe = getComputedStyle(probe).color;
      probe.remove();
      return [...document.querySelectorAll<HTMLElement>('.ll-taste')]
        .filter((t) => t.checkVisibility({ visibilityProperty: true }))
        .filter((t) => getComputedStyle(t).backgroundColor === farbe)
        .map((t) => (t.querySelector<HTMLElement>('.ll-taste-text') ?? t).innerText);
    });
  await page.getByRole('textbox', { name: 'Bemerkung' }).fill('Funk gestört');
  expect(await blau()).toEqual(['Rückmeldung eintragen']);
  await text(page).fill('Einheit 7 meldet Funk gestört');
  expect(await blau()).toEqual(['Eintragen']);
  await text(page).fill('');
  expect(await blau()).toEqual(['Rückmeldung eintragen']);
});

test('bei den Betroffenen ist die Zeile zu, und die Seite scheint nicht durch', async ({
  page,
}) => {
  await open(page, 'personen', RECHNER);
  await expectGanzImBild(oeffner(page));
  await expect(text(page)).toHaveCount(0);
  const taste = await box(oeffner(page));
  const isDicht = await page.evaluate(
    ([x, y]) => {
      const oben = document.elementFromPoint(x, y)!;
      return (
        oben.closest('.ll-rahmen-unten') !== null &&
        getComputedStyle(oben).backgroundColor !== 'rgba(0, 0, 0, 0)'
      );
    },
    [taste.x / 2, taste.y + taste.height / 2],
  );
  expect(isDicht).toBe(true);
  await oeffner(page).click();
  await expect(text(page)).toBeFocused();
});

test('ein langer Text wächst nach oben, die Zeile bleibt', async ({ page }) => {
  await open(page, 'einsatzdaten', RECHNER);
  await expect(page.getByRole('region', { name: 'Zeitlinie' })).toBeVisible();
  const rand = page.locator('.ll-rahmen-unten');
  // Erst die Zeile: Sie kommt mit den Freigaben, bis dahin steht am Rand nur die Zeitlinie.
  const eine = await box(text(page));
  const vorher = await box(rand);
  await text(page).fill('Eins\nZwei\nDrei');
  const drei = await box(text(page));
  expect(drei.height).toBeGreaterThan(eine.height + 30);
  expect(drei.unten).toBe(eine.unten);
  expect(await box(rand)).toEqual(vorher);
  await text(page).fill('');
});

for (const fall of [HANDY, TABLET])
  test(`über der Bildschirmtastatur stehen Text und „Eintragen“: ${fall.name}`, async ({
    page,
  }) => {
    await mockTastatur(page);
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    const tastatur = 320;
    await showTastatur(page, tastatur);
    const frei = fall.height - tastatur;
    await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeHidden();
    await expect(page.getByRole('region', { name: 'Zeitlinie' })).toBeHidden();
    for (const ziel of [text(page), senden(page)]) {
      const b = await box(ziel);
      expect(b.unten).toBeLessThanOrEqual(frei + SUBPIXEL);
      expect(b.y).toBeGreaterThanOrEqual(0);
    }
  });

for (const { tastatur, ...fall } of [
  ...FAELLE.filter((f) => f.form === 'Blatt').map((f) => ({ ...f, tastatur: 0 })),
  { ...HANDY, name: 'Handy mit Bildschirmtastatur', tastatur: 320 },
  {
    ...HANDY,
    ...OHNE_LINIE,
    name: 'niedriges Handy mit Bildschirmtastatur',
    height: 664,
    tastatur: 300,
  },
])
  test(`quittiert die Seite, während das Blatt offen ist, bleibt „Eintragen“ frei: ${fall.name}`, async ({
    page,
  }) => {
    await mockSeite(page);
    if (tastatur) await mockTastatur(page);
    await open(page, 'material', fall);
    await openFelder(page, fall);
    if (tastatur) await showTastatur(page, tastatur);
    const blatt = page.getByRole('complementary', { name: 'Eintragen' });
    if (tastatur) await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeHidden();
    const vorher = await box(blatt);
    await page.evaluate(() => window.dispatchEvent(new Event('probe-quittung')));
    await expect(quittung(page)).toHaveText('Einheit 7 gespeichert');
    const reihe = await box(page.locator('.ll-rahmen-quittung'));
    expect(reihe.y).toBeGreaterThanOrEqual(0);
    expect(reihe.unten).toBeLessThanOrEqual(fall.height - tastatur);
    expect(await box(blatt), 'Das Blatt rückt nicht').toEqual(vorher);
    const isFrei = await senden(page).evaluate((taste) => {
      const { left, right, top, bottom } = taste.getBoundingClientRect();
      return [top + 3, bottom - 3].every((y) =>
        taste.contains(document.elementFromPoint((left + right) / 2, y)),
      );
    });
    expect(isFrei, '„Eintragen“ nimmt den Druck an').toBe(true);
    // Wer weiterschreibt, schiebt sie weg.
    await text(page).press('P');
    await expect(quittung(page)).toHaveText('');
  });

/** Stellen quer über die Fläche, die sie nicht selbst sind: Dort liegt etwas darauf. */
const readVerdeckt = (flaeche: Locator) =>
  flaeche.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return Array.from({ length: 40 }, (_, i) =>
      Math.round(left + ((i + 0.5) / 40) * (right - left)),
    )
      .filter((x) =>
        [top + 3, bottom - 3].some((y) => !el.contains(document.elementFromPoint(x, y))),
      )
      .map((x) => `x ${x}`);
  });

for (const fall of [
  RECHNER,
  { ...RECHNER, name: 'Rechner, Hand', width: 1366, height: 768, dichte: 'komfortabel' },
  { ...RECHNER, name: 'Rechner, Handschuh', width: 1366, height: 768, dichte: 'handschuh' },
  TABLET,
  HANDY,
  { ...HANDY, name: 'Handy, Handschuh', width: 360, height: 800, dichte: 'handschuh' },
  { ...HANDY, name: 'Handy quer', width: 844, height: 390 },
  { ...HANDY, name: 'Handy quer, Handschuh', width: 844, height: 390, dichte: 'handschuh' },
] satisfies Fall[])
  test(`„Dazu“ geht auf, „Eintragen“ bleibt im Bild, nichts rückt: ${fall.name}`, async ({
    page,
  }) => {
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    const readRand = async () => {
      const { unten, fuss } = await readLage(page);
      return { unten, fuss };
    };
    const rand = await readRand();
    const dazu = page.getByRole('button', { name: 'Dazu', exact: true });
    const felder = page.getByRole('group', { name: 'Dazu', exact: true });
    const meldeweg = page.getByRole('combobox', { name: 'Meldeweg' });
    const eingang = page.getByRole('checkbox', { name: 'Meldungseingang' });
    const linie = page.getByRole('region', { name: 'Zeitlinie' });
    if (fall === RECHNER) await expect(linie).toBeVisible();
    const hasLinie = fall.form === 'zeile' && (await linie.isVisible());
    await dazu.click();
    await expect(meldeweg).toBeFocused();
    await expect(eingang).toBeVisible();
    await expectGanzImBild(senden(page));
    for (const ziel of [
      dazu,
      meldeweg,
      felder.getByRole('textbox', { name: 'Veranlassung' }),
      eingang,
    ]) {
      expect.soft((await box(ziel)).height, 'Ziel').toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);
      // Rollt das Blatt, ist es zu erreichen; nichts liegt darüber.
      await ziel.click({ trial: true });
    }
    if (hasLinie) expect.soft(await readVerdeckt(linie), 'Zeitlinie verdeckt').toEqual([]);
    await von(page).fill('EA Nord');
    await text(page).fill('Eins\nZwei\nDrei');
    await meldeweg.selectOption('funk');
    // Der Text wächst nicht über die Felder.
    await text(page).focus();
    expect.soft(await countZeilen(page), 'Zeilen Text').toBeGreaterThanOrEqual(2);
    expect
      .soft(
        await felder.evaluate(
          (el, textfeld) => {
            const t = textfeld!.getBoundingClientRect();
            return [...el.querySelectorAll('.ll-schreibfeld, .ll-haekchen')].filter((f) => {
              const { left, right, top, bottom } = f.getBoundingClientRect();
              return left < t.right && right > t.left && top < t.bottom - 1 && bottom > t.top + 1;
            }).length;
          },
          await text(page).elementHandle(),
        ),
        'liegt auf dem Text',
      )
      .toBe(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      'rollt quer',
    ).toBeLessThanOrEqual(0);
    expect(await readRand()).toEqual(rand);

    // Zugeklappt steht nur das Gesetzte da, und es geht mit.
    // Auch „Dazu“ nimmt kurz nach dem ersten Druck keinen zweiten an.
    await expect(async () => {
      if ((await dazu.getAttribute('aria-expanded')) === 'true') await dazu.click();
      await expect(eingang).toHaveCount(0, { timeout: 100 });
    }).toPass({ intervals: [150] });
    await expect(meldeweg).toHaveValue('funk');
    await expectGanzImBild(senden(page));
    const anfrage = page.waitForRequest(
      (r) => r.method() === 'POST' && /\/incidents\/\d+\/etb$/.test(r.url()),
    );
    await senden(page).click();
    expect((await anfrage).postDataJSON()).toMatchObject({
      meldeweg: 'funk',
      in_meldungseingang: true,
    });
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
    await expect(meldeweg).toHaveCount(0);
  });

/**
 * Drückt noch einmal, nachdem die Taste angehalten hat: 400 ms lang nimmt sie danach nichts an
 * (`ungewoehnlichRiegel.ts`). Angekommen ist der Druck, sobald der Text die Zeile verlässt.
 */
const pressErneut = async (page: Page) => {
  const inhalt = await text(page).inputValue();
  await expect(async () => {
    await senden(page).click();
    const steht = await text(page).evaluateAll(
      (felder, wert) => felder.some((f) => (f as HTMLTextAreaElement).value === wert),
      inhalt,
    );
    expect(steht).toBe(false);
  }).toPass({ intervals: [150] });
};

const jpg = (name: string) => ({
  name,
  mimeType: 'image/jpeg',
  buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 0xff, 0xd9]),
});

for (const fall of [
  RECHNER,
  HANDY,
  { ...HANDY, name: 'Handy, Handschuh', width: 360, height: 800, dichte: 'handschuh' },
  { ...HANDY, name: 'Handy quer', width: 844, height: 390 },
] satisfies Fall[])
  test(`mit Dateien, ohne Netz hält es an, danach steht ein Eintrag mit beiden im ETB: ${fall.name}`, async ({
    page,
    context,
  }) => {
    const inhalt = `Pegelfoto ${fall.width}x${fall.height}${fall.dichte}`;
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    await von(page).fill('EA Nord');
    await text(page).fill(inhalt);
    await page.getByRole('button', { name: 'Dazu', exact: true }).click();
    const wahl = page.getByRole('button', { name: 'Datei wählen' });
    const auswahl = page.waitForEvent('filechooser');
    await wahl.click();
    await (await auswahl).setFiles([jpg('Pegel Mühlbach an der Brücke Nord 1.jpg'), jpg('b.jpg')]);
    const liste = page.getByRole('list', { name: 'Dateien' });
    const entfernen = liste.getByRole('button', { name: /^Entfernen/ });
    await expect(entfernen).toHaveCount(2);
    for (const ziel of [wahl, ...(await entfernen.all())]) {
      expect.soft((await box(ziel)).height, 'Ziel').toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);
      // Rollt das Blatt, ist es zu erreichen, ganz im Bild und unverdeckt.
      await ziel.click({ trial: true });
      expect.soft((await box(ziel)).rechts, 'rechts im Bild').toBeLessThanOrEqual(fall.width);
    }
    await expectGanzImBild(senden(page));

    await context.setOffline(true);
    await expect(page.getByText('Braucht Netz').first()).toBeVisible();
    await senden(page).click();
    const grund = page.getByRole('alert').filter({ hasText: 'Ohne Netz geht der Eintrag nicht' });
    await expect(grund).toBeVisible();
    await expect(wahl).toBeFocused();
    await expect(text(page)).toHaveValue(inhalt);
    await expectGanzImBild(senden(page));
    await context.setOffline(false);
    await expect(grund).toHaveCount(0);
    expect(await readEintraege(page, inhalt)).toBe(0);

    await pressErneut(page);
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
    await expect(liste).toHaveCount(0);
    expect(await readEintraege(page, inhalt)).toBe(1);
    expect(await readDateinamen(page, inhalt)).toEqual([
      'Pegel Mühlbach an der Brücke Nord 1.jpg',
      'b.jpg',
    ]);
    await open(page, 'etb', fall);
    await expect(page.getByText(inhalt)).toBeVisible();
  });

/** Drückt eine Rückfrage durch: Ihre ausführende Taste nimmt 400 ms lang nichts an. */
const confirm = async (page: Page, name: string) => {
  const ja = page.locator('.ll-rueckfrage-frage').getByRole('button', { name, exact: true });
  // Handy quer mit Handschuh: Neben „Behalten“ passt sie nicht ganz ins Bild, das Blatt rollt.
  await ja.scrollIntoViewIfNeeded();
  await expectGanzImBild(ja);
  await expect(async () => {
    if (await ja.isVisible()) await ja.click();
    await expect(ja).toHaveCount(0, { timeout: 200 });
  }).toPass({ intervals: [150] });
};

for (const fall of [
  RECHNER,
  HANDY,
  { ...HANDY, name: 'Handy, Handschuh', width: 360, height: 800, dichte: 'handschuh' },
  { ...HANDY, name: 'Handy quer', width: 844, height: 390 },
  { ...HANDY, name: 'Handy quer, Handschuh', width: 844, height: 390, dichte: 'handschuh' },
] satisfies Fall[])
  test(`von der Quittung aus berichtigt, der begonnene Eintrag wartet: ${fall.name}`, async ({
    page,
  }) => {
    const wert = `${fall.width}x${fall.height}${fall.dichte}`;
    const taste = (name: string | RegExp) => page.getByRole('button', { name, exact: true });
    const checkZiel = async (ziel: Locator) => {
      expect.soft((await box(ziel)).height, 'Ziel').toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);
      await expectGanzImBild(ziel);
    };
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    await von(page).fill('EA Nord');
    await text(page).fill(`Pegel falsch ${wert}`);
    await senden(page).click();
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
    const nr = (await quittung(page).textContent())!.match(/Nr\. (\d+)/)![1];
    await checkZiel(taste('Berichtigen'));
    await drueckeBis(taste('Berichtigen'), () =>
      expect(quittung(page)).toHaveText('', { timeout: 1000 }),
    );

    await expect(page.getByText(`Berichtigt Nr. ${nr}`).first()).toBeVisible();
    await expect(text(page)).toHaveValue(`Pegel falsch ${wert}`);
    await expect(text(page)).toBeFocused();
    await expect(von(page)).toHaveValue('EA Nord');
    await expect(page.getByText('Noch nichts geändert').first()).toBeVisible();
    expect.soft(await countZeilen(page), 'Zeilen Text').toBeGreaterThanOrEqual(0.99);
    await text(page).fill(`Pegel richtig ${wert}`);
    await checkZiel(taste('Abbrechen'));

    // Ein eigener Eintrag dazwischen: Beide bleiben, auch über das Neuladen.
    if (!(await taste('Neuer Eintrag').isVisible())) await taste('Dazu').click();
    // Unter „Dazu“ rollt das Blatt; dort ist er zu erreichen.
    await taste('Neuer Eintrag').click({ trial: true });
    await checkZiel(taste('Neuer Eintrag'));
    await taste('Neuer Eintrag').click();
    await expect(text(page)).toHaveValue('');
    await von(page).fill('EA Süd');
    await text(page).fill(`Damm hält ${wert}`);
    await page.reload();
    if (fall.form !== 'zeile') await oeffner(page).click();
    await expect(text(page)).toHaveValue(`Damm hält ${wert}`);
    await checkZiel(taste('1 beiseite'));
    await taste('1 beiseite').click();
    await expect(text(page)).toHaveValue(`Pegel richtig ${wert}`);
    await expectGanzImBild(senden(page));
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
      'rollt quer',
    ).toBeLessThanOrEqual(0);
    const anfrage = page.waitForRequest(
      (r) => r.method() === 'POST' && /\/incidents\/\d+\/etb$/.test(r.url()),
    );
    await senden(page).click();
    expect((await anfrage).postDataJSON()).toMatchObject({ typ: 'berichtigung', von: 'EA Nord' });
    await expect(quittung(page)).toHaveText(new RegExp(`^Nr\\. \\d+ berichtigt Nr\\. ${nr}`));

    // Der unterbrochene steht wieder da. Verwerfen fragt nach.
    await expect(text(page)).toHaveValue(`Damm hält ${wert}`);
    if (!(await taste('Verwerfen').isVisible())) await taste('Dazu').click();
    await taste('Verwerfen').click();
    await expect(text(page)).toHaveValue(`Damm hält ${wert}`);
    await confirm(page, 'Verwerfen');
    await expect(text(page)).toHaveValue('');
    expect(await readEintraege(page, `Damm hält ${wert}`)).toBe(0);
  });

test('zwei Fenster am selben Entwurf: Was das eine umschrieb, nimmt das andere nicht weg', async ({
  page,
  context,
}) => {
  const taste = (seite: Page, name: string) =>
    seite.getByRole('button', { name, exact: true }).first();
  await open(page, 'einsatzdaten', RECHNER);
  await von(page).fill('EA Nord');
  await text(page).fill('Damm zwei Fenster');
  await senden(page).click();
  await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
  await drueckeBis(taste(page, 'Berichtigen'), () =>
    expect(quittung(page)).toHaveText('', { timeout: 1000 }),
  );
  await expect(text(page)).toHaveValue('Damm zwei Fenster');

  // Das zweite zeigt die Berichtigung noch unverändert, das erste schreibt sie um.
  const zweites = await context.newPage();
  await ohneDevtoolsKnopf(zweites);
  await open(zweites, 'einsatzdaten', RECHNER);
  await expect(text(zweites)).toHaveValue('Damm zwei Fenster');
  await text(page).fill('Damm zwei Fenster, gebrochen');
  await taste(zweites, 'Abbrechen').click();
  await expect(taste(zweites, '1 beiseite')).toBeVisible();
  await page.reload();
  await expect(text(page)).toHaveValue('Damm zwei Fenster, gebrochen');

  // Nun sendet das zweite, was es sieht, während das erste weiterschreibt.
  await taste(zweites, '1 beiseite').click();
  await expect(text(zweites)).toHaveValue('Damm zwei Fenster, gebrochen');
  await text(page).fill('Damm zwei Fenster, bei km 4 gebrochen');
  await senden(zweites).click();
  await expect(quittung(zweites)).toHaveText(/^Nr\. \d+ berichtigt Nr\. \d+/);
  await page.reload();
  await expect(text(page)).toHaveValue('Damm zwei Fenster, bei km 4 gebrochen');
  await expect(page.getByRole('alert')).toContainText('steht schon ein Eintrag im ETB');
  expect(await readEintraege(page, 'Damm zwei Fenster, gebrochen')).toBe(1);
  expect(await readEintraege(page, 'Damm zwei Fenster, bei km 4 gebrochen')).toBe(0);
  await zweites.close();
});

for (const fall of [
  RECHNER,
  HANDY,
  { ...HANDY, name: 'Handy, Handschuh', width: 360, height: 800, dichte: 'handschuh' },
  { ...HANDY, name: 'Handy quer', width: 844, height: 390 },
] satisfies Fall[])
  test(`mehrere beiseite stehen zur Wahl, frei vom Text; Verwerfen fragt nach: ${fall.name}`, async ({
    page,
  }) => {
    const taste = (name: string) => page.getByRole('button', { name, exact: true });
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    for (const inhalt of [
      'Straße nach Weiler gesperrt, Umleitung über Berg',
      'Keller Hauptstraße 4 voll',
      'Pumpe 2 läuft',
    ]) {
      await text(page).fill(inhalt);
      if (!(await taste('Neuer Eintrag').isVisible())) await taste('Dazu').click();
      await taste('Neuer Eintrag').click();
      await expect(text(page)).toHaveValue('');
    }
    if (await page.getByRole('combobox', { name: 'Meldeweg' }).isVisible())
      await taste('Dazu').click();
    await taste('3 beiseite').click();
    const liste = page.getByRole('list', { name: 'Beiseite' });
    const zeilen = liste.getByRole('listitem');
    await expect(zeilen).toHaveText([
      /^\d{4} Pumpe 2 läuft Zurückholen/,
      /^\d{4} Keller Hauptstraße.* Zurückholen/,
      /^\d{4} Straße nach Weiler.* Zurückholen/,
    ]);
    // Zurückholen ist die Taste der Zeile, „Verwerfen“ steht leiser daneben.
    const isGerahmt = (ziel: Locator) =>
      ziel.evaluate((el) => getComputedStyle(el).borderTopColor !== 'rgba(0, 0, 0, 0)');
    const holen = zeilen.nth(1).getByRole('button', { name: /Zurückholen$/ });
    const weg = zeilen.nth(1).getByRole('button', { name: 'Verwerfen' });
    expect.soft([await isGerahmt(holen), await isGerahmt(weg)]).toEqual([true, false]);
    expect.soft((await box(holen)).width).toBeGreaterThan((await box(weg)).width);
    if (fall.form === 'zeile')
      expect
        .soft(await readVerdeckt(page.getByRole('region', { name: 'Zeitlinie' })), 'Zeitlinie')
        .toEqual([]);
    expect((await box(liste)).y).toBeGreaterThanOrEqual(
      fall.form === 'zeile' ? 0 : (await box(text(page))).unten - SUBPIXEL,
    );
    for (const ziel of await liste.getByRole('button').all()) {
      expect.soft((await box(ziel)).height, 'Ziel').toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);
      await ziel.click({ trial: true });
      expect.soft((await box(ziel)).rechts, 'rechts im Bild').toBeLessThanOrEqual(fall.width);
    }
    await zeilen.first().getByRole('button', { name: 'Verwerfen' }).click();
    await expect(page.getByRole('alert')).toContainText('„Pumpe 2 läuft“ verwerfen?');
    await confirm(page, 'Verwerfen');
    await expect(zeilen).toHaveCount(2);
    await zeilen
      .last()
      .getByRole('button', { name: /Straße nach Weiler/ })
      .click();
    await expect(text(page)).toHaveValue(/^Straße nach Weiler/);
    await expect(taste('1 beiseite')).toBeVisible();
  });

for (const fall of [
  RECHNER,
  HANDY,
  { ...HANDY, name: 'Handy, Handschuh', width: 360, height: 800, dichte: 'handschuh' },
  { ...HANDY, name: 'Handy quer', width: 844, height: 390 },
] satisfies Fall[])
  test(`nach dem Neuladen fehlt die Datei, sichtbar, und ohne sie geht nichts still hinaus: ${fall.name}`, async ({
    page,
  }) => {
    const inhalt = `Pegel mit Bild ${fall.width}x${fall.height}${fall.dichte}`;
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    await von(page).fill('EA Nord');
    await text(page).fill(inhalt);
    await page.getByRole('button', { name: 'Dazu', exact: true }).click();
    const wahl = page.getByRole('button', { name: 'Datei wählen' });
    const choose = async () => {
      const auswahl = page.waitForEvent('filechooser');
      await wahl.click();
      await (await auswahl).setFiles([jpg('Pegel.jpg')]);
      await expect(page.getByRole('list', { name: 'Dateien' })).toContainText('Pegel.jpg');
    };
    await choose();
    await page.reload();
    if (fall.form !== 'zeile') await oeffner(page).click();
    const fehlt = page.getByText('Nach dem Neuladen fehlt: Pegel.jpg');
    await expect(fehlt).toBeVisible();
    await senden(page).click();
    const halt = page.getByRole('alert');
    await expect(halt).toHaveText('Nicht eingetragen: Pegel.jpg fehlt');
    // Ein Satz an derselben Stelle, nicht zwei übereinander.
    await expect(page.getByText(/Pegel\.jpg/)).toHaveCount(1);
    await expect(wahl).toBeFocused();
    await expectGanzImBild(halt);
    const weg = page.getByRole('button', { name: 'Weglassen' });
    for (const ziel of [wahl, weg]) {
      expect.soft((await box(ziel)).height, 'Ziel').toBeGreaterThanOrEqual(ZIEL[fall.dichte] - 0.5);
      await ziel.click({ trial: true });
    }
    expect(await readEintraege(page, inhalt)).toBe(0);
    await choose();
    await expect(halt).toHaveCount(0);
    await pressErneut(page);
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
    expect(await readDateinamen(page, inhalt)).toEqual(['Pegel.jpg']);
  });

for (const fall of [
  HANDY,
  { ...HANDY, name: 'Handy, Handschuh', width: 360, height: 800, dichte: 'handschuh' },
] satisfies Fall[])
  test(`Meldeweg, Datei und Veranlassung stehen danach am Eintrag im ETB: ${fall.name}`, async ({
    page,
  }) => {
    const inhalt = `Damm mit allem ${fall.width}${fall.dichte}`;
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    await von(page).fill('EA Nord');
    await text(page).fill(inhalt);
    await page.getByRole('button', { name: 'Dazu', exact: true }).click();
    await page.getByRole('combobox', { name: 'Meldeweg' }).selectOption('funk');
    await page.getByRole('textbox', { name: 'Veranlassung' }).fill('EA Nord sichert den Damm');
    const auswahl = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Datei wählen' }).click();
    await (await auswahl).setFiles([jpg('Damm.jpg')]);
    await expect(page.getByRole('list', { name: 'Dateien' })).toContainText('Damm.jpg');
    await expectGanzImBild(senden(page));
    await senden(page).click();
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
    const r = await page.request.get(`/api/incidents/${einsatzId}/etb`);
    const eintraege = (await r.json()) as { inhalt: string }[];
    expect(eintraege.filter((e) => e.inhalt === inhalt)).toEqual([
      expect.objectContaining({
        von: 'EA Nord',
        meldeweg: 'funk',
        veranlassung: 'EA Nord sichert den Damm',
        anhaenge: [expect.objectContaining({ dateiname: 'Damm.jpg' })],
      }),
    ]);
  });

test('nur mit der Tastatur: Zeit, Art, Von, An, Weg, Text, und in „Dazu“ von oben nach unten', async ({
  page,
}) => {
  await anmeldenAls(page, ohneRufname.benutzername, ohneRufname.passwort, { startseite: false });
  await open(page, 'einsatzdaten', RECHNER);
  const { keyboard } = page;
  const feld = (name: string) =>
    page
      .getByRole('combobox', { name, exact: true })
      .or(page.getByRole('textbox', { name, exact: true }));
  const dazu = page.getByRole('button', { name: 'Dazu', exact: true });
  await text(page).focus();
  await keyboard.type('Pegel steigt nur mit Tasten');
  await keyboard.press('Tab');
  await expect(dazu).toBeFocused();
  await keyboard.press('Enter');
  await expect(feld('Meldeweg')).toBeFocused();
  await keyboard.press('F');
  await expect(feld('Meldeweg')).toHaveValue('funk');

  // Mit offener Liste der Textbausteine: Was als Nächstes kommt, steht auch darunter oder rechts.
  const felder = page.getByRole('group', { name: 'Dazu', exact: true });
  await felder.getByRole('button', { name: 'Textbaustein' }).focus();
  await keyboard.press('Enter');
  const liste = page.getByRole('group', { name: 'Textbausteine' });
  await expect(liste.getByRole('button').first()).toBeVisible();
  await keyboard.press('Tab');
  await expect(liste.getByRole('button').first()).toBeFocused();
  await feld('Meldeweg').focus();
  // In der Liste zählt sie selbst als Stopp: Ihre Zeilen rollen mit dem Fokus.
  const readFokus = () =>
    felder.evaluate((el) => {
      const fokus = document.activeElement!;
      if (!el.contains(fokus)) return null;
      const ziel = fokus.closest('.ll-schreibliste') ?? fokus;
      const { left, top, bottom } = ziel.getBoundingClientRect();
      return { name: (ziel.textContent || ziel.tagName).slice(0, 30), left, top, bottom };
    });
  const stopps: string[] = [];
  for (let vorher = (await readFokus())!; ;) {
    await keyboard.press('Tab');
    const hier = await readFokus();
    if (!hier) break;
    if (hier.name === vorher.name) continue;
    stopps.push(hier.name);
    expect
      .soft(
        hier.top >= vorher.bottom - SUBPIXEL ||
          (hier.bottom > vorher.top && hier.top < vorher.bottom && hier.left > vorher.left),
        `${hier.name} nach ${vorher.name}`,
      )
      .toBe(true);
    vorher = hier;
  }
  expect(stopps).toEqual(expect.arrayContaining(['Textbaustein', 'Datei wählen']));
  await expect(text(page)).toBeFocused();
  await keyboard.press('Tab');
  await expect(dazu).toBeFocused();
  await keyboard.press('Enter');

  await feld('Zeit').focus();
  for (const name of ['Art', 'Von', 'An', 'Meldeweg', 'Text']) {
    await keyboard.press('Tab');
    await expect(feld(name)).toBeFocused();
    if (name === 'Von') await keyboard.type('EA Nord');
    if (name === 'An') await keyboard.type('ELW 1');
  }
  await keyboard.press('Enter');
  await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
  await expect(text(page)).toBeFocused();
});

test('niedriger Rechner: „Dazu“ mit Textbausteinen und Datei bleibt unter dem Kopf und ganz zu erreichen', async ({
  page,
}) => {
  const fall = FAELLE.find((f) => f.name === 'Rechner, kleinste Höhe mit Linie')!;
  await open(page, 'einsatzdaten', fall);
  await page.getByRole('button', { name: 'Dazu', exact: true }).click();
  const auswahl = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei wählen' }).click();
  await (await auswahl).setFiles([jpg('a.jpg'), jpg('b.jpg')]);
  await page.getByRole('button', { name: 'Textbaustein' }).click();
  await expect(page.getByRole('group', { name: 'Textbausteine' })).toBeVisible();
  const kopf = await box(page.locator('.ll-rahmen-oben'));
  expect((await box(page.locator('.ll-schreibdazu-reihe'))).y).toBeGreaterThanOrEqual(
    kopf.unten - SUBPIXEL,
  );
  for (const ziel of [
    page.getByRole('combobox', { name: 'Meldeweg' }),
    page
      .getByRole('textbox', { name: 'Eigene Stelle' })
      .or(page.getByRole('combobox', { name: 'Eigene Stelle' })),
    senden(page),
  ])
    await ziel.click({ trial: true });
});

for (const fall of [HANDY, RECHNER])
  test(`ein Textbaustein geht nicht mit offener Lücke hinaus, ohne dass es dasteht: ${fall.name}`, async ({
    page,
  }) => {
    await open(page, 'einsatzdaten', fall);
    await openFelder(page, fall);
    await von(page).fill('EA Nord');
    await page.getByRole('button', { name: 'Dazu', exact: true }).click();
    await page.getByRole('button', { name: 'Textbaustein' }).click();
    const baustein = page.getByRole('button', { name: 'Einheit eingetroffen' });
    await expectGanzImBild(baustein);
    await baustein.click();
    await expect(text(page)).toBeFocused();
    await expect(text(page)).toHaveValue(/^\[Einheit\] um \d{4} an/);
    await expect(page.getByText('Lücke offen: Einheit')).toBeVisible();
    await senden(page).click();
    await expect(page.getByRole('alert')).toHaveText('Lücke „Einheit“ ist noch offen');
    await expect(senden(page)).toHaveText('Trotzdem eintragen');
    // Sie ist ausgewählt: Wer tippt, füllt sie.
    await page.keyboard.type('2. SEG');
    await expect(text(page)).toHaveValue(/^2\. SEG um/);
    await expect(senden(page)).toHaveText('Eintragen');
    await pressErneut(page);
    await expect(quittung(page)).toHaveText(/^Nr\. \d+ eingetragen/);
  });

// Flach heißt unter 500 px (`istNiedrigerAls(500)`): 200 % Zoom auf 1280×720, Handy quer, 720×450.
// Das Blatt reicht dort über die Bereiche, die Sendetaste steht neben „Schließen“, der Text füllt den
// Rest. Jedes Feld steht mit seinem Namen da, ohne dass jemand rollt (LLH-2687).
for (const fall of [
  {
    ...HANDY,
    ...OHNE_LINIE,
    name: 'flaches Fenster, Maus',
    width: 640,
    height: 360,
    dichte: 'kompakt',
  },
  { ...HANDY, ...OHNE_LINIE, name: 'flaches Fenster, Hand', width: 640, height: 360 },
  { ...HANDY, ...OHNE_LINIE, name: 'flaches Fenster, Handy quer', width: 844, height: 390 },
  {
    ...HANDY,
    ...OHNE_LINIE,
    name: 'flaches Fenster, Handschuh',
    width: 844,
    height: 390,
    dichte: 'handschuh',
  },
  { ...HANDY, ...OHNE_LINIE, name: 'flaches Fenster, 720×450', width: 720, height: 450 },
] satisfies Fall[])
  test(`${fall.name}: Text mit zwei Zeilen, alle Namen und „Eintragen“ im Bild`, async ({
    page,
  }) => {
    // Ohne eigenen Rufnamen stehen Von und An da, die meisten Felder.
    await anmeldenAls(page, ohneRufname.benutzername, ohneRufname.passwort, { startseite: false });
    await open(page, 'ueberblick', fall);
    // Die Seite darunter darf beim Öffnen rollen, der Rand nicht.
    const readRand = async () => {
      const { unten, fuss } = await readLage(page);
      return { unten, fuss };
    };
    const rand = await readRand();
    await openFelder(page, fall);
    const blatt = page.getByRole('complementary', { name: 'Eintragen' });
    // Was dasteht, nimmt den Druck an: nicht weggerollt, nicht verdeckt.
    const readFrei = () =>
      blatt.evaluate((el) =>
        [...el.querySelectorAll('.ll-schreibfeld > :is(span, label), .ll-feld-eingabe, .ll-taste')]
          .filter((ziel) => {
            const { left, right, top, bottom } = ziel.getBoundingClientRect();
            return ![top + 3, bottom - 3].every((y) =>
              ziel.contains(document.elementFromPoint((left + right) / 2, y)),
            );
          })
          .map((ziel) => ziel.textContent || ziel.getAttribute('aria-label') || ziel.tagName),
      );
    expect(await readFrei()).toEqual([]);
    await expect(blatt.locator('.ll-schreibfeld > :is(span, label)')).toHaveText([
      'Zeit',
      'Art',
      'Von',
      'An',
      'Text',
    ]);
    expect(await countZeilen(page), 'Zeilen Text').toBeGreaterThanOrEqual(2);
    await expectGanzImBild(senden(page));
    await expect(blatt.getByRole('button', { name: 'Schließen' })).toBeVisible();
    // Die Bereiche liegen unter dem Blatt, ihr Platz bleibt: Beim Schließen rückt nichts.
    await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeHidden();
    expect(await readRand()).toEqual(rand);

    await blatt.getByRole('button', { name: 'Schließen' }).click();
    await expect(blatt).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Bereiche' })).toBeVisible();
    expect(await readRand()).toEqual(rand);
    await expect(oeffner(page)).toBeFocused();
  });

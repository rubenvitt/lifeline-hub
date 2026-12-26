import { expect, test, type Page } from '@playwright/test';
import { E2E_STANDARD_RUFNAME } from './globale-vorbereitung';
import { kontoAnlegen } from './konto-anlegen';
import {
  bereiteMessungVor,
  ladeInUmstaenden,
  messeFokus,
  messeSeite,
  messeStand,
  STAFFEL_LL,
  stelleAlarme,
  stelleKopie,
  type HandLL,
  type LichtLL,
  type Umstaende,
} from './lebenslinie-kern';
import {
  anmeldenAls,
  anmeldenAlsAdmin,
  benachrichtigungenQuittieren,
  benutzerAnlegen,
  mitgliedEintragen,
} from './rollen-kern';

// Ziele, Abstände, Schrift, Kontrast, Überstand, Festes, Fokus und Verschiebung am neuen Rahmen, mit
// seinen Blättern, einer alten Seite und der Musterseite samt Akte (Spec Lebenslinie, Regeln 5, 7
// und 23 bis 26). Gerechnet wird in `lebenslinie-kern.ts`, das jede neue Seite ebenso benutzt.
//
// Mutationsproben, je einmal rot gesehen:
//  • `min-height: calc(var(--ll-ziel) - 1px)` an `.ll-taste` → „Zielhöhe … 35 statt 36“
//  • ohne `min-width` an den Bereichen im Kopf → „Zielbreite“ (1440, Handschuh)
//  • 1 px weniger zwischen den Punkten eines Blatts → „Abstand … 9 statt 10“
//  • die Ortszeile 8 px breiter → „Die Seite rollt quer“
//  • `--ll-neben` und `--ll-rand` je eine Spur schwächer → „Kontrast“ und „Rahmen“
//  • `--ll-leiste: 13px` → „Schrift … 13 statt 14“
//  • Haupttaste der Ortszeile tritt neben der Akte nicht zurück → „Mehr als eine blaue Taste“
//  • Bereiche unten 84 statt 60 px hoch → „Festes: 202 px, höchstens 200“
//  • `scroll-padding-block-start` weg oder `-end` auf 0 → „vollständig hinter“ (Fokus)
//  • an der Maus 7 oder 1 px zwischen „Ich übernehme das“ und „Gesehen“ → „Abstand … statt 8“
//  • Ortszeile oben 5 px → „Gesehen neben Einheit bilden: 5 statt 16“
//  • `--ll-kopf-luecke-alt: 0px` → „Kommunikation neben Suchen: 0 statt 16“
//  • Taste im Fuß der Akte 460 px breit → „Ragt hinaus“, neben einer Tafel
//  • „Eintragen“ fehlt am Tablet → der Klick scheitert
//  • Alarmzeile mit Handschuh 74 px hoch, Handy quer → „Festes: 242 px, höchstens 240“
//  • 400 px schieben sich 700 ms nach dem Laden ein → „Summe 0.25“ (Verschiebung)

const BREITEN = [390, 1280, 1440];
const HAENDE = Object.keys(STAFFEL_LL) as HandLL[];
const HAND = { maus: 'Maus', hand: 'Finger', handschuh: 'Handschuh' };
const LICHT = { tag: 'Tag', daemmerung: 'Dämmerung', nacht: 'Nacht' };
const LICHTER: LichtLL[] = ['tag', 'daemmerung', 'nacht'];

type Zugang = { benutzername: string; passwort: string };
let einsatzId: string;
let fuehrungskraft: Zugang;
let admin: Zugang;

const wireAb = (minuten: number) =>
  new Date(Date.now() + minuten * 60_000).toISOString().slice(0, 19).replace('T', ' ');

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  const send = async (art: 'post' | 'put' | 'patch', pfad: string, data: object) => {
    const r = await page.request[art](pfad, { data });
    expect(r.ok(), `${pfad}: ${await r.text()}`).toBe(true);
    return r;
  };
  await anmeldenAlsAdmin(page, { startseite: false });
  const angelegt = await send('post', '/api/incidents', {
    bezeichnung: 'Übung Starkregen Landkreis Musterstadt Nord 12',
    einsatzart: 'uebung',
  });
  einsatzId = String(((await angelegt.json()) as { id: number }).id);
  // Damit auf der Zeitlinie eine Marke, eine Sammelmarke und etwas Überfälliges steht.
  for (const minuten of [-20, 100, 102])
    await send('post', `/api/incidents/${einsatzId}/tasks`, {
      auftrag_text: 'Sandsäcke füllen',
      empfaenger: [{ empfaenger_typ: 'funktion', funktion_text: 'EA Nord' }],
      frist_at: wireAb(minuten),
    });
  // Gesperrt steht ein Modul nur für die Führungskraft da: Der Admin ist nie gesperrt.
  await send('put', `/api/incidents/${einsatzId}/module-overrides/tiere`, {
    benoetigte_rolle: 'admin',
    sichtbar: null,
  });

  const person = await benutzerAnlegen(page, 'fuehrungskraft');
  await mitgliedEintragen(page, einsatzId, person.id, 'fuehrungspersonal');
  // Ein eigener Admin: Mit dem Schalter am Admin des Laufs stünden fremde Übungen im neuen Rahmen.
  const eigener = { benutzername: `e2e-ll-admin-${Date.now()}`, passwort: 'e2e-ll-admin-pw-123' };
  const { id } = await kontoAnlegen(page.request, {
    anzeigename: 'E2E LL-Admin',
    system_rolle: 'admin',
    ...eigener,
  });
  await mitgliedEintragen(page, einsatzId, id, 'einsatzleitung');
  for (const konto of [person.id, id])
    await send('patch', `/api/users/${konto}`, { neue_oberflaeche: true });
  fuehrungskraft = person;
  admin = eigener;
  for (const konto of [fuehrungskraft, admin]) {
    await benachrichtigungenQuittieren(konto);
    await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
    await send('put', '/api/user-settings/etb_standard_rufname', {
      wert: JSON.stringify(E2E_STANDARD_RUFNAME),
    });
  }
  // Nach dem Quittieren: Im Blatt der Alarme stehen so auch Eingänge untereinander.
  await anmeldenAlsAdmin(page, { startseite: false });
  for (const name of ['Nord', 'Süd'])
    await send('post', '/api/incidents', { bezeichnung: `Übung ${name}`, einsatzart: 'uebung' });
  await page.close();
});

/** Meldet an und liefert „Material“ als Musterseite aus (`lebenslinie-seite-probe.tsx`). */
async function beginne(page: Page, konto: Zugang) {
  await bereiteMessungVor(page);
  await page.route('**/src/pages/MaterialPage.tsx*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: "export { default } from '/e2e/lebenslinie-seite-probe.tsx';",
    }),
  );
  await anmeldenAls(page, konto.benutzername, konto.passwort, { startseite: false });
}

const pfad = (seite: string) => `/einsaetze/${einsatzId}/${seite}`;
const blatt = (page: Page, art: string) => page.locator(`[data-ll-blatt="${art}"]`);
const bereiche = (page: Page) => page.getByRole('navigation', { name: 'Bereiche' });

async function openModule(page: Page, { breite, hand }: Umstaende) {
  const oeffner =
    breite < 768 && hand === 'handschuh'
      ? bereiche(page).getByRole('button', { name: /^Bereiche/ })
      : bereiche(page).locator('[aria-current]');
  await oeffner.click();
}

const OEFFNER = {
  module: openModule,
  einsatz: (page: Page) => page.getByRole('button', { name: /^Einsatz .*Starkregen/ }).click(),
  umstaende: async (page: Page, u: Umstaende) => {
    if (u.breite < 768) await openModule(page, u);
    await page.getByRole('button', { name: 'Umstände', exact: true }).click();
  },
  eintragen: (page: Page) => page.locator('[data-ll-oeffnet="eintragen"]').click(),
} as const;

async function messeBlaetter(
  page: Page,
  u: Umstaende,
  arten: (keyof typeof OEFFNER)[],
  vorher: Partial<Record<keyof typeof OEFFNER, () => Promise<void>>> = {},
) {
  for (const art of arten) {
    await OEFFNER[art](page, u);
    await expect(blatt(page, art)).toBeVisible();
    await vorher[art]?.();
    await messeStand(page, u, `Blatt ${art}`);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-ll-blatt]')).toHaveCount(0);
  }
}

const checkGesperrt = (page: Page) =>
  expect(blatt(page, 'module').getByRole('link', { name: /^Tiere/, disabled: true })).toBeVisible();

/** Der Rahmen fragt neu und zeigt den Alarm in seiner Zeile. */
async function ruf(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event('lfh:benachrichtigungen-nachreichen')));
  await expect(page.locator('.ll-alarmzeile')).toContainText('Material kritisch');
}

// Farbe hängt nicht an der Hand und Größe nicht am Licht: Je Breite trägt jede Hand ein anderes Licht,
// so steht jedes Blatt in jeder Hand und in jedem Licht einmal da.
for (const [b, breite] of BREITEN.entries())
  for (const [h, hand] of HAENDE.entries()) {
    const u: Umstaende = { breite, hand, licht: LICHTER[(b + h) % 3] };
    test(`Rahmen, Blätter und Akte, Führungskraft: ${breite}, ${hand}, ${u.licht}`, async ({
      page,
    }) => {
      await beginne(page, fuehrungskraft);
      let offen: number[] = [];
      await stelleAlarme(page, einsatzId, () => offen);
      await ladeInUmstaenden(page, pfad('material'), u);
      await expect(page.getByRole('button', { name: 'Einheit 1', exact: true })).toBeVisible();
      await messeStand(page, u, 'Seite');
      // Am Rechner steht die Schreibzeile ständig da, „Seite“ misst sie mit. Sonst muss diese Rolle
      // „Eintragen“ haben: Fehlt es, scheitert der Klick.
      const isRechner = breite >= 1366;
      await expect(page.locator('.ll-schreibzeile')).toHaveCount(isRechner ? 1 : 0);
      await messeBlaetter(
        page,
        u,
        ['module', 'einsatz', 'umstaende', ...(isRechner ? [] : (['eintragen'] as const))],
        // Der gesperrte Zweig, den der Admin nie sieht. Am Handy zeigt das Blatt nur einen Bereich.
        breite < 768 ? {} : { module: () => checkGesperrt(page) },
      );

      await page.getByRole('button', { name: 'Einheit 3', exact: true }).click();
      // In der Akte ist jede Tafel schmal: Ihre Spalten stehen untereinander (`Tafel.css`).
      const tafel = await page.locator('.ll-akte .ll-tafel').boundingBox();
      expect(tafel!.width).toBeLessThan(560);
      await messeStand(page, u, 'Akte');

      offen = [1, 2];
      await ruf(page);
      await messeStand(page, u, 'Alarmzeile');
      await page.getByRole('button', { name: /^Alarme, / }).click();
      const alarme = page.getByRole('complementary', { name: 'Alarme und Eingänge' });
      await expect(alarme.getByRole('link', { name: /Übung Süd/ })).toBeVisible();
      await messeStand(page, u, 'Alarme');
    });
  }

// Schirme, an denen der Rahmen anders aufteilt: Tablet hoch, Handy quer, Rechner mit Handschuh und
// „Kopie“ an beiden Seiten der Grenze, ab der „Umstände“ wieder ausgeschrieben steht.
for (const [breite, hand] of [
  [820, 'hand'],
  [820, 'handschuh'],
  [844, 'maus'],
  [844, 'hand'],
  [844, 'handschuh'],
  [1440, 'handschuh'],
  [1600, 'handschuh'],
] as const)
  test(`Seite und Alarmzeile einer Kopie: ${breite}, ${hand}`, async ({ page }) => {
    const u: Umstaende = { breite, hand, licht: 'tag' };
    await beginne(page, fuehrungskraft);
    let offen: number[] = [];
    await stelleAlarme(page, einsatzId, () => offen);
    await stelleKopie(page, einsatzId);
    await ladeInUmstaenden(page, pfad('material'), u);
    await expect(page.getByRole('button', { name: 'Einheit 1', exact: true })).toBeVisible();
    await expect(page.locator('.ll-kopf-marken').getByText('Kopie', { exact: true })).toBeVisible();
    await messeStand(page, u, 'Seite');
    offen = [1, 2];
    await ruf(page);
    await messeStand(page, u, 'Alarmzeile');
  });

/** Hand und Licht am Gerät umstellen, ohne neu zu laden. */
async function wechsleZuUmstaenden(page: Page, vorher: Umstaende, u: Umstaende) {
  await OEFFNER.umstaende(page, vorher);
  const wahl = blatt(page, 'umstaende');
  await wahl.getByRole('radio', { name: LICHT[u.licht], exact: true }).click();
  await wahl.getByRole('radio', { name: HAND[u.hand], exact: true }).click();
  await expect(wahl).toHaveAttribute('data-licht', u.licht);
  await page.keyboard.press('Escape');
  await expect(wahl).toHaveCount(0);
}

const alteSeite: Record<HandLL, LichtLL> = { maus: 'tag', hand: 'daemmerung', handschuh: 'tag' };

for (const breite of BREITEN)
  test(`Rahmen um eine alte Seite, Admin in drei Händen: ${breite}`, async ({ page }) => {
    await beginne(page, admin);
    let vorher: Umstaende | undefined;
    for (const hand of HAENDE) {
      const u: Umstaende = { breite, hand, licht: alteSeite[hand] };
      if (vorher) await wechsleZuUmstaenden(page, vorher, u);
      else await ladeInUmstaenden(page, pfad('kraefteuebersicht'), u);
      vorher = u;
      await messeStand(page, u, 'alte Seite');
      // Der Zweig dieser Rolle steht da: Nur sie hat diesen Punkt.
      const checkHelferAlarm = () =>
        expect(blatt(page, 'module').getByText('Helfer alarmieren')).toBeVisible();
      await messeBlaetter(page, u, ['module', 'einsatz'], { module: checkHelferAlarm });
    }
  });

for (const u of [
  { breite: 390, hand: 'handschuh', licht: 'daemmerung' },
  { breite: 1280, hand: 'hand', licht: 'tag' },
  { breite: 1440, hand: 'maus', licht: 'nacht' },
] satisfies Umstaende[])
  test(`Seite ganz, mit Tab hindurch, dann mit offener Akte: ${u.breite}, ${u.hand}`, async ({
    page,
  }) => {
    await beginne(page, fuehrungskraft);
    await ladeInUmstaenden(page, pfad('material'), u);
    await expect(page.getByRole('button', { name: 'Einheit 1', exact: true })).toBeVisible();
    await messeSeite(page, u, 'Musterseite');
    await page.getByRole('button', { name: 'Einheit 3', exact: true }).click();
    await expect(page.locator('.ll-akte')).toBeVisible();
    await messeFokus(page, 'Musterseite mit Akte');
  });

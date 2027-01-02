import { expect, test, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { measureFestes, sammle, type HandLL } from './lebenslinie-kern';

// Selbsttest des Messkerns: Was er finden muss, steht hier als kleine stehende Seite mit dem CSS der
// Bausteine, ohne App. Jeder Fall nennt genau, was der Kern sagt; leer heißt, er sagt nichts.

const ordner = new URL('../src/lebenslinie/', import.meta.url);
const css = ['', 'bausteine/', 'rahmen/']
  .flatMap((teil) =>
    readdirSync(new URL(teil, ordner))
      .filter((datei) => datei.endsWith('.css'))
      .map((datei) => readFileSync(new URL(teil + datei, ordner), 'utf8')),
  )
  .join('\n');

const taste = (text: string, stil = '') =>
  `<button class="ll-taste" style="${stil}">${text}</button>`;
const punkt = (text: string, stil = '') =>
  `<a class="ll-punkt" href="#" style="${stil}">${text}</a>`;
const reihe = (luecke: number, inhalt: string, art = 'section') =>
  `<${art} style="display:flex;gap:${luecke}px;margin:0;padding:0">${inhalt}</${art}>`;
const tafel = (inhalt: string, stil = '') =>
  `<div class="ll-tafel" style="${stil}"><div class="ll-tafel-flaeche" style="padding-block:0">
     <section class="ll-tafel-spalte">${inhalt}</section>
     <section class="ll-tafel-spalte" style="flex-basis:1300px">${taste('Rechts')}</section>
   </div></div>`;
const breit = '<p style="width:1400px;margin:0">Ragt hinaus</p>';

interface Seite {
  hand?: HandLL;
  /** In der Wurzel der Seite. */
  inhalt?: string;
  /** Neben oder statt dem Inhalt. */
  platz?: string;
  /** Vor ihr, je mit eigener Wurzel. */
  davor?: string;
  kopf?: string;
  unten?: string;
  hoehe?: number;
  /** So weit ist die Seite gerollt. */
  gerollt?: number;
}

const wurzel = (hand: HandLL, klasse: string, inhalt: string, stil = '') =>
  `<div class="ll ${klasse}" data-hand="${hand}" data-licht="tag" style="${stil}">${inhalt}</div>`;

async function stelle(
  page: Page,
  {
    hand = 'maus',
    inhalt = '',
    platz = '',
    davor = '',
    kopf = '',
    unten = taste('Unten'),
    hoehe = 0,
    gerollt = 0,
  }: Seite,
) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(`<!doctype html><style>*{margin:0} ${css}</style>
    <div class="ll-rahmen" style="--lfh-seiten-polsterung:24px;overflow-x:clip;background:#fff">
      <div class="ll-rahmen-oben" style="top:0">
        <header class="ll ll-kopf" data-lfh="ll-rahmen-kopf" data-hand="${hand}" data-licht="tag"
          style="gap:20px">${['A', 'B', 'C'].map((t) => taste(`Kopf ${t}`)).join('')}${kopf}</header>
      </div>
      ${davor}
      <main class="ll-rahmen-inhalt" style="min-height:${hoehe}px">
        ${wurzel(
          hand,
          'll-seite',
          `<div class="ll-seite-raster"><div class="ll-seite-inhalt">${inhalt}</div>
           ${platz && `<div class="ll-platz-bahn" style="display:block">${platz}</div>`}</div>`,
        )}
      </main>
      ${unten && wurzel(hand, 'll-rahmen-unten', unten)}
    </div>`);
  await page.evaluate((y) => window.scrollTo(0, y), gerollt);
  return (await sammle(page, { hand, licht: 'tag', breite: 1280 })).befunde;
}

/** Die Ortszeile, 40 px unter dem Kopf. */
const weichend = wurzel(
  'handschuh',
  'll-ort" data-klebt="',
  taste('Ort'),
  'top:52px;margin-top:-40px',
);

/** Der Kopf einer Akte gleich unter dem Kopf der Seite. */
const akteKopf = (attribut: string, stil = '') =>
  wurzel(
    'handschuh',
    '',
    `<div class="ll-akte-kopf" style="padding:4px 0 0"${attribut}>${taste('zurück')}</div>`,
    stil,
  );

/** Zwei Blöcke, je 48 px hoch, mit einer kleinen Taste, deren `::after` den Block füllt. */
const bloecke = (luecke: number, stil = '') =>
  `<style>.griff::after{content:'';position:absolute;inset:0;${stil}}</style>` +
  ['Eins', 'Zwei']
    .map(
      (text) =>
        `<div style="position:relative;height:48px;margin-bottom:${luecke}px">` +
        `<button class="griff" style="all:unset;height:20px">${text}</button></div>`,
    )
    .join('');

const FAELLE: Record<string, [Seite, RegExp[]]> = {
  'eine ruhige Seite': [{ inhalt: reihe(8, taste('Öffnen') + taste('Abgeben')) }, []],

  // Regel 7: An der Maus stößt nur an, was als eine Gruppe gezeichnet ist.
  'Maus: gerahmte Tasten, 0 px': [
    { inhalt: reihe(0, taste('Öffnen') + taste('Abgeben')) },
    [/^Abstand .*„Öffnen“ neben .*„Abgeben“: 0 statt 8$/],
  ],
  'Maus: gerahmte Tasten in einer Liste, 1 px': [
    { inhalt: reihe(1, taste('Öffnen') + taste('Abgeben'), 'ul') },
    [/^Abstand .*„Öffnen“ neben .*„Abgeben“: 1 statt 8$/],
  ],
  'Maus: gerahmte Tasten, 7 px': [
    { inhalt: reihe(7, taste('Öffnen') + taste('Abgeben')) },
    [/^Abstand .*„Öffnen“ neben .*„Abgeben“: 7 statt 8$/],
  ],
  'Maus: Punkte einer Liste, 0 px und Haarlinie': [
    { inhalt: `<nav>${punkt('Eins')}${punkt('Zwei')}${punkt('Drei', 'margin-top:1px')}</nav>` },
    [],
  ],
  'Maus: Punkte einer Liste, 3 px': [
    { inhalt: `<nav>${punkt('Eins')}${punkt('Zwei', 'margin-top:3px')}</nav>` },
    [/^Abstand .*„Eins“ neben .*„Zwei“: 3 statt 8$/],
  ],
  'Maus: Punkte zweier Listen, 0 px': [
    { inhalt: `<nav>${punkt('Eins')}</nav><nav>${punkt('Zwei')}</nav>` },
    [/^Abstand .*„Eins“ neben .*„Zwei“: 0 statt 8$/],
  ],
  'Handschuh: Punkte einer Liste, 0 px': [
    { hand: 'handschuh', inhalt: `<nav>${punkt('A')}${punkt('B', 'margin-top:0')}</nav>` },
    [/^Abstand .*„A“ neben .*„B“: 0 statt 16$/],
  ],

  // Regel 26: Nur was in der rollenden Fläche liegt, darf hinausragen.
  'Tafel rollt in sich': [{ inhalt: tafel(taste('Einheit 1')) }, []],
  'Überstand neben einer Tafel': [
    { inhalt: breit + tafel(taste('Einheit 1')) },
    [/^Ragt hinaus: Ragt hinaus \(\+\d+ px\)$/],
  ],
  'Überstand in einer gestapelten Tafel': [
    {
      inhalt: `<div class="ll-tafel" style="width:500px"><div class="ll-tafel-flaeche">
        <section class="ll-tafel-spalte">${breit}</section></div></div>`,
    },
    // Aus der Seite und, weiter, aus der Spalte.
    [/^Ragt hinaus: Ragt hinaus \(\+\d+ px\)$/, /^Ragt hinaus: Ragt hinaus \(\+\d+ px\)$/],
  ],
  'Überstand in einer Spalte, die mit der Tafel rollt': [
    { inhalt: tafel(breit) },
    [/^Ragt hinaus: Ragt hinaus \(\+\d+ px\)$/],
  ],
  'Überstand im Platz': [
    {
      inhalt: tafel(taste('Einheit 1')),
      platz: `<div class="ll-platz" style="width:420px;height:200px">
        <p style="width:500px">Zu breit</p></div>`,
    },
    [/^Ragt hinaus: Zu breit \(\+\d+ px\)$/],
  ],

  // Regel 23 über Grenzen hinweg, solange beide Teile zugleich dastehen.
  'Handschuh: Taste über einem Ziel der Tafel': [
    { hand: 'handschuh', inhalt: `<div>${taste('Filter')}</div>${tafel(taste('Einheit 1'))}` },
    [/^Abstand .*„Filter“ neben .*„Einheit 1“: 0 statt 16$/],
  ],
  'Handschuh: Taste neben dem weggerollten Teil einer Tafel': [
    {
      hand: 'handschuh',
      inhalt: `<div style="display:flex;gap:16px">
        ${tafel(taste('Einheit 1'), 'flex:0 0 700px')}<div>${taste('Daneben')}</div></div>`,
    },
    [],
  ],
  'Handschuh: Ziele zweier Wurzeln untereinander': [
    {
      hand: 'handschuh',
      davor: wurzel('handschuh', '', taste('Ort'), 'padding-top:16px;margin-bottom:-19px'),
      inhalt: taste('Seite'),
    },
    [/^Abstand .*„Ort“ neben .*„Seite“: 5 statt 16$/],
  ],
  'Handschuh: Ziel der Seite unter dem Kopf': [
    { hand: 'handschuh', davor: wurzel('handschuh', '', taste('Ort'), 'padding-top:4px') },
    [/^Abstand .*„Kopf A“ neben .*„Ort“: 4 statt 16$/],
  ],
  'Handschuh: Was unter dem unteren Rand liegt, rollt daran vorbei': [
    { hand: 'handschuh', hoehe: 2000, inhalt: taste('Seite', 'margin-top:540px') },
    [],
  ],
  'Handschuh: Streifen des Rahmens stoßen an': [
    { hand: 'handschuh', unten: `<div>${taste('Oben')}</div><div>${taste('Darunter')}</div>` },
    [],
  ],
  // Am Handy klebt sie am Kopf und ist sein nächster Streifen; sonst rollt sie mit der Seite.
  'Handschuh: Die Ortszeile stößt an den Kopf, wenn sie klebt': [
    {
      hand: 'handschuh',
      davor: wurzel('handschuh', 'll-ort" data-klebt="', taste('Ort'), 'top:92px'),
    },
    [],
  ],
  'Handschuh: Beim Rollen weicht die Ortszeile unter den Kopf': [
    { hand: 'handschuh', davor: weichend, hoehe: 2000, gerollt: 60 },
    [],
  ],
  'Handschuh: Was sonst klebt, überdeckt die weichende Ortszeile nicht': [
    {
      hand: 'handschuh',
      davor: weichend + wurzel('handschuh', '', taste('Band'), 'position:sticky;top:110px'),
      hoehe: 2000,
      gerollt: 60,
    },
    [/^Abstand .*„Ort“ neben .*„Band“: -\d+(\.\d+)? statt 16$/],
  ],
  'Handschuh: Am Anfang der Seite steht sie ganz da': [
    { hand: 'handschuh', davor: weichend, hoehe: 2000 },
    [/^Abstand .*„Kopf A“ neben .*„Ort“: -\d+(\.\d+)? statt 16$/],
  ],
  'Handschuh: Die Ortszeile rollt mit und braucht Abstand zum Kopf': [
    { hand: 'handschuh', davor: wurzel('handschuh', 'll-ort', taste('Ort'), 'padding-top:4px') },
    [/^Abstand .*„Kopf A“ neben .*„Ort“: \d+ statt 16$/],
  ],
  // Am Handy steht der Kopf der offenen Akte an der Stelle der Ortszeile. Er weicht nie.
  'Handschuh: Der Kopf der Akte stößt am Handy an den Kopf': [
    { hand: 'handschuh', davor: akteKopf(' data-handy=""') },
    [],
  ],
  // Die Taste steht 4 px tief in ihrem Kopf.
  'Handschuh: Am Ende der Seite sitzt die Akte einen Bruchteil zu hoch': [
    { hand: 'handschuh', davor: akteKopf(' data-handy=""', 'margin-top:-4.45px') },
    [],
  ],
  'Handschuh: Ein ganzes Pixel unter dem Kopf ist keine Rundung': [
    { hand: 'handschuh', davor: akteKopf(' data-handy=""', 'margin-top:-5px') },
    [/^Abstand .*„Kopf A“ neben .*„zurück“: -1 statt 16$/],
  ],
  'Handschuh: Anderswo hält der Kopf der Akte Abstand': [
    { hand: 'handschuh', davor: akteKopf('') },
    [/^Abstand .*„Kopf A“ neben .*„zurück“: \d+ statt 16$/],
  ],
  'Handschuh: Der Kopf der Akte liegt auch gerollt nicht unter dem Kopf': [
    {
      hand: 'handschuh',
      davor: akteKopf(' data-handy=""', 'position:sticky;top:52px;margin-top:-40px'),
      hoehe: 2000,
      gerollt: 60,
    },
    [/^Abstand .*„Kopf A“ neben .*„zurück“: -\d+(\.\d+)? statt 16$/],
  ],

  // Eine Einheit am Handy: Die Taste ist so klein wie ihr Name, treffen lässt sich der Block um sie.
  'Hand: Ein Name greift über seinen ganzen Block': [{ hand: 'hand', inhalt: bloecke(10) }, []],
  'Hand: Zwei solche Blöcke, 4 px': [
    { hand: 'hand', inhalt: bloecke(4) },
    [/^Abstand .*„Eins“ neben .*„Zwei“: 4 statt 10$/],
  ],

  'Hand: Eine Fläche, die kein Finger trifft, macht den Namen nicht größer': [
    { hand: 'hand', inhalt: bloecke(10, 'pointer-events:none') },
    ['Eins', 'Zwei'].flatMap((text) => [
      new RegExp(`^Zielhöhe .*„${text}“: 20 statt 48$`),
      new RegExp(`^Zielbreite .*„${text}“: \\d+(\\.\\d+)? statt 48$`),
    ]),
  ],

  // Alte Teile behalten ihre Größe, nicht den Platz neben ihnen.
  'Handschuh: alt neben neu': [
    {
      hand: 'handschuh',
      kopf: `<span style="display:flex">${taste('Bereich')}<span class="ll-kopf-alt">
        <button style="width:20px">Alt</button><button style="width:20px">Alt 2</button></span></span>`,
    },
    [/^Abstand .*„Bereich“ neben .*„Alt“: 0 statt 16$/],
  ],
};

for (const [name, [seite, befunde]] of Object.entries(FAELLE))
  test(`der Messkern sieht: ${name}`, async ({ page }) => {
    expect(await stelle(page, seite)).toEqual(befunde.map((b) => expect.stringMatching(b)));
  });

test('der Messkern sieht: Unter dem Kopf weggerollt ist kein Abstand', async ({ page }) => {
  await stelle(page, { hand: 'handschuh', hoehe: 2000, inhalt: taste('Seite') });
  await page.evaluate(() => window.scrollTo(0, 60));
  expect((await sammle(page, { hand: 'handschuh', licht: 'tag', breite: 1280 })).befunde).toEqual(
    [],
  );
});

test('der Messkern misst Festes nicht als 0, wenn Kopf oder Rand fehlt', async ({ page }) => {
  await stelle(page, {});
  expect(await measureFestes(page)).toBeGreaterThan(80);
  await page.locator('.ll-rahmen-unten').evaluate((e) => e.remove());
  await expect(measureFestes(page)).rejects.toThrow(/ll-rahmen-unten/);
});

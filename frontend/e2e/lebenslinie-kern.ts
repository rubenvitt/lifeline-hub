import { expect, test, type Locator, type Page } from '@playwright/test';
import { beobachteShifts, bericht, ruheShifts } from './cls-kern';
import { ohneDevtoolsKnopf, pruefeFokusVerdeckung } from './fokus-kern';
import { durchreichen } from './netz-kern';
import { kontrast, randKontrast, svgTextKontrast, verhaeltnis, type Farbe } from './kontrast-kern';
import { SUBPIXEL } from './trefflaeche-kern';
import { ueberstaende } from './ueberstand-kern';

/**
 * Messkern der Lebenslinie (ADR-0196): misst alles, was eine Wurzel `.ll` trägt, gegen die Regeln 8
 * und 23 bis 26 der Spec. Jede neue Seite ruft {@link messeSeite}, ein offenes Blatt oder eine offene
 * Akte darauf {@link messeStand}. Gerechnet wird in den Kernen, die auch die alten Seiten messen.
 *
 * Nicht gemessen wird, was außerhalb von `.ll` steht: der Inhalt alter Seiten und ihre Fenster haben
 * eigene Gates. Ebenso {@link ALTE_TEILE}, die im neuen Rahmen ihre Größen behalten; nur der Abstand
 * zwischen ihnen und einem neuen Teil zählt. Was der Kern selbst findet und was nicht, prüft
 * `lebenslinie-kern.spec.ts`.
 */

/** Ziel und Abstand je Hand (Regel 23), von Hand geschrieben: Ein falscher Wert im CSS fällt auf. */
export const STAFFEL_LL = {
  maus: { ziel: 36, abstand: 8, dichte: 'kompakt' },
  hand: { ziel: 48, abstand: 10, dichte: 'komfortabel' },
  handschuh: { ziel: 72, abstand: 16, dichte: 'handschuh' },
} as const;

export type HandLL = keyof typeof STAFFEL_LL;
export type LichtLL = 'tag' | 'daemmerung' | 'nacht';

export interface Umstaende {
  hand: HandLL;
  licht: LichtLL;
  breite: number;
  /** Ohne Angabe die übliche Höhe der Breite. */
  hoehe?: number;
}

/** Text je Licht (Regel 24), der Rahmen von Taste, Feld und Wahl überall 3:1. */
const TEXT_MIN = { tag: 7, daemmerung: 7, nacht: 5 } as const;
const RAND_MIN = 3;
const SCHRIFT_MIN = 14;
/** Web Vitals „gut“, wie in allen CLS-Gates der alten Seiten. */
const VERSCHIEBUNG_MAX = 0.1;

/** Die gemessenen Schirme. 844 ist das Handy quer. */
const HOEHE: Record<number, number> = {
  360: 640,
  390: 844,
  820: 1180,
  844: 390,
  1280: 800,
  1440: 900,
  1600: 900,
};

/** Suche, Verbindung, Uhr und Benutzermenü der alten Oberfläche im neuen Kopf und im Modulblatt. */
const ALTE_TEILE = '.ll-kopf-alt, .ll-kopf-suche, [data-lfh="benutzermenue"]';

/** Flächen, die in sich quer rollen dürfen (Regel 26). */
const QUER_ERLAUBT = '.ll-tafel-flaeche';

/**
 * Was für sich misst, ob etwas hinausragt. Das Raster einer `Seite` tut es nicht: Mit offenem Platz
 * reicht es über ihre Polsterung bis ans Fenster, dafür messen Inhalt und Platz je einzeln. Auch jede
 * Spalte einer Tafel: Die Fläche um sie rollt quer, dort fiele nicht auf, was in die nächste ragt.
 */
const FLAECHEN = '.ll, .ll-seite-inhalt, .ll-platz, .ll-tafel-spalte';
const OHNE_EIGENEN_RAND = '.ll-seite-raster, .ll-platz-bahn';

/**
 * Teile, die als eine Gruppe gezeichnet sind und an der Maus aneinanderstoßen (Regel 7). Eine
 * gerahmte `.ll-taste` gehört nie dazu, gleich in welchem Behälter sie steht.
 */
const GRUPPEN_TEILE = [
  '.ll-punkt',
  '.ll-menue-punkt',
  '.ll-bereich',
  '.ll-ort-modul',
  '.ll-alarmzeichen',
  '.ll-wahl-taste',
  '.ll-fragen-frage',
  '.ll-zeilen-zeile',
  '.ll-strom-zeile',
];

/** Schweben über der Seite: Was daneben noch hervorschaut, ist Zufall und hat keinen Abstand. */
const SCHWEBEND = '.ll-blatt, .ll-menue-liste';

/** Vor der Anmeldung und dem ersten Laden rufen. */
export async function bereiteMessungVor(page: Page) {
  await ohneDevtoolsKnopf(page);
  await beobachteShifts(page);
}

/**
 * Bei 360 px stoßen Alarme und Eingänge im Kopf aneinander, sonst verschwände der Name des Einsatzes
 * (`lebenslinie/AGENTS.md`, `--ll-kopf-luecke`). Nur dieses Paar, und nur genau aneinander: Lägen sie
 * übereinander, stünde dort eine Zahl unter 0.
 */
export const KOPF_BEI_360 =
  /^Abstand button\.ll-kopf-taste „Alarme[^“]*“ neben button\.ll-kopf-taste „[^“]*Eingänge[^“]*“: 0 statt 10$/;

/** Lädt `pfad` einmal in Hand, Licht und Breite und wartet, bis der Rahmen sie trägt. */
export async function ladeInUmstaenden(page: Page, pfad: string, umstaende: Umstaende) {
  const { hand, licht, breite, hoehe: height = HOEHE[breite] } = umstaende;
  if (!height) throw new Error(`Keine Höhe für ${breite} px`);
  await page.setViewportSize({ width: breite, height });
  // Auf `about:blank` gibt es noch keinen Speicher des Ursprungs.
  if (!page.url().startsWith('http')) await page.goto('/favicon.svg');
  await page.evaluate(
    ([dichte, theme, nacht]) => {
      localStorage.setItem('lifeline-hub.dichte', dichte);
      localStorage.setItem('lifeline-hub.theme', theme);
      if (nacht) localStorage.setItem('lifeline-hub.nacht', '1');
      else localStorage.removeItem('lifeline-hub.nacht');
    },
    [STAFFEL_LL[hand].dichte, licht === 'tag' ? 'light' : 'dark', licht === 'nacht'] as const,
  );
  await page.goto(pfad);
  await checkUmstaende(page, umstaende);
}

/** Trennt „zu klein“ von „Hand oder Licht nicht angekommen“. */
async function checkUmstaende(page: Page, { hand, licht, breite }: Umstaende) {
  const kopf = page.locator('[data-lfh="ll-rahmen-kopf"]');
  await expect(kopf).toHaveAttribute('data-hand', hand);
  await expect(kopf).toHaveAttribute('data-licht', licht);
  expect(page.viewportSize()?.width, 'Breite').toBe(breite);
}

/**
 * Was eben erst erschien, nimmt noch keinen Druck an (400 ms, gegen den Doppeltipp): So lange braucht der
 * erste Blick. Gezählt wird, sobald `ziel` steht, nicht ab dem Griff, der es brachte: Unter Last kommt es
 * später, und der Druck danach fiele noch in das Fenster.
 */
export async function liesKurz(ziel: Locator) {
  await expect(ziel).toBeVisible();
  // oxlint-disable-next-line lfh/e2e-wartezeit -- das Fenster gegen den Doppeltipp ist der Prüfgegenstand
  await ziel.page().waitForTimeout(600);
}

/**
 * Was eben erst dasteht, nimmt 400 ms nichts an, damit der zweite Klick eines Doppelklicks nichts
 * auslöst (`ungewoehnlichRiegel.ts`), auch die Quittung: Gedrückt wird, bis es gilt. `gilt` wartet
 * selbst nur kurz, sonst kommt kein zweiter Druck.
 */
export async function drueckeBis(ziel: Locator, gilt: () => Promise<void>) {
  await expect(ziel).toBeVisible();
  await expect(async () => {
    if (await ziel.count()) await ziel.click({ timeout: 1000 });
    await gilt();
  }).toPass();
}

/**
 * Das Ziel steht ganz im Bild. Was am unteren Rand klebt, sitzt ab Chromium 161 bis zu ein halbes
 * Pixel tiefer, weil der Bruchteil der Seitenhöhe bleibt; ein ganzes fehlendes Pixel ist ein Fehler.
 * In einer Fläche, die rollt, darf `spiel` bis 1 gehen: Der Browser rollt nur ganze Pixel.
 */
export async function expectGanzImBild(ziel: Locator, spiel = SUBPIXEL) {
  await expect(ziel).toBeVisible();
  const { height } = (await ziel.boundingBox())!;
  await expect(ziel).toBeInViewport({ ratio: 1 - (spiel + 0.01) / height });
}

/**
 * Drückt eine `Rueckfrage` an ihrem ungünstigsten Platz, der Taste am unteren Rand. Danach steht die
 * Bestätigung ganz im Bild und frei, ohne Fokus, und nie an der Stelle des Drucks.
 */
export async function pruefeRueckfrage(page: Page, taste: Locator) {
  await taste.evaluate((e) => e.scrollIntoView({ block: 'end' }));
  const { x, y, width, height } = (await taste.boundingBox())!;
  const stelle = { x: x + width / 2, y: y + height / 2 };
  await page.mouse.click(stelle.x, stelle.y);
  const ja = page.locator('.ll-rueckfrage-frage button');
  await expectGanzImBild(ja, 1);
  await expect(ja).not.toBeFocused();
  await expect
    .poll(() =>
      ja.evaluate((e, druck) => {
        const { left, right, top, bottom } = e.getBoundingClientRect();
        const trifft = (px: number, py: number) => e.contains(document.elementFromPoint(px, py));
        return {
          frei: [top + 2, bottom - 2].every((py) => trifft((left + right) / 2, py)),
          unterDemFinger: trifft(druck.x, druck.y),
        };
      }, stelle),
    )
    .toEqual({ frei: true, unterDemFinger: false });
}

/**
 * Trägt im offenen Formular ein. Eben geöffnet nimmt es 400 ms lang nichts an, damit ein Doppeltipp
 * nichts einträgt (`useFormular.ts`): Gedrückt wird, bis es läuft oder das Formular weg ist.
 */
export async function trageEin(formular: Locator, name: string) {
  const taste = formular.getByRole('button', { name });
  await expect(taste).toBeVisible();
  const laeuft = taste.and(formular.page().locator('[aria-busy="true"]'));
  await expect(async () => {
    if ((await formular.count()) === 0) return;
    if (!(await laeuft.count())) await taste.click({ timeout: 1_000 });
    await expect
      .poll(async () => (await laeuft.count()) || !(await formular.count()), { timeout: 500 })
      .toBeTruthy();
  }).toPass();
}

/**
 * Übungsband, Kopf mit Alarmzeile und alles am unteren Rand samt Quittung, in px. Fehlt Kopf oder
 * Rand, ist das ein Fehler: 0 px hielten jede Grenze.
 */
export const measureFestes = (page: Page) =>
  page.evaluate(() => {
    const kasten = (s: string) => document.querySelector(s)?.getBoundingClientRect();
    const oben = kasten('.ll-rahmen-oben')?.height;
    const unten = kasten('.ll-rahmen-unten');
    if (!oben) throw new Error('Festes: .ll-rahmen-oben fehlt oder ist leer');
    if (!unten) throw new Error('Festes: .ll-rahmen-unten fehlt');
    // Die eigene Reihe der Quittung liegt über den Bereichen und gehört nicht zu ihrer Höhe.
    // Nur angesagt, solange eine Akte offen ist (`Rahmen.css`), nimmt sie dem Bild nichts.
    const reihe = document.querySelector('.ll-rahmen-quittung:not(:has(> [data-leer]))');
    const quittung =
      reihe && getComputedStyle(reihe).clipPath === 'none'
        ? reihe.getBoundingClientRect()
        : undefined;
    return (
      (kasten('[data-lfh="uebung-band"]')?.height ?? 0) +
      oben +
      unten.bottom -
      Math.min(unten.top, quittung?.top ?? unten.top)
    );
  });

/**
 * Höchstens ein Viertel, mit Alarmzeile ein Drittel, am Handy unter der Hälfte (Regel 25). Am Handy
 * quer geht das mit keinem Ziel auf: Dort sind es das Übungsband und zwei Streifen, mit Alarm drei,
 * keiner höher als sein Ziel oder die Bereiche mit 60 px (`lebenslinie/AGENTS.md`).
 */
const maxFestes = ({ hand, breite }: Umstaende, hoehe: number, hasAlarm: boolean) => {
  if (hoehe <= 500) return 18 + (hasAlarm ? 3 : 2) * Math.max(60, STAFFEL_LL[hand].ziel);
  if (!hasAlarm) return hoehe / 4;
  return breite < 768 ? hoehe / 2 - 1 : hoehe / 3;
};

interface Gruppe {
  kennung: string;
  name: string;
  anzahl: number;
  /** Nur bei Text im Bild: die Fläche derselben Zeichnung, auf der er steht. */
  flaeche?: Farbe;
  fuellung?: Farbe;
  isSvg?: boolean;
  isGefuellt?: boolean;
}

interface Bild {
  ziele: { name: string; hand: HandLL; breite: number; hoehe: number }[];
  paare: { name: string; hand: HandLL; abstand: number; isGruppe: boolean }[];
  schriften: { name: string; groesse: number }[];
  texte: Gruppe[];
  raender: Gruppe[];
  blaue: string[];
  querRollende: string[];
  querSeite: number;
  hasAlarm: boolean;
}

/**
 * Liest in einem Zug, was sichtbar in `.ll` steht. Für den Kontrast bekommt jedes Paar aus Farbe und
 * Grund einen Vertreter (`data-ll-mess`); ihn misst danach `kontrast-kern`.
 */
function readBild(page: Page): Promise<Bild> {
  return page.evaluate(
    ({ alteTeile, querErlaubt, gruppenTeile, schwebend, subpixel }) => {
      type F = [number, number, number, number];
      const isDa = (e: Element) => {
        const r = e.getBoundingClientRect();
        return (
          r.width > 1 &&
          r.height > 1 &&
          !e.closest('[inert]') &&
          e.checkVisibility({ visibilityProperty: true, opacityProperty: true })
        );
      };
      const isNeu = (e: Element) => e.closest('.ll') !== null && !e.closest(alteTeile);
      const nameVon = (e: Element) => {
        const klasse = (e.getAttribute('class') ?? '').split(' ')[0];
        const text = e.getAttribute('aria-label') ?? e.textContent ?? '';
        return `${e.tagName.toLowerCase()}${klasse && `.${klasse}`} „${text.trim().slice(0, 30)}“`;
      };
      const handVon = (e: Element) => e.closest<HTMLElement>('.ll')!.dataset.hand as 'maus';

      // Ziele. Ein Modul der Ortszeile greift mit `::before` in die Lücke neben sich, eine Einheit am
      // Handy und der Kopf einer Klappe mit `::after` über ihren ganzen Block.
      const griff = (e: Element) => {
        const nach = getComputedStyle(e, '::after');
        const isBlock =
          nach.content !== 'none' &&
          nach.position === 'absolute' &&
          // Sonst trifft der Finger, was darunter liegt.
          nach.pointerEvents !== 'none' &&
          [nach.top, nach.right, nach.bottom, nach.left].every((wert) => wert === '0px') &&
          getComputedStyle(e).position === 'static';
        const block = isBlock ? (e as HTMLElement).offsetParent : null;
        const r = (block ?? e).getBoundingClientRect();
        const vor = getComputedStyle(e, '::before');
        const isGriff = vor.content !== 'none' && vor.position === 'absolute';
        const [links, rechts] = isGriff
          ? [vor.left, vor.right].map((wert) => Math.max(0, -parseFloat(wert)))
          : [0, 0];
        return { links: r.left - links, rechts: r.right + rechts, oben: r.top, unten: r.bottom };
      };
      type Griff = ReturnType<typeof griff>;
      /** Was `e` gegen den Rest bewegt oder abschneidet, von innen nach außen. */
      const kantenVon = (e: Element) => {
        const kanten = [];
        for (let v = e.parentElement; v; v = v.parentElement) {
          const stil = getComputedStyle(v);
          const isKlebend = stil.position === 'sticky';
          const isFest = /auto|scroll/.test(stil.overflowY) && v.scrollHeight <= v.clientHeight + 1;
          const kante = {
            v,
            isSchwebend: v.matches(schwebend) || stil.position === 'fixed',
            // Der Kopf und der Platz kleben oben, der untere Rand unten.
            klebt: !isKlebend ? null : stil.top === 'auto' ? ('unten' as const) : ('oben' as const),
            isRollend: /auto|scroll/.test(stil.overflowY) && !isFest,
            isQuer: /auto|scroll/.test(stil.overflowX) && v.scrollWidth > v.clientWidth + 1,
          };
          if (kante.isSchwebend || kante.klebt || kante.isRollend || kante.isQuer)
            kanten.push(kante);
        }
        return kanten;
      };
      type Kante = ReturnType<typeof kantenVon>[number];
      const html = document.documentElement;
      const isAmAnfang = html.scrollTop < 1;
      const isAmEnde = html.scrollTop + html.clientHeight > html.scrollHeight - 1;
      /** Klebendes neben Rollendem hat nur einen festen Abstand, wo es von selbst steht. */
      const isInRuhe = (k: Kante) =>
        k.klebt === null || (k.klebt === 'oben' ? isAmAnfang : isAmEnde);
      const beschneide = (g: Griff, kanten: Kante[]) =>
        kanten.reduce((rest, { v, isRollend, isQuer }) => {
          if (!isRollend && !isQuer) return rest;
          const r = v.getBoundingClientRect();
          return {
            links: Math.max(rest.links, r.left),
            rechts: Math.min(rest.rechts, r.right),
            oben: Math.max(rest.oben, r.top),
            unten: Math.min(rest.unten, r.bottom),
          };
        }, g);
      const isLeer = (g: Griff) => g.rechts - g.links < 1 || g.unten - g.oben < 1;
      /**
       * Kopf und Alarmzeile, am Handy die Ortszeile oder an ihrer Stelle der Kopf der offenen Akte,
       * Zeitlinie, Schreibzeile und Bereiche: die Streifen des Rahmens.
       */
      const weichende = '.ll-ort[data-klebt]';
      const ortszeile = `:is(${weichende}, .ll-akte-kopf[data-handy])`;
      const streifenVon = (e: Element) => {
        let v: Element | null = e;
        while (v && !v.matches(`:is(.ll-rahmen-oben, .ll-rahmen-unten) > *, ${ortszeile}`))
          v = v.parentElement;
        return v;
      };
      const stapelVon = (streifen: Element) =>
        streifen.matches(ortszeile) || streifen.parentElement!.matches('.ll-rahmen-oben')
          ? 'oben'
          : 'unten';
      const isUebereinander = (a: Element | null, b: Element | null) =>
        a !== null && b !== null && a !== b && stapelVon(a) === stapelVon(b);
      const behaelterVon = (e: Element) =>
        e.closest('nav, section, ul, [role="group"], [role="radiogroup"], [role="menu"], .ll-kopf');
      const isGruppe = (a: Element, b: Element) =>
        behaelterVon(a) !== null &&
        behaelterVon(a) === behaelterVon(b) &&
        gruppenTeile.some((teil) => a.matches(teil) && b.matches(teil));
      const bedienbar =
        'a, button, input, select, textarea, summary, [role="radio"], [role="link"], [tabindex="0"]';
      // Beim Rollen weicht die Ortszeile am Handy unter den Kopf. Bis sie ganz dasteht, ist ihr Abstand
      // zu ihm so zufällig wie bei Rollendem; am Anfang der Seite steht sie immer ganz da. Nur zu ihm:
      // Klebt sonst etwas über ihr, ist das ein Befund. Ein ganzer Pixel zählt schon: Der Rollstand ist
      // ganzzahlig, weniger ist Rundung.
      const kopfUnten = document.querySelector('.ll-rahmen-oben')?.getBoundingClientRect().bottom;
      const isWeichend = (e: Element) => {
        const ort = e.closest(weichende);
        return (
          !isAmAnfang &&
          ort !== null &&
          kopfUnten !== undefined &&
          ort.getBoundingClientRect().top < kopfUnten - 0.5
        );
      };
      const ziele = [...document.querySelectorAll(bedienbar)]
        // Verweis und Zahl bleiben an der Maus Text in der Zeile (`lebenslinie/AGENTS.md`).
        .filter((e) => e.closest('.ll') && isDa(e))
        .filter((e) => !(handVon(e) === 'maus' && e.matches('.ll-verweis, a.ll-zahl')))
        .map((e) => ({
          e,
          name: nameVon(e),
          hand: handVon(e),
          griff: griff(e),
          isAlt: !isNeu(e),
          kanten: kantenVon(e),
          streifen: streifenVon(e),
          isWeichend: isWeichend(e),
          isImKopf: e.closest('.ll-rahmen-oben') !== null,
        }));
      const paare: Bild['paare'] = [];
      ziele.forEach((a, i) => {
        for (const b of ziele.slice(i + 1)) {
          if ((a.isAlt && b.isAlt) || a.e.contains(b.e) || b.e.contains(a.e)) continue;
          if ((a.isWeichend && b.isImKopf) || (b.isWeichend && a.isImKopf)) continue;
          const nurA = a.kanten.filter((k) => !b.kanten.some((l) => l.v === k.v));
          const nurB = b.kanten.filter((k) => !a.kanten.some((l) => l.v === k.v));
          if ([...nurA, ...nurB].some((k) => k.isSchwebend)) continue;
          const klebenBeide = nurA.some((k) => k.klebt) && nurB.some((k) => k.klebt);
          if (!klebenBeide && ![...nurA, ...nurB].every(isInRuhe)) continue;
          const [ga, gb] = [beschneide(a.griff, nurA), beschneide(b.griff, nurB)];
          if (isLeer(ga) || isLeer(gb)) continue;
          const quer = Math.max(ga.links, gb.links) - Math.min(ga.rechts, gb.rechts);
          const hoch = Math.max(ga.oben, gb.oben) - Math.min(ga.unten, gb.unten);
          if (quer >= 0 && hoch >= 0) continue; // schräg gegenüber
          // Die Streifen des Rahmens liegen übereinander, jeder so hoch wie sein Ziel: Mit Abstand
          // dazwischen hielte Festes sein Viertel nicht (Regel 25). Ganz ans Ende gerollt sitzt der Kopf
          // der Akte bis zu ein halbes Pixel zu hoch: Der Browser rundet die Höhe der Seite auf, und
          // der Platz klebt nur bis an ihr Ende.
          if (hoch >= -subpixel && isUebereinander(a.streifen, b.streifen)) continue;
          // Aus einer rollenden Fläche zählt oben der Anfang, unten das Ende: Sonst ist es Zufall,
          // wo der Rand ein Ziel anschneidet.
          const [drueber, drunter] = ga.oben <= gb.oben ? [nurA, nurB] : [nurB, nurA];
          if (
            hoch >= 0 &&
            (drunter.some((k) => k.isRollend && k.v.scrollTop > 0) ||
              drueber.some(
                (k) => k.isRollend && k.v.scrollTop + k.v.clientHeight < k.v.scrollHeight - 1,
              ))
          )
            continue;
          paare.push({
            name: `${a.name} neben ${b.name}`,
            hand: a.hand,
            abstand: Math.max(quer, hoch),
            isGruppe: isGruppe(a.e, b.e),
          });
        }
      });

      // Schrift und Kontrast.
      document.querySelectorAll('[data-ll-mess]').forEach((e) => e.removeAttribute('data-ll-mess'));
      const farbe = (wert: string): F | undefined => {
        const teile = /^rgba?\(([^)]+)\)$/
          .exec(wert)?.[1]
          .split(/[\s,/]+/)
          .map(Number);
        return teile && [teile[0], teile[1], teile[2], teile[3] ?? 1];
      };
      const grundVon = (start: Element | null) => {
        const teile: string[] = [];
        for (let v = start; v; v = v.parentElement) {
          const s = getComputedStyle(v);
          teile.push([s.backgroundColor, s.backgroundImage, s.opacity, s.mixBlendMode].join());
        }
        return teile.filter((t, i) => t !== teile[i - 1]).join('|');
      };
      const gruppen = { t: new Map<string, Gruppe>(), r: new Map<string, Gruppe>() };
      const addGruppe = (
        art: 't' | 'r',
        e: Element,
        schluessel: string,
        mehr?: Partial<Gruppe>,
      ) => {
        const da = gruppen[art].get(schluessel);
        if (da) {
          da.anzahl += 1;
          return;
        }
        const kennung = `${art}${gruppen[art].size}`;
        // Ein Element kann Vertreter für Text und Rahmen sein.
        e.setAttribute('data-ll-mess', `${e.getAttribute('data-ll-mess') ?? ''} ${kennung}`.trim());
        gruppen[art].set(schluessel, { kennung, name: nameVon(e), anzahl: 1, ...mehr });
      };
      /** Die gefüllte Form derselben Zeichnung, auf deren Mitte der Text liegt. */
      const formUnter = (text: SVGTextElement) => {
        const t = text.getBoundingClientRect();
        const [x, y] = [t.left + t.width / 2, t.top + t.height / 2];
        return [...text.ownerSVGElement!.querySelectorAll('rect, path')]
          .filter((f) => {
            const r = f.getBoundingClientRect();
            return (
              !!(f.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING) &&
              farbe(getComputedStyle(f).fill)?.[3] === 1 &&
              r.left <= x &&
              r.right >= x &&
              r.top <= y &&
              r.bottom >= y
            );
          })
          .pop();
      };
      const mitText = new Set<Element>();
      const gang = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let t = gang.nextNode(); t; t = gang.nextNode())
        if (t.textContent!.trim()) mitText.add(t.parentElement!);
      document.querySelectorAll('.ll :is(input, select, textarea)').forEach((e) => mitText.add(e));
      const texte = [...mitText].filter((e) => isNeu(e) && !e.matches('option') && isDa(e));
      for (const e of texte) {
        const stil = getComputedStyle(e);
        if (e instanceof SVGTextElement) {
          const form = formUnter(e);
          const flaeche = form && farbe(getComputedStyle(form).fill);
          const grund = `${flaeche?.join()}|${grundVon(e.ownerSVGElement!.parentElement)}`;
          addGruppe('t', e, `svg ${stil.fill} ${grund}`, {
            isSvg: true,
            flaeche,
            fuellung: farbe(stil.fill),
          });
        } else addGruppe('t', e, `${stil.color} ${grundVon(e)}`);
      }
      const gerahmt = [
        ...document.querySelectorAll(
          '.ll-taste, .ll-wahl-taste, .ll-fragen-frage, .ll-feld-eingabe',
        ),
      ].filter((e) => isNeu(e) && isDa(e) && !e.matches('[aria-disabled="true"], :disabled'));
      for (const e of gerahmt) {
        const stil = getComputedStyle(e);
        const isGefuellt = stil.borderLeftColor === stil.backgroundColor;
        addGruppe('r', e, `${stil.borderLeftColor} ${grundVon(e)}`, { isGefuellt });
      }

      const hex = (wert: string) =>
        `rgb(${[1, 3, 5].map((i) => parseInt(wert.trim().slice(i, i + 2), 16)).join(', ')})`;
      return {
        ziele: ziele
          .filter((z) => !z.isAlt)
          .map(({ name, hand, griff: g }) => ({
            name,
            hand,
            breite: g.rechts - g.links,
            hoehe: g.unten - g.oben,
          })),
        paare,
        schriften: texte.map((e) => ({
          name: nameVon(e),
          groesse: parseFloat(getComputedStyle(e).fontSize),
        })),
        texte: [...gruppen.t.values()],
        raender: [...gruppen.r.values()],
        // Eine zurückgetretene Haupttaste trägt die Farbe einer gewöhnlichen, die zählt nicht.
        blaue: [...document.querySelectorAll('.ll .ll-taste-haupt')]
          .filter(isDa)
          .filter((e) => {
            const stil = getComputedStyle(e);
            return stil.backgroundColor === hex(stil.getPropertyValue('--ll-taste'));
          })
          .map(nameVon),
        querRollende: [...document.querySelectorAll('.ll, .ll *')]
          .filter((e) => isNeu(e) && !e.matches(querErlaubt) && e.scrollWidth > e.clientWidth + 1)
          .filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowX) && isDa(e))
          .map((e) => `${nameVon(e)} (+${e.scrollWidth - e.clientWidth} px)`),
        querSeite: html.scrollWidth - html.clientWidth,
        hasAlarm: document.querySelector('.ll-alarmzeile') !== null,
      };
    },
    {
      alteTeile: ALTE_TEILE,
      querErlaubt: QUER_ERLAUBT,
      gruppenTeile: GRUPPEN_TEILE,
      subpixel: SUBPIXEL,
      schwebend: SCHWEBEND,
    },
  );
}

export interface Messwerte {
  ziele: number;
  kleinstesZiel: number;
  kleinsterAbstand: number;
  kleinsteSchrift: number;
  textKontrast: number;
  randKontrast: number;
  festes: string;
}

/**
 * Zwei Linien in einer Akte, zwischen denen kein Text steht: die untere des letzten Werts und die obere
 * des nächsten Teils. Eine trennt schon. Tasten und Felder haben einen ganzen Rahmen und zählen nicht.
 */
const findDoppelteLinien = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.ll-akte-inhalt')].flatMap((inhalt) => {
      const linien: { y: number; name: string }[] = [];
      const texte: { oben: number; unten: number }[] = [];
      for (const e of inhalt.querySelectorAll('*')) {
        const r = e.getBoundingClientRect();
        const stil = getComputedStyle(e);
        if (r.width < 80 || r.height === 0 || parseFloat(stil.borderLeftWidth) > 0) continue;
        if (!e.checkVisibility()) continue;
        const name = `${e.className} „${(e.textContent ?? '').trim().slice(0, 30)}“`;
        if (parseFloat(stil.borderTopWidth) > 0) linien.push({ y: r.top, name });
        if (parseFloat(stil.borderBottomWidth) > 0) linien.push({ y: r.bottom, name });
      }
      const knoten = document.createTreeWalker(inhalt, NodeFilter.SHOW_TEXT);
      while (knoten.nextNode()) {
        if (!knoten.currentNode.textContent?.trim()) continue;
        const bereich = document.createRange();
        bereich.selectNodeContents(knoten.currentNode);
        for (const r of bereich.getClientRects())
          if (r.height > 0) texte.push({ oben: r.top, unten: r.bottom });
      }
      linien.sort((a, b) => a.y - b.y);
      return linien.slice(1).flatMap((b, i) => {
        const a = linien[i];
        const isLeer = b.y - a.y < 60 && !texte.some((t) => t.oben < b.y && t.unten > a.y);
        return isLeer ? [`${a.name} und ${b.name}`] : [];
      });
    }),
  );

const rund = (wert: number) => Math.round(wert * 100) / 100;

/** So lange darf ein markierter Vertreter zum Auflösen brauchen; ein stehender braucht Millisekunden. */
const VERTRETER_FRIST = 2_000;

export async function sammle(page: Page, umstaende: Umstaende) {
  const { licht, breite } = umstaende;
  const bild = await readBild(page);
  const befunde: string[] = [];
  const checkMin = (was: string, ist: number, soll: number, spiel = 0) => {
    if (ist + spiel < soll) befunde.push(`${was}: ${rund(ist)} statt ${soll}`);
    return ist;
  };

  for (const z of bild.ziele) {
    const { ziel } = STAFFEL_LL[z.hand];
    checkMin(`Zielhöhe ${z.name}`, z.hoehe, ziel, SUBPIXEL);
    checkMin(`Zielbreite ${z.name}`, z.breite, ziel, SUBPIXEL);
  }
  for (const p of bild.paare) {
    // An der Maus stößt aneinander, was zusammengehört (Regel 7): mit gemeinsamem Rahmen (−1), ohne
    // Rahmen (0) oder an einer Haarlinie (1).
    if (p.hand === 'maus' && p.isGruppe && Math.abs(p.abstand) <= 1 + SUBPIXEL) continue;
    checkMin(`Abstand ${p.name}`, p.abstand, STAFFEL_LL[p.hand].abstand, SUBPIXEL);
  }
  for (const s of bild.schriften) checkMin(`Schrift ${s.name}`, s.groesse, SCHRIFT_MIN);

  // Hat die Seite einen markierten Vertreter seit `readBild` neu gezeichnet, trägt der neue Knoten
  // die Marke nicht, und der Locator wartete ohne Ende (LLH-2741). Dann ist das Bild nicht mehr
  // das gemessene: ein Befund, und `messeStand` misst noch einmal.
  const amVertreter = async <T>(g: Gruppe, messen: (ort: Locator) => Promise<T>) => {
    try {
      return await messen(page.locator(`[data-ll-mess~="${g.kennung}"]`));
    } catch (e) {
      if (!(e instanceof Error && e.name === 'TimeoutError')) throw e;
      befunde.push(`Neu gezeichnet beim Messen: ${g.name}`);
      return undefined;
    }
  };
  const texte: number[] = [];
  for (const g of bild.texte) {
    const ist =
      g.flaeche && g.fuellung
        ? verhaeltnis(g.fuellung, g.flaeche)
        : (
            await amVertreter(g, (ort) =>
              g.isSvg ? svgTextKontrast(ort, VERTRETER_FRIST) : kontrast(ort, VERTRETER_FRIST),
            )
          )?.verhaeltnis;
    if (ist !== undefined)
      texte.push(checkMin(`Kontrast ${g.name} (${g.anzahl}×)`, ist, TEXT_MIN[licht]));
  }
  const raender: number[] = [];
  for (const g of bild.raender) {
    const m = await amVertreter(g, (ort) => randKontrast(ort, 'left', VERTRETER_FRIST));
    if (!m) continue;
    // Bei einer gefüllten Taste sind Rahmen und Fläche eins, dort zählt der Grund daneben.
    const ist = g.isGefuellt ? m.gegenAussen : Math.min(m.gegenAussen, m.gegenInnen);
    raender.push(checkMin(`Rahmen ${g.name} (${g.anzahl}×)`, ist, RAND_MIN));
  }

  if (bild.blaue.length > 1) befunde.push(`Mehr als eine blaue Taste: ${bild.blaue.join(', ')}`);
  if (bild.querSeite > 0) befunde.push(`Die Seite rollt quer: ${bild.querSeite} px`);
  befunde.push(...(await findDoppelteLinien(page)).map((l) => `Zwei Linien übereinander: ${l}`));
  befunde.push(...bild.querRollende.map((q) => `Rollt quer: ${q}`));
  for (const flaeche of await page.locator(FLAECHEN).all())
    befunde.push(
      ...(await ueberstaende(flaeche, { rollend: QUER_ERLAUBT, eigen: OHNE_EIGENEN_RAND })).map(
        (u) => `Ragt hinaus: ${u}`,
      ),
    );

  const hoehe = umstaende.hoehe ?? HOEHE[breite];
  const festes = await measureFestes(page);
  const max = maxFestes(umstaende, hoehe, bild.hasAlarm);
  if (festes > max) befunde.push(`Festes: ${rund(festes)} px, höchstens ${rund(max)}`);

  const werte: Messwerte = {
    ziele: bild.ziele.length,
    kleinstesZiel: rund(Math.min(...bild.ziele.map((z) => Math.min(z.breite, z.hoehe)))),
    kleinsterAbstand: rund(Math.min(...bild.paare.map((p) => p.abstand))),
    kleinsteSchrift: Math.min(...bild.schriften.map((s) => s.groesse)),
    textKontrast: rund(Math.min(...texte)),
    randKontrast: rund(Math.min(...raender)),
    festes: `${rund(festes)} von ${hoehe}${bild.hasAlarm ? ', mit Alarm' : ''}`,
  };
  return { befunde: [...new Set(befunde)], werte };
}

/**
 * Misst, was gerade dasteht: Ziele, Abstände, Schrift, Kontrast, blaue Tasten, Querrollen, Festes.
 * Kommt noch etwas nach, wird wieder gemessen; was bleibt, ist ein Befund. `name` sagt, was offen ist.
 * `erlaubt` nennt genau den Befund, den die Regeln an dieser Breite zulassen.
 */
export async function messeStand(
  page: Page,
  umstaende: Umstaende,
  name = 'Seite',
  erlaubt?: RegExp,
): Promise<Messwerte> {
  await checkUmstaende(page, umstaende);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  let werte: Messwerte | undefined;
  await expect
    .configure({ soft: true })
    .poll(
      async () => {
        const stand = await sammle(page, umstaende);
        werte = stand.werte;
        return stand.befunde.filter((b) => !erlaubt?.test(b));
      },
      { message: `${umstaende.breite} ${umstaende.hand} ${umstaende.licht}, ${name}` },
    )
    .toEqual([]);
  // Ohne Ziel oder Text wäre „kein Befund“ wahr, weil nichts gemessen ist.
  expect(werte, `${name}: keine Messung kam zu Ende`).toBeDefined();
  expect(werte!.ziele, `${name}: Ziele`).toBeGreaterThan(4);
  expect(Number.isFinite(werte!.textKontrast), `${name}: Text`).toBe(true);
  test.info().annotations.push({
    type: `${umstaende.breite} ${umstaende.hand} ${umstaende.licht}, ${name}`,
    description: JSON.stringify(werte),
  });
  return werte!;
}

/**
 * Misst eine frisch geladene neue Seite ganz: Verschiebung beim Laden, {@link messeStand} und einmal
 * mit Tab und Umschalt+Tab hindurch, ob ein Ziel unter Kopf, Zeitlinie oder Bereichen liegt. Vorher
 * {@link bereiteMessungVor} und {@link ladeInUmstaenden}.
 */
export async function messeSeite(
  page: Page,
  umstaende: Umstaende,
  name = 'Seite',
  erlaubt?: RegExp,
): Promise<Messwerte> {
  const werte = await messeStand(page, umstaende, name, erlaubt);
  // Nach dem Stand: Bis dahin zählt mit, was spät nachrückt. Vor dem ersten Tab: Eingaben zählen nicht.
  const shifts = await ruheShifts(page);
  expect.soft(shifts.summe, `${name}: ${bericht(shifts)}`).toBeLessThanOrEqual(VERSCHIEBUNG_MAX);
  await messeFokus(page, name);
  return werte;
}

/** Tab-Schritte je Richtung. Lange Listen gehen darin nicht auf, Kopf und Fuß jeder Seite schon. */
const TAB_SCHRITTE = 40;

export async function messeFokus(page: Page, name: string, schritte = TAB_SCHRITTE) {
  for (const taste of ['Tab', 'Shift+Tab'] as const) {
    const lauf = await pruefeFokusVerdeckung(page, schritte, taste, {
      region: '.ll',
      beschnitt: true,
    });
    expect.soft(lauf.verdeckt, `${name}, ${taste}`).toEqual([]);
    expect(lauf.stoppsInRegion, `${name}, ${taste}: kam nicht nach .ll`).toBeGreaterThan(4);
    expect(lauf.stoppsBeruehrt, `${name}, ${taste}: nie am Rand`).toBeGreaterThan(0);
  }
}

/**
 * Offene Alarme, so wie der Server sie nennt. Gemessen wird die Fläche, nicht der Weg dorthin. Ändert
 * sich `offen`, fragt der Rahmen mit dem Ereignis `lfh:benachrichtigungen-nachreichen` neu.
 */
export async function stelleAlarme(
  page: Page,
  einsatzId: string,
  offen: () => number[],
  { isGesehen = false } = {},
) {
  await page.route(`**/api/incidents/${einsatzId}/alarms`, (route) => {
    const entries = offen().map((id) => ({
      notification: {
        id,
        einsatz_id: Number(einsatzId),
        art: 'sofortmeldung',
        stufe: 'alarm',
        bezug_typ: 'meldung',
        bezug_id: 9000 + id,
        erstellt_at: `2026-01-01 08:0${id}:00`,
        titel: 'Sofortmeldung',
        detail: `UHS Turnhalle ${id}: Material kritisch, Nachschub fehlt`,
        pfad: `/einsaetze/${einsatzId}/meldungen/${9000 + id}`,
        ...(isGesehen && { quittiert_at: '2026-01-01 08:30:00' }),
      },
      older_unseen_ids: [],
      takeover_references: [{ reference_type: 'meldung', reference_id: 9000 + id }],
    }));
    return route.fulfill({
      json: { entries, total: entries.length, unseen: isGesehen ? 0 : entries.length },
    });
  });
}

/** Die echte Antwort, nur als Kopie eines anderen Hubs: Dann steht „Kopie“ neben „ÜBUNG“. */
export async function stelleKopie(page: Page, einsatzId: string) {
  await page.route(`**/api/incidents/${einsatzId}`, async (route) => {
    const antwort = await durchreichen(route);
    const fuehrung = { fuehrend: false, bei: 'Hub Nord', epoche: 1, offen: false, beendet: false };
    await route.fulfill({ response: antwort, json: { ...(await antwort.json()), fuehrung } });
  });
}

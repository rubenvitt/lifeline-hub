import { expect, test, type Page } from '@playwright/test';
import { beobachteShifts, bericht, ruheShifts } from './cls-kern';
import { ohneDevtoolsKnopf, pruefeFokusVerdeckung } from './fokus-kern';
import { kontrast, randKontrast, svgTextKontrast, verhaeltnis, type Farbe } from './kontrast-kern';
import { SUBPIXEL } from './trefflaeche-kern';
import { ueberstaende } from './ueberstand-kern';

/**
 * Messkern der Lebenslinie (ADR-0196): misst alles, was eine Wurzel `.ll` trägt, gegen die Regeln 8
 * und 23 bis 26 der Spec. Jede neue Seite ruft {@link messeSeite}, ein offenes Blatt oder eine offene
 * Akte darauf {@link messeStand}. Gerechnet wird in den Kernen, die auch die alten Seiten messen.
 *
 * Nicht gemessen wird, was außerhalb von `.ll` steht: der Inhalt alter Seiten und ihre Fenster haben
 * eigene Gates. Ebenso {@link ALTE_TEILE}, die im neuen Rahmen ihre Größen behalten.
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
}

/** Text je Licht (Regel 24), der Rahmen von Taste, Feld und Wahl überall 3:1. */
const TEXT_MIN = { tag: 7, daemmerung: 7, nacht: 5 } as const;
const RAND_MIN = 3;
const SCHRIFT_MIN = 14;
/** Web Vitals „gut“, wie in allen CLS-Gates der alten Seiten. */
const VERSCHIEBUNG_MAX = 0.1;

const HOEHE: Record<number, number> = { 390: 844, 1280: 800, 1440: 900 };

/** Suche, Verbindung, Uhr und Benutzermenü der alten Oberfläche im neuen Kopf und im Modulblatt. */
const ALTE_TEILE = '.ll-kopf-alt, .ll-kopf-suche, [data-lfh="benutzermenue"]';

/** Flächen, die in sich quer rollen dürfen (Regel 26). */
const QUER_ERLAUBT = '.ll-tafel-flaeche';

/** Vor der Anmeldung und dem ersten Laden rufen. */
export async function bereiteMessungVor(page: Page) {
  await ohneDevtoolsKnopf(page);
  await beobachteShifts(page);
}

/** Lädt `pfad` einmal in Hand, Licht und Breite und wartet, bis der Rahmen sie trägt. */
export async function ladeInUmstaenden(page: Page, pfad: string, umstaende: Umstaende) {
  const { hand, licht, breite } = umstaende;
  const height = HOEHE[breite];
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

/** Übungsband, Kopf mit Alarmzeile und alles am unteren Rand samt Quittung, in px. */
export const measureFestes = (page: Page) =>
  page.evaluate(() => {
    const kasten = (s: string) => document.querySelector(s)?.getBoundingClientRect();
    const unten = kasten('.ll-rahmen-unten');
    // Die eigene Reihe der Quittung liegt über den Bereichen und gehört nicht zu ihrer Höhe.
    const quittung = kasten('.ll-rahmen-quittung:not(:has(> [data-leer]))');
    return (
      (kasten('[data-lfh="uebung-band"]')?.height ?? 0) +
      (kasten('.ll-rahmen-oben')?.height ?? 0) +
      (unten ? unten.bottom - Math.min(unten.top, quittung?.top ?? unten.top) : 0)
    );
  });

/** Höchstens ein Viertel, mit Alarmzeile ein Drittel, am Handy unter der Hälfte (Regel 25). */
const maxFestes = (breite: number, hoehe: number, hasAlarm: boolean) =>
  !hasAlarm ? hoehe / 4 : breite < 768 ? hoehe / 2 - 1 : hoehe / 3;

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
    ({ alteTeile, querErlaubt }) => {
      type F = [number, number, number, number];
      const rahmenUnten = document.querySelector('.ll-rahmen-unten');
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

      // Ziele. Ein Modul der Ortszeile greift mit `::before` in die Lücke neben sich.
      const griff = (e: Element) => {
        const r = e.getBoundingClientRect();
        const vor = getComputedStyle(e, '::before');
        const isGriff = vor.content !== 'none' && vor.position === 'absolute';
        const [links, rechts] = isGriff
          ? [vor.left, vor.right].map((wert) => Math.max(0, -parseFloat(wert)))
          : [0, 0];
        return { links: r.left - links, rechts: r.right + rechts, oben: r.top, unten: r.bottom };
      };
      /** Nur was miteinander rollt, hat einen festen Abstand. */
      const ebeneVon = (e: Element) => {
        let v = e.parentElement!;
        while (!v.matches('.ll, .ll-menue-liste')) {
          const stil = getComputedStyle(v);
          if (/sticky|fixed/.test(stil.position) || /auto|scroll/.test(stil.overflowY)) break;
          v = v.parentElement!;
        }
        return v;
      };
      const streifenVon = (e: Element) => {
        let v: Element | null = e;
        while (v && v.parentElement !== rahmenUnten) v = v.parentElement;
        return v;
      };
      const gruppeVon = (e: Element) =>
        e.closest('nav, section, ul, [role="group"], [role="radiogroup"], [role="menu"], .ll-kopf');
      const bedienbar =
        'a, button, input, select, textarea, summary, [role="radio"], [role="link"], [tabindex="0"]';
      const ziele = [...document.querySelectorAll(bedienbar)]
        // Verweis und Zahl bleiben an der Maus Text in der Zeile (`lebenslinie/AGENTS.md`).
        .filter((e) => isNeu(e) && isDa(e))
        .filter((e) => !(handVon(e) === 'maus' && e.matches('.ll-verweis, a.ll-zahl')))
        .map((e) => ({
          e,
          name: nameVon(e),
          hand: handVon(e),
          griff: griff(e),
          ebene: ebeneVon(e),
          streifen: streifenVon(e),
        }));
      const paare: Bild['paare'] = [];
      ziele.forEach((a, i) => {
        for (const b of ziele.slice(i + 1)) {
          if (a.ebene !== b.ebene || a.e.contains(b.e) || b.e.contains(a.e)) continue;
          const quer =
            Math.max(a.griff.links, b.griff.links) - Math.min(a.griff.rechts, b.griff.rechts);
          const hoch =
            Math.max(a.griff.oben, b.griff.oben) - Math.min(a.griff.unten, b.griff.unten);
          if (quer >= 0 && hoch >= 0) continue; // schräg gegenüber
          // Zeitlinie, Schreibzeile und Bereiche liegen übereinander, jede so hoch wie ihr Ziel:
          // Mit Abstand dazwischen hielte Festes sein Viertel nicht (Regel 25).
          if (hoch >= 0 && a.streifen !== b.streifen) continue;
          paare.push({
            name: `${a.name} neben ${b.name}`,
            hand: a.hand,
            abstand: Math.max(quer, hoch),
            isGruppe: gruppeVon(a.e) !== null && gruppeVon(a.e) === gruppeVon(b.e),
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
      const html = document.documentElement;
      return {
        ziele: ziele.map(({ name, hand, griff: g }) => ({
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

const rund = (wert: number) => Math.round(wert * 100) / 100;

async function sammle(page: Page, { licht, breite }: Umstaende) {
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

  const texte: number[] = [];
  for (const g of bild.texte) {
    const ort = page.locator(`[data-ll-mess~="${g.kennung}"]`);
    const ist =
      g.flaeche && g.fuellung
        ? verhaeltnis(g.fuellung, g.flaeche)
        : (await (g.isSvg ? svgTextKontrast(ort) : kontrast(ort))).verhaeltnis;
    texte.push(checkMin(`Kontrast ${g.name} (${g.anzahl}×)`, ist, TEXT_MIN[licht]));
  }
  const raender: number[] = [];
  for (const g of bild.raender) {
    const m = await randKontrast(page.locator(`[data-ll-mess~="${g.kennung}"]`));
    // Bei einer gefüllten Taste sind Rahmen und Fläche eins, dort zählt der Grund daneben.
    const ist = g.isGefuellt ? m.gegenAussen : Math.min(m.gegenAussen, m.gegenInnen);
    raender.push(checkMin(`Rahmen ${g.name} (${g.anzahl}×)`, ist, RAND_MIN));
  }

  if (bild.blaue.length > 1) befunde.push(`Mehr als eine blaue Taste: ${bild.blaue.join(', ')}`);
  if (bild.querSeite > 0) befunde.push(`Die Seite rollt quer: ${bild.querSeite} px`);
  befunde.push(...bild.querRollende.map((q) => `Rollt quer: ${q}`));
  for (const wurzel of await page.locator('.ll').all())
    if (!(await wurzel.locator(QUER_ERLAUBT).count()))
      befunde.push(...(await ueberstaende(wurzel)).map((u) => `Ragt hinaus: ${u}`));

  const hoehe = HOEHE[breite];
  const festes = await measureFestes(page);
  const max = maxFestes(breite, hoehe, bild.hasAlarm);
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
 */
export async function messeStand(
  page: Page,
  umstaende: Umstaende,
  name = 'Seite',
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
        return stand.befunde;
      },
      { message: `${umstaende.breite} ${umstaende.hand} ${umstaende.licht}, ${name}` },
    )
    .toEqual([]);
  // Ohne Ziel oder Text wäre „kein Befund“ wahr, weil nichts gemessen ist.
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
): Promise<Messwerte> {
  const werte = await messeStand(page, umstaende, name);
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

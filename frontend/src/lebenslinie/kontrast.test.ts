import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { kontrast as verhaeltnis } from '../test/farbmass';
import { ohneKommentare } from '../test/ohneKommentare';
import { quellwurzel } from '../test/ratsche';
import { sichtungsPalette, type SichtungsFarbe } from '../theme/tokens';

/**
 * Kontrasttabelle und Maße der Lebenslinie (Spec
 * `docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md`, Regeln 6, 23 und 24;
 * ADR-0196), gerechnet aus `grund.css`: Text ≥ 7:1, nachts ≥ 5:1, der Rahmen von Taste, Feld und
 * Wahl ≥ 3:1. Gelesen wird über `node:fs`, Vitest liefert CSS sonst leer (`css: false`).
 */

const css = ohneKommentare(
  readFileSync(join(quellwurzel('Kontrasttabelle'), 'lebenslinie', 'grund.css'), 'utf8'),
).join('\n');

/** Die `--ll-*`-Variablen genau eines Regelblocks, ohne das Präfix. */
function variablen(selektor: string): Record<string, string> {
  const bloecke = css.split('}').map((block) => block.split('{'));
  const treffer = bloecke.filter(([kopf]) => kopf.trim() === selektor);
  if (treffer.length !== 1) {
    throw new Error(`${selektor}: ${treffer.length} Regelblöcke in grund.css, erwartet 1`);
  }
  return Object.fromEntries(
    [...treffer[0][1].matchAll(/--ll-([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
  );
}

const LICHTER = ['tag', 'daemmerung', 'nacht'] as const;
type Licht = (typeof LICHTER)[number];
const HAENDE = ['maus', 'hand', 'handschuh'] as const;
type Hand = (typeof HAENDE)[number];

const farben = (licht: Licht) => variablen(`.ll[data-licht='${licht}']`);

function kontrast(licht: Licht, vorn: string, hinten: string): number {
  const f = farben(licht);
  return verhaeltnis(f[vorn] ?? `--ll-${vorn} fehlt`, f[hinten] ?? `--ll-${hinten} fehlt`);
}

function px(wert: string | undefined): number {
  const m = /^(\d+)px$/.exec(wert ?? '');
  if (!m) throw new Error(`Kein ganzer px-Wert: ${wert}`);
  return Number(m[1]);
}

function hand(name: Hand) {
  const v = variablen(`.ll[data-hand='${name}']`);
  return { b: px(v.b), ziel: px(v.ziel), a: px(v.a) };
}

/** Die fünf Schriftstufen in px: `--ll-b` oder ein festes Vielfaches davon. */
function schriftstufen(name: Hand): number[] {
  const v = variablen('.ll');
  const { b } = hand(name);
  return ['t1', 't2', 't3', 't4', 't5'].map((stufe) => {
    if (v[stufe] === 'var(--ll-b)') return b;
    const m = /^calc\(var\(--ll-b\) \* ([\d.]+)\)$/.exec(v[stufe] ?? '');
    if (!m) throw new Error(`--ll-${stufe} hängt nicht an --ll-b: ${v[stufe]}`);
    return b * Number(m[1]);
  });
}

const FARBEN = [
  ...['raum', 'blatt', 'hoch', 'tief', 'rahmen', 'wahl', 'text', 'neben', 'rand', 'fuge'],
  ...['taste', 'auftaste', 'bedien', 'rot', 'rotf', 'aufrot', 'rotgrund', 'rottext'],
  ...['gelb', 'aufgelb', 'gelbtext', 'uebung', 'aufuebung'],
];

/** Jede Schriftfarbe hält auf jeder Fläche, auf der sie stehen kann, dazu Schrift auf Gefülltem. */
const TEXT: readonly (readonly [vorn: string, hinten: string])[] = [
  ...['text', 'neben', 'bedien', 'rottext', 'gelbtext'].flatMap((schrift) =>
    ['raum', 'blatt', 'hoch', 'wahl'].map((flaeche) => [schrift, flaeche] as const),
  ),
  ['aufrot', 'rotf'],
  ['auftaste', 'taste'],
  ['aufgelb', 'gelb'],
  ['text', 'tief'],
  ['aufuebung', 'uebung'],
  ['text', 'rahmen'],
  ['neben', 'rahmen'],
  // Die Zeichen „Alarme“ im Kopf und die Alarmzeile.
  ['rottext', 'rahmen'],
  ['gelbtext', 'rahmen'],
  ['text', 'rotgrund'],
  ['rottext', 'rotgrund'],
];

describe('Kontrasttabelle der drei Lichter', () => {
  test.each(LICHTER)('%s: trägt jede Farbe', (licht) => {
    expect(Object.keys(farben(licht)).sort()).toEqual([...FARBEN].sort());
  });

  test.each(LICHTER)('%s: Text hält sein Maß', (licht) => {
    const min = licht === 'nacht' ? 5 : 7;
    for (const [v, h] of TEXT) {
      expect(kontrast(licht, v, h), `${v} auf ${h}`).toBeGreaterThanOrEqual(min);
    }
  });

  test.each(LICHTER)('%s: Rahmen hebt sich ab', (licht) => {
    for (const h of ['raum', 'blatt', 'hoch', 'tief', 'wahl', 'rahmen', 'rotgrund']) {
      expect(kontrast(licht, 'rand', h), `rand auf ${h}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('Sichtungsfarben', () => {
  const FARBE: Record<string, SichtungsFarbe> = {
    sk1: 'rot',
    sk2: 'gelb',
    sk3: 'gruen',
    sk4: 'blau',
    tot: 'schwarz',
  };

  test.each(Object.entries(FARBE))('%s ist die Fläche der Wahl, in jedem Licht', (k, farbe) => {
    const fest = variablen('.ll');
    const { flaeche, schrift } = sichtungsPalette[farbe];
    // Die Werte dahinter hält `theme/rollen.guard.test.ts` gleich mit der Palette.
    expect(fest[k]).toBe(`var(--lfh-sk-${farbe})`);
    expect(fest[`auf${k}`]).toBe(`var(--lfh-sk-${farbe}-schrift)`);
    for (const licht of LICHTER) expect(farben(licht)).not.toHaveProperty(k);
    expect(verhaeltnis(schrift, flaeche)).toBeGreaterThanOrEqual(7);
  });

  // Ihre Farbe allein hebt sie nicht ab: Schwarz stünde nachts auf Schwarz.
  test.each(LICHTER)('%s: ihr Rand hebt sich von jeder Fläche ab', (licht) => {
    for (const h of ['raum', 'hoch', 'wahl'])
      expect(kontrast(licht, 'text', h), `text auf ${h}`).toBeGreaterThanOrEqual(3);
  });
});

describe('Schrift, Ziel und Abstand wachsen zusammen', () => {
  test('drei Hände tragen die Maße der Spec', () => {
    expect(hand('maus')).toEqual({ b: 16, ziel: 36, a: 8 });
    expect(hand('hand')).toEqual({ b: 18, ziel: 48, a: 10 });
    expect(hand('handschuh')).toEqual({ b: 20, ziel: 72, a: 16 });
  });

  test('am Führungsplatz stehen fünf Stufen von 14 bis 28 px', () => {
    expect(schriftstufen('maus')).toEqual([14, 16, 18, 22, 28]);
  });

  test.each(HAENDE)('%s: keine Schrift unter 14 px', (name) => {
    expect(Math.min(...schriftstufen(name))).toBeGreaterThanOrEqual(14);
  });
});

import { describe, expect, it } from 'vitest';
import { ohneKommentare } from '../test/ohneKommentare';
import { DRUCKDATEI, liesBaum, quellwurzel, zeileVon } from '../test/ratsche';

/**
 * Keine rohe Randkante und keine rohen Großbuchstaben (Regel: `lebenslinie/AGENTS.md`, „Kein
 * Balken, keine Großbuchstaben“). Im neuen Einsatzrahmen gibt es weder farbige senkrechte Balken
 * noch Versalien-Etiketten; der bisherige zeigt sie weiter. Beides entscheidet eine Quelle:
 * `theme/randkante.ts` mit den `--lfh-*`-Schaltern in `theme/sprache.css`. Wer eine Kante oder
 * `uppercase` von Hand schreibt, brächte sie in den neuen Rahmen zurück.
 *
 * Gezählt wird außerhalb von Kommentaren, in TS, TSX und CSS:
 * - `border` an nur einer senkrechten Seite ab 2 px, auch als Vorlage mit berechneter Breite;
 * - ein `inset`-Schatten, der nur zur Seite versetzt ist (`inset 3px 0 0 …`);
 * - `text-transform: uppercase`.
 *
 * Nicht erkannt werden ein Strich als eigenes Element (`width: 3` mit Farbe) und Breiten aus einer
 * Variablen ohne `px` daneben: Dafür misst `e2e/lebenslinie-ohne-balken.spec.ts` berechnete Stile.
 */

const SRC = quellwurzel('Randkanten-Wächter');

/** Präfix eines Pfads relativ zu `src/` → warum dort eine rohe Kante oder Versalien stehen dürfen. */
const AUSNAHMEN: Readonly<Record<string, string>> = {
  'theme/randkante.ts': 'die Quelle selbst',
  'druck/': 'Druck bleibt, wie er ist',
  'components/druck/Druckkopf': 'Druck bleibt, wie er ist',
  'geraet/': 'Gerätehülle: eigener Rahmen, nie der neue',
  'arbeitsplatz/WandPage': 'Wand: Fläche des Lagemonitors',
  'components/grossbild/': 'Großbild: Betrachtungsabstand, eigene Regeln',
  'pages/lage-dashboard/LagebildGrossbild': 'Großbild',
  'lagebesprechung/LagebesprechungGrossbild': 'Großbild',
  'pages/LoginPage': 'Anmeldung: vor jedem Einsatz',
  'components/instrument/Uebung.tsx': 'das Kennzeichen ÜBUNG steht in jedem Rahmen groß',
  'einsatz/IconRail.tsx': 'Rail: steht nur im bisherigen Rahmen',
  'einsatz/ModulAkkordeon.tsx': 'Modulmenü: steht nur im bisherigen Rahmen',
  'pages/lagekarte/kartenLayer.ts':
    'MapLibre liest kein CSS: `zonenSatz` fragt den Schalter selbst ab',
  'pages/gefahren/ErlaeuterungsMarke.tsx': 'kein Balken: Dreieck aus durchsichtigen Rändern',
};

const SENKRECHT = 'border(?:InlineStart|InlineEnd|Left|Right)(?:Width)?';
const SENKRECHT_CSS = 'border-(?:inline-start|inline-end|left|right)(?:-width)?';

/** In CSS darf die Kante der Rückfallwert eines Schalters aus `theme/randkante.ts` sein. */
const SCHALTER_CSS = /var\(--lfh-(?:randkante|randkante-zitat|kartenkante|kantenbreite),/;
const SCHATTEN_SCHALTER = /var\(--lfh-(?:innenkante|wahlkante|schnittkante-(?:links|rechts)),\s*$/;

/** Ein Breitenwert, der ein Balken ist: ab 2 px oder berechnet. */
const isBalkenbreite = (wert: string) =>
  /\$\{(?!kantenbreite\()[^}]*\}(?:px|\s+solid)/.test(wert) ||
  [...wert.matchAll(/(\d+(?:\.\d+)?)px/g)].some((m) => +m[1] >= 2);

function funde(pfad: string, inhalt: string): string[] {
  const text = ohneKommentare(inhalt).join('\n');
  const treffer: [number, string][] = [];
  const merke = (index: number, was: string) => treffer.push([index, was]);
  const isCss = pfad.endsWith('.css');
  const rand = isCss
    ? new RegExp(`\\b${SENKRECHT_CSS}\\s*:\\s*([^;}]+)`, 'g')
    : // Bis zum Ende der Angabe: ein Komma oder eine Klammer am Zeilenende, auch nach einem Umbruch.
      new RegExp(`\\b${SENKRECHT}\\s*:\\s*([^;]{0,200}?)(?:,?\\n|\\s+\\}[,)}\\s]|$)`, 'g');
  for (const m of text.matchAll(rand)) {
    const wert = m[1] || text.slice(m.index, m.index + 200).split('\n')[1] || '';
    const roh = isCss
      ? isBalkenbreite(wert) && !SCHALTER_CSS.test(wert)
      : isBalkenbreite(wert) || /Width$/.test(m[0].split(':')[0].trim())
        ? !/\bWidth\s*:\s*[01]\b/.test(m[0])
        : false;
    if (roh) merke(m.index, m[0].trim().replace(/\s+/g, ' ').slice(0, 80));
  }
  // Mit Unschärfe ist es ein Verlauf (Schnittkante einer Tabelle), kein Balken.
  const schatten = /inset\s+-?(?:\$\{[^}]*\}|\d+(?:\.\d+)?)px\s+0(?:px)?\s+(?!\d*[1-9]\d*px)/g;
  for (const m of text.matchAll(schatten)) {
    if (/inset\s+-?[01]px/.test(m[0])) continue;
    if (isCss && SCHATTEN_SCHALTER.test(text.slice(0, m.index))) continue;
    merke(m.index, m[0].trim());
  }
  for (const m of text.matchAll(/text-?[tT]ransform['"]?\s*:[^;,}\n]*\buppercase\b/g)) {
    if (/var\(--lfh-versal,\s*uppercase/.test(m[0])) continue;
    merke(m.index, m[0].trim());
  }
  return treffer
    .sort(([a], [b]) => a - b)
    .map(([index, was]) => `${pfad}:${zeileVon(text, index)}  ${was}`);
}

const isAusnahme = (pfad: string) =>
  DRUCKDATEI.test(pfad) || Object.keys(AUSNAHMEN).some((p) => pfad.startsWith(p));

describe('Randkante und Versalien nur über theme/randkante.ts', () => {
  const dateien = liesBaum(SRC);

  it('keine rohe Kante und kein rohes uppercase außerhalb der Ausnahmen', () => {
    const alle = Object.entries(dateien)
      .filter(([pfad]) => !isAusnahme(pfad))
      .flatMap(([pfad, inhalt]) => funde(pfad, inhalt));
    expect(
      alle,
      'Im neuen Einsatzrahmen steht kein farbiger Balken und kein Etikett in Großbuchstaben. ' +
        'Helfer aus theme/randkante.ts nehmen und die Aussage als Zeichen + Wort zeigen ' +
        '(lebenslinie/AGENTS.md, „Kein Balken, keine Großbuchstaben“)',
    ).toEqual([]);
  });

  it('jede Ausnahme trifft noch eine Datei', () => {
    for (const p of Object.keys(AUSNAHMEN))
      expect(
        Object.keys(dateien).some((pfad) => pfad.startsWith(p)),
        `Ausnahme ohne Datei: ${p}`,
      ).toBe(true);
  });

  it.each([
    ['a.tsx', "style={{ borderInlineStart: '3px solid red' }}"],
    ['a.tsx', 'x = {\n  borderLeft: `2px solid ${f}`,\n}'],
    ['a.tsx', 'x = {\n  borderInlineStart: `${kante}px solid ${f}`,\n}'],
    ['a.tsx', 'x = {\n  borderInlineStart:\n    a ? `4px solid ${f}` : undefined,\n}'],
    ['a.tsx', 'x = {\n  borderLeftWidth: 3,\n}'],
    ['a.tsx', 'boxShadow: `inset ${kante}px 0 0 0 ${f}`'],
    ['a.ts', "boxShadow: 'inset -3px 0 0 red'"],
    ['a.ts', "{ textTransform: 'uppercase' }"],
    ['a.ts', "{ 'text-transform': 'uppercase' }"],
    ['a.css', '.a { border-inline-start: 3px solid var(--lfh-alarm); }'],
    ['a.css', '.a { box-shadow: inset 2px 0 0 0 var(--lfh-bedien); }'],
    ['a.css', '.a { text-transform: uppercase; }'],
    ['a.tsx', 'x = {\n  borderLeft: `${css(mass)} solid ${f}`,\n}'],
  ])('erkennt in %s: %s', (pfad, inhalt) => {
    expect(funde(pfad, inhalt)).toHaveLength(1);
  });

  it.each([
    ['a.tsx', "style={{ borderInlineStart: '1px solid red' }}"],
    ['a.tsx', 'x = {\n  borderInlineStart: randkante(rollen.alarm),\n}'],
    ['a.tsx', "border: '3px solid red', boxShadow: `inset 0 0 0 2px ${f}`"],
    ['a.tsx', "boxShadow: 'inset 0 -3px 0 red'"],
    ['a.css', '.a { border-left: 1px solid var(--lfh-linie); border-bottom: 3px solid red; }'],
    ['a.css', '.a { border-inline-start: var(--lfh-randkante, 3px solid red); }'],
    ['a.css', '.a { text-transform: var(--lfh-versal, uppercase); }'],
    ['a.css', '.a { box-shadow: var(--lfh-innenkante, inset 2px 0 0 0 red); }'],
    ['a.css', '.a { box-shadow: inset 10px 0 8px -8px red; }'],
    ['a.tsx', 'x = {\n  borderInlineStart: `${kantenbreite(2)} solid ${f}`,\n}'],
  ])('lässt stehen in %s: %s', (pfad, inhalt) => {
    expect(funde(pfad, inhalt)).toEqual([]);
  });
});

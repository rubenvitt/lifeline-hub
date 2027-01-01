import { describe, expect, it } from 'vitest';
import { ohneKommentare } from '../test/ohneKommentare';
import { DRUCKDATEI, liesBaum, quellwurzel, zeileVon } from '../test/ratsche';

/**
 * Kein `X:has(…) > *`: Hängt ein Element ohne Klasse, Typ oder Attribut an einem `:has()` weiter vorn,
 * merkt sich der Browser für `:has()` „alles darunter“, und zwar für alle `:has()`-Regeln der Seite
 * zusammen. Danach gestaltet jedes eingefügte Element die ganze Seite neu: Zwei solche Regeln am
 * Seitenkopf kosteten im Tagebuch mit 3000 Einträgen 24 300 Elemente je Tastendruck statt 46. Wer
 * Kinder meint, setzt am Träger eine Variable, oder nennt die Klasse der Kinder.
 *
 * Steht `:has()` am Ziel selbst (`X > :has(…)`), ist nur dieses Element betroffen. Druckregeln gelten
 * am Schirm nicht. CSS in TS und TSX sieht der Wächter nicht; `e2e/lebenslinie-strom.spec.ts` misst die
 * ganze Seite.
 */

/** Teilt an Zeichen, die in keiner Klammer stehen. */
function teile(text: string, trenner: RegExp): string[] {
  const stuecke = [''];
  let tiefe = 0;
  for (const z of text) {
    if (z === '(' || z === '[') tiefe++;
    if (z === ')' || z === ']') tiefe--;
    if (tiefe === 0 && trenner.test(z)) stuecke.push('');
    else stuecke[stuecke.length - 1] += z;
  }
  return stuecke.map((s) => s.trim()).filter(Boolean);
}

const GLIEDER = /[\s>+~]/;

/** Nennt ein Ziel weder Klasse noch Typ noch Attribut? `:is(…)` nennt sie, wenn jede Wahl darin es tut. */
function isAllgemein(ziel: string): boolean {
  const [, auswahl] = /:(?:is|where)\((.*)\)/.exec(ziel) ?? [];
  if (auswahl && teile(auswahl, /,/).every((s) => !isAllgemein(teile(s, GLIEDER).pop() ?? '')))
    return false;
  let rest = ziel;
  while (/\([^()]*\)/.test(rest)) rest = rest.replace(/\([^()]*\)/g, '');
  return rest.replace(/::?[\w-]+|\*/g, '') === '';
}

const isZuWeit = (selektor: string) => {
  const glieder = teile(selektor, GLIEDER);
  const ziel = glieder.pop() ?? '';
  return glieder.some((g) => g.includes(':has(')) && isAllgemein(ziel);
};

function funde(pfad: string, inhalt: string): string[] {
  const text = ohneKommentare(inhalt).join('\n');
  return [...text.matchAll(/([^{};]+)\{/g)].flatMap((m) => {
    const kopf = m[1].trim();
    if (kopf.startsWith('@')) return [];
    const ab = m.index + m[1].indexOf(kopf);
    return teile(kopf, /,/)
      .filter(isZuWeit)
      .map((s) => `${pfad}:${zeileVon(text, ab)}  ${s.replace(/\s+/g, ' ')}`);
  });
}

describe('`:has()` ohne benanntes Ziel', () => {
  it('kommt in keinem CSS für den Schirm vor', () => {
    const baum = Object.entries(liesBaum(quellwurzel('`:has()`-Wächter'))).filter(
      ([pfad]) => pfad.endsWith('.css') && !DRUCKDATEI.test(pfad),
    );
    expect(baum.some(([, inhalt]) => inhalt.includes(':has('))).toBe(true);
    expect(baum.flatMap(([pfad, inhalt]) => funde(pfad, inhalt))).toEqual([]);
  });

  it.each([
    '.a:has(+ .b) > *',
    '.a:has(.b) .c > :first-child',
    '.a:not(:has(.b)) *::before',
    '.c, .a:has(.b) > :not(.d)',
    '.a:has(.b) > :is(.c, *)',
  ])('erkennt %s', (s) => expect(funde('x.css', `@media screen {\n  ${s} {`)).toHaveLength(1));

  it.each([
    '.a:has(> *)',
    '.a > :has(> .b)',
    '.a:has(.b) > .c',
    '.a:has(.b) li',
    '.a:has(.b) > [c]',
    '.a:has(.b) :is(.c, .d > e)',
  ])('lässt %s', (s) => expect(funde('x.css', `${s} {`)).toEqual([]));
});

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guard (LLH-2674): **Ob ein Ladefehler an die Stelle des Inhalts tritt, sagt `isNichtGeladen`,
 * nie `isError`** (`offline/AGENTS.md`, „Ein Fehler mit Daten ist ein Stand“).
 *
 * Zwei Muster fielen darauf herein und standen an rund fünfzig Stellen:
 * - `q.isError || angehaltenOhneStand(q)`: ersetzt auch einen vorgehaltenen Stand nach einem
 *   Verbindungsfehler durch „konnte nicht geladen werden“.
 * - `q.isError && liste.length === 0`: ein vorgehaltener Stand „keine“ meldet nach einem
 *   Verbindungsfehler denselben Fehler statt „keine“ mit Stand und „offline“.
 *
 * Ein Hinweis „Stand womöglich veraltet“ ÜBER den Daten darf weiter an `isError` hängen; ihn trifft
 * keines der beiden Muster. Testdateien sind ausgenommen (`*.test.*`).
 */

const SRC = (() => {
  for (const kandidat of ['src', 'frontend/src']) {
    const pfad = resolve(process.cwd(), kandidat);
    if (existsSync(join(pfad, 'components'))) return pfad;
  }
  throw new Error(`nichtGeladen-Guard findet frontend/src nicht (cwd: ${process.cwd()})`);
})();

/** Datei → Grund. Nur, wo das Muster gewollt ist. */
const AUSNAHMEN: Record<string, string> = {
  // Die Bausteine selbst: `ohneStand` fragt vorher `data === undefined`.
  'api/abrufZustand.ts': 'Baustein',
  // Die Lagekarte zeichnet nach einem Fehler keine alten Positionen (`ausfall`, LLH-2376).
  'pages/lagekarte/useLagekarteDaten.ts': 'alte Positionen sind auf der Karte gefährlich',
};

const MUSTER: Record<string, RegExp> = {
  'isError || angehaltenOhneStand(…)': /\b(\w+)\.isError \|\| angehaltenOhneStand\(\1\)/,
  'isError && Liste leer': /\.isError && [\w.]+(?:\.length)? === 0/,
};

function dateien(ordner: string): string[] {
  return readdirSync(ordner, { withFileTypes: true }).flatMap((eintrag) => {
    const pfad = join(ordner, eintrag.name);
    if (eintrag.isDirectory()) return dateien(pfad);
    return /\.(ts|tsx)$/.test(eintrag.name) && !/\.test\./.test(eintrag.name) ? [pfad] : [];
  });
}

describe('Ladefehler nur nach isNichtGeladen', () => {
  const alle = dateien(SRC);

  it('scannt den Quellbaum', () => {
    expect(alle.length).toBeGreaterThan(100);
  });

  it('die Ausnahmen gibt es noch', () => {
    for (const datei of Object.keys(AUSNAHMEN)) expect(existsSync(join(SRC, datei))).toBe(true);
  });

  it.each(Object.entries(MUSTER))('„%s“ kommt nicht vor', (_name, marke) => {
    const treffer = alle
      .map((pfad) => relative(SRC, pfad).split(sep).join('/'))
      .filter((datei) => !(datei in AUSNAHMEN))
      .filter((datei) => marke.test(readFileSync(join(SRC, datei), 'utf8')));
    expect(treffer).toEqual([]);
  });
});

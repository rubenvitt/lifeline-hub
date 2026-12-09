/**
 * Registriernummer-Wächter (LLH-2303).
 *
 * ── Warum ───────────────────────────────────────────────────────────────────────
 * Die Registriernummer (`R-017`, `T-004`, `S-012`) zählt je Einsatz ab 1. Die ID eines Datensatzes
 * zählt über alle Einsätze der Instanz. In einem frischen Einsatz liegen beide oft gleich, und ein
 * Fehler fällt erst auf einer Instanz mit mehreren Einsätzen auf: Der Vermisstenabgleich nannte
 * die ID der gefundenen Person als „R-090“, die Liste dieselbe Person als R-017.
 *
 * ── Was er prüft ────────────────────────────────────────────────────────────────
 * Jeder Aufruf von `registrierNummer(…)` und `registrierAnzeige(…)` im Produktivcode bekommt
 * keine ID: kein `.id`, kein Name auf `_id` oder `Id` im Argument. Die Nummer kommt aus
 * `registrier_nr` (bzw. `registrierNr`), wenn nötig vom Server mitgeliefert.
 *
 * ── Was er NICHT sieht ──────────────────────────────────────────────────────────
 * Eine ID hinter einem anderen Namen (`const nr = p.id`) oder eine von Hand gebaute Kennung
 * (`` `R-${…}` ``) fängt er nicht.
 */
import { describe, expect, it } from 'vitest';

const dateien = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const produktiv = Object.entries(dateien).filter(
  ([pfad]) => !/\.(?:test|spec|stories)\.tsx?$/.test(pfad) && !/^\/src\/test\//.test(pfad),
);

const AUFRUF = /\bregistrier(?:Nummer|Anzeige)\(/g;
/** Eine ID im Argument: `p.id`, `gefunden_person_id`, `personId`. */
const ID = /\.id\b|\b\w*(?:_id|Id)\b/;

/** Das Argument bis zur schließenden Klammer des Aufrufs. */
function argument(text: string, ab: number): string {
  let tiefe = 1;
  for (let i = ab; i < text.length; i++) {
    if (text[i] === '(') tiefe++;
    else if (text[i] === ')' && --tiefe === 0) return text.slice(ab, i);
  }
  return text.slice(ab);
}

/** Quelltext ohne Kommentare, damit ein Satz über IDs nicht zählt. */
const ohneKommentare = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('Registriernummer-Wächter (LLH-2303)', () => {
  it('findet Aufrufe (sonst prüfte er nichts)', () => {
    const anzahl = produktiv.reduce(
      (summe, [, text]) => summe + (ohneKommentare(text).match(AUFRUF)?.length ?? 0),
      0,
    );
    expect(anzahl).toBeGreaterThan(20);
  });

  it('keine Registriernummer aus einer ID', () => {
    const funde: string[] = [];
    for (const [pfad, roh] of produktiv) {
      const text = ohneKommentare(roh);
      for (const m of text.matchAll(AUFRUF)) {
        const arg = argument(text, m.index + m[0].length);
        if (ID.test(arg)) funde.push(`${pfad}: ${m[0]}${arg.replace(/\s+/g, ' ').trim()})`);
      }
    }
    expect(funde, 'Registriernummer aus registrier_nr bilden, nie aus einer ID').toEqual([]);
  });
});

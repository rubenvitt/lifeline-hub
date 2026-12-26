import { describe, expect, it } from 'vitest';

/**
 * Wächter „Solange gespeichert wird, nimmt nichts eine Eingabe an“ (`lebenslinie/AGENTS.md`): Jeder
 * Baustein, der der Akte eine Eingabe meldet, nimmt `laeuft`. Ohne die Sperre nähme `verwerfen()`
 * mit, was bis zur Antwort dazukam. Ob sie wirkt, prüfen die Tests des Bausteins.
 */
const quellen = import.meta.glob<string>(
  ['/src/lebenslinie/**/*.tsx', '!/src/**/*.test.tsx', '!/src/lebenslinie/bausteine/Seite.tsx'],
  { query: '?raw', import: 'default', eager: true },
);
const meldet = (text: string) => /useBegin\(|AkteEntwurfContext/.test(text);
const hasSperre = (text: string) => /^ {2}laeuft\?: boolean;$/m.test(text);

describe('Bausteine mit eigener Eingabe', () => {
  it('lassen sich sperren, solange gespeichert wird', () => {
    const eingaben = Object.entries(quellen).filter(([, text]) => meldet(text));
    const namen = eingaben.map(([pfad]) => pfad.replace(/^.*\//, ''));
    expect(namen).toEqual(expect.arrayContaining(['Angabe.tsx', 'Feld.tsx', 'Wahl.tsx']));
    expect(eingaben.filter(([, text]) => !hasSperre(text)).map(([pfad]) => pfad)).toEqual([]);
  });
});

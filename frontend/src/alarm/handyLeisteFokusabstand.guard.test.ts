/**
 * Fokusabstand zur Leiste „Alarme und Eingänge“ (LLH-2521): die Grundregel
 * `:root { scroll-padding-block-end }` steht zweimal, in `index.css` und in
 * `pages/befehlAktionsleiste.css`. Die zweite lädt später und gilt, sobald der Befehlsentwurf einmal
 * geladen war, auf jeder Seite. Weichen beide ab, gilt je nach Ladefolge die eine oder die andere
 * (im ETB gemessen: die Leiste polsterte dort doppelt). Deshalb müssen sie wortgleich sein.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function grundregel(datei: string): string {
  const text = readFileSync(new URL(datei, import.meta.url), 'utf8');
  const bloecke = [...text.matchAll(/^:root \{\n([^}]*)\}/gm)].map((m) => m[1].trim());
  const treffer = bloecke.filter((b) => b.includes('scroll-padding-block-end'));
  expect(treffer, `${datei}: genau eine :root-Regel mit scroll-padding-block-end`).toHaveLength(1);
  return treffer[0];
}

describe('Grundregel Fokusabstand unten (LLH-2521)', () => {
  it('steht in index.css und befehlAktionsleiste.css wortgleich und nennt die Leiste', () => {
    const index = grundregel('../index.css');
    expect(index).toContain('--lfh-handy-leiste-fokusabstand');
    expect(grundregel('../pages/befehlAktionsleiste.css')).toBe(index);
  });
});

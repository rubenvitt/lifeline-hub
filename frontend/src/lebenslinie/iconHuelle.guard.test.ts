import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ohneKommentare } from '../test/ohneKommentare';
import { quellwurzel } from '../test/ratsche';

/**
 * Wächter „Ein Icon ist nie das Kind selbst“ (`icons/IconRahmen.tsx`).
 *
 * Jedes Icon des Satzes liegt in `<span class="anticon lfh-icon">`. `> svg` und `+ svg` treffen es
 * nicht, ohne dass Lint, Typen oder Vitest es merken: So fehlte der Rahmen am begonnenen Entwurf.
 * Richtig ist `> .lfh-icon` bzw. `> .lfh-icon svg`. Erlaubt bleibt es je Regel, wo der Baustein sein
 * `<svg>` selbst als Kind zeichnet.
 */
const ORDNER = join(quellwurzel('Icon-Hülle'), 'lebenslinie');
const DIREKT = /[>+~]\s*svg\b/;

/** Je CSS-Datei die Selektoren, deren `svg` der Baustein daneben selbst zeichnet. */
const EIGENE: Record<string, readonly string[]> = {
  'bausteine/Stand.css': ['.ll-stand > svg'],
};

const findDirekte = (css: string, eigene: readonly string[] = []): string[] =>
  ohneKommentare(css).flatMap((zeile, i) =>
    DIREKT.test(zeile) && !eigene.includes(zeile.replace('{', '').trim())
      ? [`${i + 1}: ${zeile.trim()}`]
      : [],
  );

const DATEIEN = readdirSync(ORDNER, { recursive: true, encoding: 'utf8' }).filter((d) =>
  d.endsWith('.css'),
);

describe('CSS der Lebenslinie trifft die Icons', () => {
  it('liest die Dateien', () => {
    expect(DATEIEN.length).toBeGreaterThan(25);
  });

  it.each(DATEIEN)('%s', (datei) => {
    expect(
      findDirekte(readFileSync(join(ORDNER, datei), 'utf8'), EIGENE[datei.split(sep).join('/')]),
      'greift nicht: Das `svg` liegt in `.lfh-icon`',
    ).toEqual([]);
  });

  it.each(Object.entries(EIGENE))('%s zeichnet, was dort ausgenommen ist', (datei, regeln) => {
    expect(readFileSync(join(ORDNER, datei.replace(/\.css$/, '.tsx')), 'utf8')).toMatch(/<svg\b/);
    const css = readFileSync(join(ORDNER, datei), 'utf8');
    for (const regel of regeln) expect(css).toContain(`${regel} {`);
  });

  it('erkennt jede Form und lässt gelten, was greift', () => {
    expect(findDirekte('.a > svg {}\n.b:is([title], [title] + svg) {}\n.c>svg {}')).toHaveLength(3);
    expect(findDirekte('/* .a > svg */\n.a svg {}\n.a > .lfh-icon svg {}')).toEqual([]);
    // Ausgenommen ist die Regel, nicht ihre Datei.
    expect(findDirekte('.a > svg {\n}\n.b > svg {\n}', ['.a > svg'])).toEqual(['3: .b > svg {']);
  });
});

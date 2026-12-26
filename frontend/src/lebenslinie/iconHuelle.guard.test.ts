import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ohneKommentare } from '../test/ohneKommentare';
import { quellwurzel } from '../test/ratsche';

/**
 * Wächter „Ein Icon ist nie das Kind selbst“ (`icons/IconRahmen.tsx`).
 *
 * Jedes Icon des Satzes liegt in `<span class="anticon lfh-icon">`. `> svg` und `+ svg` treffen es
 * nicht, ohne dass Lint, Typen oder Vitest es merken: So fehlte der Rahmen am begonnenen Entwurf.
 * Richtig ist `> .lfh-icon` bzw. `> .lfh-icon svg`. Erlaubt bleibt es nur, wo der Baustein neben der
 * CSS-Datei sein `<svg>` selbst zeichnet.
 */
const ORDNER = join(quellwurzel('Icon-Hülle'), 'lebenslinie');
const DIREKT = /[>+~]\s*svg\b/;

const findDirekte = (css: string, tsx: string): string[] =>
  /<svg\b/.test(tsx)
    ? []
    : ohneKommentare(css).flatMap((zeile, i) =>
        DIREKT.test(zeile) ? [`${i + 1}: ${zeile.trim()}`] : [],
      );

const DATEIEN = readdirSync(ORDNER, { recursive: true, encoding: 'utf8' }).filter((d) =>
  d.endsWith('.css'),
);

describe('CSS der Lebenslinie trifft die Icons', () => {
  it('liest die Dateien', () => {
    expect(DATEIEN.length).toBeGreaterThan(25);
  });

  it.each(DATEIEN)('%s', (datei) => {
    const tsx = join(ORDNER, datei.replace(/\.css$/, '.tsx'));
    expect(
      findDirekte(
        readFileSync(join(ORDNER, datei), 'utf8'),
        existsSync(tsx) ? readFileSync(tsx, 'utf8') : '',
      ),
      'greift nicht: Das `svg` liegt in `.lfh-icon`',
    ).toEqual([]);
  });

  it('erkennt jede Form und lässt gelten, was greift', () => {
    expect(
      findDirekte('.a > svg {}\n.b:is([title], [title] + svg) {}\n.c>svg {}', ''),
    ).toHaveLength(3);
    expect(findDirekte('/* .a > svg */\n.a svg {}\n.a > .lfh-icon svg {}', '')).toEqual([]);
    expect(findDirekte('.a > svg {}', 'const A = () => <svg viewBox="0 0 1 1" />;')).toEqual([]);
  });
});

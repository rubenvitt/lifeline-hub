import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Liegt außerhalb von `frontend/`, weil auch die Website es liest (ADR-0208).
import {
  alsBlockKommentar,
  alsHtmlKommentar,
  hinweisText,
  inHtmlEinsetzen,
  lizenzLesen,
  TDM_META,
  TDMREP_PFAD,
  tdmrepJson,
  VORSPANN,
} from '../../../scripts/lizenz-hinweis.mjs';

/**
 * Lizenzhinweis an KI-Assistenten und Agenten (LLH-2756, ADR-0208): das Vite-Plugin
 * `lizenzHinweis()` und die Website setzen ihn mit diesen Funktionen in alles, was ausgeliefert
 * wird. Ein Hinweis, der die Lizenz kürzt oder den Kommentar bricht, fiele niemandem auf, der die
 * App nur bedient.
 */

const hier = dirname(fileURLToPath(import.meta.url));
const repo = join(hier, '..', '..', '..');
const lizenz = lizenzLesen(join(repo, 'LICENSE'));

describe('Lizenzhinweis', () => {
  it('trägt den Vorspann und LICENSE wörtlich', () => {
    const text = hinweisText(lizenz);
    expect(text.startsWith(VORSPANN)).toBe(true);
    expect(text).toContain(readFileSync(join(repo, 'LICENSE'), 'utf8').trim());
  });

  it('steht als HTML-Kommentar, der nicht vorzeitig endet', () => {
    const kommentar = alsHtmlKommentar(lizenz);
    expect(kommentar.startsWith('<!--\n')).toBe(true);
    expect(kommentar.endsWith('-->')).toBe(true);
    expect(kommentar.slice(4, -3)).not.toMatch(/-->|--!>|<!--/);
    expect(() => alsHtmlKommentar('Text --> danach')).toThrow(/HTML-Kommentar/);
  });

  it('steht als Rechtshinweis-Kommentar mit jeder Zeile der Lizenz', () => {
    const block = alsBlockKommentar(lizenz);
    expect(block.startsWith('/*!\n')).toBe(true);
    expect(block.endsWith('\n */')).toBe(true);
    expect(block.slice(3, -3)).not.toContain('*/');
    for (const zeile of lizenz.split('\n').filter((z) => z.trim() !== '')) {
      expect(block).toContain(` * ${zeile}`);
    }
    expect(() => alsBlockKommentar('Text */ danach')).toThrow(/Blockkommentar/);
  });

  it('setzt Kommentar und TDM-Kennung in die App-Hülle', () => {
    const html = readFileSync(join(repo, 'frontend', 'index.html'), 'utf8');
    const neu = inHtmlEinsetzen(html, lizenz);
    expect(neu.startsWith(`<!doctype html>\n${alsHtmlKommentar(lizenz)}\n`)).toBe(true);
    expect(neu).toMatch(
      /<meta charset="UTF-8" \/>\n {4}<meta name="tdm-reservation" content="1" \/>/,
    );
    expect(neu.split(TDM_META)).toHaveLength(2);
    expect(() => inHtmlEinsetzen('<html></html>', lizenz)).toThrow(/doctype/);
  });

  it('hält den Vorbehalt in LICENSE und die maschinenlesbare Fassung beieinander', () => {
    expect(lizenz).toContain('§ 44b Abs. 3');
    expect(lizenz).toContain(`/${TDMREP_PFAD}`);
    expect(JSON.parse(tdmrepJson())).toEqual([{ location: '/', 'tdm-reservation': 1 }]);
  });
});

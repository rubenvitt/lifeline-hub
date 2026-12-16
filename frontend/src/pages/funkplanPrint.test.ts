import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Die Eigenheiten des Funkplans im Druck (LFH-548, D8). Geprüft wird die CSS-Quelle, jsdom kennt
 * kein `@media print`. Die Mechanik (Rahmen, Fluss, Papier, Umbruch, Tabellen-Neutralisierer)
 * steht in `druck/druck.css`; ob sie am Funkplan wirkt, misst `e2e/funkplan-druck.spec.ts`.
 */
const HIER = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(HIER, 'funkplanPrint.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

function regelKoerper(selektor: string): string | undefined {
  const start = css.indexOf('@media print');
  const block = css.slice(css.indexOf('{', start) + 1);
  for (const m of block.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selektoren = m[1].split(',').map((x) => x.trim().replace(/\s+/g, ' '));
    if (selektoren.includes(selektor)) return m[2].trim();
  }
  return undefined;
}

describe('funkplanPrint.css', () => {
  it('blendet die eigene Bedienung und den Seitenkopf aus', () => {
    expect(regelKoerper('.funkplan-no-print')).toMatch(/display:\s*none\s*!important/);
    expect(regelKoerper(".funkplan-print-root [data-lfh='seitenkopf']")).toMatch(
      /display:\s*none\s*!important/,
    );
  });

  // LFH-893 (e2e `fernmeldeskizze-druck.spec.ts`): die Beschreibung stand vor dem quer benannten
  // Skizzenblatt und erzwang eine eigene, fast leere erste Seite im Hochformat.
  it('blendet die Beschreibung des Seitenkopfs aus (Bildschirmhilfe, keine eigene Seite)', () => {
    expect(regelKoerper(".funkplan-print-root [data-lfh='seiten-beschreibung']")).toMatch(
      /display:\s*none\s*!important/,
    );
  });

  // Die Umbruchregeln der Funkplan-Tabelle (LLH-2602) gehören zur eigenen Tabelle, nicht zur
  // Mechanik: sie halten Blockkopf und erste Zeile zusammen und gelten nur unter
  // `[data-lfh='funkplan-tabelle']`.
  const tabellenRegeln = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) =>
    m[1].includes("[data-lfh='funkplan-tabelle']"),
  );
  const ohneTabelle = tabellenRegeln.reduce((rest, m) => rest.replace(m[0], ''), css);

  it('trägt keine Mechanik ein zweites Mal', () => {
    expect(ohneTabelle).not.toMatch(/visibility\s*:/);
    expect(ohneTabelle).not.toMatch(/position:\s*absolute/);
    expect(ohneTabelle).not.toMatch(/break-(after|before|inside)\s*:/);
    expect(css).not.toContain('ant-table');
  });

  it('hält je Sprechgruppe Blockkopf und erste Zeile zusammen (LLH-2602)', () => {
    const regeln = tabellenRegeln.map((m) => `${m[1].trim()} {${m[2].trim()}}`);
    expect(regeln).toContain("[data-lfh='funkplan-tabelle'] thead {display: table-header-group;}");
    expect(regeln).toContain(
      "[data-lfh='funkplan-tabelle'] tbody[data-block] {break-inside: avoid;}",
    );
    expect(regeln).toContain(
      "[data-lfh='funkplan-tabelle'] tbody[data-block] > tr:first-child {break-after: avoid;}",
    );
  });

  it('die Seite trägt die Druckwurzel und das Blatt', () => {
    const seite = readFileSync(join(HIER, 'FunkplanPage.tsx'), 'utf8');
    expect(seite).toMatch(/className="funkplan-print-root"\s+data-lfh="druckwurzel"/);
    expect(seite).toContain("import './funkplanPrint.css';");
    // Die Dokumentart folgt der Darstellung (LFH-625): „Funkplan“ bzw. „Fernmeldeskizze“.
    expect(seite).toMatch(
      /<Druckkopf\s+dokumentart=\{ansicht === 'skizze' \? 'Fernmeldeskizze' : 'Funkplan'\}/,
    );
  });
});

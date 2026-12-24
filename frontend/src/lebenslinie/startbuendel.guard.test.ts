import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseSource, staticText, type AstNode } from '../lib/sourceAst';

/**
 * WÄCHTER (ADR-0196): Der Ordner `lebenslinie/` steht nicht im Startbündel. Ohne Schalter lädt
 * niemand etwas vom neuen Rahmen; er kommt nur per `import()` aus `einsatz/EinsatzRahmenWahl`.
 *
 * Verfolgt wird jeder statische Import ab `main.tsx`, denn genau sie landen im Startchunk. Ein
 * `import()` beendet den Weg, ein reiner Typ-Import zählt nicht.
 */
// Das Glob bleibt HIER, sonst landete bei einem versehentlichen Produktiv-Import der Quelltext im
// App-Bundle.
const dateien = import.meta.glob<string>(
  ['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/test/**'],
  { query: '?raw', import: 'default', eager: true },
);

/** Statische Importe einer Datei ohne reine Typ-Importe. */
function staticImports(pfad: string, text: string): string[] {
  return (parseSource(pfad, text).body as AstNode[])
    .filter((k) => k.importKind !== 'type' && k.exportKind !== 'type')
    .map((k) => staticText(k.source as AstNode | null | undefined))
    .filter((quelle) => quelle !== undefined);
}

function resolveDatei(von: string, quelle: string): string | undefined {
  if (!quelle.startsWith('.')) return undefined;
  const ziel = posix.join(posix.dirname(von), quelle);
  return [ziel, `${ziel}.ts`, `${ziel}.tsx`, `${ziel}/index.ts`, `${ziel}/index.tsx`].find(
    (p) => p in dateien,
  );
}

function startbuendel(): Set<string> {
  const erreicht = new Set(['/src/main.tsx']);
  for (const pfad of erreicht) {
    for (const quelle of staticImports(pfad, dateien[pfad])) {
      const ziel = resolveDatei(pfad, quelle);
      if (ziel) erreicht.add(ziel);
    }
  }
  return erreicht;
}

describe('Startbündel ohne Lebenslinie', () => {
  const erreicht = [...startbuendel()];

  it('verfolgt die Importe bis in die Seiten', () => {
    expect(erreicht).toContain('/src/einsatz/EinsatzRahmenWahl.tsx');
    expect(erreicht).toContain('/src/pages/EtbPage.tsx');
    // Nachgeladen, also nicht dabei: das `import()` beendet den Weg.
    expect(erreicht).not.toContain('/src/pages/LagekartePage.tsx');
  });

  it('enthält keine Datei aus `lebenslinie/`', () => {
    expect(erreicht.filter((p) => p.startsWith('/src/lebenslinie/'))).toEqual([]);
  });

  it('die Wahl lädt den neuen Rahmen nur dynamisch', () => {
    expect(dateien['/src/einsatz/EinsatzRahmenWahl.tsx']).toMatch(
      /import\(\s*['"]\.\.\/lebenslinie\/rahmen\/Rahmen['"]\s*\)/,
    );
  });
});

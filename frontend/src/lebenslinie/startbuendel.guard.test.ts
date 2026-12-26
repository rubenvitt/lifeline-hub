import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseSource, staticText, type AstNode } from '../lib/sourceAst';

/**
 * WÄCHTER (ADR-0196): Der Ordner `lebenslinie/` und seine Schrift DINish stehen nicht im
 * Startbündel. Ohne Schalter lädt niemand etwas vom neuen Rahmen; er kommt nur per `import()` aus
 * `einsatz/EinsatzRahmenWahl`.
 *
 * Verfolgt wird jeder statische Import ab `main.tsx`, denn genau sie landen im Startchunk. Ein
 * `import()` beendet den Weg, ein reiner Typ-Import zählt nicht. CSS wird mitverfolgt (`@import`
 * und `url()`), und jedes Ziel im Repo zählt, auch eines, das hier keiner liest (Schrift, Bild).
 */
// Das Glob bleibt HIER, sonst landete bei einem versehentlichen Produktiv-Import der Quelltext im
// App-Bundle.
const dateien: Record<string, string> = {
  ...import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/test/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
  ...readCss(),
};

/** Alles CSS unter `src/`. Über `node:fs`, denn Vitest liefert CSS im Glob leer. */
function readCss(): Record<string, string> {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..');
  return Object.fromEntries(
    readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((p) => p.endsWith('.css'))
      .map((p) => [`/src/${p.split(sep).join('/')}`, readFileSync(join(src, p), 'utf8')]),
  );
}

/** Statische Importe einer Datei ohne reine Typ-Importe. */
function staticImports(pfad: string, text: string): string[] {
  return (parseSource(pfad, text).body as AstNode[])
    .filter((k) => k.importKind !== 'type' && k.exportKind !== 'type')
    .map((k) => staticText(k.source as AstNode | null | undefined))
    .filter((quelle) => quelle !== undefined);
}

/** `@import` und `url()` einer CSS-Datei; ohne `./` davor ist ein Ziel dort trotzdem relativ. */
function cssImports(text: string): string[] {
  const ziele = text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)|url\(\s*["']?([^"')\s]+)/g);
  return [...ziele]
    .map((m) => m[1] ?? m[2])
    .filter((z) => !/^(?:[a-z]+:|\/\/|#)/i.test(z))
    .map((z) => (/^[./]/.test(z) ? z : `./${z}`));
}

/**
 * Pfad ab `/src/`, mit der Endung der Datei, wenn sie bekannt ist. Ein Ziel ohne Treffer bleibt,
 * wie es dasteht; ein Paket ergibt `undefined`.
 */
function resolveZiel(
  von: string,
  quelle: string,
  quellen: Record<string, string>,
): string | undefined {
  if (!/^[./]/.test(quelle)) return undefined;
  const pfad = quelle.replace(/[?#].*$/, '');
  const ziel = pfad.startsWith('/') ? pfad : posix.join(posix.dirname(von), pfad);
  return (
    [ziel, `${ziel}.ts`, `${ziel}.tsx`, `${ziel}/index.ts`, `${ziel}/index.tsx`].find(
      (p) => p in quellen,
    ) ?? ziel
  );
}

function startbuendel(quellen: Record<string, string>): string[] {
  const erreicht = new Set(['/src/main.tsx']);
  for (const pfad of erreicht) {
    const text = quellen[pfad];
    if (text === undefined) continue;
    const importe = pfad.endsWith('.css') ? cssImports(text) : staticImports(pfad, text);
    for (const quelle of importe) {
      const ziel = resolveZiel(pfad, quelle, quellen);
      if (ziel) erreicht.add(ziel);
    }
  }
  return [...erreicht];
}

const neuesDesign = (pfade: string[]) =>
  pfade.filter((p) => p.startsWith('/src/lebenslinie/') || /dinish/i.test(p));

describe('Startbündel ohne Lebenslinie', () => {
  const erreicht = startbuendel(dateien);

  it('verfolgt die Importe bis in die Seiten', () => {
    expect(erreicht).toContain('/src/einsatz/EinsatzRahmenWahl.tsx');
    expect(erreicht).toContain('/src/pages/EtbPage.tsx');
    expect(erreicht).toContain('/src/theme/rollen.css');
    // Nachgeladen, also nicht dabei: das `import()` beendet den Weg.
    expect(erreicht).not.toContain('/src/pages/LagekartePage.tsx');
  });

  it('enthält keine Datei aus `lebenslinie/` und keine Schrift DINish', () => {
    expect(neuesDesign(erreicht)).toEqual([]);
  });

  it.each<[string, Record<string, string>, string[]]>([
    [
      'CSS aus dem Ordner',
      { '/src/main.tsx': "import './lebenslinie/grund.css';" },
      ['/src/lebenslinie/grund.css'],
    ],
    [
      'die Schrift, auch mit Zusatz am Pfad',
      { '/src/main.tsx': "import url from './assets/fonts/dinish.woff2?url';" },
      ['/src/assets/fonts/dinish.woff2'],
    ],
    [
      'ein Pfad ab der Wurzel',
      { '/src/main.tsx': "import '/src/lebenslinie/schrift';" },
      ['/src/lebenslinie/schrift'],
    ],
    [
      '`@import` und `url()` über eine andere CSS-Datei',
      {
        '/src/main.tsx': "import './index.css';",
        '/src/index.css': "@import 'theme/a.css';\n@import url('./lebenslinie/grund.css');",
        '/src/theme/a.css': "@font-face { src: url('../assets/fonts/dinish.woff2'); }",
      },
      ['/src/lebenslinie/grund.css', '/src/assets/fonts/dinish.woff2'],
    ],
    [
      'nichts bei `import()`, Typ-Import und Kommentar',
      {
        '/src/main.tsx':
          "import type { A } from './lebenslinie/a';\nimport './index.css';\nvoid import('./lebenslinie/b');",
        '/src/index.css': "/* @import './lebenslinie/grund.css'; */",
      },
      [],
    ],
  ])('findet %s', (_fall, quellen, erwartet) => {
    expect(neuesDesign(startbuendel(quellen))).toEqual(erwartet);
  });

  it('die Wahl lädt den neuen Rahmen nur dynamisch', () => {
    expect(dateien['/src/einsatz/EinsatzRahmenWahl.tsx']).toMatch(
      /import\(\s*['"]\.\.\/lebenslinie\/rahmen\/Rahmen['"]\s*\)/,
    );
  });
});

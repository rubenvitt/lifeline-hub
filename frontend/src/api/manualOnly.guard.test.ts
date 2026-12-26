import { describe, expect, it } from 'vitest';
import { type AstNode, lineOf, parseSource, textOf, walk } from '../lib/sourceAst';
import { EINSATZ_KEYS, MANUAL_ONLY_KEYS, NICHT_LIVE_KEYS } from './queryKeys';

/**
 * Wächter: Eine Abfrage, deren Abruf der Server ins Zugriffsprotokoll schreibt, steht unter einem
 * Key aus `MANUAL_ONLY_KEYS`. Sonst lüde die Erholung sie nach einer Störung von selbst nach, und
 * im Protokoll stünde ein Zugriff, den niemand getan hat (`offline/AGENTS.md`, „Erholung nach
 * einem Verbindungsfehler“).
 *
 * Welche Routen protokollieren, hält `tests/zugriffsprotokoll_guard.rs` am Server fest; hier
 * stehen dieselben Routen als Muster. Nicht gesehen wird ein Abruf, dessen Pfad nicht im
 * Funktionsrumpf unter `api/` steht, und eine Abruffunktion, die über eine Variable wandert.
 */
const LOGGED_ROUTE =
  /\/persons\/\{\}$|\/persons\/(\{\}\/)?print(\?|\{|$)|\/registrations\/print(\?|\{|$)/;

const dateien = Object.entries(
  import.meta.glob('/src/**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>,
).filter(([pfad]) => !/\.(type)?test\.tsx?$/.test(pfad) && !pfad.endsWith('.generated.ts'));

/** Name der Funktion oder Konstante, die ein Knoten benennt. */
function declaredName(knoten: AstNode): string | undefined {
  if (knoten.type === 'FunctionDeclaration' || knoten.type === 'VariableDeclarator') {
    const id = knoten.id as AstNode | null;
    if (id?.type === 'Identifier') return id.name as string;
  }
  return undefined;
}

const property = (objekt: AstNode, name: string) =>
  (objekt.properties as AstNode[]).find(
    (p) => p.type === 'Property' && (p.key as AstNode).name === name,
  );

/** Funktionen unter `api/`, die eine protokollierte Route lesen. */
function loggedLoaders(quellen: [string, string][]): Set<string> {
  const namen = new Set<string>();
  for (const [pfad, text] of quellen) {
    if (!pfad.startsWith('/src/api/') || !text.includes('apiGet')) continue;
    walk(parseSource(pfad, text), (knoten) => {
      if (knoten.type !== 'FunctionDeclaration') return;
      walk(knoten, (ruf) => {
        if (ruf.type !== 'CallExpression') return;
        if ((ruf.callee as AstNode).name !== 'apiGet') return;
        const pfadText = textOf(text, (ruf.arguments as AstNode[])[0])
          .replace(/\$\{[^}]*\}/g, '{}')
          .replace(/^[`'"]|[`'"]$/g, '');
        if (LOGGED_ROUTE.test(pfadText)) namen.add(declaredName(knoten) as string);
      });
    });
  }
  return namen;
}

/** Accessor in `einsatzKeys`, den ein Ausdruck ruft, auch über eine Konstante derselben Datei. */
function keyAccessor(programm: AstNode, text: string, ausdruck: AstNode): string | undefined {
  if (ausdruck.type !== 'Identifier') {
    return /^einsatzKeys\.(\w+)\(/.exec(textOf(text, ausdruck))?.[1];
  }
  const treffer = new Set<string | undefined>();
  walk(programm, (k) => {
    if (k.type !== 'VariableDeclarator' || declaredName(k) !== ausdruck.name || !k.init) return;
    treffer.add(/\beinsatzKeys\.(\w+)\(/.exec(textOf(text, k.init as AstNode))?.[1]);
  });
  // Zwei Konstanten desselben Namens mit verschiedenen Keys: unklar, also gemeldet.
  return treffer.size === 1 ? [...treffer][0] : undefined;
}

interface Verwendung {
  ort: string;
  /** Name des Accessors in `einsatzKeys`; `undefined`, wenn der Key anders gebaut ist. */
  key: string | undefined;
}

/** Abfragen, deren `queryFn` eine der Funktionen verwendet; Hüllen zählen mit. */
function loggedQueries(quellen: [string, string][], lader: Set<string>): Verwendung[] {
  const namen = new Set(lader);
  const funde = new Map<string, Verwendung>();
  for (let vorher = -1; vorher !== namen.size;) {
    vorher = namen.size;
    for (const [pfad, text] of quellen) {
      if (![...namen].some((n) => text.includes(n))) continue;
      const programm = parseSource(pfad, text);
      const besuche = (knoten: AstNode, huelle: string | undefined, abfrage: AstNode | null) => {
        walk(knoten, (k) => {
          if (k === knoten) return;
          if (k.type === 'ImportDeclaration') return false;
          if (k.type === 'ObjectExpression' && property(k, 'queryFn')) {
            besuche(k, huelle, k);
            return false;
          }
          const name = declaredName(k);
          if (name && !abfrage) {
            besuche(k, name, null);
            return false;
          }
          if (k.type !== 'Identifier' || !namen.has(k.name as string) || k.name === huelle) return;
          if (abfrage) {
            const ausdruck = property(abfrage, 'queryKey')?.value as AstNode | undefined;
            const key = ausdruck && keyAccessor(programm, text, ausdruck);
            const ort = `${pfad}:${lineOf(text, abfrage.start)}`;
            funde.set(ort, { ort, key });
          } else if (huelle) {
            namen.add(huelle);
          }
        });
      };
      besuche(programm, undefined, null);
    }
  }
  return [...funde.values()];
}

const isManualOnly = (key: string | undefined) =>
  key !== undefined &&
  (MANUAL_ONLY_KEYS as readonly string[]).includes(EINSATZ_KEYS[key as keyof typeof EINSATZ_KEYS]);

describe('Wächter: protokollierte Abrufe löst nur die Person aus', () => {
  it('jede Abfrage einer protokollierten Route steht unter einem Key aus `MANUAL_ONLY_KEYS`', () => {
    const lader = loggedLoaders(dateien);
    expect([...lader].sort()).toEqual([
      'ladePerson',
      'ladePersonenDruck',
      'loadPassListeDruck',
      'loadPersonDruck',
      'loadRegistrierlisteDruck',
    ]);
    const abfragen = loggedQueries(dateien, lader);
    // Drei `fetchQuery` der Erfassung, das geteilte Detail und sechs Druckseiten.
    expect(abfragen.length).toBeGreaterThanOrEqual(10);
    expect(abfragen.filter((a) => !isManualOnly(a.key))).toEqual([]);
  });

  it('jeder Druck-Schnappschuss steht im Register, und keiner davon ist live', () => {
    const druck = Object.entries(EINSATZ_KEYS).filter(([name]) => name.endsWith('Druck'));
    expect(druck.length).toBeGreaterThanOrEqual(12);
    expect(MANUAL_ONLY_KEYS).toEqual(expect.arrayContaining(druck.map(([, prefix]) => prefix)));
    expect(NICHT_LIVE_KEYS).toEqual(expect.arrayContaining([...MANUAL_ONLY_KEYS]));
  });

  it('bemerkt eine neue Abfrage unter einem anderen Key, auch durch eine Hülle', () => {
    const quellen: [string, string][] = [
      [
        '/src/api/neu.ts',
        'export function readPerson(e: number, p: number) { return apiGet(`/api/incidents/${e}/persons/${p}`); }' +
          'export function readZeile(e: number, p: number) { return apiGet(`/api/incidents/${e}/persons/${p}/row`); }',
      ],
      [
        '/src/pages/Neu.tsx',
        "import { readPerson } from '../api/neu';\n" +
          'async function loadAlles() { return [await readPerson(1, 2)]; }\n' +
          'export function Neu() {\n' +
          '  useQuery({ queryKey: einsatzKeys.personen(1), queryFn: () => readPerson(1, 2) });\n' +
          '  useQuery({ queryKey: einsatzKeys.uhs(1), queryFn: loadAlles });\n' +
          '  useQuery({ queryKey: einsatzKeys.person(1, 2), queryFn: () => readPerson(1, 2) });\n' +
          '  useQuery({ queryKey: einsatzKeys.tiere(1), queryFn: () => readZeile(1, 2) });\n' +
          '}\n',
      ],
    ];
    const lader = loggedLoaders(quellen);
    expect([...lader]).toEqual(['readPerson']);
    const abfragen = loggedQueries(quellen, lader);
    expect(abfragen.map((a) => a.key)).toEqual(['personen', 'uhs', 'person']);
    expect(abfragen.filter((a) => !isManualOnly(a.key)).map((a) => a.ort)).toEqual([
      '/src/pages/Neu.tsx:4',
      '/src/pages/Neu.tsx:5',
    ]);
  });
});

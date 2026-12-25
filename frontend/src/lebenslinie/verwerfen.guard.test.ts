import { describe, expect, it } from 'vitest';
import { lineOf, parseSource, walk, type AstNode } from '../lib/sourceAst';

/**
 * Wächter „Gespeichertes kommt nicht wieder“ (`lebenslinie/AGENTS.md`, `bausteine/akteEntwurf.ts`).
 *
 * `mutate(x, { onSuccess: () => verwerfen() })` läuft nicht, wenn die Akte vor der Antwort zuging:
 * Verborgen meldet `Activity` das Bauteil bei TanStack ab, und Rückrufe am einzelnen Aufruf gelten
 * nur für angemeldete. Das Gespeicherte stünde beim nächsten „Neu“ wieder da und ginge ein zweites
 * Mal hinaus. Rückrufe mit `verwerfen` stehen deshalb nur in einem Haken (`useMutation({ … })` oder
 * ein eigener `use…`), oder es folgt auf `await mutateAsync(…)`.
 *
 * Gesucht wird unabhängig vom Namen der Funktion (`const { mutate: save } = …`), auch über eine
 * Hilfsfunktion derselben Datei. Grenze: Optionen, die erst über eine Variable oder aus einer
 * anderen Datei kommen, fallen nicht auf.
 */
const RUECKRUFE = new Set(['onSuccess', 'onSettled', 'onError']);

/** Name eines Bezeichners oder der letzte Teil von `a.b.c`. */
function nameOf(knoten: AstNode | null | undefined): string {
  if (knoten?.type === 'Identifier') return knoten.name as string;
  if (knoten?.type === 'MemberExpression') return nameOf(knoten.property as AstNode);
  return '';
}

function hasName(wurzel: AstNode, namen: ReadonlySet<string>): boolean {
  let gefunden = false;
  walk(wurzel, (k) => {
    if (k.type === 'Identifier' && namen.has(k.name as string)) gefunden = true;
    return !gefunden;
  });
  return gefunden;
}

/** `verwerfen` und die Funktionen der Datei, die es rufen. */
function verwerfende(programm: AstNode): ReadonlySet<string> {
  const namen = new Set(['verwerfen']);
  walk(programm, (k) => {
    const wert =
      k.type === 'FunctionDeclaration'
        ? k
        : k.type === 'VariableDeclarator'
          ? (k.init as AstNode | null)
          : null;
    if (wert && /Function/.test(wert.type) && hasName(wert.body as AstNode, new Set(['verwerfen'])))
      namen.add(nameOf(k.id as AstNode));
  });
  return namen;
}

/** Verstöße einer Datei als `pfad:zeile`. */
function pruefe(pfad: string, text: string): string[] {
  const programm = parseSource(pfad, text);
  const namen = verwerfende(programm);
  const funde: string[] = [];
  walk(programm, (k) => {
    if (k.type !== 'CallExpression' || /^use[A-Z]/.test(nameOf(k.callee as AstNode))) return;
    for (const argument of k.arguments as AstNode[]) {
      if (argument.type !== 'ObjectExpression') continue;
      for (const p of argument.properties as AstNode[])
        if (
          p.type === 'Property' &&
          RUECKRUFE.has(nameOf(p.key as AstNode)) &&
          hasName(p.value as AstNode, namen)
        )
          funde.push(`${pfad}:${lineOf(text, p.start)}`);
    }
  });
  return funde;
}

// Das Glob bleibt HIER, sonst landete bei einem versehentlichen Produktiv-Import der Quelltext im
// App-Bundle.
const quellen = Object.entries(
  import.meta.glob<string>(['/src/lebenslinie/**/*.{ts,tsx}', '!/src/**/*.guard.test.ts'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
);

describe('verwerfen hängt nie am einzelnen Aufruf', () => {
  it('im ganzen Ordner, auch in den Tests', () => {
    expect(quellen.map(([pfad]) => pfad)).toContain('/src/lebenslinie/bausteine/akteEntwurf.ts');
    expect(quellen.flatMap(([pfad, text]) => pruefe(pfad, text))).toEqual([]);
  });

  it.each([
    'mutate(x, { onSuccess: () => verwerfen() });',
    'speichern.mutate(x, { onSettled: () => { verwerfen(() => open(y)); } });',
    'void speichern.mutateAsync(x, { onSuccess: entwurf.verwerfen });',
    'const { mutate: save } = useMutation(); save(x, { onSuccess: verwerfen });',
    'const fertig = () => verwerfen(); mutate(x, { onSuccess: fertig });',
    'function fertig() { verwerfen(); } mutate(x, { onSuccess: () => fertig() });',
  ])('meldet: %s', (text) => {
    expect(pruefe('Probe.tsx', text)).toEqual(['Probe.tsx:1']);
  });

  it.each([
    'useMutation({ mutationFn, onSuccess: () => verwerfen() });',
    'useCreateEinheit({ onSuccess: () => verwerfen() });',
    'async () => { await mutateAsync(x); verwerfen(); };',
    'mutate(x, { onError: () => melde() });',
  ])('lässt stehen: %s', (text) => {
    expect(pruefe('Probe.tsx', text)).toEqual([]);
  });
});

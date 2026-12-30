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
 * Gesucht wird unabhängig vom Namen: der von `mutate` (`const { mutate: save } = …`), der von
 * `verwerfen` (`const { verwerfen: raus } = …`), auch über Hilfsfunktionen derselben Datei, die es
 * rufen oder ihr eigenes Argument als Rückruf weitergeben (`save(x, () => verwerfen())`). Grenze:
 * Nicht auffallen Optionen aus einer Variablen und Rückrufe, die als Argument oder Prop in eine
 * andere Datei gehen und erst dort in die Optionen kommen.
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

interface Funktion {
  name: string;
  /** Die Funktion selbst, auch aus `useCallback(…)`. */
  knoten: AstNode;
}

function funktionenVon(programm: AstNode): Funktion[] {
  const funktionen: Funktion[] = [];
  walk(programm, (k) => {
    if (k.type !== 'FunctionDeclaration' && k.type !== 'VariableDeclarator') return;
    let knoten = k.type === 'VariableDeclarator' ? (k.init as AstNode | null) : k;
    if (knoten?.type === 'CallExpression' && nameOf(knoten.callee as AstNode) === 'useCallback')
      knoten = (knoten.arguments as AstNode[])[0];
    if (knoten && /Function/.test(knoten.type))
      funktionen.push({ name: nameOf(k.id as AstNode), knoten });
  });
  return funktionen;
}

/** `verwerfen`, seine anderen Namen in der Datei und die Funktionen, die es rufen. */
function verwerfende(programm: AstNode, funktionen: Funktion[]): ReadonlySet<string> {
  const namen = new Set(['verwerfen']);
  for (let vorher = 0; vorher !== namen.size;) {
    vorher = namen.size;
    walk(programm, (k) => {
      if (k.type === 'VariableDeclarator' && namen.has(nameOf(k.init as AstNode | null)))
        namen.add(nameOf(k.id as AstNode));
      if (k.type === 'ObjectPattern')
        for (const p of k.properties as AstNode[])
          if (p.type === 'Property' && nameOf(p.key as AstNode) === 'verwerfen')
            namen.add(nameOf(p.value as AstNode));
    });
    for (const { name, knoten } of funktionen)
      if (hasName(knoten.body as AstNode, namen)) namen.add(name);
  }
  namen.delete('');
  return namen;
}

/** Die Werte von `onSuccess` und den anderen in den Optionen eines Aufrufs, der kein Haken ist. */
function rueckrufeVon(k: AstNode): AstNode[] {
  if (k.type !== 'CallExpression' || /^use[A-Z]/.test(nameOf(k.callee as AstNode))) return [];
  return (k.arguments as AstNode[])
    .filter((argument) => argument.type === 'ObjectExpression')
    .flatMap((argument) => argument.properties as AstNode[])
    .filter((p) => p.type === 'Property' && RUECKRUFE.has(nameOf(p.key as AstNode)));
}

/** Funktionen, die ein Argument als Rückruf weitergeben: Name und dessen Stelle. */
function weitergebende(funktionen: Funktion[]): Map<string, number[]> {
  const stellen = new Map<string, number[]>();
  for (const { name, knoten } of funktionen) {
    const rueckrufe: AstNode[] = [];
    walk(knoten.body as AstNode, (k) => void rueckrufe.push(...rueckrufeVon(k)));
    const parameter = (knoten.params as AstNode[]).map(nameOf);
    const weiter = parameter.flatMap((p, i) =>
      p !== '' && rueckrufe.some((r) => hasName(r.value as AstNode, new Set([p]))) ? [i] : [],
    );
    if (weiter.length > 0) stellen.set(name, weiter);
  }
  return stellen;
}

/** Verstöße einer Datei als `pfad:zeile`. */
function pruefe(pfad: string, text: string): string[] {
  const programm = parseSource(pfad, text);
  const funktionen = funktionenVon(programm);
  const namen = verwerfende(programm, funktionen);
  const stellen = weitergebende(funktionen);
  const funde: string[] = [];
  walk(programm, (k) => {
    const argumente = (k.type === 'CallExpression' ? k.arguments : []) as AstNode[];
    const weitergegeben = (stellen.get(nameOf(k.callee as AstNode)) ?? [])
      .map((i) => argumente[i])
      .filter((argument) => argument !== undefined);
    for (const knoten of [...rueckrufeVon(k).map((p) => p.value as AstNode), ...weitergegeben])
      if (hasName(knoten, namen)) funde.push(`${pfad}:${lineOf(text, knoten.start)}`);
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
    'const { verwerfen: raus } = useAkteEntwurf(); mutate(x, { onSuccess: () => raus() });',
    'const raus = entwurf.verwerfen; mutate(x, { onSuccess: raus });',
    'const raus = verwerfen; const fertig = () => raus(); mutate(x, { onSuccess: fertig });',
    'const fertig = useCallback(() => verwerfen(), []); mutate(x, { onSuccess: fertig });',
    'const save = (x, danach) => mutate(x, { onSuccess: danach }); save(x, () => verwerfen());',
    'function save(danach) { mutate(x, { onSuccess: () => danach() }); } save(verwerfen);',
  ])('meldet: %s', (text) => {
    expect(pruefe('Probe.tsx', text)).toEqual(['Probe.tsx:1']);
  });

  it.each([
    'useMutation({ mutationFn, onSuccess: () => verwerfen() });',
    'useCreateEinheit({ onSuccess: () => verwerfen() });',
    'async () => { await mutateAsync(x); verwerfen(); };',
    'mutate(x, { onError: () => melde() });',
    'const { verwerfen: raus } = useAkteEntwurf(); useMutation({ onSuccess: () => raus() });',
    'const save = (x, danach) => mutate(x, { onError: danach }); save(x, () => melde());',
    'const save = (weiter) => { mutate(x, { onError: melde }); weiter(); }; save(verwerfen);',
  ])('lässt stehen: %s', (text) => {
    expect(pruefe('Probe.tsx', text)).toEqual([]);
  });
});

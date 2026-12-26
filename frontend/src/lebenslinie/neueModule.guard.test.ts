import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { modulAusPfad } from '../einsatz/modulRegistry';
import { parseSource, staticText, walk, type AstNode } from '../lib/sourceAst';
import { NEUE_MODULE } from './rahmen/navigation';

/**
 * WÄCHTER: Wer `Seite` rendert, steht in `NEUE_MODULE` (`rahmen/navigation.ts`), und wer dort steht,
 * rendert sie. Ohne den Eintrag begänne die Seite nachts in Dämmerung, mit einem falschen zeigte der
 * Rahmen einer alten Seite das Licht der neuen.
 *
 * Gelesen werden die Routen unter `/einsaetze/:id` in `App.tsx` (`MODUL_ELEMENTE` und `<Route>`), von
 * dort jeder Import, auch `import()`. Grenze: Ein Modul zählt schon, wenn es eine Datei importiert, die
 * `Seite` rendert, auch ohne sie zu zeigen.
 */
// Das Glob bleibt HIER, sonst landete bei einem versehentlichen Produktiv-Import der Quelltext im
// App-Bundle.
const quellen = import.meta.glob<string>(
  ['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/test/**'],
  { query: '?raw', import: 'default', eager: true },
);

const APP = '/src/App.tsx';
const BAUSTEINE = '/src/lebenslinie/bausteine';

function resolveZiel(dateien: Record<string, string>, pfad: string, quelle: string) {
  const ziel = posix.join(posix.dirname(pfad), quelle);
  return [ziel, `${ziel}.tsx`, `${ziel}.ts`, `${ziel}/index.ts`].find((p) => p in dateien);
}

const jsxName = (knoten: AstNode): string =>
  ((knoten.openingElement as AstNode).name as AstNode).name as string;

/** Importe einer Datei (Name am Ort → Datei) und die Komponenten, die sie rendert. */
function readDatei(dateien: Record<string, string>, pfad: string) {
  const ziele = new Set<string>();
  const herkunft = new Map<string, string>();
  const gerendert = new Set<string>();
  walk(parseSource(pfad, dateien[pfad]), (k) => {
    if (k.type === 'JSXElement') gerendert.add(jsxName(k));
    if (k.importKind === 'type' || k.exportKind === 'type') return false;
    if (!/^(Import(Declaration|Expression)|Export(Named|All)Declaration)$/.test(k.type)) return;
    const quelle = staticText(k.source as AstNode | null);
    const ziel = quelle?.startsWith('.') && resolveZiel(dateien, pfad, quelle);
    if (!ziel) return;
    ziele.add(ziel);
    if (k.type === 'ImportDeclaration')
      for (const s of k.specifiers as AstNode[])
        herkunft.set((s.local as AstNode).name as string, ziel);
  });
  return { ziele, herkunft, gerendert };
}

/** Module, deren Route eine Datei erreicht, die `Seite` aus den Bausteinen rendert. */
function findNeueModule(dateien: Record<string, string>): Set<string> {
  const isNeueSeite = (pfad: string) => {
    if (!/<Seite\b/.test(dateien[pfad]) || pfad.startsWith(BAUSTEINE)) return false;
    const { herkunft, gerendert } = readDatei(dateien, pfad);
    return gerendert.has('Seite') && !!herkunft.get('Seite')?.startsWith(BAUSTEINE);
  };
  const neue = new Set(Object.keys(dateien).filter(isNeueSeite));
  if (neue.size === 0) return new Set();
  // Fast jedes Modul erreicht dieselben Dateien: jede nur einmal zerlegen.
  const gelesen = new Map<string, Set<string>>();
  const readZiele = (pfad: string) => {
    const ziele = gelesen.get(pfad) ?? readDatei(dateien, pfad).ziele;
    gelesen.set(pfad, ziele);
    return ziele;
  };

  const module = new Set<string>();
  for (const { modul, datei } of readRouten(dateien)) {
    const offen = [datei];
    const besucht = new Set(offen);
    for (let pfad = offen.pop(); pfad; pfad = offen.pop()) {
      if (neue.has(pfad)) module.add(modul);
      for (const ziel of readZiele(pfad))
        if (!besucht.has(ziel) && !ziel.startsWith(BAUSTEINE)) {
          besucht.add(ziel);
          offen.push(ziel);
        }
    }
  }
  return module;
}

/** Je Modul die Dateien der Komponenten an seinen Routen, aus `App.tsx`. */
function readRouten(dateien: Record<string, string>): { modul: string; datei: string }[] {
  const dateiVon = new Map(readDatei(dateien, APP).herkunft);
  const routen: { modul: string; datei: string }[] = [];
  const addAlle = (modul: string, wurzel: AstNode) =>
    walk(wurzel, (k) => {
      const datei = k.type === 'JSXElement' && dateiVon.get(jsxName(k));
      if (datei) routen.push({ modul, datei });
    });
  const besuche = (k: AstNode) => {
    if (k.type !== 'VariableDeclarator') return;
    const name = (k.id as AstNode).name as string;
    // `const X = lazy(() => import('./X'))`
    walk(k, (teil) => {
      if (teil.type !== 'ImportExpression') return;
      const ziel = resolveZiel(dateien, APP, staticText(teil.source as AstNode) ?? '');
      if (ziel) dateiVon.set(name, ziel);
    });
  };
  const baum = parseSource(APP, dateien[APP]);
  walk(baum, besuche);
  walk(baum, (k) => {
    if (k.type === 'VariableDeclarator' && (k.id as AstNode).name === 'MODUL_ELEMENTE')
      for (const p of (k.init as AstNode).properties as AstNode[]) {
        const key = p.key as AstNode;
        addAlle(staticText(key) ?? (key.name as string), p.value as AstNode);
      }
    if (k.type !== 'JSXElement' || jsxName(k) !== 'Route') return;
    const attribute = (k.openingElement as AstNode).attributes as AstNode[];
    const attribut = (name: string) =>
      attribute.find((a) => (a.name as AstNode | undefined)?.name === name)?.value as
        AstNode | undefined;
    const modul = modulAusPfad(`/einsaetze/1/${staticText(attribut('path')) ?? ''}`)?.key;
    const element = attribut('element');
    if (modul && element) addAlle(modul, element);
  });
  return routen;
}

describe('NEUE_MODULE', () => {
  it('nennt genau die Module, die `Seite` rendern', () => {
    expect([...NEUE_MODULE].sort()).toEqual([...findNeueModule(quellen)].sort());
  });

  it('liest die Routen aus App.tsx überhaupt', () => {
    const routen = readRouten(quellen);
    expect(routen).toContainEqual({ modul: 'etb', datei: '/src/pages/EtbPage.tsx' });
    expect(routen).toContainEqual({ modul: 'lagekarte', datei: '/src/pages/LagekartePage.tsx' });
    expect(routen).toContainEqual({
      modul: 'schaeden',
      datei: '/src/pages/SchaedenDetailPage.tsx',
    });
  });

  it('findet eine neue Seite direkt, nachgeladen und in einer Unterroute', () => {
    const seite = "import { Seite } from '../lebenslinie/bausteine';\nconst X = () => <Seite />;";
    const dateien = {
      [APP]: `
        import EtbPage from './pages/EtbPage';
        import Alt from './pages/Alt';
        import TierDetail from './pages/TierDetail';
        const Karte = lazy(() => import('./pages/Karte'));
        const MODUL_ELEMENTE = { etb: <EtbPage />, chat: <Alt />, lagekarte: <Suspense><Karte /></Suspense> };
        const r = <Route path="tiere/:tierId" element={<TierDetail />} />;`,
      '/src/lebenslinie/bausteine/index.ts': '',
      '/src/pages/EtbPage.tsx': "export { X } from './EtbInhalt';",
      '/src/pages/EtbInhalt.tsx': seite,
      '/src/pages/Karte.tsx': seite,
      '/src/pages/TierDetail.tsx': seite,
      // Eine eigene Komponente gleichen Namens ist keine neue Seite.
      '/src/pages/Alt.tsx': 'const Seite = () => null;\nconst X = () => <Seite />;',
    };
    expect([...findNeueModule(dateien)].sort()).toEqual(['etb', 'lagekarte', 'tiere']);
  });
});

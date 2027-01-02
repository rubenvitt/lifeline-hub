import { describe, expect, it } from 'vitest';
import { type AstNode, parseSource, staticText, walk, lineOf } from '../lib/sourceAst';
import { SCHNELLAKTIONEN, type SchnellaktionParameter } from './befehle';
import { modulRegistry, modulZielRoute } from '../einsatz/modulRegistry';
import {
  einsatzModulPfad,
  parseFahrzeugeAnsicht,
  parseZeichnenAuftrag,
} from '../routing/deeplinks';
import { zeichenAuftragZuEntwurf } from '../pages/lagekarte/zeichenAuftrag';

/**
 * Guard: die Schnellaktionen der Kommandopalette zeigen auf ein fertiges Modul der Registry und
 * auf Seiten, die den Auftrag ihres Ziels WIRKLICH lesen. Eine Schnellaktion ins Leere macht keinen
 * Test rot: die Zielseite ignoriert den Parameter, und die Person steht auf einer Liste statt in
 * der Erfassung.
 *
 * Drei Aktionsarten, je nach dem Parameter, den der Eintrag deklariert (LFH-825): `neu`
 * (Erfassung, `?neu=1`), `zeichnen` (Zeichenmodus der Lagekarte, `?zeichnen=<zonentyp>`) und
 * `ansicht` (eine Ansicht des Moduls, `?ansicht=tableau`, y3zh5ymv D4). Ziel und Deckung werden JE
 * PARAMETER geprüft; ein `neu`-Leser deckt keine Zeichen-Aktion.
 *
 * Erkennung per TS-AST (Muster `api/queryKeyScan.ts`): ein Grep auf `neu=1` träfe auch Kommentare
 * und Builder. Die Deckung ist eine ZUORDNUNG, kein Zählvergleich: je Eintrag muss es einen Leser
 * SEINES Parameters in einer Datei SEINES Trägermoduls geben, zugeordnet über den DATEINAMEN
 * (`PersonenPage.tsx` → `personen`, `LagekartePage.tsx` → `lagekarte`, gegen Schlüssel und Route
 * des Registry-Eintrags).
 *
 * ── WAS DIESER GUARD NICHT SIEHT ──
 *
 *  1. ER LÖST KEINE ROUTEN AUF. Dass die Datei mit dem Leser unter dem Zielpfad hängt, trägt der
 *     Literal-Pin in `befehle.test.ts` (UHS-Listenroute).
 *  2. INDIREKTION, und das ist eine FALLE: erfasst wird `X.get('<parameter>')` /
 *     `X.has('<parameter>')` und ein Hook `useAdress…('<parameter>', …)` (LLH-1826) mit dem
 *     Schlüssel als LITERAL. Hinter einer Konstante oder einem Helfer wird der Guard ROT, obwohl
 *     der Deeplink funktioniert. Wer das ändern will, ändert den Scanner, nicht die Seite.
 *  3. OB DER LESER DEN PARAMETER VERWERTET; ein toter Zweig zählt mit.
 *  4. TESTDATEIEN werden gar nicht gescannt.
 *  5. DIE ZUORDNUNG HÄNGT AM DATEINAMEN; ein Leser ohne passenden Registry-Eintrag wird gemeldet,
 *     nicht zugeordnet. Ausgenommen sind die Parser in {@link PARSER_DATEIEN}: sie lesen den
 *     Parameter für die Seiten, sind aber selbst keine.
 *
 * SEITEN MIT ANDEREM NAMEN ALS IHR MODUL: Funkplan und Kommunikationsplan zählen zum
 * Fernmeldewesen (LLH-1180, {@link SEITE_MODUL}). Das Informationstelefon ist seit i6k6mzed ein
 * eigenes Modul (`InfotelefonPage.tsx` → `infotelefon`, design.md D3), die Lagebesprechung seit
 * LLH-1111. Den Stab samt Pressearbeit gibt es nicht mehr (i6k6mzed, design.md D1).
 */

/** Eine Fundstelle `X.get('<parameter>')` / `X.has('<parameter>')`. */
interface Leser {
  pfad: string;
  /** 1-basiert, wie in Editor-/Guard-Meldungen üblich. */
  zeile: number;
}

/**
 * Findet die Stellen, an denen ein Suchparameter namens `parameter` gelesen wird: CallExpression
 * mit PropertyAccess auf `get`/`has` und dem String-Literal `parameter` als erstem Argument. Ohne
 * Typprüfung des Empfängers (das bräuchte das Typprogramm); der Selbstbeweis unten misst, was das
 * Prädikat trennt.
 */
export function findeLeser(pfad: string, quelltext: string, parameter: string): Leser[] {
  const funde: Leser[] = [];
  walk(parseSource(pfad, quelltext), (knoten) => {
    if (knoten.type !== 'CallExpression') return;
    const callee = knoten.callee as AstNode;
    const erstes = staticText((knoten.arguments as AstNode[])[0]);
    const eigenschaft = callee.property as AstNode | undefined;
    if (
      callee.type === 'MemberExpression' &&
      !callee.computed &&
      eigenschaft?.type === 'Identifier' &&
      (eigenschaft.name === 'get' || eigenschaft.name === 'has') &&
      erstes === parameter
    ) {
      funde.push({ pfad, zeile: lineOf(quelltext, knoten.start) });
    }
    // Ein Hook der Adresse (`routing/useAdressWert.ts`, LLH-1826) mit dem Schlüssel als Literal.
    if (
      callee.type === 'Identifier' &&
      (callee.name as string).startsWith('useAdress') &&
      erstes === parameter
    ) {
      funde.push({ pfad, zeile: lineOf(quelltext, knoten.start) });
    }
  });
  return funde;
}

/**
 * Was ein Ziel je Parameter tragen muss. Exhaustiv: eine neue Aktionsart bricht den Typcheck,
 * statt ungeprüft durchzugehen. Die Zeichen-Aktion muss einen Auftrag tragen, den die Lagekarte
 * wirklich in einen Zeichenmodus übersetzt — nicht nur einen syntaktisch gültigen.
 */
const ZIEL_TRAEGT: Record<SchnellaktionParameter, (wert: string | null) => boolean> = {
  neu: (wert) => wert === '1',
  zeichnen: (wert) => {
    const auftrag = parseZeichnenAuftrag(wert);
    return auftrag != null && zeichenAuftragZuEntwurf(auftrag) != null;
  },
  // Eine Ansichts-Aktion gibt es bisher nur bei den Fahrzeugen (FMS-Tableau). Eine weitere bringt
  // den Parser ihres Moduls hier mit.
  ansicht: (wert) =>
    wert != null && parseFahrzeugeAnsicht(new URLSearchParams({ ansicht: wert })) != null,
};

/**
 * Dateien, die einen Schnellaktions-Parameter für die Seiten auswerten, ohne selbst eine Seite zu
 * sein (`parseFahrzeugeAnsicht` u. a. lesen `ansicht`). Sie zählen nicht als Leser.
 */
const PARSER_DATEIEN: ReadonlySet<string> = new Set(['/src/routing/deeplinks.ts']);

// Das Glob bleibt HIER im Guard, sonst landete der Quelltext des Frontends im App-Bundle.
const dateien = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** `.typetest.ts` zählt mit: es endet NICHT auf `.test.ts`. */
const istTestdatei = (pfad: string): boolean => /\.(type)?test\.tsx?$/.test(pfad);

const QUELLEN = Object.entries(dateien).filter(([pfad]) => !istTestdatei(pfad));

/** Die Parameter, die die Tabelle tatsächlich benutzt — nur für sie gibt es Leser zu prüfen. */
const PARAMETER = [...new Set(SCHNELLAKTIONEN.map((a) => a.parameter))];

const LESER = new Map<SchnellaktionParameter, Leser[]>(
  PARAMETER.map((p) => [
    p,
    QUELLEN.filter(([pfad]) => !PARSER_DATEIEN.has(pfad)).flatMap(([pfad, inhalt]) =>
      findeLeser(pfad, inhalt, p),
    ),
  ]),
);

/** Vergleichsform für die Dateiname-↔-Registry-Zuordnung: nur Buchstaben und Ziffern. */
const normal = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Basisname einer Datei in Vergleichsform, ohne Endung und ohne `Page` (`FunkplanPage.tsx` → `funkplan`). */
const fileBase = (pfad: string): string =>
  normal((pfad.split('/').pop() ?? '').replace(/\.tsx?$/, '')).replace(/page$/, '');

/** Seiten, deren Dateiname nicht ihr Modul nennt (Vergleichsform) → das Modul, das sie trägt. */
const SEITE_MODUL: ReadonlyMap<string, string> = new Map([
  ['funkplan', 'fernmeldewesen'],
  ['kommunikationsplan', 'fernmeldewesen'],
  // Unterseite einer Betreuungsstelle; liest seit LLH-1826 ihre Ansicht aus `?ansicht=`.
  ['unterkunftplanen', 'betreuung'],
  // Weiche der Kräfteübersicht (LLH-2543): liest `?ansicht=` für Tafel oder Personen.
  ['kraefteseite', 'kraefteuebersicht'],
  // Im neuen Rahmen: Tafel oder eine der alten Ansichten (`isAlteKraefteAnsicht`).
  ['kraefteweiche', 'kraefteuebersicht'],
  // Neue Seite der Meldungen, auch mit der Sicht „Lage“: `?neu=1` öffnet das Formular im Platz.
  ['useerfassen', 'meldungen'],
  // Neue Seite der Aufträge und Befehle, ebenso.
  ['useerteilen', 'auftraege'],
  // Neue Seite des Tagebuchs: `?neu=1` öffnet „Eintragen“ im Rahmen.
  ['useneuauftrag', 'etb'],
  // Neue Liste der Betroffenen: Weiche, Adresse und `?neu=1`, das die Maske öffnet.
  ['betroffeneweiche', 'personen'],
  ['usebetroffeneadresse', 'personen'],
  ['usebetroffeneerfassen', 'personen'],
]);

/**
 * Modulschlüssel zu einer Leser-Datei über ihren Dateinamen (`pages/PersonenPage.tsx` →
 * `personen`). Verglichen gegen Schlüssel UND Route, weil beide auseinanderfallen können
 * (`gefahrenzonen` hat die Route `gefahren`).
 */
export function modulZuLeserDatei(pfad: string): string[] {
  const basis = fileBase(pfad);
  if (!basis) return [];
  const seitenModul = SEITE_MODUL.get(basis);
  if (seitenModul) return [seitenModul];
  return modulRegistry
    .filter((m) => [m.key, m.route, modulZielRoute(m)].some((s) => normal(s) === basis))
    .map((m) => m.key);
}

/** Je Parameter: Modulschlüssel → Leser-Dateien dieses Moduls. */
const LESER_MODULE = new Map<SchnellaktionParameter, Map<string, string[]>>();
for (const [p, leser] of LESER) {
  const module = new Map<string, string[]>();
  for (const l of leser) {
    for (const key of modulZuLeserDatei(l.pfad)) {
      module.set(key, [...(module.get(key) ?? []), l.pfad]);
    }
  }
  LESER_MODULE.set(p, module);
}

const zeige = (l: Leser): string => `${l.pfad}:${l.zeile}`;

/**
 * LEERLAUF-SCHUTZ: über einer leeren Tabelle wäre die Deckung trivial wahr, über einer leeren
 * Fundmenge trivial falsch; beide Enden werden festgenagelt.
 */
describe('Schnellaktionen-Guard: der Scan läuft überhaupt', () => {
  it('scannt die Quellen und findet Leser', () => {
    expect(Object.keys(dateien).length).toBeGreaterThan(200);
    // Beide Aktionsarten sind in Gebrauch; fiele eine weg, prüfte der Guard sie still nicht mehr.
    expect([...PARAMETER].sort()).toEqual(['ansicht', 'neu', 'zeichnen']);
    for (const p of PARAMETER) {
      expect(
        LESER.get(p)!.length,
        `kein einziger \`?${p}\`-Leser gefunden — Glob oder Prädikat kaputt`,
      ).toBeGreaterThan(0);
    }
    expect(
      SCHNELLAKTIONEN.length,
      'leere Schnellaktions-Tabelle macht jede Aussage unten trivial',
    ).toBeGreaterThan(0);
  });

  /**
   * SELBSTBEWEIS: die Trennschärfe gegen Kommentar, Text und fremden Schlüssel ist der Grund für
   * den AST.
   */
  it('findet den echten Aufruf und NICHT Kommentar, Text oder fremden Schlüssel', () => {
    const quelle = `
      // Schnellaktion: ?neu=1 öffnet die Erfassung, ?zeichnen=gefahrengebiet den Zeichenmodus
      /* auch hier steht searchParams.get('neu') nur als Prosa */
      const a = "neu=1";
      const b = params.get('person');
      const c = params.get("neu");
      const d = suchparameter
        .has('neu');
      const e = searchParams.get('zeichnen');
      const f = "zeichnen=gefahrengebiet";
    `;
    expect(findeLeser('/src/synthetisch.ts', quelle, 'neu').map((l) => l.zeile)).toEqual([6, 7]);
    // Ein `neu`-Leser deckt keine Zeichen-Aktion und umgekehrt.
    expect(findeLeser('/src/synthetisch.ts', quelle, 'zeichnen').map((l) => l.zeile)).toEqual([9]);
  });

  /** Seit LLH-1826 liest eine Seite ihre Ansicht über die Hooks aus `routing/useAdressWert.ts`. */
  it('zählt einen Hook der Adresse mit dem Schlüssel als Literal als Leser (LLH-1826)', () => {
    const quelle = `
      const [a] = useAdressWert('ansicht', ERLAUBT, 'liste');
      const [b] = useAdressWertNachRueckfrage('ansicht', ERLAUBT, 'liste', frage);
      const [c] = useAdressWert('sicht', ERLAUBT, 'offen');
      const d = irgendwas('ansicht');
    `;
    expect(findeLeser('/src/synthetisch.ts', quelle, 'ansicht').map((l) => l.zeile)).toEqual([
      2, 3,
    ]);
  });

  it('ordnet Seiten mit anderem Namen ihrem Modul zu (LLH-1180, i6k6mzed)', () => {
    expect(modulZuLeserDatei('/src/pages/FunkplanPage.tsx')).toEqual(['fernmeldewesen']);
    expect(modulZuLeserDatei('/src/pages/KommunikationsplanPage.tsx')).toEqual(['fernmeldewesen']);
    // Das Informationstelefon ist ein eigenes Modul (i6k6mzed, design.md D3).
    expect(modulZuLeserDatei('/src/pages/InfotelefonPage.tsx')).toEqual(['infotelefon']);
    // Den Stab gibt es nicht mehr: eine Seite dieses Namens gehörte keinem Modul.
    expect(modulZuLeserDatei('/src/pages/StabPage.tsx')).toEqual([]);
  });

  it('prüft das Ziel je Parameter', () => {
    expect(ZIEL_TRAEGT.neu('1')).toBe(true);
    expect(ZIEL_TRAEGT.neu(null)).toBe(false);
    expect(ZIEL_TRAEGT.zeichnen('gefahrengebiet')).toBe(true);
    expect(ZIEL_TRAEGT.zeichnen('1')).toBe(false);
    expect(ZIEL_TRAEGT.zeichnen(null)).toBe(false);
    // Syntaktisch gültig, aber nicht zeichenbar: die Karte räumte nur.
    expect(ZIEL_TRAEGT.zeichnen('absperrgrenze:flaeche')).toBe(false);
    expect(ZIEL_TRAEGT.ansicht('tableau')).toBe(true);
    expect(ZIEL_TRAEGT.ansicht('kacheln')).toBe(false);
    expect(ZIEL_TRAEGT.ansicht(null)).toBe(false);
  });
});

describe('Schnellaktionen-Guard: Trägermodul', () => {
  it('nennt je Eintrag ein FERTIGES Modul der Registry', () => {
    for (const a of SCHNELLAKTIONEN) {
      const m = modulRegistry.find((x) => x.key === a.modulKey);
      expect(
        m,
        `Schnellaktion „${a.label}" nennt das unbekannte Modul '${a.modulKey}'`,
      ).toBeDefined();
      // Spiegel des Freigabefilters in `baueBefehle`: ein unfertiges Trägermodul liefert dort keine
      // Schnellaktion.
      expect(
        m!.status,
        `Trägermodul '${a.modulKey}' ist nicht 'fertig' — die Zeile kann nie erscheinen`,
      ).toBe('fertig');
    }
  });
});

describe('Schnellaktionen-Guard: Ziel', () => {
  it('liegt unter dem Modulpfad seines EIGENEN Trägers und trägt den Auftrag seines Parameters', () => {
    const einsatzId = 4711;
    for (const a of SCHNELLAKTIONEN) {
      const m = modulRegistry.find((x) => x.key === a.modulKey)!;
      const basis = einsatzModulPfad(einsatzId, modulZielRoute(m));
      const ziel = a.pfad(einsatzId);
      const [pfadTeil, query = ''] = ziel.split('?');
      expect(
        pfadTeil === basis || pfadTeil.startsWith(`${basis}/`),
        `„${a.label}" zeigt auf ${ziel}, liegt aber nicht unter dem Modulpfad ${basis}`,
      ).toBe(true);
      // Über `URLSearchParams`, damit die Parameterreihenfolge keine Rolle spielt.
      const wert = new URLSearchParams(query).get(a.parameter);
      expect(
        ZIEL_TRAEGT[a.parameter](wert),
        `„${a.label}" (${ziel}) trägt keinen brauchbaren Auftrag ?${a.parameter}= (gelesen: ${wert})`,
      ).toBe(true);
    }
  });
});

describe('Schnellaktionen-Guard: Deckung', () => {
  /** DIE tragende Aussage, eine ZUORDNUNG (siehe Kopfkommentar). */
  it('hat je Eintrag eine Seite seines Trägermoduls, die seinen Parameter wirklich liest', () => {
    for (const a of SCHNELLAKTIONEN) {
      const leser = LESER.get(a.parameter) ?? [];
      const module = LESER_MODULE.get(a.parameter) ?? new Map<string, string[]>();
      expect(
        module.get(a.modulKey) ?? [],
        `Schnellaktion „${a.label}" (${a.pfad(4711)}) zeigt auf das Modul '${a.modulKey}', aber ` +
          `KEINE Seite dieses Ziels liest ?${a.parameter}. Gefundene Leser:\n` +
          `${leser.map(zeige).join('\n')}\n` +
          `Zugeordnet: ${[...module].map(([k, v]) => `${k} ← ${v.join(', ')}`).join(' | ')}`,
      ).not.toHaveLength(0);
    }
  });

  /**
   * Gegenstück: eine Namensdrift schwächte die Zuordnung oben still. Die Umkehrung „jeder Leser
   * gehört zu einer Schnellaktion“ gilt bewusst NICHT: eine Seite darf `?neu=1` lesen, ohne dass
   * die Palette eine Zeile führt.
   */
  it('ordnet jeden gefundenen Leser einem Registry-Modul zu', () => {
    const alle = [...LESER.values()].flat();
    const verwaist = alle.filter((l) => modulZuLeserDatei(l.pfad).length === 0);
    expect(
      verwaist.map(zeige),
      'Diese Dateien lesen einen Schnellaktions-Parameter, ihr Name trifft aber keinen Registry-Eintrag — die ' +
        'Deckungsaussage oben kann sie nicht sehen. Datei umbenennen oder die Zuordnung erweitern.',
    ).toEqual([]);
    const mehrdeutig = alle.filter((l) => modulZuLeserDatei(l.pfad).length > 1);
    expect(mehrdeutig.map(zeige), 'Dateiname trifft mehrere Registry-Einträge').toEqual([]);
  });
});

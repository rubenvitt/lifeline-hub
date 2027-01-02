import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lineOf, parseSource, staticText, walk, type AstNode } from '../lib/sourceAst';

/**
 * Wächter „Importgrenze der Lebenslinie“ (`lebenslinie/AGENTS.md`).
 *
 * Geprüft wird jede `.ts` und `.tsx` unter `lebenslinie/` ohne Tests (`.ts` mit, weil sie sonst
 * alte Teile nur weiterreichen müsste):
 *
 * - `antd` importiert nur `bausteine/`.
 * - Nichts aus `components/`, `pages/` und `theme/tokens`, außer was `UEBERGANG` nennt.
 * - Aus den Fachordnern (`FACHORDNER`) keine `.tsx`, außer was `UEBERGANG` nennt.
 * - `style=` steht nur in `bausteine/`.
 * - Kein Baustein nimmt `style`, `className`, `color` oder `size` als Prop.
 *
 * Grenze: Die Prüfung liest je Datei den Syntaxbaum, keine Typen. Ein `style`, das per Spread
 * ankommt, und ein Prop-Typ, der aus einem anderen Ordner geliehen ist, fallen nicht auf. Die
 * Grenze zu `antd` hält zusätzlich oxlint (`.oxlintrc.json`).
 */

/**
 * Alte Teile, die der neue Ordner vorerst mitbenutzt, je Modul nur mit den genannten Namen
 * (`default` = Vorgabe-Export). Die Liste wird nur begründet länger.
 */
const UEBERGANG: readonly { pfad: string; namen: readonly string[]; grund: string }[] = [
  {
    pfad: 'components/SprungZumInhalt',
    namen: ['sprungzielInhalt'],
    grund: 'Ein Sprunglink für alle Rahmen; jeder markiert sein Ziel mit derselben Marke.',
  },
  {
    pfad: 'components/CommandPaletteTrigger',
    namen: ['default'],
    grund: 'Die Suche bleibt, bis die Sprungpalette neu gebaut ist.',
  },
  {
    pfad: 'components/BenutzerMenu',
    namen: ['default'],
    grund:
      'Das Benutzermenü trägt Konto, Hilfe und Abmelden für beide Rahmen. Entfällt mit dem Menü der eigenen Stelle.',
  },
  {
    pfad: 'components/Kopfleiste',
    namen: ['SyncAnzeige', 'Uhr'],
    grund:
      'Verbindungsstand und Uhr, in beiden Rahmen dieselben; die Kopfleiste selbst bleibt alt. ' +
      'Entfallen mit der Zeile „Ohne Netz“ des neuen Kopfs.',
  },
  {
    pfad: 'components/kopfGrund',
    namen: ['KopfGrundProvider'],
    grund:
      'Sagt den alten Teilen im Kopf, dass er am Tag hell ist. Entfällt mit dem letzten von ihnen.',
  },
  {
    pfad: 'components/instrument/Uebung',
    namen: ['UebungsBand'],
    grund: 'Ein Übungsband für alle Rahmen. Entfällt, wenn der alte Einsatzrahmen entfällt.',
  },
  {
    pfad: 'components/rahmenOben',
    namen: [
      'RAHMEN_RANG',
      'useRahmenObenQuelle',
      'useRahmenObenStapel',
      'setRahmenObenAnteil',
      'readRahmenOben',
      'abonniereRahmenOben',
    ],
    grund:
      'Der Kopf meldet seine Höhe, damit klebende Köpfe alter Seiten unter ihm stehen, die ' +
      'weichende Ortszeile ihren sichtbaren Teil, die Suchzeile des Tagebuchs ihre Höhe. ' +
      'Entfällt mit der letzten alten Seite.',
  },
  {
    pfad: 'components/rahmenUnten',
    namen: ['useRahmenUntenQuelle', 'rahmenUntenPx'],
    grund:
      'Dasselbe für die Leiste der Bereiche am unteren Rand. Entfällt mit der letzten alten Seite.',
  },
  {
    pfad: 'components/useViewport',
    namen: ['isAmHandy', 'useViewport'],
    grund:
      'Eine Quelle für Fensterbreite, Zeiger und die Grenze „am Handy“, die auch alte Seiten ' +
      'brauchen; ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'alarm/useEingangshinweis',
    namen: ['istEingabefeld'],
    grund: 'Eine Antwort, ob gerade jemand tippt, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/stammdatenFeldKern',
    namen: ['baueVorschlagsliste'],
    grund:
      'Reiner Kern: Von, An und die eigene Stelle schlagen dasselbe in derselben Folge vor wie im ETB.',
  },
  {
    pfad: 'components/useMinutenTakt',
    namen: ['useMinutenTakt'],
    grund: 'Ein Takt nach der Uhr des Servers, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/kommunikationsmittel',
    namen: ['mitBetriebsart'],
    grund: 'Wie eine Sprechgruppe heißt, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/verbindungen',
    namen: [
      'alsEingabe',
      'istTelefon',
      'VERBINDUNGSMITTEL_LABEL',
      'VERBINDUNGSMITTEL_OPTIONEN',
      'verbindungsVerweis',
    ],
    grund: 'Womit jemand zu erreichen ist und wie es heißt, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/zeichenGrenze',
    namen: ['grenzeText', 'istZuLang'],
    grund: 'Zählt Zeichen wie der Server, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'pages/lagekarte/taktischesZeichen',
    namen: ['FACHAUFGABE_OPTIONS', 'ORGANISATION_OPTIONS'],
    grund: 'Eine Liste der Fachaufgaben und Organisationen für Karte und Akte. Bleibt.',
  },
  {
    pfad: 'components/nurAnsicht',
    namen: [
      'einsatzRechteGrund',
      'modulSperre',
      'spiegelGrund',
      'zielmodulGrund',
      'fehlendesRechtGrund',
    ],
    grund: 'Ein Wortlaut für jede Sperre in beiden Rahmen, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/useFunkprotokollLauf',
    namen: ['funkprotokollFolge', 'istAmEnde', 'useFunkprotokollLauf'],
    grund:
      'Älteste oben, am Ende beginnen und mitlaufen: ein Lauf für ETB, Infotelefon und den Strom, ' +
      'ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/Fundstellen',
    namen: ['default'],
    grund: 'Markiert, was die Volltextsuche des Servers fand; nur Text und `<mark>`. Bleibt.',
  },
  {
    pfad: 'components/DownloadAnker',
    namen: ['AnhangVerweis'],
    grund:
      'Der Verweis kennt am Spiegel „wird geholt“. Entfällt, wenn der Anhang einen Baustein hat.',
  },
  {
    pfad: 'components/AnhangVorschau',
    namen: ['default', 'AnhangVorschauGruppe'],
    grund:
      'Bild und Großansicht in der App, auch HEIC und am Spiegel. Entfällt mit demselben Baustein.',
  },
  {
    pfad: 'components/useZuflussSchleuse',
    namen: ['useZuflussSchleuse', 'useZuflussSteuerung'],
    grund: 'Hält eine Liste an, solange jemand auf ihr zielt; ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/Datenstand',
    namen: ['gemeinsamerDatenstand'],
    grund: 'Der älteste Teil gilt als Stand der ganzen Seite; nur die Regel. Bleibt.',
  },
  {
    pfad: 'components/druck/useDruckModus',
    namen: ['useDruckModus'],
    grund: 'Auf Papier steht eine alte Seite wie bisher (`BisherigContext`). Bleibt.',
  },
  {
    pfad: 'components/druck/useDrucken',
    namen: ['useDrucken'],
    grund: 'Druckt erst mit geladener Organisation, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/druck/Druckkopf',
    namen: ['default'],
    grund: 'Ein Druckkopf für jedes Papier, am Schirm unsichtbar. Bleibt bis zum neuen Druck.',
  },
  {
    pfad: 'pages/einheit/einheitAnsichtKern',
    namen: ['groupLetzteBesetzung', 'toKraftError'],
    grund: 'Reine Regeln der Einheit, ohne Oberfläche. Ziehen um, wenn die alte Seite geht.',
  },
  {
    pfad: 'pages/einstellungen/HelferAlarmDialog',
    namen: ['default'],
    grund: 'Der Dialog „Helfer alarmieren“, bis die Seite der Helfer neu gebaut ist.',
  },
  {
    pfad: 'components/ungewoehnlichRiegel',
    namen: ['useBestaetigungsRiegel', 'createBestaetigungsRiegel', 'getUngewoehnlichSperre'],
    grund:
      'Riegel gegen Doppelklick und gehaltenes Enter, Kern der `Taste`, und wie lange er hält; ohne Oberfläche.',
  },
  {
    pfad: 'components/ungewoehnlich',
    namen: ['useUngewoehnlich'],
    grund: 'Eine Zeit in der Zukunft fragt einmal nach, wie im Tagebuch; nur die Regel. Bleibt.',
  },
  {
    pfad: 'components/tastaturVersatz',
    namen: ['useTastaturVersatz'],
    grund: 'Was die Bildschirmtastatur verdeckt, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'components/enterVertrag',
    namen: ['enterKeyHintFuer', 'isSendeTaste'],
    grund: 'Ein Enter-Vertrag für alle Erfassungen, Kern des `Feld`; ohne Oberfläche.',
  },
  {
    pfad: 'einsatz/EinsatzInhalt',
    namen: ['default', 'EinsatzNichtGeladen'],
    grund:
      'Die Fläche der Seite mit Laden, Sperre und Fehler, für beide Rahmen. Entfällt mit der letzten alten Seite.',
  },
  {
    pfad: 'einsatz/HelferAlarmLinkAuftrag',
    namen: ['default'],
    grund: 'Öffnet den alten Dialog aus einem Link. Entfällt mit ihm.',
  },
  {
    pfad: 'einsatz/HelferWartenBand',
    namen: ['default'],
    grund: 'Band über der Seite. Entfällt mit dem alten Einsatzrahmen, der es auch zeigt.',
  },
  {
    pfad: 'einsatz/spiegel/SpiegelBand',
    namen: ['default'],
    grund: 'Band über der Seite. Entfällt mit dem alten Einsatzrahmen, der es auch zeigt.',
  },
  {
    pfad: 'instanz/FuehrungHinweisband',
    namen: ['default'],
    grund: 'Band über der Seite. Entfällt mit dem alten Einsatzrahmen, der es auch zeigt.',
  },
  {
    pfad: 'instanz/IosPushHubBand',
    namen: ['default'],
    grund: 'Band über der Seite. Entfällt mit dem alten Einsatzrahmen, der es auch zeigt.',
  },
  {
    pfad: 'auth/AuthContext',
    namen: ['useAuth'],
    grund: 'Wer angemeldet ist, ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'auth/AnmeldungEndetHinweis',
    namen: ['default'],
    grund: 'Weg zum Erneuern der Anmeldung. Entfällt mit dem Menü der eigenen Stelle.',
  },
  {
    pfad: 'erinnerung/ErinnerungAnlegen',
    namen: ['ErinnerungAnlegenProvider'],
    grund:
      'Kürzel und Dialog für Erinnerungen, für beide Rahmen. Entfällt mit der letzten alten Seite.',
  },
  {
    pfad: 'command-palette/CommandPaletteProvider',
    namen: ['CommandPaletteProvider', 'useCommandPalette', 'useTastaturEbene'],
    grund: 'Die Sprungpalette bleibt samt ihren Tastenwegen, bis sie neu gebaut ist.',
  },
  {
    pfad: 'components/listenFenster',
    namen: ['kopfVerlassen', 'LISTEN_MAX_SEITEN', 'useKopfBeimVerlassen', 'zumKopf'],
    grund: 'Wie viele Seiten eine Liste nach hinten behält, eine Regel ohne Oberfläche. Bleibt.',
  },
  {
    pfad: 'meldungen/MeldungFormular',
    namen: ['default'],
    grund:
      'Das Formular tragen auch die alten Seiten, die Gerätehülle und die Lagekarte. Entfällt, wenn ' +
      '„Meldung erfassen“ neu gebaut ist.',
  },
  {
    pfad: 'components/Markdown',
    namen: ['default', 'MarkdownText'],
    grund:
      'Gegliederter Text, Lagebericht und Befehl: ein Umwandler für alle Seiten, ohne rohes HTML. ' +
      'Bleibt, bis die Schreibflächen umziehen.',
  },
  {
    pfad: 'meldungen/AuftragVerknuepfenModal',
    namen: ['*'],
    grund: 'Eine Meldung mit einem Auftrag verknüpfen, bis auch das neu gebaut ist.',
  },
  {
    pfad: 'personen/PersonErfassungModal',
    namen: ['*'],
    grund:
      'Die Maske „Person erfassen“, in der Liste der Betroffenen und aus einer Meldung, bis die Aufnahme neu gebaut ist.',
  },
  {
    pfad: 'personen/AbgleichVorschlagModal',
    namen: ['*'],
    grund: 'Der Dialog „Abgleich vorschlagen“, bis die vermissten Personen neu gebaut sind.',
  },
  {
    pfad: 'pages/fuehrung/offeneVorgaenge',
    namen: [
      'auftragFuerMich',
      'erinnerungFuerMich',
      'meineStelle',
      'MeineStelle',
      'meldungFuerMich',
      'nachforderungFuerMich',
      'sichtAusUrl',
      'VORGANGS_SICHT_PARAM',
      'VorgangsSicht',
    ],
    grund:
      'Was zur eigenen Stelle gehört, entscheidet auf beiden Seiten derselbe Kern ohne Oberfläche.',
  },
  {
    pfad: 'pages/fuehrung/startliste',
    namen: ['startliste', 'startlisteOffen', 'StartPunkt', 'startQuelle'],
    grund: 'Was einem neuen Einsatz fehlt, zählt auf beiden Seiten derselbe Kern ohne Oberfläche.',
  },
  {
    pfad: 'pages/fuehrung/startlisteSpeicher',
    namen: ['isStartlisteAusgeblendet', 'saveStartlisteAusgeblendet'],
    grund: 'Ausgeblendet gilt auf beiden Seiten; Abmelden räumt denselben Eintrag.',
  },
  {
    pfad: 'pages/fuehrung/ueberblickDaten',
    namen: [
      'abschnittGruende',
      'abschnittZeilen',
      'entscheidungenAuswahl',
      'folgeText',
      'ueberblickRechteText',
      'warnstufeKennzahlVon',
    ],
    grund: 'Stärke, Gründe und Warnstufe sind auf beiden Seiten dieselben Zahlen, ohne Oberfläche.',
  },
  {
    pfad: 'pages/gefahren/beurteilung',
    namen: ['UNBESTAETIGT'],
    grund: 'Ein Wort für ein Gebiet, das niemand beurteilt hat.',
  },
  {
    pfad: 'pages/lage-dashboard/fuehrungsZahlen',
    namen: ['auftragsStand', 'erinnerungsStand', 'meldungsStand', 'nachforderungsStand'],
    grund: 'Die Zähler des Servers haben eine Heimat je Zahl.',
  },
  {
    pfad: 'pages/uhs/uhsLage',
    namen: ['belegtePlaetze'],
    grund: 'Welche Plätze einer Hilfsstelle belegt sind, für beide Oberflächen gleich gezählt.',
  },
];

/** Fachordner, die Logik und alte Oberfläche mischen: Frei ist dort nur, was keine `.tsx` ist. */
const FACHORDNER =
  /^(alarm|auth|command-palette|einsatz|erinnerung|hilfe|instanz|meldungen|personen)\//;

const VERBOTENE_PROPS = new Set(['style', 'className', 'color', 'size']);

/** Typen, die die verbotenen Props ungenannt mitbringen. */
const BREITE_PROPS_TYPEN =
  /(HTMLAttributes|HTMLProps|SVGProps|IntrinsicElements|ComponentProps(With(out)?Ref)?)$/;

/** Ziel eines Imports relativ zu `src/`, ohne Endung; Pakete bleiben, wie sie dastehen. */
function resolveImport(pfad: string, quelle: string): string {
  const ziel = quelle.startsWith('.')
    ? posix.join(posix.dirname(pfad), quelle)
    : quelle.replace(/^\/src\//, '');
  return ziel.replace(/\.(tsx?|jsx?)$/, '');
}

/** Modul eines `import`, `export … from`, `import()`, `require()` oder `import('…').Typ`. */
function importSource(knoten: AstNode): string | undefined {
  switch (knoten.type) {
    case 'ImportDeclaration':
    case 'ExportNamedDeclaration':
    case 'ExportAllDeclaration':
    case 'ImportExpression':
    case 'TSImportType':
      return staticText(knoten.source as AstNode | null);
    case 'CallExpression': {
      const callee = knoten.callee as AstNode;
      return callee.type === 'Identifier' && callee.name === 'require'
        ? staticText((knoten.arguments as AstNode[])[0])
        : undefined;
    }
    default:
      return undefined;
  }
}

/**
 * Welche Namen ein Import aus einem Modul zieht. `*` steht für alles: Namensraum, `export *`,
 * `import()`, `require()` und `import('…').Typ`.
 */
function importedNames(knoten: AstNode): string[] {
  const exportedName = (s: AstNode): string => {
    if (s.type === 'ImportDefaultSpecifier') return 'default';
    if (s.type === 'ImportSpecifier') return keyName(s.imported as AstNode);
    if (s.type === 'ExportSpecifier') return keyName(s.local as AstNode);
    return '*';
  };
  if (knoten.type === 'ImportDeclaration' || knoten.type === 'ExportNamedDeclaration')
    return (knoten.specifiers as AstNode[]).map(exportedName);
  return ['*'];
}

/** Letzter Teil eines Typnamens: `React.ComponentProps` → `ComponentProps`. */
function typeName(knoten: AstNode | undefined): string {
  if (!knoten) return '';
  if (knoten.type === 'Identifier') return knoten.name as string;
  return typeName((knoten.right ?? knoten.property) as AstNode | undefined);
}

const keyName = (knoten: AstNode): string =>
  knoten.type === 'Identifier' ? (knoten.name as string) : (staticText(knoten) ?? '');

const isFunction = (knoten: AstNode | null | undefined): knoten is AstNode =>
  /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(knoten?.type ?? '');

/** Die Funktion hinter einer Komponente (großer Name), auch in `memo()` oder `forwardRef()`. */
function componentFunction(knoten: AstNode): AstNode | undefined {
  if (knoten.type !== 'FunctionDeclaration' && knoten.type !== 'VariableDeclarator') return;
  const id = knoten.id as AstNode | null;
  if (!id || !/^[A-Z]/.test(keyName(id))) return;
  let wert = (knoten.type === 'VariableDeclarator' ? knoten.init : knoten) as AstNode | null;
  while (wert?.type === 'CallExpression') wert = (wert.arguments as AstNode[])[0];
  return isFunction(wert) ? wert : undefined;
}

/** Verstöße einer Datei, `pfad` relativ zu `src/`, als `pfad:zeile Meldung`. */
function pruefe(pfad: string, text: string): string[] {
  const isBaustein = pfad.startsWith('lebenslinie/bausteine/');
  const funde: string[] = [];
  const report = (knoten: AstNode, meldung: string) =>
    funde.push(`${pfad}:${lineOf(text, knoten.start)} ${meldung}`);
  const antdProps = new Set<string>();

  walk(parseSource(pfad, text), (knoten) => {
    const quelle = importSource(knoten);
    if (quelle !== undefined) {
      const ziel = resolveImport(pfad, quelle);
      const isAntd = ziel === 'antd' || ziel.startsWith('antd/');
      if (isAntd && !isBaustein) report(knoten, `${quelle}: antd nur in bausteine/`);
      const isAlt =
        /^(components|pages)(\/|$)|^theme\/tokens$/.test(ziel) ||
        (FACHORDNER.test(ziel) && oberflaechen.has(ziel));
      if (isAlt) {
        const erlaubt = UEBERGANG.find((u) => u.pfad === ziel)?.namen;
        if (!erlaubt || importedNames(knoten).some((n) => !erlaubt.includes(n)))
          report(knoten, `${quelle}: alte Teile nur nach UEBERGANG`);
      }
      if (isAntd && knoten.type === 'ImportDeclaration') {
        for (const s of knoten.specifiers as AstNode[]) {
          const name = keyName(s.local as AstNode);
          if (name.endsWith('Props')) antdProps.add(name);
        }
      }
    }

    if (!isBaustein && knoten.type === 'JSXAttribute' && (knoten.name as AstNode).name === 'style')
      report(knoten, 'style= nur in bausteine/');

    if (!isBaustein) return;
    if (knoten.type === 'TSPropertySignature') {
      const name = keyName(knoten.key as AstNode);
      if (VERBOTENE_PROPS.has(name)) report(knoten, `Prop ${name} in einem Baustein`);
    }
    if (knoten.type === 'TSTypeReference' || knoten.type === 'TSInterfaceHeritage') {
      const name = typeName((knoten.typeName ?? knoten.expression) as AstNode | undefined);
      if (BREITE_PROPS_TYPEN.test(name) || antdProps.has(name))
        report(knoten, `${name} bringt freies Aussehen als Prop mit`);
    }
    const [props] = (componentFunction(knoten)?.params ?? []) as AstNode[];
    if (props?.type === 'ObjectPattern') {
      for (const p of props.properties as AstNode[]) {
        const name = p.type === 'Property' ? keyName(p.key as AstNode) : '';
        if (VERBOTENE_PROPS.has(name)) report(p, `Prop ${name} in einem Baustein`);
      }
    }
  });
  return funde;
}

// Das Glob bleibt HIER, sonst landete bei einem versehentlichen Produktiv-Import der Quelltext im
// App-Bundle.
const dateien = import.meta.glob('/src/lebenslinie/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const quellen = Object.entries(dateien)
  .filter(([pfad]) => !/\.test\.tsx?$/.test(pfad))
  .map(([pfad, text]) => [pfad.replace(/^\/src\//, ''), text] as const);

/** Alle Module des Frontends, nur die Namen. */
const modulpfade = Object.keys(import.meta.glob('/src/**/*.{ts,tsx}'));
const moduleName = (pfad: string) => pfad.replace(/^\/src\//, '').replace(/\.tsx?$/, '');
const module = modulpfade.map(moduleName);
const oberflaechen = new Set(modulpfade.filter((pfad) => pfad.endsWith('.tsx')).map(moduleName));

const SEITE = 'lebenslinie/kraefte/Probe.tsx';
const BAUSTEIN = 'lebenslinie/bausteine/Probe.tsx';

describe('Importgrenze der Lebenslinie', () => {
  it('findet die Dateien des Ordners überhaupt', () => {
    expect(quellen.map(([pfad]) => pfad)).toContain('lebenslinie/schrift.ts');
  });

  it('hält den Ordner ein', () => {
    expect(quellen.flatMap(([pfad, text]) => pruefe(pfad, text))).toEqual([]);
  });

  it('führt jedes Modul in UEBERGANG einmal', () => {
    const pfade = UEBERGANG.map((u) => u.pfad);
    expect(pfade.filter((pfad, i) => pfade.indexOf(pfad) !== i)).toEqual([]);
  });

  it('führt in UEBERGANG nur vorhandene Module, jedes mit Begründung', () => {
    expect(UEBERGANG.filter((u) => !module.includes(u.pfad) || u.grund.trim() === '')).toEqual([]);
  });

  it.each([
    ["import { Button } from 'antd';", 'antd'],
    ["import type { ButtonProps } from 'antd/es/button';", 'antd'],
    ["export { Button } from 'antd';", 'antd'],
    ["const A = () => import('antd');", 'antd'],
  ])('meldet antd außerhalb der Bausteine: %s', (text, was) => {
    expect(pruefe(SEITE, text)).toEqual([expect.stringContaining(was)]);
    expect(pruefe(BAUSTEIN, text)).toEqual([]);
  });

  it.each([
    "import Liste from '../../components/Liste';",
    "import { Status } from '../../components/instrument';",
    "export * from '../../components/Liste';",
    "const S = () => import('../../pages/KraeftePage');",
    "type P = import('../../components/Liste').Props;",
    "import { farben } from '../../theme/tokens';",
    "import { farben } from '/src/theme/tokens.ts';",
  ])('meldet alte Teile, auch im Baustein: %s', (text) => {
    for (const pfad of [SEITE, BAUSTEIN]) expect(pruefe(pfad, text)).toHaveLength(1);
  });

  it('lässt die gemeinsamen Ordner, UEBERGANG und eigene Teile zu', () => {
    const ordner = [
      'api',
      'einsatz',
      'offline',
      'etb',
      'kraefte',
      'fuehrung',
      'alarm',
      'routing',
      'auth',
      'theme',
    ];
    const text = [
      ...ordner.map((o) => `import '../../${o}/irgendwas';`),
      "import Suche from '../../components/CommandPaletteTrigger';",
      "import BenutzerMenu from '../../components/BenutzerMenu';",
      "import { SyncAnzeige } from '../../components/Kopfleiste';",
      "import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';",
      "import '../bausteine/Taste';",
      "import { useState } from 'react';",
      'const farben = liste.map(({ color }) => color);',
    ].join('\n');
    expect(pruefe(SEITE, text)).toEqual([]);
  });

  it.each([
    "import { Kopfleiste } from '../../components/Kopfleiste';",
    "import { SyncAnzeige, Kopfleiste } from '../../components/Kopfleiste';",
    "import Kopfleiste from '../../components/Kopfleiste';",
    "import * as kopf from '../../components/Kopfleiste';",
    "export * from '../../components/Kopfleiste';",
    "export { NavSchalter } from '../../components/Kopfleiste';",
    "const K = () => import('../../components/Kopfleiste');",
    "import { suchTrefflaeche } from '../../components/CommandPaletteTrigger';",
  ])('meldet aus UEBERGANG nicht genannte Namen: %s', (text) => {
    expect(pruefe(SEITE, text)).toEqual([expect.stringContaining('UEBERGANG')]);
  });

  it.each([
    "import Alarmleiste from '../../alarm/HandyLeiste';",
    "import EinsatzLayout from '../../einsatz/EinsatzLayout';",
    "import { BruchstelleListe } from '../../einsatz/spiegel/BruchstelleListe';",
    "import FuehrungPaneel from '../../instanz/FuehrungPaneel';",
    "import SitzungsListe from '../../auth/SitzungsListe';",
    "import ErinnerungListe from '../../erinnerung/ErinnerungListe';",
    "import CommandPalette from '../../command-palette/CommandPalette';",
    "import HilfeKnopf from '../../hilfe/HilfeKnopf';",
    "import { useErinnerungAnlegen } from '../../erinnerung/ErinnerungAnlegen';",
    "const L = () => import('../../alarm/AlarmZone');",
  ])('meldet alte Oberfläche aus den Fachordnern: %s', (text) => {
    expect(pruefe(SEITE, text)).toEqual([expect.stringContaining('UEBERGANG')]);
  });

  it('lässt Logik der Fachordner und genannte Teile zu', () => {
    const text = [
      "import { istSpiegel } from '../../einsatz/schreibrecht';",
      "import { fuehrungBeiKurz } from '../../instanz/fuehrungText';",
      "import HelferWartenBand from '../../einsatz/HelferWartenBand';",
    ].join('\n');
    expect(pruefe(SEITE, text)).toEqual([]);
  });

  it('meldet style= außerhalb der Bausteine', () => {
    const text = 'const A = () => (\n  <div style={{ color: "red" }} />\n);';
    expect(pruefe(SEITE, text)).toEqual([`${SEITE}:2 style= nur in bausteine/`]);
    expect(pruefe(BAUSTEIN, text)).toEqual([]);
  });

  it.each([
    'interface Props { style?: CSSProperties }',
    'type Props = { className: string };',
    'function Taste({ color }: Props) { return null; }',
    'const Taste = ({ size: groesse }: Props) => null;',
    'interface Props extends ButtonHTMLAttributes<HTMLButtonElement> { haupt?: boolean }',
    'type Props = React.ComponentProps<"button"> & { haupt?: boolean };',
    'function Taste(props: ComponentPropsWithoutRef<"button">) { return null; }',
    "import type { ButtonProps } from 'antd';\ninterface Props extends ButtonProps {}",
    'const Taste = memo(({ style }: Props) => null);',
    "type Props = JSX.IntrinsicElements['button'] & { haupt?: boolean };",
    // Ein `interface` kann den indizierten Typ nur über einen Alias erweitern.
    "type Knopf = JSX.IntrinsicElements['button'];\ninterface Props extends Knopf { haupt?: boolean }",
  ])('meldet einen Baustein mit freiem Aussehen als Prop: %s', (text) => {
    expect(pruefe(BAUSTEIN, text)).toHaveLength(1);
  });

  it('lässt Bausteine mit benannten Props zu', () => {
    const text =
      'interface Props { haupt?: boolean; onClick: () => void }\n' +
      'export function Taste({ haupt, onClick }: Props) {\n' +
      '  return <button className="ll-taste" style={{ order: 1 }} onClick={onClick} />;\n' +
      '}';
    expect(pruefe(BAUSTEIN, text)).toEqual([]);
  });
});

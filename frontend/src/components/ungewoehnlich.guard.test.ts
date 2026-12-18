import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Harte Zeitgrenzen als Ratsche (LLH-2276, `frontend/AGENTS.md`, Bedien-Leitlinie „Drei Sorten
 * Grenze“).
 *
 * `keineZukunftstage` sperrt jeden Tag nach heute. Das ist nur für die Sorte **Sperre** richtig;
 * was bloß ungewöhnlich ist, fragt über `components/ungewoehnlich.tsx` nach. Der Wächter scannt
 * den QUELLTEXT nach dem Attribut und vergleicht je Datei die Anzahl mit der Liste unten. Eine neue
 * Stelle braucht einen Eintrag mit Sorte und Grund; eine entfernte zieht die Liste nach.
 *
 * Was er NICHT sieht (Teil des Vertrags):
 *  - die Umsetzung selbst (`anzeige/ZeitpunktEingabe.tsx`, `anzeige/ZeitKalender.tsx`,
 *    `anzeige/zeitParser.ts`)
 *  - ein Attribut, das über einen Spread oder eine Variable ankommt
 *  - Test-Dateien
 */
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');

const UMSETZUNG = new Set([
  'anzeige/ZeitpunktEingabe.tsx',
  'anzeige/ZeitKalender.tsx',
  'anzeige/zeitParser.ts',
]);

type Sorte = 'Zustand' | 'Uhrentoleranz' | 'fachlich nie richtig' | 'Sicherheit';

/** Je Datei: Anzahl der Stellen, Sorte der Sperre und warum sie keine Rückfrage ist. */
const ERLAUBT: Record<string, { anzahl: number; sorte: Sorte; grund: string }> = {
  'kraefte/KraftZeitachse.tsx': {
    anzahl: 5,
    sorte: 'Zustand',
    grund:
      'Ein künftiges Eintreffen oder eine künftige Entlassung verfälscht Stärke und Anwesenheit ' +
      '„jetzt“; der Server sperrt ebenso (`routes/zeitachse.rs`).',
  },
  'personen/UebergabeQuittieren.tsx': {
    anzahl: 1,
    sorte: 'Uhrentoleranz',
    grund: 'Offline vormerkbar, der Server kappt über `support::meldezeitpunkt` (60 s).',
  },
  'personen/PatientenkopfPaneele.tsx': {
    anzahl: 1,
    sorte: 'Uhrentoleranz',
    grund:
      'Maßnahme „Durchgeführt“ ist offline vormerkbar, der Server kappt über ' +
      '`support::durchfuehrungszeitpunkt` (60 s). Nach unten gibt es keine Sperre: eine Zeit vor ' +
      'dem Einsatzbeginn fragt das Paneel einmal nach (LLH-2423).',
  },
  'betreuung/BetreuungDialoge.tsx': {
    anzahl: 1,
    sorte: 'Uhrentoleranz',
    grund: 'Offline vormerkbar, der Server kappt über `support::meldezeitpunkt` (60 s).',
  },
};

function dateien(pfad: string): string[] {
  return readdirSync(pfad).flatMap((eintrag) => {
    const voll = join(pfad, eintrag);
    if (statSync(voll).isDirectory()) return dateien(voll);
    if (!/\.tsx?$/.test(eintrag) || /\.test\.tsx?$/.test(eintrag)) return [];
    return [voll];
  });
}

/** Zählt `keineZukunftstage` als JSX-Attribut (allein oder `={…}`), nicht in Kommentaren. */
export function zaehleSperren(quelle: string): number {
  const ohneKommentare = quelle.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  return [...ohneKommentare.matchAll(/\skeineZukunftstage(?=[\s/>=])/g)].length;
}

describe('Harte Zeitgrenzen (keineZukunftstage)', () => {
  it('zählt das Attribut, nicht Kommentare', () => {
    expect(zaehleSperren('<ZeitpunktEingabe art="ereignis" keineZukunftstage />')).toBe(1);
    expect(zaehleSperren('<Z\n  keineZukunftstage\n  style={{}}\n/>')).toBe(1);
    expect(zaehleSperren('<Z keineZukunftstage={wahr} />')).toBe(1);
    expect(zaehleSperren('{/* früher `keineZukunftstage` */}\n<Z />')).toBe(0);
    expect(zaehleSperren('// keineZukunftstage\n<Z />')).toBe(0);
  });

  it('jede Stelle steht mit Sorte und Grund in der Liste', () => {
    const gefunden: Record<string, number> = {};
    for (const datei of dateien(SRC)) {
      const name = relative(SRC, datei).split('\\').join('/');
      if (UMSETZUNG.has(name)) continue;
      const anzahl = zaehleSperren(readFileSync(datei, 'utf8'));
      if (anzahl > 0) gefunden[name] = anzahl;
    }
    const erwartet = Object.fromEntries(Object.entries(ERLAUBT).map(([k, v]) => [k, v.anzahl]));
    expect(
      gefunden,
      'Neue harte Zeitgrenze? Ist sie nur ungewöhnlich, nimm `useUngewoehnlich`; sonst Eintrag ' +
        'mit Sorte und Grund in ERLAUBT.',
    ).toEqual(erwartet);
  });
});

/**
 * Zurückhalten ist kein Fehler (LLH-2478): ein Aufrufer der Formularhüllen hält einen Druck nie
 * über eine Ablehnung von `onErfassen` zurück. `ErfassungsFormular` nimmt jede Ablehnung als
 * Fehler (Fehler-Haptik in den Hüllen); die Rückfrage läuft über `ungewoehnlich` oder
 * `vorAbsenden`. Der Wächter sucht das alte Muster `new Error('Rückfrage')` im Quelltext.
 */
export function findeRueckfrageAlsFehler(quelle: string): number {
  const ohneKommentare = quelle.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  return [...ohneKommentare.matchAll(/new Error\(\s*['"`]Rückfrage/g)].length;
}

describe('Rückfrage nicht als Ablehnung (LLH-2478)', () => {
  it('erkennt das Muster, nicht Kommentare', () => {
    expect(findeRueckfrageAlsFehler("return Promise.reject(new Error('Rückfrage'));")).toBe(1);
    expect(findeRueckfrageAlsFehler('throw new Error(`Rückfrage`);')).toBe(1);
    expect(findeRueckfrageAlsFehler("// früher: new Error('Rückfrage')")).toBe(0);
    expect(findeRueckfrageAlsFehler("new Error('Zeit fehlt')")).toBe(0);
  });

  it('keine Datei hält einen Druck über eine Ablehnung zurück', () => {
    const treffer = dateien(SRC)
      .filter((datei) => findeRueckfrageAlsFehler(readFileSync(datei, 'utf8')) > 0)
      .map((datei) => relative(SRC, datei).split('\\').join('/'));
    expect(
      treffer,
      'Eine Rückfrage zurückhalten über `ungewoehnlich` (Prüfung je Feld) oder `vorAbsenden` am ' +
        '`ErfassungsFormular`, nie über eine Ablehnung von `onErfassen`.',
    ).toEqual([]);
  });
});

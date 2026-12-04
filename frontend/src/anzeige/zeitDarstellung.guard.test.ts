/**
 * Zeitdarstellungs-Wächter (LLH-1053, Spec `zeitdarstellung`; Regel: `frontend/AGENTS.md`,
 * „Zeitdarstellung“).
 *
 * ── Warum ───────────────────────────────────────────────────────────────────────
 * Eine Zeit für Menschen formatiert nur der Kern `anzeige/zeitDarstellung.ts` (Rollen
 * `zeitpunkt`, `zeitKurz`, `uhrzeit`). Jedes eigene `dayjs(...).format('HH:mm')` ist eine zweite
 * Schreibweise neben der DTG und folgt weder der gewählten Darstellung noch dem Druck. Ohne diesen
 * Wächter wüchse der Wildwuchs nach jeder Bereinigung neu.
 *
 * ── Was er prüft ────────────────────────────────────────────────────────────────
 * Produktivcode außerhalb des Kerns ruft kein `.format('…')` mit einem Zeit-Token (`HH`,
 * `mm`, `DD`, `YYYY`) im Literal, und kein `formatiere(…, '…')` mit einem solchen Literal unter
 * den Argumenten (LLH-1437): ein Helfer dieses Namens reicht ein Format an `dayjs` durch und
 * liefe sonst am Kern vorbei, immer taktisch. Die Koordinaten-`formatiere(lat, lon, 'mgrs')`
 * trägt kein Zeit-Token und zählt nicht. Nicht gezählt:
 * - Maschinenformate in ISO-Reihenfolge — das Literal beginnt mit `YYYY-MM-DD` (Wire, Tages-
 *   schlüssel, Dateinamen). Sie sieht kein Mensch als Zeitangabe.
 * - {@link AUSNAHMEN}: begründete Einzelfälle.
 * Seit LLH-2278 gilt das auch für die übrigen Bausteine in `anzeige/`: Zeitfelder und die
 * Zeitraum-Beschriftung schrieben dort lange fest taktisch (`'HHmm'`, `'DDHHmm'`), neben einer
 * anders gewählten Darstellung.
 * Die Schuldmenge {@link OFFEN} (Bestand vom 22.10.2026) ist seit LLH-1061 leer; jede neue Stelle
 * macht den Test rot.
 *
 * ── Was er NICHT sieht ──────────────────────────────────────────────────────────
 * Er liest Quelltext: ein Format aus einer Konstanten (`const F = 'HH:mm'; d.format(F)`),
 * `toLocaleTimeString`, `Intl.DateTimeFormat` oder ein Helfer anderen Namens, der eine Uhrzeit
 * selbst zusammensetzt (`z.replace(':', '')`), fängt er nicht. Die Regel gilt trotzdem.
 */
import { describe, expect, it } from 'vitest';

// Das Glob bleibt HIER, sonst landete bei einem versehentlichen Produktiv-Import der Quelltext im
// App-Bundle.
const dateien = import.meta.glob('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Der Kern; nur dort darf formatiert werden (LLH-2278). Tests und Test-Helfer ebenso. */
const FREI = /^\/src\/(?:anzeige\/zeitDarstellung\.ts$|test\/)/;

const produktiv = Object.entries(dateien).filter(
  ([pfad]) => !/\.test\.tsx?$/.test(pfad) && !FREI.test(pfad),
);

/** Ein `.format(` mit einem String-Literal als erstem Argument (auch über einen Zeilenumbruch). */
const FORMAT_AUFRUF = /\.format\(\s*(['"`])([^'"`]*?)\1/g;
/**
 * Ein `formatiere(…)` (LLH-1437) samt Argumenten, eine Klammerebene tief (`formatiere(dayjs(),
 * 'HHmm')`); gezählt wird jedes String-Literal darin, auch hinter einem `? :`.
 */
const FORMATIERE_AUFRUF = /\bformatiere\(((?:[^()]|\([^()]*\))*)\)/g;
/** Ein String-Literal. */
const LITERAL = /(['"`])([^'"`]*?)\1/g;
/** Zeit-Token im Literal. */
const ZEIT_TOKEN = /HH|mm|DD|YYYY/;
/** Maschinenformat in ISO-Reihenfolge: nicht für Menschen. */
const MASCHINENFORMAT = /^YYYY-MM-DD/;

/** Begründete Ausnahmen, Pfad relativ zu `frontend/src/` → Grund. */
const AUSNAHMEN: Record<string, string> = {
  'anzeige/ZeitKalender.tsx':
    'Monatskopf des Kalenderblatts („Dezember 2026“, `MMMM YYYY`): eine Überschrift, kein Zeitpunkt',
};

/**
 * Schuldmenge: Datei → Anzahl der Stellen. Der Bestand vom 22.10.2026 ist mit LLH-1061 abgebaut;
 * die Menge bleibt leer. Eine neue Stelle gehört in den Kern, nicht hierher.
 */
const OFFEN: Record<string, number> = {};

/** Die Zeitformate für Menschen in einem Quelltext. */
function zeitFormate(inhalt: string): string[] {
  const formate = [...inhalt.matchAll(FORMAT_AUFRUF)].map((m) => m[2]);
  const ueberFormatiere = [...inhalt.matchAll(FORMATIERE_AUFRUF)].flatMap((aufruf) =>
    [...aufruf[1].matchAll(LITERAL)].map((m) => m[2]),
  );
  return [...formate, ...ueberFormatiere].filter(
    (f) => ZEIT_TOKEN.test(f) && !MASCHINENFORMAT.test(f),
  );
}

function funde(quellen: [string, string][] = produktiv): Record<string, number> {
  const ergebnis: Record<string, number> = {};
  for (const [pfad, inhalt] of quellen) {
    const rel = pfad.replace(/^\/src\//, '');
    if (rel in AUSNAHMEN) continue;
    const anzahl = zeitFormate(inhalt).length;
    if (anzahl > 0) ergebnis[rel] = anzahl;
  }
  return ergebnis;
}

describe('Zeit für Menschen nur über den Kern anzeige/zeitDarstellung.ts (LLH-1053, LLH-2278)', () => {
  it('kein `.format(…)` oder `formatiere(…)` mit Zeit-Token außerhalb des Kerns — die Schuldmenge ist leer (LLH-1061, LLH-1437, LLH-2278)', () => {
    expect(OFFEN).toEqual({});
    expect(funde()).toEqual(OFFEN);
  });

  it('jede Ausnahme gibt es noch und trifft wirklich ein Zeitformat', () => {
    for (const pfad of Object.keys(AUSNAHMEN)) {
      const inhalt = dateien[`/src/${pfad}`];
      expect(inhalt, pfad).toBeDefined();
      expect(zeitFormate(inhalt).length, pfad).toBeGreaterThan(0);
    }
  });

  it('das Muster greift, wo es soll (der Wächter läuft nicht ins Leere)', () => {
    expect(zeitFormate("const s = dayjs(x).format('HH:mm');")).toEqual(['HH:mm']);
    expect(zeitFormate('d.format(\n  "DD.MM.YYYY HH:mm",\n)')).toEqual(['DD.MM.YYYY HH:mm']);
    expect(zeitFormate('d.format(`DDHHmm`)')).toEqual(['DDHHmm']);
    // Maschinenformate und Fremdes zählen nicht.
    expect(zeitFormate("d.format('YYYY-MM-DD HH:mm:ss')")).toEqual([]);
    expect(zeitFormate("d.format('YYYY-MM-DD')")).toEqual([]);
    expect(zeitFormate("zahl.format('0.00')")).toEqual([]);
    // Ein neues `dayjs().format('HH:mm')` in pages/ macht den ersten Fall rot.
    const mitNeuem = funde([
      ...produktiv,
      ['/src/pages/NeueSeite.tsx', "export const x = dayjs().format('HH:mm');"],
    ]);
    expect(mitNeuem['pages/NeueSeite.tsx']).toBe(1);
    expect(mitNeuem).not.toEqual(OFFEN);
    // Auch ein Baustein in anzeige/ neben dem Kern zählt (LLH-2278).
    const imBaustein = funde([
      ...produktiv,
      ['/src/anzeige/NeuesFeld.tsx', "export const x = d.format('HHmm');"],
    ]);
    expect(imBaustein['anzeige/NeuesFeld.tsx']).toBe(1);
  });

  it('das Muster greift auch an `formatiere(…)` (LLH-1437)', () => {
    expect(zeitFormate("const t = `Lageüberblick ${formatiere(dayjs(), 'HHmm')}`;")).toEqual([
      'HHmm',
    ]);
    expect(zeitFormate("formatiere(z, heute ? 'HHmm' : 'DDHHmm')")).toEqual(['HHmm', 'DDHHmm']);
    expect(zeitFormate('formatiere(\n  jetzt,\n  "HH:mm",\n)')).toEqual(['HH:mm']);
    // Maschinenformate, Koordinaten und Namensvettern zählen nicht.
    expect(zeitFormate("formatiere(z, 'YYYY-MM-DD') === formatiere(jetzt, 'YYYY-MM-DD')")).toEqual(
      [],
    );
    expect(zeitFormate("formatiere(p.lat, p.lon, 'mgrs')")).toEqual([]);
    expect(zeitFormate("formatiereUhr(ms, art); formatiereDatenstand(x, 'HH:mm')")).toEqual([]);
    // Ein neues `formatiere(x, 'HHmm')` außerhalb von anzeige/ macht den ersten Fall rot.
    const mitNeuem = funde([
      ...produktiv,
      ['/src/lageberichte/neuerTitel.ts', "export const t = (x) => formatiere(x, 'HHmm');"],
    ]);
    expect(mitNeuem['lageberichte/neuerTitel.ts']).toBe(1);
    expect(mitNeuem).not.toEqual(OFFEN);
  });
});

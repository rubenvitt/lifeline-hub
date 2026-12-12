/**
 * Die eingeführten Kürzel (LLH-1750, Spec `bedien-wortlaut`, „Kürzel sind eingeführt oder
 * erklärt“): nur sie darf die Oberfläche ohne Erklärung auf derselben Fläche zeigen. Jedes andere
 * Kürzel wird ausgeschrieben oder dort erklärt. Gekürzte Wörter mit Punkt („Fzg.“, „Rückm.“)
 * gehören nicht hierher, die schreibt die App aus (LLH-2279). Das Anwenderkapitel „Zeiten und Kürzel“
 * (`docs/anwender/kapitel/zeiten-und-kuerzel.md`) führt dieselbe Liste; `kuerzel.test.ts` hält beide
 * gleich. Ein neues Kürzel kommt hier UND ins Kapitel.
 *
 * Kurzbezeichnungen, die eine Organisation selbst vergibt („EA 1.1“), sind Daten, keine Kürzel der
 * App, und stehen nicht hier.
 */
export interface EingefuehrtesKuerzel {
  kuerzel: string;
  bedeutung: string;
  /** Ein gelesenes Beispiel für die Erklärung an Ort und Stelle (`KuerzelErklaerung`, LLH-1825). */
  beispiel?: string;
}

export const EINGEFUEHRTE_KUERZEL = [
  { kuerzel: 'BR', bedeutung: 'Bereitstellungsraum' },
  // Kürzel des Wortkatalogs der taktischen Zeichen (LLH-2575, `zeichen/wortkatalog.ts`): Kacheln,
  // Treffer und Kartenbeschriftung zeigen sie; der Wächter in `wortkatalog.test.ts` hält beide gleich.
  { kuerzel: 'B-Gr', bedeutung: 'Bergungsgruppe des Technischen Hilfswerks' },
  { kuerzel: 'BtS', bedeutung: 'Betreuungsstelle' },
  { kuerzel: 'EA', bedeutung: 'Einsatzabschnitt' },
  // Führungsfunktionen nach FwDV 100 (LLH-2279): die Besetzung der Führungsstelle und die
  // Einsatzkachel nennen sie so; die Namen der Sachgebiete erklärt das Kapitel unter der Tabelle.
  {
    kuerzel: 'EL, S1–S7',
    bedeutung: 'Einsatzleiter und die Sachgebiete 1 bis 7 der Führungsstelle',
  },
  { kuerzel: 'ELW', bedeutung: 'Einsatzleitwagen' },
  { kuerzel: 'ETB', bedeutung: 'Einsatztagebuch' },
  {
    kuerzel: 'F/UF/M//Σ',
    bedeutung: 'Führer / Unterführer / Mannschaft // Summe (Stärke)',
    beispiel: '1/2/5//8: ein Führer, zwei Unterführer, fünf Helferinnen und Helfer, zusammen acht',
  },
  { kuerzel: 'FMS, S1–S9', bedeutung: 'Funkmeldesystem und seine Status 1 bis 9' },
  { kuerzel: 'KTW', bedeutung: 'Krankentransportwagen' },
  { kuerzel: 'LF', bedeutung: 'Löschfahrzeug' },
  { kuerzel: 'LZ', bedeutung: 'Löschzug' },
  { kuerzel: 'NEF', bedeutung: 'Notarzteinsatzfahrzeug' },
  { kuerzel: 'RTH', bedeutung: 'Rettungshubschrauber' },
  { kuerzel: 'RTW', bedeutung: 'Rettungswagen' },
  { kuerzel: 'SEG', bedeutung: 'Schnelleinsatzgruppe' },
  { kuerzel: 'SK I–IV', bedeutung: 'Sichtungskategorie I bis IV' },
  { kuerzel: 'UHS', bedeutung: 'Unfallhilfsstelle' },
] as const satisfies readonly EingefuehrtesKuerzel[];

/** Ein eingeführtes Kürzel, wie es in `EINGEFUEHRTE_KUERZEL` steht. */
export type Kuerzel = (typeof EINGEFUEHRTE_KUERZEL)[number]['kuerzel'];

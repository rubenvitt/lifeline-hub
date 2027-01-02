/**
 * Rollposition je Verlaufseintrag (`location.key`) für das Zurück (LLH-1826, Entwurf
 * `docs/superpowers/specs/2026-11-19-yht1wcsw-ansicht-filter-rueckweg-design.md` D5). Liegt in
 * `sessionStorage`, damit sie ein Neuladen übersteht; ohne Speicher (gehärteter Rechner) trägt
 * eine Map im Modul die Sitzung. Leser und Schreiber: `components/RollWiederherstellung.tsx`.
 */

const SCHLUESSEL = 'lfh:rolle';
/** Daneben die gelesene Zeile, wo eine Seite sie kennt; eigener Schlüssel, gleiche Lebensdauer. */
const SCHLUESSEL_STELLE = 'lfh:rolle-stelle';
/** Mehr Einträge braucht kein Zurück; die ältesten fallen heraus. */
export const ROLL_HOECHSTENS = 50;
/** So lange wartet die Wiederherstellung auf eine Seite, die hoch genug ist. */
export const ROLL_FRIST_MS = 2000;

/**
 * Eingaben, mit denen die Person selbst übernimmt: wer für sie rollt (Wiederherstellung,
 * Feldmarke), gibt dann auf.
 */
export const EIGENE_EINGABE = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

/**
 * Deeplink-Parameter, mit denen eine Seite selbst ein Ziel ansteuert (`frontend/AGENTS.md`,
 * „Deeplink-Muster“); dann hält die Wiederherstellung still. Vollständigkeit und Abstand zu den
 * Filtern hält `rollGedaechtnis.guard.test.ts`.
 */
export const ZIEL_PARAMETER = [
  'meldung',
  'eingang',
  'auftrag',
  'befehl',
  'eintrag',
  'erinnerung',
  'fahrzeug',
  'abschnitt',
  'gefahrengebiet',
  'personal',
  'einheit',
  'anruf',
  'schicht',
  'material',
  'nachforderung',
  'person',
  'blick',
  'uhs',
  'kopplung',
  'dokument',
  // Feldmarke (LLH-2432): das Ziel ist ein Feld im Datensatz, `routing/useFeldmarke.ts`.
  'feld',
] as const;

/** Wohin gerade noch gerollt wird; die Seite ist dafür noch nicht hoch genug. */
let rollZiel: number | undefined;
export const setRollZiel = (y: number | undefined): void => {
  rollZiel = y;
};
/** Für den, der sich den Rollstand merkt: Solange es ein Ziel gibt, gilt dieses statt `scrollY`. */
export const getRollZiel = (): number | undefined => rollZiel;

/**
 * Schlüssel eines Verlaufseintrags im Gedächtnis. Ein frisch geladener Eintrag ohne eigenen
 * Schlüssel heißt bei react-router immer `default`; er gilt deshalb nur für dieselbe Adresse,
 * sonst rollte ein später geöffnetes Lesezeichen auf die Position einer anderen Seite.
 */
export const rollSchluessel = (location: {
  key: string;
  pathname: string;
  search: string;
}): string =>
  location.key === 'default' ? `default:${location.pathname}${location.search}` : location.key;

let ersatz = new Map<string, number>();
let ersatzStellen = new Map<string, RollStelle>();

function liesListe<W>(
  schluessel: string,
  isWert: (wert: unknown) => wert is W,
  ersatz: Map<string, W>,
): Map<string, W> {
  try {
    const roh = globalThis.sessionStorage?.getItem(schluessel);
    if (roh == null) return ersatz;
    const liste: unknown = JSON.parse(roh);
    if (!Array.isArray(liste)) return ersatz;
    return new Map(
      liste.filter(
        (e): e is [string, W] => Array.isArray(e) && typeof e[0] === 'string' && isWert(e[1]),
      ),
    );
  } catch {
    return ersatz;
  }
}

const lies = () => liesListe(SCHLUESSEL, (w): w is number => typeof w === 'number', ersatz);

/** Trägt ein und kürzt; der jüngste Eintrag steht hinten. */
function trageNach<W>(schluessel: string, eintraege: Map<string, W>, key: string, wert: W) {
  eintraege.delete(key);
  eintraege.set(key, wert);
  while (eintraege.size > ROLL_HOECHSTENS) {
    const aeltester = eintraege.keys().next().value;
    if (aeltester === undefined) break;
    eintraege.delete(aeltester);
  }
  try {
    globalThis.sessionStorage?.setItem(schluessel, JSON.stringify([...eintraege]));
  } catch {
    /* sessionStorage gesperrt: die Map trägt die Sitzung */
  }
}

/** Merkt die Position. */
export function merkeRolle(key: string, y: number): void {
  ersatz = lies();
  trageNach(SCHLUESSEL, ersatz, key, y);
}

/**
 * Wo jemand in einer Liste steht, die am Ende beginnt (`lebenslinie/bausteine/Strom.tsx`): an ihrem
 * Ende oder an einer Zeile, `oben` Pixel unter der Fensterkante. Eine Pixelzahl vom Seitenanfang
 * reicht dort nicht: Lädt über der Zeile etwas nach, zeigt sie auf eine andere.
 */
export type RollStelle = 'ende' | { zeile: string; oben: number };

const isStelle = (w: unknown): w is RollStelle =>
  w === 'ende' ||
  (typeof w === 'object' &&
    w !== null &&
    'zeile' in w &&
    typeof w.zeile === 'string' &&
    'oben' in w &&
    typeof w.oben === 'number');

const liesStellen = () => liesListe(SCHLUESSEL_STELLE, isStelle, ersatzStellen);

export function merkeStelle(key: string, stelle: RollStelle): void {
  ersatzStellen = liesStellen();
  trageNach(SCHLUESSEL_STELLE, ersatzStellen, key, stelle);
}

export const liesStelle = (key: string): RollStelle | undefined => liesStellen().get(key);

/** Entfernt einen Eintrag, etwa den toten Schlüssel nach einer Adressänderung per replace. */
export function loescheRolle(key: string): void {
  const eintraege = lies();
  if (!eintraege.delete(key)) return;
  ersatz = eintraege;
  try {
    globalThis.sessionStorage?.setItem(SCHLUESSEL, JSON.stringify([...eintraege]));
  } catch {
    /* sessionStorage gesperrt: die Map trägt die Sitzung */
  }
}

export function liesRolle(key: string): number | undefined {
  return lies().get(key);
}

/** Räumer für `geraetRaeumen` (`offline/geraetRaeumung.ts`). */
export function rollGedaechtnisRaeumen(): void {
  ersatz = new Map();
  ersatzStellen = new Map();
  try {
    globalThis.sessionStorage?.removeItem(SCHLUESSEL);
    globalThis.sessionStorage?.removeItem(SCHLUESSEL_STELLE);
  } catch {
    /* sessionStorage gesperrt — dann liegt dort auch nichts */
  }
}

/** Steuert die Adresse ein eigenes Ziel an (Deeplink), statt einer Rollposition zu folgen? */
export function traegtZiel(params: URLSearchParams): boolean {
  return ZIEL_PARAMETER.some((p) => params.has(p));
}

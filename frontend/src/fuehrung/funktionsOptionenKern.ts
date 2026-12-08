import type {
  AktuelleBesetzung,
  EinsatzAnzeige,
  Fuehrungsfunktion,
  FuehrungsfunktionEintrag,
  Sachgebiet,
} from '../api/types';

/**
 * Optionsbau und Kodierung des Funktionskatalogs (LFH-549) — rein, damit alle Masken
 * (Auftrag, Erinnerung, Führungsstelle, ETB) dieselbe Auswahl und dieselbe Umkehr haben.
 *
 * Eine Katalogwahl trägt den Wert `funktion:<code>` bzw. `funktion:<code>:<Bezeichnung>`. Alles
 * andere ist Freitext: es gibt KEINEN Rückschluss von „S3“ im Rohtext auf den Code — ein „S 3“
 * fiele sonst still heraus. Führungshilfspersonal und Fachberater entstehen nur als
 * ausdrückliche Wahl aus dem Tipptext („Fachberater: THW“).
 *
 * Herleitung: `openspec/changes/archive/2026-09-30-lfh-549-funktionskatalog/design.md` (D5).
 */

export const FUNKTIONS_PRAEFIX = 'funktion:';

/** Katalog plus lesbare Besetzung (Namen je Sachgebiet aus den Mitgliedern, i6k6mzed D2). */
export interface FunktionsVorschlaege {
  katalog: readonly FuehrungsfunktionEintrag[];
  /** Namen der Träger je Sachgebiet (`besetzungAusMitgliedern.ts`); leer, solange sie fehlen. */
  besetzung: ReadonlyMap<Sachgebiet, string>;
}

export const KEINE_VORSCHLAEGE: FunktionsVorschlaege = { katalog: [], besetzung: new Map() };

export interface FunktionsOption {
  value: string;
  label: string;
}

export interface Funktionsangabe {
  funktion?: Fuehrungsfunktion;
  /** Freitext ohne Code, Bezeichnung bei Führungshilfspersonal/Fachberater. */
  text?: string;
}

/** Der Optionswert einer Katalogwahl. */
export function optionsWert(funktion: Fuehrungsfunktion, bezeichnung?: string): string {
  return bezeichnung
    ? `${FUNKTIONS_PRAEFIX}${funktion}:${bezeichnung}`
    : `${FUNKTIONS_PRAEFIX}${funktion}`;
}

const SACHGEBIETE: readonly string[] = ['s1', 's2', 's3', 's4', 's5', 's6'];

function alsSachgebiet(funktion: Fuehrungsfunktion): Sachgebiet | undefined {
  return SACHGEBIETE.includes(funktion) ? (funktion as Sachgebiet) : undefined;
}

/** „S2 – Lage (Müller)“ bzw. „Einsatzleitung“ — Anzeige einer Option ohne Bezeichnung. */
export function optionsLabel(
  eintrag: FuehrungsfunktionEintrag,
  besetzung: ReadonlyMap<Sachgebiet, string>,
): string {
  const grund =
    eintrag.kuerzel && eintrag.funktion !== 'el'
      ? `${eintrag.kuerzel} – ${eintrag.label}`
      : eintrag.label;
  const sg = alsSachgebiet(eintrag.funktion);
  const wer = sg ? besetzung.get(sg) : undefined;
  return wer ? `${grund} (${wer})` : grund;
}

/**
 * Die Empfängerfunktionen einer Meldung (LLH-1214): nur Einträge ohne Pflicht-Bezeichnung, denn
 * Führungshilfspersonal und Fachberater nimmt eine Meldung nicht an (der Server antwortet 422);
 * S7 steht nur im Katalog, wenn eingeschaltet. Wert ist der Code. Erfassen und Korrektur (LLH-1381)
 * bieten dieselbe Auswahl.
 */
export function meldungsFunktionsOptionen(
  vorschlaege: FunktionsVorschlaege,
): { value: Fuehrungsfunktion; label: string }[] {
  return vorschlaege.katalog
    .filter((e) => !e.bezeichnung_pflicht)
    .map((e) => ({ value: e.funktion, label: optionsLabel(e, vorschlaege.besetzung) }));
}

/**
 * Die Optionen eines Empfängerfelds. Ohne Tipptext nur die Einträge ohne Pflicht-Bezeichnung;
 * mit Tipptext zusätzlich „Führungshilfspersonal: <Text>“ und „Fachberater: <Text>“.
 */
export function funktionsOptionen(
  vorschlaege: FunktionsVorschlaege,
  suchtext = '',
): FunktionsOption[] {
  const feste = vorschlaege.katalog
    .filter((e) => !e.bezeichnung_pflicht)
    .map((e) => ({
      value: optionsWert(e.funktion),
      label: optionsLabel(e, vorschlaege.besetzung),
    }));
  return [...feste, ...bezeichnungsOptionen(vorschlaege, suchtext)];
}

/**
 * Die Einträge, die erst der Tipptext bildet: „Führungshilfspersonal: <Text>“ und „Fachberater:
 * <Text>“. Sie sind kein Stammdatentreffer; ein Vorschlagsfeld markiert sie nie von selbst
 * (LLH-1753, `fuehrung/VorschlagsSelect.tsx`).
 */
export function bezeichnungsOptionen(
  vorschlaege: FunktionsVorschlaege,
  suchtext: string,
): FunktionsOption[] {
  const text = suchtext.trim();
  if (!text) return [];
  return vorschlaege.katalog
    .filter((e) => e.bezeichnung_pflicht)
    .map((e) => ({ value: optionsWert(e.funktion, text), label: `${e.label}: ${text}` }));
}

/**
 * Die einzige Umkehr eines Feldwerts: `funktion:<code>[:<Bezeichnung>]` mit einem Code aus dem
 * Katalog → Katalogwahl; alles andere → Freitext (getrimmt, leer = nichts).
 */
export function dekodiere(
  wert: string,
  katalog: readonly FuehrungsfunktionEintrag[],
): Funktionsangabe {
  if (wert.startsWith(FUNKTIONS_PRAEFIX)) {
    const rest = wert.slice(FUNKTIONS_PRAEFIX.length);
    const trenner = rest.indexOf(':');
    const code = trenner === -1 ? rest : rest.slice(0, trenner);
    const eintrag = katalog.find((e) => e.funktion === code);
    if (eintrag) {
      const bezeichnung = trenner === -1 ? undefined : rest.slice(trenner + 1).trim();
      return bezeichnung
        ? { funktion: eintrag.funktion, text: bezeichnung }
        : { funktion: eintrag.funktion };
    }
  }
  const text = wert.trim();
  return text ? { text } : {};
}

/** Der Feldwert zu einer gespeicherten Angabe (Vorbelegung einer Maske). */
export function kodiere(angabe: Funktionsangabe): string | undefined {
  if (angabe.funktion) return optionsWert(angabe.funktion, angabe.text);
  return angabe.text || undefined;
}

/**
 * Kurztext der Besetzung für Vorschläge und Karten: der Name, sonst das Zustandswort. Nach der
 * Schwärzung fehlt der Name einer Person — dann steht nichts (keine erfundene Angabe).
 */
export function besetzungText(b: AktuelleBesetzung | undefined): string | undefined {
  if (!b) return undefined;
  switch (b.zustand) {
    case 'nicht_vergeben':
      return 'nicht vergeben';
    case 'einsatzleitung':
      return 'bei der Einsatzleitung';
    default:
      return b.name ?? undefined;
  }
}

/**
 * Vorschläge für die ETB-Felder „Von“/„An“ (LFH-545/549): die Sachgebiete mit Besetzung im
 * Label, übernommen wird das Kürzel als Freitext — das ETB bekommt keinen Code, es bildet den
 * Funkverkehr ab.
 */
export function etbSachgebietVorschlaege(vorschlaege: FunktionsVorschlaege): FunktionsOption[] {
  return vorschlaege.katalog
    .filter((e) => e.art === 'sachgebiet' && e.kuerzel)
    .map((e) => ({ value: e.kuerzel ?? '', label: optionsLabel(e, vorschlaege.besetzung) }));
}

/**
 * Vorrangregel der ETB-Vorbelegung „An“ (Spec `fuehrungsfunktionen`): die gesetzte Führungsstelle
 * der Mitgliedschaft, sonst nichts. Das Sachgebiet steht seit i6k6mzed (design.md D2) in ihr; den
 * Rückfall auf die Stab-Besetzung gibt es nicht mehr. Seit LFH-894 nur noch der erste Vorschlag
 * der Rufname-Abfrage (`etb/RufnameAbfrage.tsx`); vorbelegt wird kein Eintrag mehr.
 */
export function anVorbelegung(
  einsatz: Pick<EinsatzAnzeige, 'meine_fuehrungsstelle'>,
): string | undefined {
  return einsatz.meine_fuehrungsstelle?.trim() || undefined;
}

/**
 * Anzeige eines Empfängers: der Snapshot, dahinter die aktuelle Besetzung, falls der Server sie
 * aufgelöst hat — „S3 Einsatz · Schulz“, „S4 Versorgung · nicht vergeben“. Ohne Auflösung steht
 * der Snapshot allein, kein Platzhalter.
 */
export function mitBesetzung(snapshot: string, besetzung?: AktuelleBesetzung | null): string {
  const wer = besetzungText(besetzung ?? undefined);
  return wer ? `${snapshot} · ${wer}` : snapshot;
}

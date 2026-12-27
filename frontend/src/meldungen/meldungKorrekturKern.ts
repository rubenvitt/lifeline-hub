import type {
  Fuehrungsfunktion,
  Meldung,
  MeldungKorrekturPatch,
  MeldungPrioritaet,
  Meldungsart,
  Richtung,
} from '../api/types';
import type { OrtFelder } from '../anzeige/ortsfeldFormular';

/**
 * Kern der Korrektur einer Meldung (LLH-1066): Startwerte, die gesendete Änderung und die
 * angebotenen Werte. Ohne React, damit die Regeln für sich testbar sind.
 */

/** Werte des Bearbeitens an der Karte. `von` wie im Erfassen: `einheit:<id>` / `abschnitt:<id>`. */
export interface KorrekturWerte {
  meldungsart: Meldungsart;
  prioritaet: MeldungPrioritaet;
  richtung: Richtung;
  von?: string;
  empfaenger?: string;
  /** Empfängerfunktion aus dem Katalog (LLH-1381); leer = keine. */
  empfaenger_funktion?: Fuehrungsfunktion;
}

/** Der Von-Bezug einer Meldung als Auswahlwert, `undefined` ohne Bezug. */
export function vonWert(m: Pick<Meldung, 'einheit_id' | 'abschnitt_id'>): string | undefined {
  if (m.einheit_id != null) return `einheit:${m.einheit_id}`;
  if (m.abschnitt_id != null) return `abschnitt:${m.abschnitt_id}`;
  return undefined;
}

export function korrekturStartwerte(m: Meldung): KorrekturWerte {
  return {
    meldungsart: m.meldungsart,
    prioritaet: m.prioritaet,
    richtung: m.richtung,
    von: vonWert(m),
    empfaenger: m.empfaenger ?? '',
    empfaenger_funktion: m.empfaenger_funktion ?? undefined,
  };
}

/** `einheit:<id>` / `abschnitt:<id>` → das Paar, wie der Server es ersetzt. */
function vonPaar(von: string | undefined): {
  einheit_id: number | null;
  abschnitt_id: number | null;
} {
  const treffer = /^(einheit|abschnitt):(\d+)$/.exec(von ?? '');
  if (!treffer) return { einheit_id: null, abschnitt_id: null };
  const id = Number(treffer[2]);
  return treffer[1] === 'einheit'
    ? { einheit_id: id, abschnitt_id: null }
    : { einheit_id: null, abschnitt_id: id };
}

/**
 * Nur die geänderten Felder (design.md D9): ein gleicher Wert geht nicht mit, damit die Korrektur
 * nichts überschreibt, was jemand anderes inzwischen geändert hat. Der Von-Bezug geht als Paar.
 * Leer = keine Änderung, die Karte sendet dann nichts.
 */
export function korrekturAenderung(m: Meldung, w: KorrekturWerte): MeldungKorrekturPatch {
  const a: MeldungKorrekturPatch = {};
  if (w.meldungsart !== m.meldungsart) a.meldungsart = w.meldungsart;
  if (w.prioritaet !== m.prioritaet) a.prioritaet = w.prioritaet;
  if (w.richtung !== m.richtung) a.richtung = w.richtung;
  if ((w.von ?? undefined) !== vonWert(m)) Object.assign(a, vonPaar(w.von));
  const empfaenger = w.empfaenger?.trim() ?? '';
  if (empfaenger !== (m.empfaenger ?? '')) a.empfaenger = empfaenger === '' ? null : empfaenger;
  const funktion = w.empfaenger_funktion ?? null;
  if (funktion !== (m.empfaenger_funktion ?? null)) a.empfaenger_funktion = funktion;
  return a;
}

export function istLeer(a: MeldungKorrekturPatch): boolean {
  return Object.keys(a).length === 0;
}

/** Sofort (Art oder Priorität), wie am Server (`MeldungAnzeige::ist_sofort`). */
export function istSofort(m: Pick<Meldung, 'meldungsart' | 'prioritaet'>): boolean {
  return m.meldungsart === 'sofortmeldung' || m.prioritaet === 'sofort';
}

/**
 * Ob die Korrektur eine Meldung erst zur Sofortmeldung macht (LLH-1380). Dann löst das Speichern
 * den Sofortalarm aus, einmal je Meldung (`crates/lifeline-fachmodule/src/meldung/korrektur.rs`, `Heraufstufung`); die Karte
 * sagt das vor dem Speichern.
 */
export function wirdHeraufgestuft(
  m: Pick<Meldung, 'meldungsart' | 'prioritaet'>,
  w: Pick<KorrekturWerte, 'meldungsart' | 'prioritaet'>,
): boolean {
  return !istSofort(m) && istSofort(w);
}

/** Werte der Lage-Angaben einer Meldung in der Lage (Lage-Text, Verortung). */
export interface LageWerte {
  text: string;
  /** Wert des Ortsfelds, wie er hinausgeht (`ortFelder`, LLH-2307). */
  ort: OrtFelder;
}

/**
 * Nur die geänderten Lage-Angaben. Ein leerer Text lässt den Wortlaut gelten (`''` am Server);
 * ein entfernter Ort geht als `null`-Paar, ein geleerter Ortstext als `null`.
 */
export function lageAenderung(
  vorher: { text: string; lat?: number | null; lon?: number | null; ort?: string | null },
  w: LageWerte,
): MeldungKorrekturPatch {
  const a: MeldungKorrekturPatch = {};
  const text = w.text.trim();
  if (text !== vorher.text) a.lage_text = text;
  if (w.ort.text !== (vorher.ort ?? null)) a.lage_ort = w.ort.text;
  const alt =
    vorher.lat != null && vorher.lon != null ? { lat: vorher.lat, lon: vorher.lon } : null;
  if (w.ort.lat !== (alt?.lat ?? null) || w.ort.lon !== (alt?.lon ?? null)) {
    a.lat = w.ort.lat;
    a.lon = w.ort.lon;
  }
  return a;
}

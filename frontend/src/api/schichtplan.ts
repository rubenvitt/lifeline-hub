import { apiDatei, apiGet, apiSend, apiUpload } from './client';
import { schreibweiseQuery, type Schreibweise } from '../anzeige/schreibweise';
import type {
  Schichtplan,
  SchichtplanEntscheidungenEingabe,
  SchichtplanImportErgebnis,
  SchichtplanImportVorschau,
  SchichtplanBlockAendernBody,
  SchichtplanBlockBody,
  SchichtplanErzeugenBody,
  SchichtplanGrenzwerteBody,
  SchichtplanHelfer,
  SchichtplanHelferAendernBody,
  SchichtplanHelferBody,
  SchichtplanWechsel,
  SchichtplanWechselBody,
  SchichtplanWechselVorlage,
} from './types';

/**
 * Schichtplan eines Einsatzes (LLH-1552): Blöcke an Einheiten, UHS und der Zeile „Pause“ mit
 * Soll und Prüfbefunden. Der Plan ist Soll, er ändert weder Zuordnung noch Fälligkeit. Jeder
 * Schreibweg eines Blocks liefert den ganzen Plan, weil sich Befunde anderer Blöcke mitändern.
 */
const basis = (einsatzId: number) => `/api/incidents/${einsatzId}/reliefs/shift-plan`;

/** Ohne Freigabe des Moduls Personal sind `personen` und `helfer` `null`. */
export function fetchSchichtplan(einsatzId: number): Promise<Schichtplan> {
  return apiGet<Schichtplan>(basis(einsatzId));
}

/** Überschneidung am selben Posten (außer der Pause) ist 422. */
export function createSchichtplanBlock(
  einsatzId: number,
  body: SchichtplanBlockBody,
): Promise<Schichtplan> {
  return apiSend<Schichtplan>(`${basis(einsatzId)}/blocks`, 'POST', body);
}

/** Auch Verschieben in eine andere Zeile (`posten`); veralteter Stand ist 409. */
export function updateSchichtplanBlock(
  einsatzId: number,
  blockId: number,
  body: SchichtplanBlockAendernBody,
): Promise<Schichtplan> {
  return apiSend<Schichtplan>(`${basis(einsatzId)}/blocks/${blockId}`, 'PATCH', body);
}

export function deleteSchichtplanBlock(
  einsatzId: number,
  blockId: number,
  version: number,
): Promise<void> {
  return apiSend<void>(`${basis(einsatzId)}/blocks/${blockId}?version=${version}`, 'DELETE');
}

/** Füllt den Zeitraum am Posten (alles oder nichts; Konflikte als 422 mit Zeilen). */
export function erzeugeSchichten(
  einsatzId: number,
  body: SchichtplanErzeugenBody,
): Promise<Schichtplan> {
  return apiSend<Schichtplan>(`${basis(einsatzId)}/generate`, 'POST', body);
}

export function updateSchichtplanGrenzwerte(
  einsatzId: number,
  body: SchichtplanGrenzwerteBody,
): Promise<Schichtplan> {
  return apiSend<Schichtplan>(`${basis(einsatzId)}/limits`, 'PATCH', body);
}

export function createSchichtplanHelfer(
  einsatzId: number,
  body: SchichtplanHelferBody,
): Promise<SchichtplanHelfer> {
  return apiSend<SchichtplanHelfer>(`${basis(einsatzId)}/helpers`, 'POST', body);
}

export function updateSchichtplanHelfer(
  einsatzId: number,
  helferId: number,
  body: SchichtplanHelferAendernBody,
): Promise<SchichtplanHelfer> {
  return apiSend<SchichtplanHelfer>(`${basis(einsatzId)}/helpers/${helferId}`, 'PATCH', body);
}

/** Nimmt den Helfer aus allen Blöcken. */
export function deleteSchichtplanHelfer(einsatzId: number, helferId: number): Promise<void> {
  return apiSend<void>(`${basis(einsatzId)}/helpers/${helferId}`, 'DELETE');
}

/**
 * Der nächste Wechsel eines UHS- oder Pausenblocks (LLH-1555): wer kommt, geht, bleibt oder in
 * Pause geht. Verlangt Personal, an der UHS dazu Unfallhilfsstellen (403).
 */
export function fetchSchichtplanWechsel(
  einsatzId: number,
  blockId: number,
): Promise<SchichtplanWechselVorlage> {
  return apiGet<SchichtplanWechselVorlage>(`${basis(einsatzId)}/blocks/${blockId}/handovers`);
}

/** Schon vollzogen ist 409; kein Pausenstatus oder Pause nicht begonnen ist 422. */
export function vollzieheSchichtplanWechsel(
  einsatzId: number,
  blockId: number,
  body: SchichtplanWechselBody,
): Promise<SchichtplanWechsel> {
  return apiSend<SchichtplanWechsel>(
    `${basis(einsatzId)}/blocks/${blockId}/handovers`,
    'POST',
    body,
  );
}

/** Legt zurück, was noch den Stand des Wechsels trägt; den Pausenbeginn erst nach dem Ende. */
export function nimmSchichtplanWechselZurueck(
  einsatzId: number,
  wechselId: number,
): Promise<SchichtplanWechsel> {
  return apiSend<SchichtplanWechsel>(`${basis(einsatzId)}/handovers/${wechselId}/undo`, 'POST');
}

function einleseDaten(datei: File, entscheidungen: SchichtplanEntscheidungenEingabe): FormData {
  const daten = new FormData();
  daten.append('datei', datei);
  daten.append('entscheidungen', JSON.stringify(entscheidungen));
  return daten;
}

/** Zeit für Lesen und Abgleich einer großen Datei (bis 5.000 Zeilen). */
const EINLESEN_TIMEOUT_MS = 60_000;

/**
 * Schichtplan einlesen, Vorschau (LLH-1556): schreibt nichts; Fehler stehen in der Antwort
 * (`uebernehmbar: false`). Eine unlesbare Datei ist 400.
 */
export function schichtplanEinlesenVorschau(
  einsatzId: number,
  datei: File,
  entscheidungen: SchichtplanEntscheidungenEingabe,
): Promise<SchichtplanImportVorschau> {
  return apiUpload<SchichtplanImportVorschau>(
    `${basis(einsatzId)}/import/preview`,
    einleseDaten(datei, entscheidungen),
    { timeoutMs: EINLESEN_TIMEOUT_MS },
  );
}

/**
 * Schichtplan einlesen, Übernehmen: dieselbe Datei und die Wahl aus der Vorschau, alles oder
 * nichts. Fehler sind 422 mit Zeilen, ein neuer Posten ohne Freigabe seines Moduls 403.
 */
export function schichtplanEinlesen(
  einsatzId: number,
  datei: File,
  entscheidungen: SchichtplanEntscheidungenEingabe,
): Promise<SchichtplanImportErgebnis> {
  return apiUpload<SchichtplanImportErgebnis>(
    `${basis(einsatzId)}/import`,
    einleseDaten(datei, entscheidungen),
    { timeoutMs: EINLESEN_TIMEOUT_MS },
  );
}

/** Zeit für das Schreiben einer großen Mappe (bis 2.000 Schichten). */
const MAPPE_TIMEOUT_MS = 60_000;

/**
 * Der Schichtplan als Excel-Mappe (LLH-1557): Austausch, Übersicht, Je Posten, Je Person,
 * Befunde. Ohne Freigabe des Moduls Personal 403. Der Server schickt keinen Dateinamen. Die
 * lesbaren Blätter nennen ihre Zeiten in der gewählten Schreibweise (LLH-2435), Vorgabe Einsatz.
 */
export function loadSchichtplanMappe(
  einsatzId: number,
  schreibweise: Schreibweise = 'einsatz',
): Promise<Blob> {
  return apiDatei(`${basis(einsatzId)}/export${schreibweiseQuery(schreibweise)}`, {
    timeoutMs: MAPPE_TIMEOUT_MS,
  });
}

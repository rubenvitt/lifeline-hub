import { apiDatei, apiGet, apiSend } from './client';
import { schreibweiseQuery, type Schreibweise } from '../anzeige/schreibweise';
import type { ProgrammpunktEingabe } from './programmpunkte';
import type {
  Planung,
  PlanungAendernBody,
  PlanungBlockAendernBody,
  PlanungBlockBody,
  PlanungBody,
  PlanungErzeugenBody,
  PlanungKopierenBody,
  PlanungListeneintrag,
  PlanungPostenAendernBody,
  PlanungPostenBody,
  PlanungUebernahmeBody,
  PlanungUebernahmeErgebnis,
  PlanungUebernahmeVorschau,
  PlanungUebernehmenBody,
  PlanSymbol,
  PlanSymbolBody,
  PlanSymbolPatch,
  PlanZone,
  PlanZoneBody,
  PlanZonePatch,
  Programmpunkt,
  SchichtplanHelfer,
  SchichtplanHelferAendernBody,
  SchichtplanHelferBody,
} from './types';

/**
 * Vorplanung ohne Einsatz (LLH-1561, Spec `vorplanung`): Planungen der eigenen Organisation mit
 * Posten, Blöcken und Helfern. Lesen und schreiben nur System-Admin und org-weite Führungskraft
 * (sonst 403), eine fremde Planung ist 404. Jeder Schreibweg an Planung, Posten und Blöcken liefert
 * die ganze Planung, weil sich Befunde und Kennzahlen mitändern; live kommt sie über `planung`.
 */
const basis = (id: number) => `/api/plans/${id}`;

/** Offene zuerst, dann nach Beginn; ältere ohne gerechnete Kennzahlen. */
export function listPlanungen(): Promise<PlanungListeneintrag[]> {
  return apiGet<PlanungListeneintrag[]>('/api/plans');
}

export function loadPlanung(id: number): Promise<Planung> {
  return apiGet<Planung>(basis(id));
}

/** Bezeichnung doppelt (ohne Groß und Klein) ist 409, Zeitraum über 366 Tage 400. */
export function createPlanung(body: PlanungBody): Promise<Planung> {
  return apiSend<Planung>('/api/plans', 'POST', body);
}

/** „Als Kopie anlegen“ (LLH-2299): eine offene Planung mit allem, um ganze Tage verschoben. */
export function copyPlanung(id: number, body: PlanungKopierenBody): Promise<Planung> {
  return apiSend<Planung>(`${basis(id)}/copy`, 'POST', body);
}

export function updatePlanung(id: number, body: PlanungAendernBody): Promise<Planung> {
  return apiSend<Planung>(basis(id), 'PATCH', body);
}

export function deletePlanung(id: number): Promise<void> {
  return apiSend<void>(basis(id), 'DELETE');
}

export function createPlanungPosten(id: number, body: PlanungPostenBody): Promise<Planung> {
  return apiSend<Planung>(`${basis(id)}/posts`, 'POST', body);
}

export function updatePlanungPosten(
  id: number,
  postenId: number,
  body: PlanungPostenAendernBody,
): Promise<Planung> {
  return apiSend<Planung>(`${basis(id)}/posts/${postenId}`, 'PATCH', body);
}

/** Mit Personen in seinen Blöcken nur mit `mitBloecken` (422 sonst). */
export function deletePlanungPosten(
  id: number,
  postenId: number,
  mitBloecken: boolean,
): Promise<void> {
  const query = mitBloecken ? '?mit_bloecken=true' : '';
  return apiSend<void>(`${basis(id)}/posts/${postenId}${query}`, 'DELETE');
}

/** Die ganze Reihenfolge, jeder Posten genau einmal (422 sonst). */
export function updatePlanungPostenReihenfolge(id: number, postenIds: number[]): Promise<Planung> {
  return apiSend<Planung>(`${basis(id)}/posts/order`, 'PUT', { posten_ids: postenIds });
}

/** Überschneidung am selben Posten (außer der Pause) ist 422. */
export function createPlanungBlock(id: number, body: PlanungBlockBody): Promise<Planung> {
  return apiSend<Planung>(`${basis(id)}/blocks`, 'POST', body);
}

/** Auch Verschieben an einen anderen Posten; veralteter Stand ist 409. */
export function updatePlanungBlock(
  id: number,
  blockId: number,
  body: PlanungBlockAendernBody,
): Promise<Planung> {
  return apiSend<Planung>(`${basis(id)}/blocks/${blockId}`, 'PATCH', body);
}

export function deletePlanungBlock(id: number, blockId: number, version: number): Promise<void> {
  return apiSend<void>(`${basis(id)}/blocks/${blockId}?version=${version}`, 'DELETE');
}

/** Füllt den Zeitraum am Posten (alles oder nichts; Konflikte als 422 mit Zeilen). */
export function erzeugePlanungSchichten(id: number, body: PlanungErzeugenBody): Promise<Planung> {
  return apiSend<Planung>(`${basis(id)}/generate`, 'POST', body);
}

export function createPlanungHelfer(
  id: number,
  body: SchichtplanHelferBody,
): Promise<SchichtplanHelfer> {
  return apiSend<SchichtplanHelfer>(`${basis(id)}/helpers`, 'POST', body);
}

export function updatePlanungHelfer(
  id: number,
  helferId: number,
  body: SchichtplanHelferAendernBody,
): Promise<SchichtplanHelfer> {
  return apiSend<SchichtplanHelfer>(`${basis(id)}/helpers/${helferId}`, 'PATCH', body);
}

/** Nimmt den Helfer aus allen Blöcken. */
export function deletePlanungHelfer(id: number, helferId: number): Promise<void> {
  return apiSend<void>(`${basis(id)}/helpers/${helferId}`, 'DELETE');
}

/**
 * Programmpunkte der Planung (LLH-1583): dieselben Grenzen wie am Einsatz (höchstens 50, sonst
 * 422). Die Übernahme legt sie im Einsatz an; danach ist jeder Schreibweg 409.
 */
export function createPlanungProgrammpunkt(
  id: number,
  daten: ProgrammpunktEingabe,
): Promise<Programmpunkt> {
  return apiSend<Programmpunkt>(`${basis(id)}/agenda-items`, 'POST', daten);
}

export function updatePlanungProgrammpunkt(
  id: number,
  punktId: number,
  daten: Partial<ProgrammpunktEingabe>,
): Promise<Programmpunkt> {
  return apiSend<Programmpunkt>(`${basis(id)}/agenda-items/${punktId}`, 'PATCH', daten);
}

export function deletePlanungProgrammpunkt(id: number, punktId: number): Promise<void> {
  return apiSend<void>(`${basis(id)}/agenda-items/${punktId}`, 'DELETE');
}

/**
 * Karte der Planung (LLH-2582): Flächen, Linien und freie taktische Zeichen. Nur reine Zeichnung
 * (Gefahrengebiet und Evakuierungsbezirk 422), höchstens 500 je Art; die Übernahme legt sie auf
 * die Lagekarte des neuen Einsatzes, danach ist jeder Schreibweg 409.
 */
export function listPlanZonen(id: number): Promise<PlanZone[]> {
  return apiGet<PlanZone[]>(`${basis(id)}/zones`);
}

export function createPlanZone(id: number, daten: PlanZoneBody): Promise<PlanZone> {
  return apiSend<PlanZone>(`${basis(id)}/zones`, 'POST', daten);
}

export function updatePlanZone(
  id: number,
  zoneId: number,
  daten: PlanZonePatch,
): Promise<PlanZone> {
  return apiSend<PlanZone>(`${basis(id)}/zones/${zoneId}`, 'PATCH', daten);
}

export function deletePlanZone(id: number, zoneId: number): Promise<void> {
  return apiSend<void>(`${basis(id)}/zones/${zoneId}`, 'DELETE');
}

export function listPlanSymbole(id: number): Promise<PlanSymbol[]> {
  return apiGet<PlanSymbol[]>(`${basis(id)}/free-symbols`);
}

export function createPlanSymbol(id: number, daten: PlanSymbolBody): Promise<PlanSymbol> {
  return apiSend<PlanSymbol>(`${basis(id)}/free-symbols`, 'POST', daten);
}

export function updatePlanSymbol(
  id: number,
  symbolId: number,
  daten: PlanSymbolPatch,
): Promise<PlanSymbol> {
  return apiSend<PlanSymbol>(`${basis(id)}/free-symbols/${symbolId}`, 'PATCH', daten);
}

export function deletePlanSymbol(id: number, symbolId: number): Promise<void> {
  return apiSend<void>(`${basis(id)}/free-symbols/${symbolId}`, 'DELETE');
}

/**
 * Vorschau der Übernahme in einen neuen oder laufenden Einsatz (LLH-1587): schreibt nichts,
 * Fehler stehen in der Antwort (`uebernehmbar: false`). Ein fremder Einsatz ist 404, ohne
 * Schreibrecht 403, ein abgeschlossener oder eine schon übernommene Planung 409. `stand` ist der
 * Stand der Planung, auf dem sie beruht (LLH-1610).
 */
export function planungUebernahmeVorschau(
  id: number,
  body: PlanungUebernahmeBody,
): Promise<PlanungUebernahmeVorschau> {
  return apiSend<PlanungUebernahmeVorschau>(`${basis(id)}/transfer/preview`, 'POST', body);
}

/**
 * Übernimmt in EINER Transaktion; danach ist die Planung schreibgeschützt (jeder Schreibweg 409).
 * Hat sich die Planung seit der Vorschau (`stand`) geändert, 409 (LLH-1610).
 */
export function planungUebernehmen(
  id: number,
  body: PlanungUebernehmenBody,
): Promise<PlanungUebernahmeErgebnis> {
  return apiSend<PlanungUebernahmeErgebnis>(`${basis(id)}/transfer`, 'POST', body);
}

/** Zeit für das Schreiben einer großen Mappe, wie beim Schichtplan eines Einsatzes. */
const MAPPE_TIMEOUT_MS = 60_000;

/**
 * Die Planung als Excel-Mappe (LLH-1557 Teil B, Spec `vorplanung`): dieselben Blätter wie der
 * Schichtplan eines Einsatzes, Zeiten in der Zone der Organisation. Der Server schickt keinen
 * Dateinamen.
 */
export function loadPlanungMappe(
  id: number,
  schreibweise: Schreibweise = 'einsatz',
): Promise<Blob> {
  // „Einsatz“ heißt hier die Darstellung der Organisation: eine Planung hat keinen Einsatz.
  return apiDatei(`${basis(id)}/export${schreibweiseQuery(schreibweise)}`, {
    timeoutMs: MAPPE_TIMEOUT_MS,
  });
}

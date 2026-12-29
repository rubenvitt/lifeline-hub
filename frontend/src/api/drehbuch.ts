import { apiDateiMitName, apiGet, apiSend } from './client';
import type {
  Drehbuch,
  DrehbuchKopf,
  GespeichertesDrehbuch,
  UebungBesetzung,
  Zuordnung,
} from './types';

/**
 * Drehbücher des Trainingsmodus (LLH-2716): Stammdaten der Organisation, lesen und schreiben nur
 * System-Admin und Führungskraft. Die Datei ist das Dokument im Format `lifeline-hub/drehbuch`;
 * der Server prüft und schreibt es kanonisch zurück.
 */
const BASIS = '/api/exercise-scripts';

export function ladeDrehbuecher(): Promise<DrehbuchKopf[]> {
  return apiGet<DrehbuchKopf[]>(BASIS);
}

export function ladeDrehbuch(id: number): Promise<GespeichertesDrehbuch> {
  return apiGet<GespeichertesDrehbuch>(`${BASIS}/${id}`);
}

/** Legt ein Drehbuch an; nimmt das Dokument oder den Inhalt einer eingelesenen Datei. */
export function legeDrehbuchAn(dokument: unknown): Promise<GespeichertesDrehbuch> {
  return apiSend<GespeichertesDrehbuch>(BASIS, 'POST', dokument);
}

export function speichereDrehbuch(id: number, dokument: Drehbuch): Promise<GespeichertesDrehbuch> {
  return apiSend<GespeichertesDrehbuch>(`${BASIS}/${id}`, 'PUT', dokument);
}

export function loescheDrehbuch(id: number): Promise<void> {
  return apiSend<void>(`${BASIS}/${id}`, 'DELETE');
}

/** Die Datei zum Auslesen, mit dem Dateinamen des Servers. */
export function ladeDrehbuchDatei(id: number) {
  return apiDateiMitName(`${BASIS}/${id}/file`);
}

/** Auswahlliste für die, die eine Übung leiten: nur Köpfe, keine Einlagen. */
export function ladeDrehbuchAuswahl(einsatzId: number): Promise<DrehbuchKopf[]> {
  return apiGet<DrehbuchKopf[]>(`/api/incidents/${einsatzId}/exercise/scripts`);
}

export function ladeBesetzung(einsatzId: number): Promise<UebungBesetzung> {
  return apiGet<UebungBesetzung>(`/api/incidents/${einsatzId}/exercise/cast`);
}

export function aendereBesetzung(einsatzId: number, cast: Zuordnung[]): Promise<UebungBesetzung> {
  return apiSend<UebungBesetzung>(`/api/incidents/${einsatzId}/exercise/cast`, 'PUT', { cast });
}

/** „Sprachmodell formuliert“ der Übung an oder aus (LLH-2723); geht auch während der Übung. */
export function setzeSprachmodell(einsatzId: number, enabled: boolean): Promise<UebungBesetzung> {
  return apiSend<UebungBesetzung>(`/api/incidents/${einsatzId}/exercise/language-model`, 'PUT', {
    enabled,
  });
}

/** Rolle gespielt oder besetzt (LLH-2718); geht auch während der Übung. */
export function setzeGespielt(
  einsatzId: number,
  nr: number,
  played: boolean,
): Promise<UebungBesetzung> {
  return apiSend<UebungBesetzung>(`/api/incidents/${einsatzId}/exercise/cast/${nr}/played`, 'PUT', {
    played,
  });
}

import type { DemoDatenStatus, DemoImportAntwort, DemoImportOptionen, DemoLage } from './types';
import { apiGet, apiSend } from './client';

/**
 * Demo-Daten der eigenen Organisation (LFH-690), je Lage (LLH-1576). Alle Endpunkte antworten
 * mit demselben {@link DemoDatenStatus} über ALLE Lagen aus derselben Transaktion wie der
 * Vorgang; ein zweiter Abruf ist nicht nötig. Eine unbekannte Lage im Pfad ist 404.
 *
 * Ohne `--demo-daten` am Backend sind die Routen nicht registriert: 404 heißt „nicht
 * freigeschaltet“, es gibt dafür bewusst keine zweite Quelle.
 *
 * Statuscodes: GET 200 · POST 201 · POST `/reimport` 200 · DELETE 200; 409 bei „schon importiert“
 * (POST) bzw. „nichts importiert“ (DELETE), 422 bei fehlendem Katalogeintrag. Fehler kommen als
 * {@link ApiError} mit dem Servertext.
 *
 * Import und Neu-Import nehmen die Wahl der Übungskonten (LLH-2316) und antworten mit
 * {@link DemoImportAntwort}: dem Status und den Zugängen samt Einmalpasswort (`no-store`). Mit
 * Übungskonten 403 ohne Anmeldung mit Passwort. Die Zugänge gehören NICHT in den Query-Cache.
 */

const PFAD = '/api/demo-data';

/** `GET /api/demo-data` — Stand aller Lagen; 404 ohne Freischaltung. */
export function ladeDemoDatenStatus(): Promise<DemoDatenStatus> {
  return apiGet<DemoDatenStatus>(PFAD);
}

/** `POST /api/demo-data/{lage}` — erstmaliger Import der Lage; 409, wenn sie schon importiert
 *  ist. Die andere Lage bleibt unberührt (LLH-1576). */
export function importiereDemoDaten(
  lage: DemoLage,
  optionen: DemoImportOptionen,
): Promise<DemoImportAntwort> {
  return apiSend<DemoImportAntwort>(`${PFAD}/${lage}`, 'POST', optionen);
}

/** `POST /api/demo-data/{lage}/reimport` — ersetzt den aktiven Import der Lage in EINER
 *  Transaktion; ohne aktiven Import ist es ein erstmaliger Import. */
export function importiereDemoDatenNeu(
  lage: DemoLage,
  optionen: DemoImportOptionen,
): Promise<DemoImportAntwort> {
  return apiSend<DemoImportAntwort>(`${PFAD}/${lage}/reimport`, 'POST', optionen);
}

/** `DELETE /api/demo-data/{lage}` — entfernt den Demo-Einsatz der Lage und ihre unbenutzten
 *  Demo-Stammdaten; 409, wenn die Lage nicht importiert ist. */
export function entferneDemoDaten(lage: DemoLage): Promise<DemoDatenStatus> {
  return apiSend<DemoDatenStatus>(`${PFAD}/${lage}`, 'DELETE');
}

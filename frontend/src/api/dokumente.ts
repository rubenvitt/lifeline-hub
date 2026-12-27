import { apiGet, apiSend, apiUploadMitFortschritt, type UploadFortschritt } from './client';
import type { Dokument, DokumentKategorie } from './types';
import { UPLOAD_TIMEOUT_MS } from './upload';

/**
 * Dateiauswahl der Dokument-Allowlist (`ERLAUBTE_MIME_DOKUMENT` in `crates/lifeline-fachmodule/src/anhang/mod.rs`), geteilt
 * von `DokumentAblegenModal` und der ETB-Schnellerfassung. Der Server prüft ohnehin; das hier
 * filtert nur den Dateidialog vor.
 */
export const DOKUMENT_ACCEPT =
  '.pdf,.jpg,.jpeg,.png,.gif,.webp,.heic,.heif,.tif,.tiff,.txt,.csv,.docx,.xlsx,.pptx';

export type DokumentBezugTyp = 'abschnitt' | 'einheit' | 'etb_eintrag';

export interface DokumentAblage {
  datei: File;
  titel: string;
  kategorie: DokumentKategorie;
  bezug?: { typ: DokumentBezugTyp; id: number };
}

const basis = (einsatzId: number) => `/api/incidents/${einsatzId}/documents`;

export function listeDokumente(einsatzId: number): Promise<Dokument[]> {
  return apiGet<Dokument[]>(basis(einsatzId));
}

/** Legt ab und meldet den Stand der Übertragung (LFH-654, Prüfliste LFH-632 Zeile 2 · 3). */
export function legeDokumentAb(
  einsatzId: number,
  eingabe: DokumentAblage,
  onFortschritt?: (stand: UploadFortschritt) => void,
): Promise<Dokument> {
  const fd = new FormData();
  fd.append('datei', eingabe.datei);
  fd.append('titel', eingabe.titel);
  fd.append('kategorie', eingabe.kategorie);
  if (eingabe.bezug) {
    fd.append('bezug_typ', eingabe.bezug.typ);
    fd.append('bezug_id', String(eingabe.bezug.id));
  }
  return apiUploadMitFortschritt<Dokument>(basis(einsatzId), fd, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
    onFortschritt,
  });
}

/**
 * Body von `PATCH …/documents/{did}` (LFH-656, handgepflegt wie jedes Request-DTO). Ein fehlendes
 * Feld bleibt; der Bezug kommt als Paar — beide `null` entfernt ihn, eine Mischung ist 422.
 */
export interface DokumentPatch {
  titel?: string;
  kategorie?: DokumentKategorie;
  bezug_typ?: DokumentBezugTyp | null;
  bezug_id?: number | null;
}

export function aendereDokument(
  einsatzId: number,
  dokumentId: number,
  aenderung: DokumentPatch,
): Promise<Dokument> {
  return apiSend<Dokument>(`${basis(einsatzId)}/${dokumentId}`, 'PATCH', aenderung);
}

export function entferneDokument(einsatzId: number, dokumentId: number): Promise<void> {
  return apiSend<void>(`${basis(einsatzId)}/${dokumentId}`, 'DELETE');
}

/** Download über die modul-gegatete Route — nie über `/attachments` (dort 404, LFH-632 E8). */
export function dokumentDownloadPfad(einsatzId: number, dokumentId: number): string {
  return `${basis(einsatzId)}/${dokumentId}/file`;
}

import { ApiError, apiGet, apiSend, apiUploadMitFortschritt, NetzFehler } from './client';
import type { UploadFortschritt } from './client';
import type { Dokument, DocumentInbox, InboxDisplayCode } from './types';
import { UPLOAD_TIMEOUT_MS } from './upload';
import type { DokumentBezugTyp } from './dokumente';

// Dokumenten-Eingang (LLH-2292, ADR-0170): Eingänge vor der Ablage, die QR-Anzeige der Führung
// und der Upload von Externen ohne Sitzung (`/eingang`).

const basis = (einsatzId: number) => `/api/incidents/${einsatzId}/document-inbox`;

/** Offene Eingänge zuerst, dann die erledigten der letzten 24 Stunden; die Mitarbeit nur ihre. */
export function ladeDokumentEingang(einsatzId: number): Promise<DocumentInbox> {
  return apiGet<DocumentInbox>(basis(einsatzId));
}

export interface EingangAblageEingabe {
  datei: File;
  hinweis?: string;
}

/** Legt eine Datei in den Eingang (Mitarbeit; Führung darf es auch). */
export function legeInDenEingang(
  einsatzId: number,
  eingabe: EingangAblageEingabe,
  onFortschritt?: (stand: UploadFortschritt) => void,
): Promise<void> {
  const fd = new FormData();
  fd.append('file', eingabe.datei);
  const hinweis = eingabe.hinweis?.trim();
  if (hinweis) fd.append('note', hinweis);
  return apiUploadMitFortschritt<void>(basis(einsatzId), fd, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
    onFortschritt,
  });
}

/** Body von `POST …/document-inbox/{eid}/accept` (handgepflegt wie jedes Request-DTO). */
export interface EingangUebernahmeBody {
  title: string;
  category: Dokument['kategorie'];
  reference_type?: DokumentBezugTyp;
  reference_id?: number;
}

/** Übernimmt einen offenen Eingang in die Dokumente; 409, wenn ihn jemand schon erledigt hat. */
export function uebernimmEingang(
  einsatzId: number,
  eingangId: number,
  uebernahme: EingangUebernahmeBody,
): Promise<Dokument> {
  return apiSend<Dokument>(`${basis(einsatzId)}/${eingangId}/accept`, 'POST', uebernahme);
}

/** Verwirft einen offenen Eingang; die Datei bleibt bis zur Schwärzung gespeichert. */
export function verwirfEingang(einsatzId: number, eingangId: number): Promise<void> {
  return apiSend<void>(`${basis(einsatzId)}/${eingangId}/discard`, 'POST');
}

/** Datei eines Eingangs, solange er sie trägt (nach der Übernahme liegt sie beim Dokument). */
export function eingangDateiPfad(einsatzId: number, eingangId: number): string {
  return `${basis(einsatzId)}/${eingangId}/file`;
}

/** Öffnet eine QR-Anzeige samt erstem Code; 422, solange die Instanz kein HTTPS nachweist. */
export function oeffneQrAnzeige(einsatzId: number): Promise<InboxDisplayCode> {
  return apiSend<InboxDisplayCode>(`${basis(einsatzId)}/displays`, 'POST');
}

/** Der nächste Code; 409, wenn die Anzeige beendet ist. */
export function erneuereQrCode(einsatzId: number, displayId: number): Promise<InboxDisplayCode> {
  return apiSend<InboxDisplayCode>(`${basis(einsatzId)}/displays/${displayId}/codes`, 'POST');
}

/** Beendet die Anzeige; der letzte Code gilt bis zu seinem Ablauf. */
export function schliesseQrAnzeige(einsatzId: number, displayId: number): Promise<void> {
  return apiSend<void>(`${basis(einsatzId)}/displays/${displayId}/close`, 'POST');
}

/** Beendet die Anzeige und sperrt ihre Codes sofort. */
export function sperreQrAnzeige(einsatzId: number, displayId: number): Promise<void> {
  return apiSend<void>(`${basis(einsatzId)}/displays/${displayId}/lock`, 'POST');
}

/** Route für Externe; der Code reist nur als `Authorization: Bearer`, nie im Pfad. */
export const EXTERN_EINGANG = '/api/external/v1/document-inbox';

/**
 * Ob der Code gerade annimmt (Seite `/eingang`). Ohne Cookie (`credentials: 'omit'`): der Code
 * gilt für sich. 204 → `true`, 401 → `false`; alles andere wirft.
 */
export async function pruefeEingangCode(code: string): Promise<boolean> {
  let res: Response;
  try {
    res = await fetch(EXTERN_EINGANG, {
      credentials: 'omit',
      cache: 'no-store',
      headers: { Authorization: `Bearer ${code}` },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new NetzFehler();
  }
  if (res.status === 204) return true;
  if (res.status === 401) return false;
  let message = `Serverfehler (${res.status})`;
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === 'string') message = body.error;
  } catch {
    // keine JSON-Antwort
  }
  throw new ApiError(res.status, message, { ohneSitzung: true });
}

export interface EingangSendungEingabe {
  datei: File;
  senderName: string;
  senderUnit: string;
  note?: string;
}

/**
 * Eine Datei eines Externen über den Code (Seite `/eingang`), mit Fortschritt. Ohne Sitzung:
 * der Code geht als Bearer, eine 401 heißt „Code gilt nicht mehr“, nicht „abgemeldet“.
 */
export function sendeAnEingang(
  code: string,
  sendung: EingangSendungEingabe,
  onFortschritt?: (stand: UploadFortschritt) => void,
): Promise<void> {
  const fd = new FormData();
  fd.append('sender_name', sendung.senderName.trim());
  fd.append('sender_unit', sendung.senderUnit.trim());
  const note = sendung.note?.trim();
  if (note) fd.append('note', note);
  fd.append('file', sendung.datei);
  return apiUploadMitFortschritt<void>(EXTERN_EINGANG, fd, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
    onFortschritt,
    bearer: code,
  });
}

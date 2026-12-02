import {
  apiGet,
  apiSend,
  apiUploadMitFortschritt,
  ladeBlob,
  type UploadFortschritt,
} from './client';
import type { components } from './types.generated';
import { UPLOAD_TIMEOUT_MS } from './upload';
import { throwIfWirdGeholt } from './anhangAbruf';

// `Hintergrundbild` ist ein Re-Export des generierten Schemas; `BildPatch` bleibt als Eingabe-DTO
// handgepflegt. `Ecke`/`Ecken` sind FE-lokale Tupel für den `ecken`-Multipart-Teil.

export type Ecke = [number, number]; // [lng, lat]
export type Ecken = [Ecke, Ecke, Ecke, Ecke];

/** Rust: `HintergrundbildAnzeige` (Anzeige-DTO ohne BLOB-Bytes). `opazitaet` 0..100. */
export type Hintergrundbild = components['schemas']['HintergrundbildAnzeige'];

interface BildPatch {
  name?: string;
  ecken_json?: string;
  opazitaet?: number;
  sichtbar?: boolean;
  reihenfolge?: number;
  /** Verschieben/Freigeben (LFH-320): Ziel-Ansicht oder `null` = auf alle Ansichten. */
  ansicht_id?: number | null;
}

const basis = (einsatzId: number) => `/api/incidents/${einsatzId}/map/background-images`;

export function listeHintergrundbilder(einsatzId: number): Promise<Hintergrundbild[]> {
  return apiGet<Hintergrundbild[]>(basis(einsatzId));
}

/**
 * Lädt hoch und meldet den Stand der Übertragung (bis 25 MiB, `MAX_GROESSE` des Servers). Den
 * Namen leitet der Server aus dem Dateinamen ab und kürzt ihn (LLH-2188); ein mitgeschickter
 * `name` gälte als getippt und wäre über `KARTE_BILD_NAME_MAX` ein 400.
 */
export function ladeHintergrundbildHoch(
  einsatzId: number,
  datei: File,
  ecken: Ecken,
  ansichtId?: number | null,
  onFortschritt?: (stand: UploadFortschritt) => void,
): Promise<Hintergrundbild> {
  const fd = new FormData();
  fd.append('datei', datei);
  fd.append('ecken', JSON.stringify(ecken));
  // Ansichts-Zugehörigkeit (LFH-320) als Multipart-Feld — es gibt keinen JSON-Body.
  if (ansichtId != null) fd.append('ansicht_id', String(ansichtId));
  return apiUploadMitFortschritt<Hintergrundbild>(basis(einsatzId), fd, {
    timeoutMs: UPLOAD_TIMEOUT_MS,
    onFortschritt,
  });
}

export function aktualisiereHintergrundbild(
  einsatzId: number,
  id: number,
  patch: BildPatch,
): Promise<Hintergrundbild> {
  return apiSend<Hintergrundbild>(`${basis(einsatzId)}/${id}`, 'PATCH', patch);
}

export function loescheHintergrundbild(einsatzId: number, id: number): Promise<void> {
  return apiSend<void>(`${basis(einsatzId)}/${id}`, 'DELETE');
}

export function bildDownloadPfad(einsatzId: number, id: number): string {
  return `${basis(einsatzId)}/${id}/download`;
}

/** Lädt die Bild-Bytes (same-origin, mit Cookies) und liefert eine Object-URL.
 *  Aufrufer MUSS die URL später mit URL.revokeObjectURL freigeben. Bis zur Antwort gilt 15 s,
 *  danach keine feste Gesamtdauer: ein Bild hat bis 25 MiB und bricht erst nach einer Minute
 *  ohne neue Portion ab ({@link ladeBlob}, LLH-2342). `signal` bricht zusätzlich ab (Karte
 *  verlassen, Einsatzwechsel; LFH-943). */
export async function ladeBildBlobUrl(
  einsatzId: number,
  id: number,
  signal?: AbortSignal,
): Promise<string> {
  const { datei } = await ladeBlob(bildDownloadPfad(einsatzId, id), {
    signal,
    pruefe: async (res) => {
      // Am Spiegel kommt der Inhalt auf Abruf (LLH-1492, D8): 409 „wird geholt“ statt eines Fehlers.
      await throwIfWirdGeholt(res);
      if (!res.ok) throw new Error(`Bild ${id} konnte nicht geladen werden (${res.status})`);
    },
  });
  return URL.createObjectURL(datei);
}

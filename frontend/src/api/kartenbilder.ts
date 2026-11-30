import { apiGet, apiSend, apiUploadMitFortschritt, type UploadFortschritt } from './client';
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

/**
 * Bricht ab, sobald eines der Signale abbricht. `AbortSignal.any` erst ab Safari 17.4; der Ersatz
 * meldet sich mit `loesen()` wieder ab, sonst sammelte das langlebige Signal des Aufrufers je
 * Download einen Hörer.
 */
export function eines(a: AbortSignal, b: AbortSignal): { signal: AbortSignal; loesen: () => void } {
  if (typeof AbortSignal.any === 'function')
    return { signal: AbortSignal.any([a, b]), loesen() {} };
  const ctrl = new AbortController();
  const abmelden: Array<() => void> = [];
  for (const s of [a, b]) {
    if (s.aborted) {
      ctrl.abort(s.reason);
      continue;
    }
    const hoerer = () => ctrl.abort(s.reason);
    s.addEventListener('abort', hoerer, { once: true });
    abmelden.push(() => s.removeEventListener('abort', hoerer));
  }
  return { signal: ctrl.signal, loesen: () => abmelden.forEach((f) => f()) };
}

/** Lädt die Bild-Bytes (same-origin, mit Cookies) und liefert eine Object-URL.
 *  Aufrufer MUSS die URL später mit URL.revokeObjectURL freigeben. `signal` bricht zusätzlich
 *  zur 15-s-Grenze ab (Karte verlassen, Einsatzwechsel; LFH-943). */
export async function ladeBildBlobUrl(
  einsatzId: number,
  id: number,
  signal?: AbortSignal,
): Promise<string> {
  const grenze = AbortSignal.timeout(15_000);
  const beide = signal ? eines(signal, grenze) : { signal: grenze, loesen() {} };
  try {
    const res = await fetch(bildDownloadPfad(einsatzId, id), {
      credentials: 'same-origin',
      signal: beide.signal,
    });
    // Am Spiegel kommt der Inhalt auf Abruf (LLH-1492, D8): 409 „wird geholt“ statt eines Fehlers.
    await throwIfWirdGeholt(res);
    if (!res.ok) throw new Error(`Bild ${id} konnte nicht geladen werden (${res.status})`);
    return URL.createObjectURL(await res.blob());
  } finally {
    beide.loesen();
  }
}

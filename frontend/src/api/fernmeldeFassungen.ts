import { apiGet, apiSend } from './client';
import type { FernmeldeFassung, FernmeldeFassungDokument, FernmeldePlan } from './types';

/**
 * Client der Fassungen der Fernmeldepläne (LLH-2604, ADR-0183) unter `…/staff/comms-editions`,
 * Recht des Fernmeldewesens. Eine ausgegebene Fassung ändert sich nie: es gibt nur Lesen und das
 * Ausgeben der nächsten. Live über das `fernmeldewesen`-Ereignis.
 */

function fassungen(einsatzId: number): string {
  return `/api/incidents/${einsatzId}/staff/comms-editions`;
}

/** Alle Fassungen des Einsatzes, neueste zuerst, ohne Inhalt. */
export function listeFernmeldeFassungen(einsatzId: number): Promise<FernmeldeFassung[]> {
  return apiGet<FernmeldeFassung[]>(fassungen(einsatzId));
}

/** Eine Fassung mit ihrem eingefrorenen Inhalt (`daten`). */
export function ladeFernmeldeFassung(
  einsatzId: number,
  nummer: number,
): Promise<FernmeldeFassungDokument> {
  return apiGet<FernmeldeFassungDokument>(`${fassungen(einsatzId)}/${nummer}`);
}

export interface FassungAusgebenEingabe {
  /** Die erwartete nächste Nummer; ist inzwischen eine andere ausgegeben, antwortet der Server 409. */
  nummer: number;
  plaene: FernmeldePlan[];
  /** `ab-<id>` oder fehlt = Gesamt. */
  ausschnitt?: string | null;
  /** UTC ohne Zone; fehlt = sofort. */
  gueltig_ab?: string | null;
  seit_nummer?: number | null;
  aenderungen: string[];
  luecken: number;
}

export function gibFernmeldeFassungAus(
  einsatzId: number,
  eingabe: FassungAusgebenEingabe,
): Promise<FernmeldeFassungDokument> {
  return apiSend<FernmeldeFassungDokument>(fassungen(einsatzId), 'POST', eingabe);
}

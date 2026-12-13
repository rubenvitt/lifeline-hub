import { apiGet, apiSend } from './client';
import type {
  DraftResponse,
  LageberichtAbschnitt,
  LageberichtAnzeige,
  LageberichtKopf,
  LageberichtVorlageKey,
  LanguageModelAvailability,
  NeuerEmpfaenger,
  OutboundCheck,
} from './types';

/** Kopfdaten ohne Abschnitte (LFH-931); den Text liefert nur das Detail. */
export function listeLageberichte(einsatzId: number): Promise<LageberichtKopf[]> {
  return apiGet<LageberichtKopf[]>(`/api/incidents/${einsatzId}/situation-reports`);
}

export function ladeLagebericht(einsatzId: number, id: number): Promise<LageberichtAnzeige> {
  return apiGet<LageberichtAnzeige>(`/api/incidents/${einsatzId}/situation-reports/${id}`);
}

interface NeuerLagebericht {
  vorlage: LageberichtVorlageKey;
  titel: string;
  zeitstand?: string;
  /**
   * Startinhalt (LFH-548): der Entwurf entsteht in EINEM Aufruf mit Text. Jeder Schlüssel gehört
   * zur Vorlage und steht höchstens einmal da, sonst 400 ohne Entwurf.
   */
  abschnitte?: LageberichtAbschnitt[];
}

export function legeLageberichtAn(
  einsatzId: number,
  daten: NeuerLagebericht,
): Promise<LageberichtAnzeige> {
  return apiSend<LageberichtAnzeige>(
    `/api/incidents/${einsatzId}/situation-reports`,
    'POST',
    daten,
  );
}

interface LageberichtPatch {
  titel?: string;
  zeitstand?: string;
  abschnitte?: LageberichtAbschnitt[];
  /** Ersetzt den Verteiler ganz (LLH-1172); leer leert ihn, fehlt = unverändert. */
  verteiler?: NeuerEmpfaenger[];
}

export function aktualisiereLagebericht(
  einsatzId: number,
  id: number,
  patch: LageberichtPatch,
): Promise<LageberichtAnzeige> {
  return apiSend<LageberichtAnzeige>(
    `/api/incidents/${einsatzId}/situation-reports/${id}`,
    'PATCH',
    patch,
  );
}

export function gibLageberichtFrei(einsatzId: number, id: number): Promise<LageberichtAnzeige> {
  return apiSend<LageberichtAnzeige>(
    `/api/incidents/${einsatzId}/situation-reports/${id}/release`,
    'POST',
  );
}

export function schreibeLageberichtFort(
  einsatzId: number,
  id: number,
  zeitstand?: string,
): Promise<LageberichtAnzeige> {
  return apiSend<LageberichtAnzeige>(
    `/api/incidents/${einsatzId}/situation-reports/${id}/revise`,
    'POST',
    { zeitstand },
  );
}

/** Ob die Org eine Anbindung „Sprachmodell“ hat (LLH-2308, ADR-0178). */
export function ladeSprachmodellVerfuegbar(einsatzId: number): Promise<LanguageModelAvailability> {
  return apiGet<LanguageModelAvailability>(
    `/api/incidents/${einsatzId}/situation-reports/language-model`,
  );
}

/**
 * Lässt das Sprachmodell der Org einen Abschnitt aus dem Faktenblatt vorformulieren. Schreibt
 * nichts. Frist über den 20 s des Modellrufs, damit dessen Zeitüberschreitung als Grund ankommt.
 */
export function vorformuliereAbschnitt(
  einsatzId: number,
  id: number,
  schluessel: string,
  facts: string,
): Promise<DraftResponse> {
  return apiSend<DraftResponse>(
    `/api/incidents/${einsatzId}/situation-reports/${id}/sections/${encodeURIComponent(schluessel)}/draft`,
    'POST',
    { facts },
    { fristMs: 25_000 },
  );
}

/**
 * Wohin die Zusammenfassung geht (Links der Stufe „Lagebild“, externe Monitore) und welche Wörter
 * von `text` Namen aus dem Einsatz sind (LLH-2334). Schreibt nichts.
 */
export function pruefeAussen(einsatzId: number, text: string): Promise<OutboundCheck> {
  return apiSend<OutboundCheck>(
    `/api/incidents/${einsatzId}/situation-reports/outbound-check`,
    'POST',
    { text },
  );
}

import { apiGet, apiSend, type ApiSendOptionen, mitParametern } from './client';
import type {
  AuftragVerknuepfung,
  LageGesehen,
  LageGesehenBody,
  LageMeldung,
  Meldung,
  MeldungKorrekturPatch,
  MeldungKennzahlen,
  MeldungStatus,
  NeueMeldung,
  NeuerAuftrag,
  DiscardedReportSuggestions,
  ReportSuggestionList,
  Rueckmeldungen,
} from './types';

interface MeldungFilter {
  status?: string;
  richtung?: string;
}

/** Vollliste ohne Phase (Sprungpalette, Chat-Bezug, Geräteseite, Übernahme); die Meldungsseite
 *  liest getrennt nach Phase. */
export function listeMeldungen(einsatzId: number, filter: MeldungFilter = {}): Promise<Meldung[]> {
  return apiGet<Meldung[]>(
    mitParametern(`/api/incidents/${einsatzId}/reports`, {
      status: filter.status,
      richtung: filter.richtung,
    }),
  );
}

/** Seitengröße der abgeschlossenen Meldungen; der Server klemmt auf `[1, 500]` (LFH-940). */
export const MELDUNGEN_SEITE = 100;

/** Position hinter dem letzten geladenen abgeschlossenen Eintrag (`vor_zeit`, `vor_id`);
 *  Meldungen und Erinnerungen blättern gleich (LFH-940). */
export interface AbschlussCursor {
  zeit: string;
  id: number;
}

/** Cursor aus einer Meldung: dieselbe Ordnungszeit wie am Server,
 *  `COALESCE(erledigt_at, ereigniszeit)` (Altbestand ohne Stempel). */
export function abschlussCursor(m: Meldung): AbschlussCursor {
  return { zeit: m.erledigt_at ?? m.ereigniszeit, id: m.id };
}

/** Alle offenen Meldungen in der Triage-Ordnung des Servers, ungeblättert (LFH-940). */
export function listeOffeneMeldungen(einsatzId: number, richtung?: string): Promise<Meldung[]> {
  return apiGet<Meldung[]>(
    mitParametern(`/api/incidents/${einsatzId}/reports`, { phase: 'offen', richtung }),
  );
}

/**
 * Erledigte Meldungen, deren Bestätigung überfällig ist (LLH-2428): die Meldungsseite zeigt sie
 * unter `?nur=bestaetigung` neben den offenen Treffern, weil der Zähler „Bestätigung überfällig“
 * quer zur Phase zählt. Eine Seite, zuletzt erledigte zuerst; geblättert wird wie unter
 * „Abgeschlossen“ (LLH-2476).
 */
export function listeErledigteBestaetigungUeberfaellig(
  einsatzId: number,
  richtung?: string,
  vor?: AbschlussCursor,
  limit: number = MELDUNGEN_SEITE,
): Promise<Meldung[]> {
  return apiGet<Meldung[]>(
    mitParametern(`/api/incidents/${einsatzId}/reports`, {
      phase: 'abgeschlossen',
      richtung,
      bestaetigung_ueberfaellig: 'true',
      vor_zeit: vor?.zeit,
      vor_id: vor?.id,
      limit,
    }),
  );
}

/** Eine Seite abgeschlossener Meldungen, zuletzt erledigte zuerst (LFH-940). */
export function listeAbgeschlosseneMeldungen(
  einsatzId: number,
  richtung?: string,
  vor?: AbschlussCursor,
  limit: number = MELDUNGEN_SEITE,
): Promise<Meldung[]> {
  return apiGet<Meldung[]>(
    mitParametern(`/api/incidents/${einsatzId}/reports`, {
      phase: 'abgeschlossen',
      richtung,
      vor_zeit: vor?.zeit,
      vor_id: vor?.id,
      limit,
    }),
  );
}

/** Zahlen der Meldungsseite über den ganzen Bestand (LFH-940): ein Abruf statt der Vollliste. */
export function ladeMeldungKennzahlen(
  einsatzId: number,
  richtung?: string,
): Promise<MeldungKennzahlen> {
  return apiGet<MeldungKennzahlen>(
    mitParametern(`/api/incidents/${einsatzId}/reports/metrics`, { richtung }),
  );
}

/** Eine Meldung einzeln, etwa für einen Deeplink auf eine nicht geladene Seite (LFH-940). */
export function ladeMeldung(einsatzId: number, meldungId: number): Promise<Meldung> {
  return apiGet<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}`);
}

/** Letzte Rückmeldung je Einheit/Abschnitt samt Frist (LFH-610). Lesezugriff Meldungen. */
export function holeRueckmeldungen(einsatzId: number): Promise<Rueckmeldungen> {
  return apiGet<Rueckmeldungen>(`/api/incidents/${einsatzId}/reports/check-ins`);
}

export function legeMeldungAn(
  einsatzId: number,
  daten: NeueMeldung,
  optionen?: ApiSendOptionen,
): Promise<Meldung> {
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports`, 'POST', daten, optionen);
}

/** Offene Vorschläge maschineller Zugänge, älteste zuerst (LLH-2112); höchstens 200, dazu die
 *  Zahl der übrigen und je Zugang (LLH-2180). Geräte bekommen 403. */
export function listeMeldungVorschlaege(einsatzId: number): Promise<ReportSuggestionList> {
  return apiGet<ReportSuggestionList>(`/api/incidents/${einsatzId}/report-suggestions`);
}

/** Alle offenen Vorschläge eines Zugangs verwerfen (LLH-2180). Kein Rückweg. */
export function verwirfMeldungVorschlaegeVonZugang(
  einsatzId: number,
  accessId: string,
): Promise<DiscardedReportSuggestions> {
  return apiSend<DiscardedReportSuggestions>(
    `/api/incidents/${einsatzId}/report-suggestions/discard`,
    'POST',
    { access_id: accessId },
  );
}

/** Einen Vorschlag als Meldung übernehmen (LLH-2112): Körper wie beim Erfassen; 409, wenn er nicht
 *  mehr offen oder abgelaufen ist. */
export function uebernehmeMeldungVorschlag(
  einsatzId: number,
  vorschlagId: number,
  daten: NeueMeldung,
): Promise<Meldung> {
  return apiSend<Meldung>(
    `/api/incidents/${einsatzId}/report-suggestions/${vorschlagId}/accept`,
    'POST',
    daten,
  );
}

/** Einen Vorschlag verwerfen (LLH-2112); 409, wenn er nicht mehr offen ist. Kein Rückweg. */
export function verwirfMeldungVorschlag(einsatzId: number, vorschlagId: number): Promise<void> {
  return apiSend<void>(
    `/api/incidents/${einsatzId}/report-suggestions/${vorschlagId}/discard`,
    'POST',
    {},
  );
}

/** Triage-Status setzen (sichten/in Bearbeitung/erledigt) (LFH-94). */
export function setzeMeldungStatus(
  einsatzId: number,
  meldungId: number,
  status: MeldungStatus,
): Promise<Meldung> {
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}/status`, 'POST', {
    status,
  });
}

/** Bearbeiter zuweisen (Mitglied-id) oder freigeben (null) (LFH-94). */
export function weiseBearbeiterZu(
  einsatzId: number,
  meldungId: number,
  bearbeiterId: number | null,
): Promise<Meldung> {
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}/assign`, 'POST', {
    bearbeiter_id: bearbeiterId,
  });
}

/** Sofortmeldung aktiv bestätigen (Quittung mit Zeitstempel + Person) (LFH-97). */
export function bestaetigeMeldung(einsatzId: number, meldungId: number): Promise<Meldung> {
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}/confirm`, 'POST', {});
}

/** In die Lage übernehmen (LFH-95).
 *  Optional direkt verorten (LFH-113): lat/lon nur gemeinsam; eine bestehende Verortung bleibt.
 *  Versetzen, entfernen und den Lage-Text ändern geht über {@link korrigiereMeldung} (LLH-1066). */
export function markiereLagerelevant(
  einsatzId: number,
  meldungId: number,
  daten: { text?: string; lat?: number; lon?: number; ort?: string } = {},
): Promise<Meldung> {
  return apiSend<Meldung>(
    `/api/incidents/${einsatzId}/reports/${meldungId}/situation-relevant`,
    'POST',
    daten,
  );
}

/** Meldung nachträglich korrigieren (LLH-1066): Art, Priorität, Richtung, Von-Bezug,
 *  Empfänger, Lage-Angaben, aus der Lage nehmen. Nur die geänderten Felder senden. */
export function korrigiereMeldung(
  einsatzId: number,
  meldungId: number,
  aenderung: MeldungKorrekturPatch,
): Promise<Meldung> {
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}`, 'PATCH', aenderung);
}

/** Aus einer eingegangenen Meldung direkt einen Auftrag erteilen (Meldung→Auftrag, LFH-113).
 *  Legt den Auftrag an und setzt `meldung.auftrag_id`; liefert die markierte Meldung zurück. */
export function erteileAuftragAusMeldung(
  einsatzId: number,
  meldungId: number,
  daten: NeuerAuftrag,
): Promise<Meldung> {
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}/task`, 'POST', daten);
}

/**
 * Eine Meldung mit einem bestehenden Auftrag verknüpfen (LLH-2411). 409, wenn die Meldung schon
 * einen geltenden Auftrag hat oder der Auftrag schon eine Meldung; 422 bei einem aufgehobenen.
 * Ändert den Meldungsstatus nicht.
 */
export function verknuepfeAuftrag(
  einsatzId: number,
  meldungId: number,
  taskId: number,
): Promise<Meldung> {
  const body: AuftragVerknuepfung = { task_id: taskId };
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}/task`, 'PUT', body);
}

/**
 * Eine nachträgliche Verknüpfung lösen (LLH-2411); der Auftrag bleibt. Ein aus der Meldung
 * erteilter Auftrag bleibt mit ihr verbunden (422).
 */
export function loeseAuftrag(einsatzId: number, meldungId: number): Promise<Meldung> {
  return apiSend<Meldung>(`/api/incidents/${einsatzId}/reports/${meldungId}/task`, 'DELETE');
}

/** Lagemeldungen listen: lagerelevante Meldungen in der Sicht der Lage (LFH-95, LLH-1031). */
export function listeLageMeldungen(einsatzId: number): Promise<LageMeldung[]> {
  return apiGet<LageMeldung[]>(`/api/incidents/${einsatzId}/situation/reports`);
}

/** Eine Lagemeldung als gesehen kennzeichnen (LLH-1206); für alle gleich, die erste gewinnt.
 *  Kennung ist die Meldung (LLH-1031). */
export function markLageMeldungGesehen(einsatzId: number, meldungId: number): Promise<LageMeldung> {
  return apiSend<LageMeldung>(
    `/api/incidents/${einsatzId}/reports/${meldungId}/situation-seen`,
    'POST',
    {},
  );
}

/** Höchstens so viele Kennungen nimmt „Alle als gesehen markieren“ je Aufruf an (Backend 400). */
export const LAGE_GESEHEN_MAX = 500;

/** Die angezeigten neuen Lagemeldungen als gesehen kennzeichnen (LLH-1206, LLH-1031): nur diese
 *  Kennungen, eine inzwischen eingegangene bleibt neu. */
export function markLageMeldungenGesehen(
  einsatzId: number,
  meldungIds: number[],
): Promise<LageGesehen> {
  return apiSend<LageGesehen>(`/api/incidents/${einsatzId}/situation/seen`, 'POST', {
    meldung_ids: meldungIds,
  } satisfies LageGesehenBody);
}

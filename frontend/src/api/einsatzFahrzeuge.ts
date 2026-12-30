import type {
  EinsatzFahrzeug,
  EntlassungAntwort,
  FahrzeugPatchAntwort,
  StatusRuecknahmeBeleg,
  EntlassungRuecknahmeAntwort,
  SammelRuecknahmeAntwort,
  SammelStatusAntwort,
} from './types';
import { apiGet, apiSend } from './client';
import { mitKennung } from './kennungJeEingabe';
import type { PlatzierungBody } from './einsatzPersonal';
import { zuruecknahmeQuery, type PositionPatch, type ZuruecknahmeFilter } from './einheiten';

export interface AdhocEingabe {
  funkrufname: string;
  fahrzeugtyp?: string | null;
  kennzeichen?: string | null;
  opta?: string | null;
  traegerorganisation?: string | null;
}

export function listeEinsatzFahrzeuge(einsatzId: number): Promise<EinsatzFahrzeug[]> {
  return apiGet<EinsatzFahrzeug[]>(`/api/incidents/${einsatzId}/vehicles`);
}

/** Auswahl und Ziel-Einheit einer Sammel-Disposition (LLH-1100). */
export interface SammelFahrzeugEingabe {
  fahrzeug_ids: number[];
  einheit_id?: number | null;
}

/**
 * Mehrere Stamm-Fahrzeuge in einem Schritt disponieren, optional in eine Einheit (LLH-1100):
 * alles oder nichts. Eine Ablehnung trägt die Gründe je Fahrzeug in `ApiError.zeilen`.
 */
export function disponiereFahrzeugeSammel(
  einsatzId: number,
  eingabe: SammelFahrzeugEingabe,
): Promise<EinsatzFahrzeug[]> {
  return apiSend<EinsatzFahrzeug[]>(`/api/incidents/${einsatzId}/vehicles/bulk`, 'POST', {
    fahrzeug_ids: eingabe.fahrzeug_ids,
    einheit_id: eingabe.einheit_id ?? null,
  });
}

/** Legt ein Fahrzeug im Einsatz an; ein zweiter Druck nach verlorener Antwort nicht noch einmal. */
export function disponiereAdhoc(einsatzId: number, adhoc: AdhocEingabe): Promise<EinsatzFahrzeug> {
  return mitKennung(['vehicles', einsatzId, adhoc], (client_id) =>
    apiSend<EinsatzFahrzeug>(`/api/incidents/${einsatzId}/vehicles`, 'POST', { adhoc, client_id }),
  );
}

/**
 * Angaben eines Ad-hoc-Fahrzeugs im Teil-Patch (LLH-1073, design.md D1): fehlender Key =
 * unverändert, `null` = leeren; der Funkrufname ist Pflicht und nie `null`. Bei einem
 * Stamm-Fahrzeug antwortet der Server mit 422 („im Stamm pflegen“).
 */
export interface AngabenPatch {
  funkrufname?: string;
  fahrzeugtyp?: string | null;
  kennzeichen?: string | null;
  traegerorganisation?: string | null;
  opta?: string | null;
}

/** Der Zeilen-PATCH einer Disposition: Status, Bemerkung und die Ad-hoc-Angaben. */
export type DispositionPatch = AngabenPatch & { status_id?: number; bemerkung?: string | null };

/** Altwerte zum {@link DispositionPatch}; `status_id: null` heißt „kein Status gesehen“. */
export type DispositionErwartet = AngabenPatch & {
  status_id?: number | null;
  bemerkung?: string | null;
};

/**
 * Ändert eine Disposition. `erwartet` trägt die Werte beim Öffnen (Feld-CAS, LLH-1945), auch den
 * gesehenen Status: hat ein anderer eine dieser Angaben inzwischen geändert, antwortet der Server
 * 409 `veraltet`. Die Antwort ist das Fahrzeug; bei einem echten Statuswechsel trägt sie zusätzlich
 * den Beleg `status_ruecknahme` für „Rückgängig“ (LLH-1781, {@link nimmStatuswechselZurueck}).
 */
export function updateDisposition(
  einsatzId: number,
  efId: number,
  felder: DispositionPatch,
  erwartet?: DispositionErwartet,
): Promise<FahrzeugPatchAntwort> {
  return apiSend<FahrzeugPatchAntwort>(
    `/api/incidents/${einsatzId}/vehicles/${efId}`,
    'PATCH',
    erwartet ? { ...felder, erwartet } : felder,
  );
}

/**
 * „Rückgängig“ nach einem Statuswechsel (LLH-1781, Spec `fahrzeugstatus-quittung`): Status und
 * „seit“ von davor, das Zeitachsen-Ereignis gestrichen. Nur direkt danach und nur für die Person,
 * die gewechselt hat; inzwischen geändert → 409 `veraltet`, sonst 409 mit Grund.
 */
export function nimmStatuswechselZurueck(
  einsatzId: number,
  efId: number,
  beleg: StatusRuecknahmeBeleg,
): Promise<EinsatzFahrzeug> {
  return apiSend<EinsatzFahrzeug>(
    `/api/incidents/${einsatzId}/vehicles/${efId}/status/undo`,
    'POST',
    beleg,
  );
}

/**
 * Mehrere Fahrzeuge einer Einheit auf einen Status (LLH-2693). Je Fahrzeug geht der gesehene Status
 * mit: Was inzwischen anders steht, bleibt und steht unter `uebersprungen`. Ein Fahrzeug, das nicht
 * (mehr) zur Einheit gehört, lehnt alles ab (422).
 */
export function setzeFahrzeugeStatus(
  einsatzId: number,
  einheitId: number,
  statusId: number,
  fahrzeuge: readonly { ef_id: number; erwartet_status_id: number | null }[],
): Promise<SammelStatusAntwort> {
  return apiSend<SammelStatusAntwort>(
    `/api/incidents/${einsatzId}/units/${einheitId}/vehicles/status`,
    'POST',
    { status_id: statusId, fahrzeuge },
  );
}

/** Nimmt {@link setzeFahrzeugeStatus} mit den Belegen aus `gesetzt` zurück, je Fahrzeug. */
export function nimmFahrzeugeStatusZurueck(
  einsatzId: number,
  einheitId: number,
  belege: readonly ({ ef_id: number } & StatusRuecknahmeBeleg)[],
): Promise<SammelRuecknahmeAntwort> {
  return apiSend<SammelRuecknahmeAntwort>(
    `/api/incidents/${einsatzId}/units/${einheitId}/vehicles/status/undo`,
    'POST',
    { belege },
  );
}

/** Entlassene Fahrzeuge des Einsatzes (LLH-1079 Teil II, Block „Entlassen“). */
export function listEntlasseneFahrzeuge(einsatzId: number): Promise<EinsatzFahrzeug[]> {
  return apiGet<EinsatzFahrzeug[]>(`/api/incidents/${einsatzId}/vehicles?entlassene=1`);
}

/**
 * Aus dem Einsatz entlassen (LLH-1079): die Zeile bleibt, Besatzung, Einheit,
 * Bereitstellungsraum, Führungsstelle und Beladung gehen. Den Vorzustand hält der Server an der
 * Zeile (LLH-2325), {@link nimmEntlassungZurueck} nimmt mit ihm alles zurück (LLH-1722); deshalb
 * ohne Rückfrage.
 */
export function entlasseDisposition(einsatzId: number, efId: number): Promise<EntlassungAntwort> {
  return apiSend<EntlassungAntwort>(
    `/api/incidents/${einsatzId}/vehicles/${efId}/stand-down`,
    'POST',
  );
}

/**
 * „Rückgängig“ nach dem Entlassen (LLH-1722, Spec `kraefte-entlassung`): stellt den Zustand
 * davor her; was inzwischen anders gebunden ist, steht in `ausgelassen`. Ohne Body: den Vorzustand
 * hält die Zeile (LLH-2325). Nur bis `ruecknahme_bis` und nur für die entlassende Person, sonst
 * 409; danach bleibt {@link reaktiviereDisposition}.
 */
export function nimmEntlassungZurueck(
  einsatzId: number,
  efId: number,
): Promise<EntlassungRuecknahmeAntwort> {
  return apiSend<EntlassungRuecknahmeAntwort>(
    `/api/incidents/${einsatzId}/vehicles/${efId}/stand-down/undo`,
    'POST',
  );
}

/** Fehldisposition stornieren (LLH-1079): nur ohne Spur in den ersten 15 Minuten. */
export function storniereDisposition(einsatzId: number, efId: number): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/vehicles/${efId}/annul`, 'POST');
}

/** Ein entlassenes oder storniertes Fahrzeug erneut disponieren (Block „Entlassen“): neuer Anfangsstatus, keine Bindung. */
export function reaktiviereDisposition(einsatzId: number, efId: number): Promise<EinsatzFahrzeug> {
  return apiSend<EinsatzFahrzeug>(
    `/api/incidents/${einsatzId}/vehicles/${efId}/reactivate`,
    'POST',
  );
}

/** L‑2: Verortet ein Einsatzfahrzeug auf der Lagekarte; `erwartet` wie `verorteEinheit`. */
export function verorteFahrzeug(
  einsatzId: number,
  efId: number,
  daten: PositionPatch,
  erwartet?: PositionPatch,
): Promise<EinsatzFahrzeug> {
  return apiSend<EinsatzFahrzeug>(
    `/api/incidents/${einsatzId}/vehicles/${efId}/position`,
    'PATCH',
    erwartet ? { ...daten, erwartet } : daten,
  );
}

/**
 * LFH-9: Ordnet eine Kraft (einsatz_personal.id) einem Fahrzeug als Besatzung zu. Das Rückgängig
 * nach „Vom Fahrzeug lösen“ schickt `nurWennFrei` (LLH-1924): sitzt sie inzwischen auf einem
 * anderen Fahrzeug, 409 statt Umsetzen.
 */
export function ordneBesatzungZu(
  einsatzId: number,
  efId: number,
  epId: number,
  optionen?: Pick<ZuruecknahmeFilter, 'nurWennFrei'>,
): Promise<void> {
  return apiSend<void>(
    `/api/incidents/${einsatzId}/vehicles/${efId}/crew/${epId}${zuruecknahmeQuery(optionen)}`,
    'PUT',
  );
}

/**
 * Mehrere Kräfte (`einsatz_personal.id`) in einem Schritt als Besatzung zuordnen („Personal der
 * Einheit übernehmen“, LLH-1073, design.md D12): alles oder nichts, ein ETB-Eintrag. Eine
 * unbekannte oder entlassene Kraft lehnt der Server mit Grund je Person in `ApiError.zeilen` ab.
 * `erwartet` ist der Platz, an dem sie alle standen; steht eine woanders, 409 `veraltet`.
 */
export function zuordnenBesatzungMenge(
  einsatzId: number,
  efId: number,
  epIds: number[],
  erwartet?: PlatzierungBody,
): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/vehicles/${efId}/crew`, 'POST', {
    ep_ids: epIds,
    ...(erwartet ? { expected: erwartet } : {}),
  });
}

/** LFH-9: Gibt eine Kraft aus der Fahrzeug-Besatzung frei. */
export function gibBesatzungFrei(einsatzId: number, efId: number, epId: number): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/vehicles/${efId}/crew/${epId}`, 'DELETE');
}

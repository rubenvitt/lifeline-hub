import type {
  EinsatzPersonal,
  FuehrungskraftKarte,
  HandStatusRuecknahmeBeleg,
  PersonalPatchAntwort,
  PersonalEntlassungAntwort,
  PersonalEntlassungRuecknahmeAntwort,
  StaerkePosition,
} from './types';
import { apiGet, apiSend } from './client';
import { mitKennung } from './kennungJeEingabe';
import type { PositionPatch } from './einheiten';

export interface AdhocEingabe {
  name: string;
  funktion?: string | null;
  traegerorganisation?: string | null;
  staerke_position?: StaerkePosition | null;
}

export function listeEinsatzPersonal(einsatzId: number): Promise<EinsatzPersonal[]> {
  return apiGet<EinsatzPersonal[]>(`/api/incidents/${einsatzId}/personnel`);
}

/** Ziele und Auswahl einer Sammel-Disposition (LLH-1100). */
export interface SammelPersonalEingabe {
  personal_ids: number[];
  einheit_id?: number | null;
  /** `einsatz_fahrzeug.id`; mit Einheit muss es zu ihr gehören. */
  fahrzeug_id?: number | null;
}

/**
 * Mehrere Stamm-Personen in einem Schritt disponieren, optional in Einheit und auf Fahrzeug
 * (LLH-1100): alles oder nichts. Eine Ablehnung trägt die Gründe je Person in `ApiError.zeilen`.
 */
export function disponierePersonalSammel(
  einsatzId: number,
  eingabe: SammelPersonalEingabe,
): Promise<EinsatzPersonal[]> {
  return apiSend<EinsatzPersonal[]>(`/api/incidents/${einsatzId}/personnel/bulk`, 'POST', {
    personal_ids: eingabe.personal_ids,
    einheit_id: eingabe.einheit_id ?? null,
    fahrzeug_id: eingabe.fahrzeug_id ?? null,
  });
}

/** Legt eine Person im Einsatz an; ein zweiter Druck nach verlorener Antwort nicht noch einmal. */
export function disponiereAdhoc(einsatzId: number, adhoc: AdhocEingabe): Promise<EinsatzPersonal> {
  return mitKennung(['personnel', einsatzId, adhoc], (client_id) =>
    apiSend<EinsatzPersonal>(`/api/incidents/${einsatzId}/personnel`, 'POST', { adhoc, client_id }),
  );
}

/**
 * Felder des PATCH einer Disposition; fehlend = unverändert, `null` = leeren. `name`, `funktion`
 * (Qualifikation) und `traegerorganisation` nur bei Ad-hoc-Personen, eine Stamm-Person lehnt der
 * Server mit 422 ab (LLH-1067).
 */
export interface DispositionPatch {
  status_id?: number;
  staerke_position?: StaerkePosition | null;
  bemerkung?: string;
  einsatzfunktion?: string | null;
  name?: string;
  funktion?: string | null;
  traegerorganisation?: string | null;
}

/**
 * Altwerte einer Einzelangabe (Feld-CAS, LLH-1945): je Schlüssel des Patches der Wert beim Öffnen,
 * `null` = leer. Die Position ist der wirksame Wert, wie die Oberfläche ihn zeigt.
 */
export type DispositionErwartet = Partial<Omit<DispositionPatch, 'status_id' | 'bemerkung'>> & {
  bemerkung?: string | null;
};

/**
 * Ändert eine Disposition. Mit `erwartet` antwortet der Server 409 `veraltet`, wenn ein anderer
 * eine dieser Angaben inzwischen geändert hat; ohne schreibt er ohne Vergleich. Bei einem echten
 * Statuswechsel trägt die Antwort den Beleg `status_ruecknahme` für „Rückgängig“ (LLH-1986,
 * {@link nimmPersonalStatuswechselZurueck}).
 */
export function updateDisposition(
  einsatzId: number,
  epId: number,
  felder: DispositionPatch,
  erwartet?: DispositionErwartet,
): Promise<PersonalPatchAntwort> {
  return apiSend<PersonalPatchAntwort>(
    `/api/incidents/${einsatzId}/personnel/${epId}`,
    'PATCH',
    erwartet ? { ...felder, erwartet } : felder,
  );
}

/**
 * „Rückgängig“ nach einem Statuswechsel einer Kraft (LLH-1986): der Status von davor, das
 * Zeitachsen-Ereignis gestrichen. Nur direkt danach und nur für die Person, die gewechselt hat;
 * inzwischen geändert → 409 `veraltet`, sonst 409 mit Grund.
 */
export function nimmPersonalStatuswechselZurueck(
  einsatzId: number,
  epId: number,
  beleg: HandStatusRuecknahmeBeleg,
): Promise<EinsatzPersonal> {
  return apiSend<EinsatzPersonal>(
    `/api/incidents/${einsatzId}/personnel/${epId}/status/undo`,
    'POST',
    beleg,
  );
}

/** Entlassene Kräfte des Einsatzes (LLH-1079, Block „Entlassen“); Stornierte liefert keine Liste. */
export function listEntlassenesPersonal(einsatzId: number): Promise<EinsatzPersonal[]> {
  return apiGet<EinsatzPersonal[]>(`/api/incidents/${einsatzId}/personnel?entlassene=1`);
}

/**
 * Aus dem Einsatz entlassen (LLH-1079): die Zeile bleibt mit ihrer Zeitachse, Bindungen gehen.
 * Den Vorzustand hält der Server an der Zeile (LLH-2325), {@link nimmEntlassungZurueck} nimmt mit
 * ihm alles zurück (LLH-1922); deshalb ohne Rückfrage.
 */
export function entlasseDisposition(
  einsatzId: number,
  epId: number,
): Promise<PersonalEntlassungAntwort> {
  return apiSend<PersonalEntlassungAntwort>(
    `/api/incidents/${einsatzId}/personnel/${epId}/stand-down`,
    'POST',
  );
}

/**
 * „Rückgängig“ nach dem Entlassen (LLH-1922, Spec `kraefte-entlassung`): stellt den Zustand davor
 * her, ohne neue Periode in der Zeitachse; was inzwischen anders gebunden ist, steht in
 * `ausgelassen`. Ohne Body: den Vorzustand hält die Zeile (LLH-2325), solange `ruecknahme_bis`
 * steht. Nur für die entlassende Person, nur bis `ruecknahme_bis` und nur bei unberichtigter
 * Zeitachse, sonst 409; danach bleibt {@link reaktiviereDisposition}.
 */
export function nimmEntlassungZurueck(
  einsatzId: number,
  epId: number,
): Promise<PersonalEntlassungRuecknahmeAntwort> {
  return apiSend<PersonalEntlassungRuecknahmeAntwort>(
    `/api/incidents/${einsatzId}/personnel/${epId}/stand-down/undo`,
    'POST',
  );
}

/** Fehldisposition stornieren (LLH-1079): nur ohne Bindung und Spur in den ersten 15 Minuten. */
export function storniereDisposition(einsatzId: number, epId: number): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/personnel/${epId}/annul`, 'POST');
}

/** Eine entlassene oder stornierte Kraft erneut disponieren (Block „Entlassen“). */
export function reaktiviereDisposition(einsatzId: number, epId: number): Promise<EinsatzPersonal> {
  return apiSend<EinsatzPersonal>(
    `/api/incidents/${einsatzId}/personnel/${epId}/reactivate`,
    'POST',
  );
}

/** L‑2: Lädt die Führungskräfte-Marker für die Lagekarte. */
export function listeFuehrungskraefte(einsatzId: number): Promise<FuehrungskraftKarte[]> {
  return apiGet<FuehrungskraftKarte[]>(`/api/incidents/${einsatzId}/map/commanders`);
}

/**
 * L‑2: Verortet eine Führungskraft (Einsatzpersonal) auf der Lagekarte; `erwartet` wie
 * `verorteEinheit`.
 */
export function verortePerson(
  einsatzId: number,
  epId: number,
  daten: PositionPatch,
  erwartet?: PositionPatch,
): Promise<FuehrungskraftKarte> {
  return apiSend<FuehrungskraftKarte>(
    `/api/incidents/${einsatzId}/personnel/${epId}/position`,
    'PATCH',
    erwartet ? { ...daten, erwartet } : daten,
  );
}

/**
 * Platz einer Person im Body von `PUT …/placement`: Einheit und Fahrzeug; `null` = keine Einheit
 * bzw. kein Fahrzeug.
 */
export interface PlatzierungBody {
  unit_id: number | null;
  vehicle_id: number | null;
}

/**
 * Setzt Einheit und Fahrzeug einer Person in einem Schritt (LLH-2541): eine Transaktion, eine
 * ETB-Zeile. `erwartet` ist der Stand, von dem aus geändert wird; weicht der Server davon ab,
 * antwortet er mit 409 `veraltet`. Ein Fahrzeug muss zur Ziel-Einheit gehören.
 */
export function platzierePerson(
  einsatzId: number,
  epId: number,
  ziel: PlatzierungBody,
  erwartet?: PlatzierungBody,
): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/personnel/${epId}/placement`, 'PUT', {
    unit_id: ziel.unit_id,
    vehicle_id: ziel.vehicle_id,
    ...(erwartet ? { expected: erwartet } : {}),
  });
}

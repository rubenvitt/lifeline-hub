import type {
  EinsatzMaterial,
  MaterialArt,
  MaterialEntlassungAntwort,
  MaterialMovementEntry,
  MaterialMovementKind,
  MaterialMovementResult,
  MaterialPatchAntwort,
  MaterialRuecknahmeAntwort,
  MaterialStatus,
  MaterialStatusRuecknahmeBeleg,
} from './types';
import { apiGet, apiSend, type ApiSendOptionen } from './client';
import { mitKennung } from './kennungJeEingabe';
import { zuruecknahmeQuery, type ZuruecknahmeFilter } from './einheiten';

export interface MaterialAdhocEingabe {
  bezeichnung: string;
  kategorie?: string | null;
  bestandsnummer?: string | null;
  traegerorganisation?: string | null;
}

export function listEinsatzMaterial(einsatzId: number): Promise<EinsatzMaterial[]> {
  return apiGet<EinsatzMaterial[]>(`/api/incidents/${einsatzId}/material`);
}

/**
 * Der eine Ort eines Postens (LLH-1224, design.md D7): höchstens ein Feld mit Wert, sonst 422.
 * Im PATCH heißt ein Wert „dorthin“ (der bisherige Ort geht), `null` „von diesem Ort lösen“.
 */
export interface MaterialOrtPatch {
  einheit_id?: number | null;
  einsatz_fahrzeug_id?: number | null;
  uhs_id?: number | null;
  br_id?: number | null;
}

/** Optionen beim Disponieren: ein Ort (alle Ortsarten) und bei Ad-hoc die Art (LLH-1224). */
export interface DisponierEingabe {
  ort?: MaterialOrtPatch;
  /**
   * Übernahme aus einer eingetroffenen Nachforderung (LLH-1226 D1): der Posten verweist auf sie.
   * Trägt sie schon einen nicht stornierten Posten, lehnt der Server ohne `ergaenzen` mit 409 ab
   * (D3); `ergaenzen` geht nur als `true` auf den Draht.
   */
  nachforderungId?: number;
  ergaenzen?: boolean;
}

/** Die Felder des Bezugs im POST-Körper; ohne Bezug keine. */
function bezugFields(o: DisponierEingabe) {
  return {
    ...(o.nachforderungId != null ? { nachforderung_id: o.nachforderungId } : {}),
    ...(o.ergaenzen ? { ergaenzen: true } : {}),
  };
}

export function disponiereMaterial(
  einsatzId: number,
  materialId: number,
  menge: number,
  optionen: DisponierEingabe = {},
): Promise<EinsatzMaterial> {
  const body = { material_id: materialId, menge, ...optionen.ort, ...bezugFields(optionen) };
  return mitKennung(['material', einsatzId, body], (client_id) =>
    apiSend<EinsatzMaterial>(`/api/incidents/${einsatzId}/material`, 'POST', {
      ...body,
      client_id,
    }),
  );
}

// menge wird separat übergeben, da es keine Stamm-Eigenschaft des Ad-hoc-Materials ist. Ohne
// `art` leitet der Server sie aus der Menge ab (Menge 1 → Gerät). Wie beim Stamm-Material legt
// ein zweiter Druck nach verlorener Antwort nicht noch einmal an (LLH-2695).
export function disponiereAdhoc(
  einsatzId: number,
  adhoc: MaterialAdhocEingabe,
  menge: number,
  optionen: DisponierEingabe & { art?: MaterialArt } = {},
): Promise<EinsatzMaterial> {
  const body = {
    adhoc,
    menge,
    ...(optionen.art ? { art: optionen.art } : {}),
    ...optionen.ort,
    ...bezugFields(optionen),
  };
  return mitKennung(['material', einsatzId, body], (client_id) =>
    apiSend<EinsatzMaterial>(`/api/incidents/${einsatzId}/material`, 'POST', {
      ...body,
      client_id,
    }),
  );
}

/**
 * Felder des Material-PATCH (LLH-1093, LLH-1224). Fehlend heißt unverändert, `null` leert. Die
 * vier Ad-hoc-Angaben nimmt der Server nur an einem Ad-hoc-Posten an (sonst 422 „im Stamm
 * pflegen“); `bezeichnung` ist Pflicht und nie `null`. `ausgegeben` ist der neue Gesamtwert der
 * Ausgabe eines Verbrauchsguts; die Regeln der Ergebniszeile prüft der Server (422 mit Grund).
 * Ausgeben und Zurücknehmen gehen über {@link bucheMaterialBewegung} (LLH-2535), nicht hierüber.
 */
export interface MaterialPatch extends MaterialOrtPatch {
  menge?: number;
  ausgegeben?: number;
  status?: MaterialStatus;
  art?: MaterialArt;
  bemerkung?: string;
  bezeichnung?: string;
  kategorie?: string | null;
  bestandsnummer?: string | null;
  traegerorganisation?: string | null;
}

/**
 * Altwerte einer Einzelangabe des Postens (Feld-CAS, LLH-1945): `null` = leer. Der Ort ist EINE
 * Angabe und geht mit allen vier Spalten, auch wenn der Patch nur das neue Ziel nennt.
 */
export type MaterialErwartet = Pick<
  MaterialPatch,
  'status' | 'bezeichnung' | 'kategorie' | 'bestandsnummer' | 'traegerorganisation'
> & {
  bemerkung?: string | null;
  ort?: { [K in keyof MaterialOrtPatch]-?: number | null };
};

/**
 * Ändert einen Posten. Das Rückgängig nach dem Lösen vom Ort schickt `nurWennFrei` (LLH-1924):
 * liegt der Posten inzwischen an einem anderen Ort, 409 statt Umsetzen. `erwartet` trägt die Werte
 * beim Öffnen (Feld-CAS, LLH-1945): hat ein anderer eine dieser Angaben inzwischen geändert,
 * antwortet der Server 409 `veraltet`; ohne schreibt er ohne Vergleich.
 */
export function updateDisposition(
  einsatzId: number,
  emId: number,
  felder: MaterialPatch,
  optionen?: Pick<ZuruecknahmeFilter, 'nurWennFrei'> & { erwartet?: MaterialErwartet },
): Promise<MaterialPatchAntwort> {
  return apiSend<MaterialPatchAntwort>(
    `/api/incidents/${einsatzId}/material/${emId}${zuruecknahmeQuery(optionen)}`,
    'PATCH',
    optionen?.erwartet ? { ...felder, erwartet: optionen.erwartet } : felder,
  );
}

/** Eine Bewegung eines Verbrauchsguts (LLH-2535): eine Menge, nie ein Stand. */
export interface MaterialBewegungEingabe {
  kind: MaterialMovementKind;
  quantity: number;
  /** Idempotenzschlüssel: dieselbe Bewegung zweimal gesendet bucht einmal. */
  client_id?: string;
  /** Zeit am Gerät (Serveruhr); fehlt = jetzt. */
  recorded_at?: string;
}

/**
 * Entnehmen oder Zurücklegen (LLH-2535): der Server rechnet `ausgegeben ± quantity` in einer
 * Transaktion, zwei Plätze am selben Posten addieren sich. Mehr als übrig bzw. mehr zurück als
 * ausgegeben ist 409 mit dem, was der Stand noch zulässt.
 */
export function bucheMaterialBewegung(
  einsatzId: number,
  emId: number,
  bewegung: MaterialBewegungEingabe,
  optionen?: ApiSendOptionen,
): Promise<MaterialMovementResult> {
  return apiSend<MaterialMovementResult>(
    `/api/incidents/${einsatzId}/material/${emId}/movements`,
    'POST',
    bewegung,
    optionen,
  );
}

/**
 * Die letzten Bewegungen eines Postens, neueste zuerst (LLH-2536, „Letzte Buchungen“ der
 * Zählseite am Gerät): Zeit, Menge und wer gebucht hat. Höchstens 20, der Server schneidet.
 */
export function ladeMaterialBewegungen(
  einsatzId: number,
  emId: number,
): Promise<MaterialMovementEntry[]> {
  return apiGet<MaterialMovementEntry[]>(`/api/incidents/${einsatzId}/material/${emId}/movements`);
}

/**
 * Statuswechsel eines Postens (LLH-1133, Spec `material-am-ort`, „Status am Ort setzen“): der EINE
 * Weg für die Materialliste und jeden Ort, der sein Material mit `kraefte/MaterialAmOrt` zeigt.
 */
export function setzeMaterialStatus(
  einsatzId: number,
  emId: number,
  status: MaterialStatus,
): Promise<MaterialPatchAntwort> {
  return updateDisposition(einsatzId, emId, { status });
}

/**
 * „Rückgängig“ nach einem Statuswechsel eines Postens (LLH-1986). Nur direkt danach, nur für die
 * Person, die gewechselt hat, und nur, solange Menge und Art unverändert sind; inzwischen
 * geändert → 409 `veraltet`, sonst 409 mit Grund.
 */
export function nimmMaterialStatuswechselZurueck(
  einsatzId: number,
  emId: number,
  beleg: MaterialStatusRuecknahmeBeleg,
): Promise<EinsatzMaterial> {
  return apiSend<EinsatzMaterial>(
    `/api/incidents/${einsatzId}/material/${emId}/status/undo`,
    'POST',
    beleg,
  );
}

/**
 * Einen Posten aufteilen (LLH-1093, design.md D8): `menge` geht als neue Zeile mit denselben
 * Angaben, demselben Ort und Status ab, die Ausgangszeile behält den Rest. Antwort `[Ausgang, neu]`.
 * `ort` setzt den Ort der neuen Zeile im selben Request (t1hvaqzu, design.md D1): die Felder wie im
 * PATCH, bezogen auf den Ort der Ausgangszeile (`ortPatch(ziel, ortVon(posten))`); ohne sie bleibt
 * der Ort der Ausgangszeile. `gesehen` ist der Ort des Postens, wie er dastand (alle vier Spalten,
 * `ortSpalten`): Liegt er inzwischen woanders, antwortet der Server 409 `veraltet`. Ohne ihn wird
 * nicht verglichen.
 *
 * Ein zweiter Druck nach verlorener Antwort teilt nicht noch einmal (LLH-2695). `bestand` ist die
 * Menge, die der Posten beim Druck hatte: Kam das erste Teilen doch an und steht der neue Stand da,
 * ist ein bewusst wiederholtes Teilen eine neue Eingabe.
 */
export function teileAuf(
  einsatzId: number,
  emId: number,
  menge: number,
  ort?: MaterialOrtPatch | null,
  gesehen?: MaterialOrtPatch,
  bestand?: number,
): Promise<[EinsatzMaterial, EinsatzMaterial]> {
  const body = { menge, ...ort, ...(gesehen && { expected: gesehen }) };
  return mitKennung(['split', einsatzId, emId, bestand ?? null, body], (client_id) =>
    apiSend<[EinsatzMaterial, EinsatzMaterial]>(
      `/api/incidents/${einsatzId}/material/${emId}/split`,
      'POST',
      { ...body, client_id },
    ),
  );
}

/**
 * Material aus einem Bereitstellungsraum an eine Einheit im selben Raum weitergeben (LLH-2537):
 * fachlich Aufteilen mit Ort = Einheit, die ganze Menge wechselt nur den Ort. Antwort sind die
 * geänderten Zeilen: `[im Raum, bei der Einheit]`, bei der ganzen Menge nur `[bei der Einheit]`.
 * Eine Einheit außerhalb des Raums lehnt der Server ab (am Gerät 403, sonst 422).
 */
export function gibMaterialWeiter(
  einsatzId: number,
  emId: number,
  menge: number,
  einheitId: number,
): Promise<EinsatzMaterial[]> {
  return apiSend<EinsatzMaterial[]>(
    `/api/incidents/${einsatzId}/material/${emId}/pass-on`,
    'POST',
    { quantity: menge, einheit_id: einheitId },
  );
}

/**
 * Einen vorhandenen Posten nachträglich mit einer eingetroffenen Nachforderung verknüpfen
 * (LLH-1259, design.md D1): eigener Schreibweg, der PATCH nimmt den Bezug nicht an. Trägt die
 * Nachforderung schon einen Posten, lehnt der Server ohne `ergaenzen` mit 409 ab; `ergaenzen` geht
 * nur als `true` auf den Draht.
 */
export function verknuepfeNachforderung(
  einsatzId: number,
  emId: number,
  nachforderungId: number,
  ergaenzen: boolean,
): Promise<EinsatzMaterial> {
  return apiSend<EinsatzMaterial>(
    `/api/incidents/${einsatzId}/material/${emId}/resource-request`,
    'POST',
    { nachforderung_id: nachforderungId, ...(ergaenzen ? { ergaenzen: true } : {}) },
  );
}

/**
 * Eine Fehlzuordnung lösen (LLH-1403, design.md D1): nur der Bezug auf die Nachforderung geht, der
 * Posten bleibt. Rückgängig ist {@link verknuepfeNachforderung} mit `ergaenzen`.
 */
export function loeseNachforderung(einsatzId: number, emId: number): Promise<EinsatzMaterial> {
  return apiSend<EinsatzMaterial>(
    `/api/incidents/${einsatzId}/material/${emId}/resource-request`,
    'DELETE',
  );
}

/**
 * Aus dem Einsatz genommenes Material (LLH-1079 Teil II, Block „Aus dem Einsatz genommen“). Auf
 * dem Draht heißt der Endzustand wie bei jeder Kraft `entlassen`.
 */
export function listEntlassenesMaterial(einsatzId: number): Promise<EinsatzMaterial[]> {
  return apiGet<EinsatzMaterial[]>(`/api/incidents/${einsatzId}/material?entlassene=1`);
}

/**
 * Aus dem Einsatz nehmen (LLH-1079, Wortlaut LLH-1093): die Zeile bleibt, der Ort geht. Der
 * Server hält den Vorzustand an der Zeile (LLH-2325), {@link nimmHerausnahmeZurueck} bringt mit
 * ihm den Posten an seinen Ort zurück (LLH-1923); deshalb ohne Rückfrage.
 */
export function nimmAusDemEinsatz(
  einsatzId: number,
  emId: number,
): Promise<MaterialEntlassungAntwort> {
  return apiSend<MaterialEntlassungAntwort>(
    `/api/incidents/${einsatzId}/material/${emId}/stand-down`,
    'POST',
  );
}

/**
 * „Rückgängig“ nach dem Herausnehmen (LLH-1923, Spec `kraefte-entlassung`): stellt Ort, Menge,
 * Status und Dispositionszeit wieder her; ein Ort, der den Posten nicht mehr aufnimmt, steht in
 * `ausgelassen`. Ohne Body: den Vorzustand hält die Zeile (LLH-2325). Nur bis `ruecknahme_bis`
 * und nur für die herausnehmende Person, sonst 409; danach bleibt {@link reaktiviereDisposition}.
 */
export function nimmHerausnahmeZurueck(
  einsatzId: number,
  emId: number,
): Promise<MaterialRuecknahmeAntwort> {
  return apiSend<MaterialRuecknahmeAntwort>(
    `/api/incidents/${einsatzId}/material/${emId}/stand-down/undo`,
    'POST',
  );
}

/** Fehldisposition stornieren (LLH-1079): nur ohne Ort (LLH-1224) in den ersten 15 Minuten. */
export function storniereDisposition(einsatzId: number, emId: number): Promise<void> {
  return apiSend<void>(`/api/incidents/${einsatzId}/material/${emId}/annul`, 'POST');
}

/** Herausgenommenes oder storniertes Material erneut disponieren (Block „Aus dem Einsatz genommen“). */
export function reaktiviereDisposition(einsatzId: number, emId: number): Promise<EinsatzMaterial> {
  return apiSend<EinsatzMaterial>(
    `/api/incidents/${einsatzId}/material/${emId}/reactivate`,
    'POST',
  );
}

// Den Ort eines Postens schreibt nur der Material-PATCH (`updateDisposition`, LLH-1225 D2). Die
// früheren Einheiten-Routen `PUT/DELETE …/einheiten/{eid}/material/{em_id}` gibt es seit LLH-1253
// nicht mehr (Spec `material-modell`, „Ein Schreibweg für den Ort“).

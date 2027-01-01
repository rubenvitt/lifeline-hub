import type {
  Anhang,
  Auftrag,
  EtbAnzahl,
  EtbEintragAnzeige,
  EtbLesemarke,
  EtbTimeline,
  EtbTyp,
  EtbZaehler,
  MeldeWeg,
  NeuerAuftrag,
} from './types';
import {
  apiGet,
  apiSend,
  apiUploadMitFortschritt,
  type ApiSendOptionen,
  type UploadFortschritt,
} from './client';
import { UPLOAD_TIMEOUT_MS } from './upload';

export const SEITENGROESSE = 100;

export interface EtbFilterWerte {
  q?: string;
  typ?: EtbTyp;
  von?: string;
  bis?: string;
  erfasser_id?: number;
  /** „Betrifft Einheit“: Auftrag an die Einheit ODER ihr Name in von/an. */
  einheit_id?: number;
  /**
   * Systemeinträge ausblenden (LFH-958, Schalter „Systemeinträge zeigen“). Nur `true` oder
   * fehlend: Ausschalten entfernt den Schlüssel, nie zusammen mit `typ: 'system'` (422).
   */
  ohne_system?: true;
}

/**
 * Ordnung der Zeitachse (LLH-2289): `nr` nach laufender Nummer (Vorgabe), `zeit` nach Ereigniszeit.
 * Eine Wahl der Anzeige, kein Filter: Zählung und Druck kennen sie nicht.
 */
export type EtbOrdnung = 'nr' | 'zeit';

export interface EtbAbfrage extends EtbFilterWerte {
  before_lfd_nr?: number;
  /** Seite direkt über dieser Nummer, absteigend geliefert (LFH-947, `etb/seitenfenster.ts`). */
  after_lfd_nr?: number;
  /** Nur `zeit` geht auf die Leitung; `nr` ist die Vorgabe des Servers. */
  ordnung?: EtbOrdnung;
  /** Zeit-Ordnung: Seite unter diesem Eintrag (ausschließend) bzw. ab ihm abwärts (`bis_`). */
  before_eintrag?: number;
  bis_eintrag?: number;
  /** Zeit-Ordnung: Seite direkt über diesem Eintrag (ausschließend) bzw. ab ihm aufwärts (`ab_`). */
  after_eintrag?: number;
  ab_eintrag?: number;
  limit?: number;
}

/**
 * Die Filtermerkmale als Query-Parameter. Liste UND Zählung bauen sie hier: „n Treffer“ muss
 * genau die Menge sein, die die Liste liefert.
 */
function filterParameter(filter: EtbFilterWerte): URLSearchParams {
  const qs = new URLSearchParams();
  if (filter.q) qs.set('q', filter.q);
  if (filter.typ) qs.set('typ', filter.typ);
  if (filter.von) qs.set('von', filter.von);
  if (filter.bis) qs.set('bis', filter.bis);
  if (filter.erfasser_id != null) qs.set('erfasser_id', String(filter.erfasser_id));
  if (filter.einheit_id != null) qs.set('einheit_id', String(filter.einheit_id));
  if (filter.ohne_system) qs.set('ohne_system', 'true');
  return qs;
}

export function listeEtb(einsatzId: number, params: EtbAbfrage = {}): Promise<EtbEintragAnzeige[]> {
  const qs = filterParameter(params);
  if (params.before_lfd_nr != null) qs.set('before_lfd_nr', String(params.before_lfd_nr));
  if (params.after_lfd_nr != null) qs.set('after_lfd_nr', String(params.after_lfd_nr));
  if (params.ordnung === 'zeit') qs.set('ordnung', 'zeit');
  if (params.before_eintrag != null) qs.set('before_eintrag', String(params.before_eintrag));
  if (params.bis_eintrag != null) qs.set('bis_eintrag', String(params.bis_eintrag));
  if (params.after_eintrag != null) qs.set('after_eintrag', String(params.after_eintrag));
  if (params.ab_eintrag != null) qs.set('ab_eintrag', String(params.ab_eintrag));
  qs.set('limit', String(params.limit ?? SEITENGROESSE));
  return apiGet<EtbEintragAnzeige[]>(`/api/incidents/${einsatzId}/etb?${qs.toString()}`);
}

/**
 * Ein einzelner Eintrag. Der Server hat dafür keine eigene Route: Die Seite bis zu ihm beginnt mit ihm,
 * und einen Anker aus einem anderen Einsatz lehnt er ab.
 */
export async function ladeEtbEintrag(
  einsatzId: number,
  eintragId: number,
): Promise<EtbEintragAnzeige> {
  const [eintrag] = await listeEtb(einsatzId, {
    ordnung: 'zeit',
    bis_eintrag: eintragId,
    limit: 1,
  });
  if (eintrag?.id !== eintragId) throw new Error('Diesen Eintrag gibt es nicht.');
  return eintrag;
}

/** Exakte Zahl der Einträge gesamt und je Typ, über denselben Filter wie die Liste. */
export function ladeEtbZaehler(
  einsatzId: number,
  filter: EtbFilterWerte = {},
): Promise<EtbZaehler> {
  const qs = filterParameter(filter).toString();
  return apiGet<EtbZaehler>(`/api/incidents/${einsatzId}/etb/counts${qs ? `?${qs}` : ''}`);
}

/**
 * Einträge je fünf Minuten nach `ereigniszeit`, `from <= ereigniszeit < to`, höchstens 24 h.
 * `from` und `to` sind ISO-8601-Zeitpunkte.
 */
export function loadEtbTimeline(einsatzId: number, from: string, to: string): Promise<EtbTimeline> {
  const qs = new URLSearchParams({ from, to }).toString();
  return apiGet<EtbTimeline>(`/api/incidents/${einsatzId}/etb/timeline?${qs}`);
}

/**
 * Trefferzahl eines ETB-Filters ohne Seitendeckel. Derselbe Filter wie {@link listeEtb}, aber
 * ohne `limit`/`before_lfd_nr`.
 */
export function zaehleEtb(einsatzId: number, params: EtbFilterWerte = {}): Promise<EtbAnzahl> {
  const qs = filterParameter(params).toString();
  return apiGet<EtbAnzahl>(`/api/incidents/${einsatzId}/etb/count${qs ? `?${qs}` : ''}`);
}

export interface NeuerEintrag {
  typ: EtbTyp;
  inhalt: string;
  von?: string;
  an?: string;
  meldeweg?: MeldeWeg;
  veranlassung?: string;
  ereigniszeit?: string;
  erfasst_lokal_at?: string;
  berichtigt_eintrag_id?: number;
  /** Client-generierte Idempotenz-UUID. Stabil über Online-Direktsenden UND
   *  Offline-Enqueue+Flush, damit ein Retry keine Dublette erzeugt. */
  client_id?: string;
  /** Zuvor über {@link ladeEtbAnhangHoch} hochgeladene Dateien. Fährt in der Offline-Queue mit:
   *  nur der UPLOAD braucht Netz. */
  anhang_ids?: number[];
  /**
   * Weg in den Meldungseingang (LLH-1037, Spec `meldungseingang`): `true` legt zum Eintrag eine
   * Meldung an (nur Typ Meldung und Lage, Modul Meldungen frei). Die Erfassung sendet es immer
   * ausdrücklich; fehlt es (Warteschlangen-Zeilen von vor LLH-1037), wird nur protokolliert.
   */
  in_meldungseingang?: boolean;
}

/** Höchstzahl der Anhänge je Eintrag; der Wert steht im Spiegel `eingabegrenzen.ts`. */
export { ETB_ANHAENGE_MAX } from './eingabegrenzen';

/**
 * Lädt EINE Datei für einen ETB-Eintrag hoch (LFH-117). Eine Datei je Anfrage: das Body-Limit
 * gilt für die ganze Anfrage, und ein gescheiterter Upload soll die übrigen nicht mitnehmen.
 * Timeout und Fortschritt wie die Dokumentenablage (25 MiB samt Virenscan über Mobilfunk, LFH-878).
 */
export async function ladeEtbAnhangHoch(
  einsatzId: number,
  datei: File,
  onFortschritt?: (stand: UploadFortschritt) => void,
): Promise<Anhang> {
  const fd = new FormData();
  fd.append('datei', datei);
  const angelegt = await apiUploadMitFortschritt<Anhang[]>(
    `/api/incidents/${einsatzId}/etb/attachments`,
    fd,
    { timeoutMs: UPLOAD_TIMEOUT_MS, onFortschritt },
  );
  return angelegt[0];
}

/**
 * Download-Pfad eines ETB-Anhangs: ein API-Pfad, keine Navigation, deshalb nicht in
 * `routing/deeplinks.ts`. Die generische Route `/attachments/{aid}` antwortet für ETB-Anhänge 404.
 */
export function etbAnhangPfad(einsatzId: number, eintragId: number, anhangId: number): string {
  return `/api/incidents/${einsatzId}/etb/${eintragId}/attachments/${anhangId}`;
}

export function erfasseEtb(
  einsatzId: number,
  eintrag: NeuerEintrag,
  optionen?: ApiSendOptionen,
): Promise<EtbEintragAnzeige> {
  return apiSend<EtbEintragAnzeige>(`/api/incidents/${einsatzId}/etb`, 'POST', eintrag, optionen);
}

/** Aus einem ETB-Eintrag direkt einen Auftrag erteilen. Setzt `auftrag.quell_etb_eintrag_id`
 *  auf den Quell-Eintrag und liefert den erzeugten Auftrag. */
export function erteileAuftragAusEtb(
  einsatzId: number,
  eintragId: number,
  daten: NeuerAuftrag,
): Promise<Auftrag> {
  return apiSend<Auftrag>(`/api/incidents/${einsatzId}/etb/${eintragId}/task`, 'POST', daten);
}

/**
 * Mit `ohneSystem` zählen Systemeinträge nicht als neu, wie die Vorgabe der Seite (Change
 * `kwc2yszv-etb-neuentwurf`, Review S4).
 */
function lesemarkeAdresse(einsatzId: number, ohneSystem: boolean): string {
  return `/api/incidents/${einsatzId}/etb/read-marker${ohneSystem ? '?ohne_system=true' : ''}`;
}

/** Eigener Lesestand im Tagebuch: Marke, letzte Sichtung, fremde Einträge darüber. */
export function ladeEtbLesemarke(einsatzId: number, ohneSystem = false): Promise<EtbLesemarke> {
  return apiGet<EtbLesemarke>(lesemarkeAdresse(einsatzId, ohneSystem));
}

/**
 * „Alle als gesichtet markieren“. `bisLfdNr` ist `hoechste_lfd_nr` der zuletzt gelesenen
 * Lesemarke: markiert wird, was das Banner angesagt hat, nicht was danach eintraf. Der Server
 * rückt nur vorwärts.
 */
export function setzeEtbLesemarke(
  einsatzId: number,
  bisLfdNr: number,
  ohneSystem = false,
): Promise<EtbLesemarke> {
  return apiSend<EtbLesemarke>(lesemarkeAdresse(einsatzId, ohneSystem), 'POST', {
    bis_lfd_nr: bisLfdNr,
  });
}

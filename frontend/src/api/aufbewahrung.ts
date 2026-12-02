import type {
  ArchivAkte,
  ArchivEtbEintrag,
  AufbewahrungEintrag,
  EinsatzAnzeige,
  Datenkategorie,
  EtbTyp,
  FristSetzenBody,
  NachbereitungSetzenBody,
  NeuerSchwaerzungsantrag,
  PersonTreffer,
  Schwaerzungsantrag,
  KategorieAufbewahrung,
  KategorieFristBody,
  WiederherstellenBody,
} from './types';
import { apiDateiMitName, apiGet, apiSend, mitParametern } from './client';

/**
 * Aufbewahrung abgeschlossener Einsätze (LFH-23).
 *
 * Der Archiv-Namensraum `/api/retention` steht NEBEN der Lesesperre der regulären Routen: nur
 * der System-Admin der eigenen Organisation kommt hinein (sonst 403), ein unbekannter Einsatz ist
 * 404, ein aktiver 409. Bis auf Wiederherstellen und Löschersuchen (Antrag, Rücknahme; LFH-751)
 * liest er nur. Die Frist ändert man am
 * Einsatz (`PUT …/retention-period`); an einem vorgemerkten Einsatz ist das 422 (erst
 * wiederherstellen), an einem geschwärzten 409.
 */

const BASIS = '/api/retention';

/** `GET /api/retention` — abgeschlossene Einsätze der eigenen Organisation. */
export function ladeAufbewahrung(): Promise<AufbewahrungEintrag[]> {
  return apiGet<AufbewahrungEintrag[]>(BASIS);
}

/** `GET /api/retention/incidents/{id}` — pseudonyme Archivakte. */
export function ladeArchivAkte(einsatzId: number): Promise<ArchivAkte> {
  return apiGet<ArchivAkte>(`${BASIS}/incidents/${einsatzId}`);
}

/**
 * Ein Archivblock ist eine ganze Einsatz-Datenbank; 15 s bis zur Antwort reichen dafür nicht
 * immer. Die Bytes danach haben keine feste Gesamtdauer (`ladeBlob`, LLH-2342).
 */
const ARCHIV_TIMEOUT_MS = 120_000;

/**
 * `GET /api/retention/incidents/{id}/archive` — der gültige Archivblock (LLH-1494), age-
 * verschlüsselt. Jeder Abruf steht im Zugangsprotokoll.
 */
/** Der gültige Block mit dem Namen, den der Server ihm gibt (seine Nummer kann sich seit dem
 *  Laden der Akte geändert haben). */
export function ladeArchivBlock(
  einsatzId: number,
): Promise<{ datei: Blob; dateiname: string | null }> {
  return apiDateiMitName(`${BASIS}/incidents/${einsatzId}/archive`, {
    timeoutMs: ARCHIV_TIMEOUT_MS,
  });
}

interface ArchivEtbFilter {
  typ?: EtbTyp;
  /** Cursor: nur Einträge mit kleinerer laufender Nummer (ältere). */
  beforeLfdNr?: number;
  limit?: number;
}

/** `GET /api/retention/incidents/{id}/etb` — Archiv-ETB, neueste zuerst. */
export function ladeArchivEtb(
  einsatzId: number,
  filter: ArchivEtbFilter = {},
): Promise<ArchivEtbEintrag[]> {
  return apiGet<ArchivEtbEintrag[]>(
    mitParametern(`${BASIS}/incidents/${einsatzId}/etb`, {
      typ: filter.typ,
      before_lfd_nr: filter.beforeLfdNr,
      limit: filter.limit,
    }),
  );
}

/** `POST …/restore` — Vormerkung aufheben, neue Frist setzen (Pflicht). */
export function stelleWiederHer(
  einsatzId: number,
  body: WiederherstellenBody,
): Promise<ArchivAkte> {
  return apiSend<ArchivAkte>(`${BASIS}/incidents/${einsatzId}/restore`, 'POST', body);
}

/** `PUT /api/incidents/{id}/retention-period` — Frist setzen, ändern oder aufheben. */
export function setzeAufbewahrungsfrist(
  einsatzId: number,
  body: FristSetzenBody,
): Promise<EinsatzAnzeige> {
  return apiSend<EinsatzAnzeige>(`/api/incidents/${einsatzId}/retention-period`, 'PUT', body);
}

/** `PUT …/follow-up` — Ende der Nachbereitung setzen oder aufheben (LLH-1494). */
export function setzeNachbereitung(
  einsatzId: number,
  body: NachbereitungSetzenBody,
): Promise<EinsatzAnzeige> {
  return apiSend<EinsatzAnzeige>(`/api/incidents/${einsatzId}/follow-up`, 'PUT', body);
}

/** `GET …/redaction-requests` — Löschersuchen nach Art. 17 des Einsatzes, neueste zuerst. */
export function ladeSchwaerzungsantraege(einsatzId: number): Promise<Schwaerzungsantrag[]> {
  return apiGet<Schwaerzungsantrag[]>(`${BASIS}/incidents/${einsatzId}/redaction-requests`);
}

/**
 * `POST …/redaction-requests` — Löschersuchen stellen (201). Schwärzt nicht sofort: der
 * Purge-Lauf vollzieht 24 Stunden später, bis dahin ist der Antrag zurücknehmbar.
 */
export function stelleSchwaerzungsantrag(
  einsatzId: number,
  body: NeuerSchwaerzungsantrag,
): Promise<Schwaerzungsantrag> {
  return apiSend<Schwaerzungsantrag>(
    `${BASIS}/incidents/${einsatzId}/redaction-requests`,
    'POST',
    body,
  );
}

/** `POST …/redaction-requests/{aid}/undo` — liefert die aktualisierte Liste. */
export function nimmSchwaerzungsantragZurueck(
  einsatzId: number,
  antragId: number,
): Promise<Schwaerzungsantrag[]> {
  return apiSend<Schwaerzungsantrag[]>(
    `${BASIS}/incidents/${einsatzId}/redaction-requests/${antragId}/undo`,
    'POST',
  );
}

/**
 * `POST …/person-search` — pseudonyme Suche nach Name oder Rufnummer. POST, damit der Suchtext
 * im Body steht und in keinem Protokoll; die Antwort trägt nie Namen oder Kontakte.
 */
export function suchePersonen(einsatzId: number, suchtext: string): Promise<PersonTreffer[]> {
  return apiSend<PersonTreffer[]>(`${BASIS}/incidents/${einsatzId}/person-search`, 'POST', {
    suchtext,
  });
}

/** `GET /api/incidents/{id}/retention-categories` — Aufbewahrung je Datenkategorie (LFH-749). */
export function ladeKategorieAufbewahrung(einsatzId: number): Promise<KategorieAufbewahrung[]> {
  return apiGet<KategorieAufbewahrung[]>(`/api/incidents/${einsatzId}/retention-categories`);
}

/** `PUT /api/incidents/{id}/retention-period/{kategorie}` — Frist einer Datenkategorie setzen,
 *  ändern oder aufheben; in der Karenz nimmt eine künftige Frist die Vormerkung zurück. */
export function setzeKategorieFrist(
  einsatzId: number,
  kategorie: Datenkategorie,
  body: KategorieFristBody,
): Promise<KategorieAufbewahrung[]> {
  return apiSend<KategorieAufbewahrung[]>(
    `/api/incidents/${einsatzId}/retention-period/${kategorie}`,
    'PUT',
    body,
  );
}

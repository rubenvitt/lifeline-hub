import type {
  AdapterAnzeige,
  AdapterFehler,
  AdapterListe,
  AdapterPruefErgebnis,
  AdapterVersuchAnzeige,
  AdapterWebhookNeu,
  DiveraZuordnung,
  PostfachMailTest,
  VeranstaltungAnzeige,
  VeranstaltungsArt,
  VeranstaltungsStatus,
  ZuordnungEintrag,
} from './types';
import { apiGet, apiSend } from './client';

// Adapter: Anbindungen, die der Hub selbst abruft (LLH-2017 Backend, LLH-2018 Verwaltung; ADR-0077,
// `src/routes/adapter.rs`). Lesen darf, wer in die Verwaltung darf; die Einstellungen und jedes
// Schreiben nur der System-Admin. Ein Geheimnis geht nur hinaus, nie zurück: die Antworten nennen je
// Platz nur, ob und wann er gesetzt ist.

/**
 * Mutationen der Verwaltung laufen sofort oder gar nicht (`networkMode: 'always'`): ohne Netz
 * scheitern sie sichtbar, statt in einer Warteschlange auf später zu warten.
 */
export const SOFORT_ODER_NIE = { networkMode: 'always' } as const;

/** Einstellungen eines Adapters; was darin steht, legt die Art fest (nie etwas Geheimes). */
export type AdapterEinstellungen = Record<string, string | number>;

export interface AdapterEingabe {
  art: string;
  name: string;
  einstellungen: AdapterEinstellungen;
  /** Fehlt es, gilt der Vorschlag der Art. */
  intervall_s?: number;
  lan_erlaubt?: boolean;
}

/**
 * Teiländerung aus der Ansicht: nur die geänderten Felder; `einstellungen` ersetzt alle.
 * `basis_geaendert_at` ist der Stand beim Öffnen (409 `veraltet` bei fremder Änderung).
 */
export interface AdapterPatch {
  name?: string;
  einstellungen?: AdapterEinstellungen;
  intervall_s?: number;
  lan_erlaubt?: boolean;
  /** Freigabe des Aufgabenträgers, nur bei einer Art, die Alarme abruft (LLH-1193); `null` entfernt sie. */
  freigabe?: { stelle: string; am: string } | null;
  basis_geaendert_at?: string;
}

const pfad = (id: string) => `/api/admin/adapter/${encodeURIComponent(id)}`;

export function loadAdapterListe(): Promise<AdapterListe> {
  return apiGet<AdapterListe>('/api/admin/adapter');
}

export function createAdapter(eingabe: AdapterEingabe): Promise<AdapterAnzeige> {
  return apiSend<AdapterAnzeige>('/api/admin/adapter', 'POST', eingabe);
}

export function updateAdapter(id: string, patch: AdapterPatch): Promise<AdapterAnzeige> {
  return apiSend<AdapterAnzeige>(pfad(id), 'PATCH', patch);
}

export function deleteAdapter(id: string): Promise<void> {
  return apiSend<void>(pfad(id), 'DELETE');
}

/**
 * Setzt oder ersetzt ein Geheimnis. Nie über `useMutation` aufrufen: deren Cache hielte den Wert
 * als `variables` fest (`components/Geheimfeld.tsx`).
 */
export function setGeheimnis(id: string, platz: string, wert: string): Promise<void> {
  return apiSend<void>(`${pfad(id)}/secrets/${encodeURIComponent(platz)}`, 'PUT', { wert });
}

export function deleteGeheimnis(id: string, platz: string): Promise<void> {
  return apiSend<void>(`${pfad(id)}/secrets/${encodeURIComponent(platz)}`, 'DELETE');
}

/** „Verbindung prüfen“: ruft einmal ab, übernimmt nichts, ändert den Zustand nicht. */
export function checkAdapter(id: string): Promise<AdapterPruefErgebnis> {
  return apiSend<AdapterPruefErgebnis>(`${pfad(id)}/check`, 'POST');
}

export function haltAdapter(id: string): Promise<AdapterAnzeige> {
  return apiSend<AdapterAnzeige>(`${pfad(id)}/pause`, 'POST');
}

export function resumeAdapter(id: string): Promise<AdapterAnzeige> {
  return apiSend<AdapterAnzeige>(`${pfad(id)}/resume`, 'POST');
}

/**
 * „Erneut vorlegen“ (LLH-1194, nur Art `stammdaten_abruf`): der nächste Abruf legt in jedem Fall
 * einen Schnappschuss zum Prüfen an, auch ohne Änderung an der Quelle.
 */
export function resubmitAdapter(id: string): Promise<void> {
  return apiSend<void>(`${pfad(id)}/resubmit`, 'POST');
}

/**
 * Erzeugt die Webhook-Adresse eines Adapters, der einen Webhook nimmt (LLH-2669), und ersetzt eine
 * bisherige. Der Schlüssel steht nur in dieser Antwort.
 */
export function createAdapterWebhook(id: string): Promise<AdapterWebhookNeu> {
  return apiSend<AdapterWebhookNeu>(`${pfad(id)}/webhook`, 'POST');
}

export function deleteAdapterWebhook(id: string): Promise<AdapterAnzeige> {
  return apiSend<AdapterAnzeige>(`${pfad(id)}/webhook`, 'DELETE');
}

/** Die Webhook-Adresse aus dem Schlüssel; der Server baut sie nie selbst. */
export function adapterWebhookAdresse(origin: string, schluessel: string): string {
  return `${origin}/api/v1/intake/${schluessel}/trigger`;
}

/** Die Mail für „Beispielmail prüfen“: eingefügter Quelltext oder eine Datei als Base64. */
export type PostfachMailEingabe = { text: string } | { base64: string };

/**
 * „Beispielmail prüfen“ (LLH-1195, nur Art `postfach`): liest die Mail nach den Einstellungen der
 * Anbindung. Speichert nichts und legt keinen Vorschlag an.
 */
export function checkPostfachMail(
  id: string,
  mail: PostfachMailEingabe,
): Promise<PostfachMailTest> {
  return apiSend<PostfachMailTest>(`${pfad(id)}/mail-test`, 'POST', mail);
}

export function loadAdapterVersuche(id: string): Promise<AdapterVersuchAnzeige[]> {
  return apiGet<AdapterVersuchAnzeige[]>(`${pfad(id)}/attempts`);
}

/** Abgerufene Veranstaltungen eines Adapters im letzten Stand, nach Beginn (LLH-2335). */
export function loadAdapterVeranstaltungen(id: string): Promise<VeranstaltungAnzeige[]> {
  return apiGet<VeranstaltungAnzeige[]>(`${pfad(id)}/planned-events`);
}

/** Fahrzeuge aus Divera mit Zuordnung und die Stammfahrzeuge zur Auswahl (LLH-2670, Art `divera_fms`). */
export function loadDiveraZuordnung(id: string): Promise<DiveraZuordnung> {
  return apiGet<DiveraZuordnung>(`${pfad(id)}/vehicles`);
}

/** Speichert die Zuordnung der genannten Divera-Fahrzeuge (LLH-2670); `null` löst sie. */
export function saveDiveraZuordnung(
  id: string,
  assignments: ZuordnungEintrag[],
): Promise<DiveraZuordnung> {
  return apiSend<DiveraZuordnung>(`${pfad(id)}/vehicles`, 'PUT', { assignments });
}

/** Klartext der Art einer Veranstaltung. Exhaustiv: ein neuer Wert bricht hier den Typecheck. */
export const VERANSTALTUNG_ART_TEXT: Record<VeranstaltungsArt, string> = {
  sanitaetsdienst: 'Sanitätsdienst',
  betreuung: 'Betreuung',
  uebung: 'Übung',
  sonstiges: 'Sonstiges',
};

/** Klartext des Status; „entfernt“ setzt Lifeline, wenn die Quelle sie nicht mehr nennt. */
export const VERANSTALTUNG_STATUS_TEXT: Record<VeranstaltungsStatus, string> = {
  angefragt: 'angefragt',
  zugesagt: 'zugesagt',
  abgesagt: 'abgesagt',
  entfernt: 'entfernt',
};

/** Klartext der Fehlercodes. Exhaustiv: ein neuer Code im Backend bricht hier den Typecheck. */
export const ADAPTER_FEHLER_TEXT: Record<AdapterFehler, string> = {
  status: 'Ziel antwortete mit Fehler',
  abgelehnt: 'Zugang abgelehnt',
  weiterleitung: 'Ziel wollte weiterleiten',
  zeitueberschreitung: 'Keine Antwort in 20 s',
  verbindung: 'Keine Verbindung zum Ziel',
  tls: 'Zertifikat des Ziels nicht anerkannt',
  ziel_intern: 'Ziel liegt in einem gesperrten Netz',
  dns: 'Name des Ziels nicht auflösbar',
  ziel_ungueltig: 'Adresse ungültig',
  zu_gross: 'Antwort zu groß',
  antwort_ungueltig: 'Antwort nicht lesbar',
  geheimnis_fehlt: 'Geheimnis fehlt',
  geheimnis_unlesbar: 'Geheimnis mit anderem Schlüssel gesetzt',
  geheimnisspeicher_gesperrt: 'Geheimnisspeicher ohne Schlüssel',
  einstellung_ungueltig: 'Einstellung ungültig',
  version_unbekannt: 'Unbekannte Schnittstellenversion',
  intern: 'Fehler im Server',
  schluessel_passen_nicht:
    'Schlüssel passen nicht zum Zugang. Bei Matrix ein neues Access-Token anlegen, bei Threema den privaten Schlüssel der Gateway-ID eintragen.',
  schluesselspeicher_unlesbar:
    'Schlüsselspeicher nicht zu öffnen (Passphrase oder Speicher beschädigt)',
};

/** Klartext eines Fehlschlags, mit HTTP-Status, falls das Ziel antwortete. */
export function adapterFehlerText(art: AdapterFehler, status?: number | null): string {
  const text = ADAPTER_FEHLER_TEXT[art] ?? art;
  return status != null ? `${text} (${status})` : text;
}

const eintraege = (n: number) => (n === 1 ? '1 Eintrag' : `${n} Einträge`);

/**
 * Ergebnis eines Versuchs oder einer Prüfung in einer Zeile: „abgerufen (200) · 4 Einträge“, bei
 * einer Prüfung „erreichbar …· Prüfung“, sonst der Fehler. Bei einer Versand-Art (`versand`)
 * heißt jeder Erfolg „erreichbar“, ohne Eintragszahl.
 */
export function adapterVersuchText(
  v: Pick<AdapterVersuchAnzeige, 'erfolg' | 'status' | 'fehler_art' | 'anzahl' | 'probe'>,
  versand = false,
): string {
  const teile: string[] = [];
  if (v.erfolg) {
    // Eine Versand-Art ruft nie ab: ihr Lauf prüft nur die Verbindung (LLH-2126).
    const wort = v.probe || versand ? 'erreichbar' : 'abgerufen';
    teile.push(v.status != null ? `${wort} (${v.status})` : wort);
    if (v.anzahl != null && !versand) teile.push(eintraege(v.anzahl));
  } else {
    teile.push(v.fehler_art ? adapterFehlerText(v.fehler_art, v.status) : 'gescheitert');
  }
  if (v.probe) teile.push('Prüfung');
  return teile.join(' · ');
}

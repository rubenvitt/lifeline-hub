import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { NeuerEintrag } from '../api/etb';
import type { AnrufEingabe } from '../api/infotelefon';
import { neueClientId } from './clientId';
import { vorDemKonto, wirksameKennung } from '../auth/identitaet';
import type { PersonAnlegenEingabe } from '../api/einsatzPerson';
import type { SchadenEingabe } from '../api/einsatzSchaden';
import type { MaterialBewegungEingabe } from '../api/einsatzMaterial';
import type { PersonEintragAktion } from './personEintrag';
import type {
  AbmeldungEingabe,
  AusgabeEingabe,
  BelegungsmeldungEingabe,
  EintreffenEingabe,
  NeueMeldung,
  Person,
  RegistrierungEingabe,
  StandmeldungEingabe,
} from '../api/types';

/** Ein Ereignis genügt allen React-Verbrauchern zum erneuten Lesen der
 * IndexedDB-Zähler. IndexedDB selbst ist nicht beobachtbar. */
export const OFFLINE_QUEUE_EVENT = 'lfh:offline-queue-geaendert';

/**
 * Stand- und Belegungsmeldungen, Verpflegungsausgaben und Eintreffen tragen zusätzlich die
 * `bezeichnung` (Bezirk, Stelle, Zeitfenster bzw. Bereitstellungsraum) — nur für die Anzeige,
 * gesendet wird sie nicht. Ein Eintreffen (LLH-1075 Teil III) nennt dazu die Kraft (`name`): die
 * Zeile „vorgemerkt“ am Raum und die Karte im Wiederherstellungsbereich. Die medizinischen Einträge
 * einer Person (LLH-1138, `PersonEintragAktion`) tragen `person_id` und die Registriernummer als
 * `bezeichnung`. Neue Varianten liegen als Wert im bestehenden Store und brauchen keine DB-Version.
 */
export type OfflineSchreibaktion =
  | { art: 'person'; daten: PersonAnlegenEingabe }
  | { art: 'meldung'; daten: NeueMeldung }
  | { art: 'stand'; bezirk_id: number; bezeichnung: string; daten: StandmeldungEingabe }
  | { art: 'belegung'; stelle_id: number; bezeichnung: string; daten: BelegungsmeldungEingabe }
  /** Ein ganzer Haushalt an einer Betreuungsstelle (LLH-1612): EINE Aktion, damit nie ein halber
   *  Haushalt ankommt. Die Personendaten liegen bis zum Senden auf dem Gerät wie bei `person`. */
  | { art: 'registrierung'; stelle_id: number; bezeichnung: string; daten: RegistrierungEingabe }
  /** Abmelden eines Haushalts oder einzelner Personen an einer Betreuungsstelle (LLH-1612). */
  | { art: 'abmeldung'; stelle_id: number; bezeichnung: string; daten: AbmeldungEingabe }
  | { art: 'ausgabe'; zeitfenster_id: number; bezeichnung: string; daten: AusgabeEingabe }
  | {
      art: 'eintreffen';
      br_id: number;
      bezeichnung: string;
      name: string;
      daten: EintreffenEingabe;
    }
  /** „Alle gelesen“ der Eingänge eines Einsatzes (LLH-1422): ohne `client_id`, der Server setzt
   *  nur offene Zeilen bis `bis_id` auf gelesen, ein zweites Senden ändert nichts. */
  | { art: 'eingaenge_gelesen'; daten: { bis_id: number } }
  /** Ein einzelner Eingang gelesen (LLH-1477): Sprung aus dem Verlauf, Toast oder Eingangsband.
   *  Ohne `client_id` wie „Alle gelesen“: der Server quittiert nur eine offene Zeile. */
  | { art: 'benachrichtigung_quittiert'; daten: { benachrichtigung_id: number } }
  /** Ein Schaden (LLH-2495) mit `client_id` und Erfassungszeit; `bezeichnung` („Gebäude ·
   *  Hauptstr. 3“) steht nur in der Anzeige der Queue. */
  | { art: 'schaden'; bezeichnung: string; daten: SchadenEingabe }
  /** Erledigt oder erübrigt an einer offenen Erinnerung (LLH-2495, ADR-0166): ohne `client_id`,
   *  der Server schließt mit der Erfassungszeit ab, nimmt „schon im Ziel“ als Erfolg und lehnt
   *  einen anderen Abschluss oder eine spätere Wiederöffnung ab. `bezeichnung` = Titel. */
  | {
      art: 'erinnerung_abschluss';
      erinnerung_id: number;
      bezeichnung: string;
      daten: { ziel: 'erledigt' | 'quittiert'; zeitpunkt_at: string };
    }
  /** Entnehmen oder Zurücklegen an einem Posten (LLH-2536) mit `client_id` und `recorded_at`;
   *  `bezeichnung` des Postens steht nur in der Anzeige der Queue („Nicht gebucht: 3 Decken“). */
  | {
      art: 'materialbewegung';
      material_id: number;
      bezeichnung: string;
      daten: MaterialBewegungEingabe;
    }
  /** Ein Anruf am Informationstelefon (LLH-2494): Name und Rückrufnummer der Bürger liegen bis
   *  zum Senden hier, wie die Personendaten bei `person`; abgelehnt höchstens 30 Tage. */
  | { art: 'anruf'; daten: AnrufEingabe }
  | PersonEintragAktion;

export interface AusstehendeSchreibaktion {
  id?: number;
  /** `benutzer.id` ist nur je Datenbank eindeutig (ADR-0018): sie trennt Benutzer derselben
   * Instanz, auch über Organisationsgrenzen hinweg, aber nicht zwei Instanzen unter derselben
   * Origin. Das leistet erst `instanz` (LLH-2205). */
  benutzer_id: number;
  /** Speicherkennung der Instanz, unter der die Zeile entstand (LLH-2205, ADR-0128). Fehlt bei
   * Zeilen von vor dem Update und aus Tabs mit altem Bundle; die erste serverbestätigte Sitzung
   * ihres Benutzers übernimmt sie ({@link queueAltbestandUebernehmen}). */
  instanz?: string;
  einsatz_id: number;
  aktion: OfflineSchreibaktion;
  erstellt_at: string;
}

export interface AbgelehnteSchreibaktion extends AusstehendeSchreibaktion {
  grund: string;
  abgelehnt_at: string;
}

export type PersonErfassungsSicht = Extract<Person['status'], 'erfasst' | 'vermisst' | 'betroffen'>;

/** Dauerhafte Erfolgsquittung einer offline vorgemerkten Person. Sie wird erst
 * nach erfolgreichem Server-Replay zusammen mit dem Entfernen der Pending-Zeile
 * geschrieben und bleibt bis zur Darstellung auf der Personen-Seite erhalten.
 *
 * Nur Kennungen (LFH-941, design.md D6): Die Person liegt nach dem Replay auf dem Server, die
 * Anzeige braucht nur Kennung und R-Nr. Name, Sichtung und Status bleiben vom Gerät fern. */
export interface PersonErfassungsQuittung {
  benutzer_id: number;
  /** Wie {@link AusstehendeSchreibaktion.instanz}. */
  instanz?: string;
  einsatz_id: number;
  client_id: string;
  person_id: number;
  registrier_nr: number;
  sicht: PersonErfassungsSicht;
  erstellt_at: string;
}

export interface OfflineQueueZaehler {
  ausstehend: number;
  abgelehnt: number;
  /** Vor v4 erfasste, keinem Benutzer sicher zuordenbare Zeilen und Zeilen einer anderen Instanz
   *  (LLH-2205). */
  nicht_zugeordnet: number;
}

export interface AusstehenderEintrag {
  id?: number;
  /** Benutzer-ID desjenigen, der den Offline-Eintrag erfasst hat (je Instanz eindeutig). */
  benutzer_id: number;
  /** Wie {@link AusstehendeSchreibaktion.instanz}. */
  instanz?: string;
  einsatz_id: number;
  eintrag: NeuerEintrag;
  erstellt_at: string;
}

/**
 * Endgültig fachlich abgelehnter Offline-Eintrag. Persistent (eigener Store), damit der
 * Verlust nach einem Reload sichtbar bleibt, statt in flüchtigem React-State zu verschwinden.
 */
export interface AbgelehnterEintrag extends AusstehenderEintrag {
  grund: string;
  abgelehnt_at: string;
}

interface OfflineDB extends DBSchema {
  ausstehend: {
    key: number;
    value: AusstehenderEintrag;
    indexes: {
      'by-einsatz': number;
      'by-benutzer': number;
      'by-benutzer-einsatz': [number, number];
    };
  };
  abgelehnt: {
    key: number;
    value: AbgelehnterEintrag;
    indexes: {
      'by-einsatz': number;
      'by-benutzer': number;
      'by-benutzer-einsatz': [number, number];
    };
  };
  schreibaktionen: {
    key: number;
    value: AusstehendeSchreibaktion;
    indexes: {
      'by-einsatz': number;
      'by-benutzer': number;
      'by-benutzer-einsatz': [number, number];
    };
  };
  schreibaktionenAbgelehnt: {
    key: number;
    value: AbgelehnteSchreibaktion;
    indexes: {
      'by-einsatz': number;
      'by-benutzer': number;
      'by-benutzer-einsatz': [number, number];
    };
  };
  personErfassungsQuittungen: {
    key: [number, number, string];
    value: PersonErfassungsQuittung;
    indexes: {
      'by-benutzer': number;
      'by-benutzer-einsatz': [number, number];
    };
  };
}

let dbPromise: Promise<IDBPDatabase<OfflineDB>> | null = null;

function db(): Promise<IDBPDatabase<OfflineDB>> {
  if (!dbPromise) {
    // v2: `abgelehnt`-Store. v3: Personen-/Meldungs-Schreibaktionen; die ETB-Stores bleiben
    // byte-kompatibel. v4 bindet alle Stores an die Benutzer-ID; Legacy-Zeilen ohne `benutzer_id`
    // erscheinen in keinem Index und werden nie automatisch unter einer späteren Sitzung versendet.
    // v5: Personen-Erfolgsquittungen. Jeder Store wird versionsgeguardet angelegt, sonst würfe
    // `createObjectStore` auf einer Bestands-DB.
    //
    // Die Kürzung der Quittungen (LFH-941, design.md D6) und die Frist der Ablehnungen (LFH-1093)
    // laufen bewusst OHNE Versionssprung nach dem Öffnen: ein Tab mit altem Bundle hielte v5
    // offen, ein Upgrade hinge und mit ihm Queue, Abgleich und Anmeldung.
    //
    // Ebenso die Speicherkennung (LLH-2205): `instanz` ist ein Wert ohne Index, gefiltert wird im
    // Code. Die App aktualisiert sich nur auf Nachfrage (`registerType: 'prompt'`), alte Tabs
    // laufen weiter; ein Sprung auf v6 ließe sie mit `VersionError` nichts mehr vormerken.
    const offen: Promise<IDBPDatabase<OfflineDB>> = openDB<OfflineDB>('lifeline-offline', 5, {
      upgrade(d, oldVersion, _newVersion, tx) {
        if (oldVersion < 1) {
          const store = d.createObjectStore('ausstehend', { keyPath: 'id', autoIncrement: true });
          store.createIndex('by-einsatz', 'einsatz_id');
        }
        if (oldVersion < 2) {
          const store = d.createObjectStore('abgelehnt', { keyPath: 'id', autoIncrement: true });
          store.createIndex('by-einsatz', 'einsatz_id');
        }
        if (oldVersion < 3) {
          const aktionen = d.createObjectStore('schreibaktionen', {
            keyPath: 'id',
            autoIncrement: true,
          });
          aktionen.createIndex('by-einsatz', 'einsatz_id');
          const abgelehnteAktionen = d.createObjectStore('schreibaktionenAbgelehnt', {
            keyPath: 'id',
            autoIncrement: true,
          });
          abgelehnteAktionen.createIndex('by-einsatz', 'einsatz_id');
        }
        if (oldVersion < 4) {
          tx.objectStore('ausstehend').createIndex('by-benutzer', 'benutzer_id');
          tx.objectStore('ausstehend').createIndex('by-benutzer-einsatz', [
            'benutzer_id',
            'einsatz_id',
          ]);
          tx.objectStore('abgelehnt').createIndex('by-benutzer', 'benutzer_id');
          tx.objectStore('abgelehnt').createIndex('by-benutzer-einsatz', [
            'benutzer_id',
            'einsatz_id',
          ]);
          tx.objectStore('schreibaktionen').createIndex('by-benutzer', 'benutzer_id');
          tx.objectStore('schreibaktionen').createIndex('by-benutzer-einsatz', [
            'benutzer_id',
            'einsatz_id',
          ]);
          tx.objectStore('schreibaktionenAbgelehnt').createIndex('by-benutzer', 'benutzer_id');
          tx.objectStore('schreibaktionenAbgelehnt').createIndex('by-benutzer-einsatz', [
            'benutzer_id',
            'einsatz_id',
          ]);
        }
        if (oldVersion < 5) {
          const quittungen = d.createObjectStore('personErfassungsQuittungen', {
            keyPath: ['benutzer_id', 'einsatz_id', 'client_id'],
          });
          quittungen.createIndex('by-benutzer', 'benutzer_id');
          quittungen.createIndex('by-benutzer-einsatz', ['benutzer_id', 'einsatz_id']);
        }
      },
      // Will ein neueres Bundle die DB hochstufen, gibt dieser Tab sie frei, statt es zu blockieren.
      blocking() {
        void offen.then((d) => d.close());
        if (dbPromise === offen) dbPromise = null;
      },
    }).then(async (d) => {
      await quittungenKuerzen(d).catch((fehler: unknown) =>
        console.warn('Offline-Queue: Kürzen der Quittungen fehlgeschlagen', fehler),
      );
      await ablehnungenBefristen(d, Date.now()).catch((fehler: unknown) =>
        console.warn('Offline-Queue: Räumen alter Ablehnungen fehlgeschlagen', fehler),
      );
      return d;
    });
    dbPromise = offen;
  }
  return dbPromise;
}

/** Höchstliegezeit eines abgelehnten Eintrags ab `abgelehnt_at` (LFH-1093, Spec `geraetedaten-raeumung`). */
const ABGELEHNT_FRIST_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * LFH-1093: löscht in beiden Ablehnungs-Stores, was länger als die Frist
 * abgelehnt ist, für jeden Benutzer und auch Altzeilen ohne Bindung. Gemessen an der Geräteuhr,
 * die auch `abgelehnt_at` schreibt; eine Zeile ohne lesbaren Zeitpunkt bleibt. Die ausstehenden
 * Stores fasst das nie an (Beweissicherung).
 */
async function ablehnungenBefristen(d: IDBPDatabase<OfflineDB>, jetzt: number): Promise<void> {
  const grenze = jetzt - ABGELEHNT_FRIST_MS;
  const tx = d.transaction(['abgelehnt', 'schreibaktionenAbgelehnt'], 'readwrite');
  let geloescht = 0;
  for (const name of ['abgelehnt', 'schreibaktionenAbgelehnt'] as const) {
    let cursor = await tx.objectStore(name).openCursor();
    while (cursor) {
      if (Date.parse(cursor.value.abgelehnt_at) < grenze) {
        await cursor.delete();
        geloescht += 1;
      }
      cursor = await cursor.continue();
    }
  }
  await tx.done;
  if (geloescht > 0) meldeQueueAenderung();
}

type Bestandsquittung = Omit<PersonErfassungsQuittung, 'person_id' | 'registrier_nr'> & {
  person: Person;
};

/** Eine Quittung der Vorversion (oder aus einem Tab mit altem Bundle) auf ihre Kennungen kürzen. */
function nurKennungen(
  q: PersonErfassungsQuittung | Bestandsquittung,
): PersonErfassungsQuittung | null {
  if (!('person' in q)) return null;
  const { person, ...rest } = q;
  return { ...rest, person_id: person.id, registrier_nr: person.registrier_nr };
}

/** LFH-941, design.md D6: jede Bestandsquittung mit voller Person auf ihre Kennungen kürzen. */
async function quittungenKuerzen(d: IDBPDatabase<OfflineDB>): Promise<void> {
  const tx = d.transaction('personErfassungsQuittungen', 'readwrite');
  let cursor = await tx.store.openCursor();
  while (cursor) {
    const gekuerzt = nurKennungen(cursor.value as PersonErfassungsQuittung | Bestandsquittung);
    if (gekuerzt) await cursor.update(gekuerzt);
    cursor = await cursor.continue();
  }
  await tx.done;
}

/** Nur für Tests: vergisst die offene Verbindung, damit ein Test ein Upgrade nachstellen kann. */
export function queueDbZuruecksetzenFuerTests(): void {
  void dbPromise?.then((d) => d.close()).catch(() => {});
  dbPromise = null;
}

/**
 * Tabübergreifendes, datenloses Signal „die Queue hat sich geändert“ (LFH-688). Das Fenster-
 * Ereignis erreicht nur den eigenen Tab; flusht ein anderer Tab desselben Geräts, bliebe eine
 * vorgemerkte Ausgabe hier sonst als „ausstehend“ neben ihrer bestätigten Fassung stehen.
 * Bewusst NICHT als Fenster-Ereignis weitergereicht: der Flush (`useOfflineSync`) hört auf
 * `OFFLINE_QUEUE_EVENT` und soll nicht von jeder Änderung eines anderen Tabs angestoßen werden.
 */
export const QUEUE_KANAL = 'lfh:offline-queue';

let queueKanal: BroadcastChannel | null | undefined;

function holeQueueKanal(): BroadcastChannel | null {
  if (queueKanal !== undefined) return queueKanal;
  if (typeof BroadcastChannel === 'undefined') {
    queueKanal = null;
    return queueKanal;
  }
  try {
    queueKanal = new BroadcastChannel(QUEUE_KANAL);
  } catch {
    // Restriktive Browserkontexte: dann gilt nur das Fenster-Ereignis des eigenen Tabs.
    queueKanal = null;
  }
  return queueKanal;
}

function meldeQueueAenderung(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(OFFLINE_QUEUE_EVENT));
  try {
    holeQueueKanal()?.postMessage({ typ: 'queue-geaendert' });
  } catch {
    // Ein geschlossener Kanal darf den schon geschriebenen Queue-Stand nicht in einen Fehler
    // verwandeln; der nächste Mount liest IndexedDB ohnehin neu.
  }
}

/** Hört auf Queue-Änderungen dieses Tabs (Fenster-Ereignis) UND anderer Tabs (Kanal). */
export function beobachteQueueAenderungen(listener: () => void): () => void {
  const kanal = holeQueueKanal();
  window.addEventListener(OFFLINE_QUEUE_EVENT, listener);
  kanal?.addEventListener('message', listener);
  return () => {
    window.removeEventListener(OFFLINE_QUEUE_EVENT, listener);
    kanal?.removeEventListener('message', listener);
  };
}

/** Test-Seam, damit ein Kanal nicht zwischen Vitest-Fällen weiterlebt. */
export function queueKanalZuruecksetzenFuerTests(): void {
  queueKanal?.close();
  queueKanal = undefined;
}

const benutzerEinsatz = (benutzerId: number, einsatzId: number): [number, number] => [
  benutzerId,
  einsatzId,
];

/** Nur die Zeilen der Instanz `instanz` (LLH-2205). `undefined` heißt: die Kennung des Tabs ist
 *  (noch) unbekannt, dann gelten nur Zeilen ohne Kennung — wie vor dem Update. */
function derInstanz<T extends { instanz?: string }>(zeilen: T[], instanz: string | undefined): T[] {
  return zeilen.filter((z) => z.instanz === instanz);
}

/** Das Feld `instanz` nur, wenn die Kennung bekannt ist. */
function mitInstanz(instanz: string | undefined): { instanz?: string } {
  return instanz ? { instanz } : {};
}

export async function queueEinreihen(
  benutzerId: number,
  einsatzId: number,
  eintrag: NeuerEintrag,
  instanz?: string,
): Promise<void> {
  const d = await db();
  // Idempotenzschlüssel: der Hook mintet ihn schon beim Online-Versuch, damit online und Flush
  // dieselbe Id tragen; hier nur Fallback, ein vorhandener wird NIE überschrieben.
  const mitId: NeuerEintrag = {
    ...eintrag,
    client_id: eintrag.client_id ?? neueClientId(),
  };
  await d.add('ausstehend', {
    benutzer_id: benutzerId,
    ...mitInstanz(instanz),
    einsatz_id: einsatzId,
    eintrag: mitId,
    erstellt_at: new Date().toISOString(),
  });
  meldeQueueAenderung();
}

/** Ausstehende Einträge eines Einsatzes in Einreihungs-Reihenfolge (aufsteigende id). */
export async function queueLaden(
  benutzerId: number,
  einsatzId: number,
  instanz?: string,
): Promise<AusstehenderEintrag[]> {
  const d = await db();
  const alle = await d.getAllFromIndex(
    'ausstehend',
    'by-benutzer-einsatz',
    benutzerEinsatz(benutzerId, einsatzId),
  );
  return derInstanz(alle, instanz).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

export async function queueEntfernen(benutzerId: number, id: number): Promise<boolean> {
  const d = await db();
  const tx = d.transaction('ausstehend', 'readwrite');
  const eintrag = await tx.store.get(id);
  const geloescht = eintrag?.benutzer_id === benutzerId;
  if (geloescht) await tx.store.delete(id);
  await tx.done;
  if (geloescht) meldeQueueAenderung();
  return geloescht;
}

/** Verschiebt einen fachlich abgelehnten ETB-Eintrag atomar in den
 * Ablehnungs-Store. Add und Delete committen gemeinsam oder gar nicht. */
export async function queueAblehnen(
  benutzerId: number,
  eintrag: AusstehenderEintrag,
  grund: string,
): Promise<boolean> {
  if (eintrag.id == null || eintrag.benutzer_id !== benutzerId) return false;
  const d = await db();
  const tx = d.transaction(['ausstehend', 'abgelehnt'], 'readwrite');
  const aktuell = await tx.objectStore('ausstehend').get(eintrag.id);
  if (!aktuell || aktuell.benutzer_id !== benutzerId) {
    await tx.done;
    return false;
  }
  const { id, ...ohneId } = aktuell;
  void id;
  await tx.objectStore('abgelehnt').add({
    ...ohneId,
    grund,
    abgelehnt_at: new Date().toISOString(),
  });
  await tx.objectStore('ausstehend').delete(eintrag.id);
  await tx.done;
  meldeQueueAenderung();
  return true;
}

/** Abgelehnte Einträge eines Einsatzes in Reihenfolge (aufsteigende id). */
export async function abgelehntLaden(
  benutzerId: number,
  einsatzId?: number,
  instanz?: string,
): Promise<AbgelehnterEintrag[]> {
  const d = await db();
  const alle =
    einsatzId == null
      ? await d.getAllFromIndex('abgelehnt', 'by-benutzer', benutzerId)
      : await d.getAllFromIndex(
          'abgelehnt',
          'by-benutzer-einsatz',
          benutzerEinsatz(benutzerId, einsatzId),
        );
  return derInstanz(alle, instanz).sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
}

export async function abgelehntEntfernen(benutzerId: number, id: number): Promise<boolean> {
  const d = await db();
  const tx = d.transaction('abgelehnt', 'readwrite');
  const eintrag = await tx.store.get(id);
  const geloescht = eintrag?.benutzer_id === benutzerId;
  if (geloescht) await tx.store.delete(id);
  await tx.done;
  if (geloescht) meldeQueueAenderung();
  return geloescht;
}

/** Legt einen bewusst erneut versuchten ETB-Eintrag atomar zurück in die Pending-Queue. */
export function abgelehntWiederholen(benutzerId: number, id: number): Promise<boolean> {
  return abgelehntZurueckreihen(benutzerId, id, (eintrag) => eintrag);
}

/**
 * Wie {@link abgelehntWiederholen}, aber ohne `anhang_ids` (LFH-746). Lag der Eintrag länger
 * als die Karenz des Verwaisten-Sweeps in der Queue, sind seine Dateien weg, und jeder Versuch
 * mit ihnen endet wieder in 400. Die `client_id` bleibt: Die 400 hat nichts committet.
 */
export function abgelehntOhneAnhaengeWiederholen(benutzerId: number, id: number): Promise<boolean> {
  return abgelehntZurueckreihen(benutzerId, id, ({ anhang_ids, ...ohneAnhaenge }) => {
    void anhang_ids;
    return ohneAnhaenge;
  });
}

async function abgelehntZurueckreihen(
  benutzerId: number,
  id: number,
  anpassen: (eintrag: NeuerEintrag) => NeuerEintrag,
): Promise<boolean> {
  const d = await db();
  const tx = d.transaction(['abgelehnt', 'ausstehend'], 'readwrite');
  const abgelehnt = await tx.objectStore('abgelehnt').get(id);
  if (!abgelehnt || abgelehnt.benutzer_id !== benutzerId) {
    await tx.done;
    return false;
  }
  await tx.objectStore('ausstehend').add({
    benutzer_id: abgelehnt.benutzer_id,
    ...mitInstanz(abgelehnt.instanz),
    einsatz_id: abgelehnt.einsatz_id,
    eintrag: anpassen(abgelehnt.eintrag),
    erstellt_at: abgelehnt.erstellt_at,
  });
  await tx.objectStore('abgelehnt').delete(id);
  await tx.done;
  meldeQueueAenderung();
  return true;
}

/** Alle ausstehenden ETB-Einträge, einsatzübergreifend. Für den globalen Flush. */
export async function queueAlleLaden(
  benutzerId: number,
  instanz?: string,
): Promise<AusstehenderEintrag[]> {
  const d = await db();
  return derInstanz(await d.getAllFromIndex('ausstehend', 'by-benutzer', benutzerId), instanz).sort(
    (a, b) => a.erstellt_at.localeCompare(b.erstellt_at) || (a.id ?? 0) - (b.id ?? 0),
  );
}

export async function schreibaktionEinreihen(
  benutzerId: number,
  einsatzId: number,
  aktion: OfflineSchreibaktion,
  instanz?: string,
): Promise<void> {
  const d = await db();
  await d.add('schreibaktionen', {
    benutzer_id: benutzerId,
    ...mitInstanz(instanz),
    einsatz_id: einsatzId,
    aktion,
    erstellt_at: new Date().toISOString(),
  });
  meldeQueueAenderung();
}

export async function schreibaktionenLaden(
  benutzerId: number,
  einsatzId?: number,
  instanz?: string,
): Promise<AusstehendeSchreibaktion[]> {
  const d = await db();
  const alle =
    einsatzId == null
      ? await d.getAllFromIndex('schreibaktionen', 'by-benutzer', benutzerId)
      : await d.getAllFromIndex(
          'schreibaktionen',
          'by-benutzer-einsatz',
          benutzerEinsatz(benutzerId, einsatzId),
        );
  return derInstanz(alle, instanz).sort(
    (a, b) => a.erstellt_at.localeCompare(b.erstellt_at) || (a.id ?? 0) - (b.id ?? 0),
  );
}

export async function schreibaktionEntfernen(benutzerId: number, id: number): Promise<boolean> {
  const d = await db();
  const tx = d.transaction('schreibaktionen', 'readwrite');
  const eintrag = await tx.store.get(id);
  const geloescht = eintrag?.benutzer_id === benutzerId;
  if (geloescht) await tx.store.delete(id);
  await tx.done;
  if (geloescht) meldeQueueAenderung();
  return geloescht;
}

/** Schließt genau eine erfolgreich replayte Personen-Aktion ab. Erfolgsquittung
 * und Entfernen aus der Pending-Queue liegen in derselben IndexedDB-Transaktion:
 * Ein Reload sieht daher entweder weiterhin die sendbare Aktion oder sicher die
 * anzuzeigende Registrierquittung, nie eine Lücke dazwischen. */
export async function schreibaktionPersonAbschliessen(
  benutzerId: number,
  eintrag: AusstehendeSchreibaktion,
  person: Person,
): Promise<PersonErfassungsQuittung | null> {
  if (eintrag.id == null || eintrag.benutzer_id !== benutzerId || eintrag.aktion.art !== 'person')
    return null;

  const d = await db();
  const tx = d.transaction(['schreibaktionen', 'personErfassungsQuittungen'], 'readwrite');
  const aktuell = await tx.objectStore('schreibaktionen').get(eintrag.id);
  if (!aktuell || aktuell.benutzer_id !== benutzerId || aktuell.aktion.art !== 'person') {
    await tx.done;
    return null;
  }

  // Aktuelle Einreihungen besitzen immer eine client_id. Der deterministische
  // Fallback hält jedoch auch eine bereits existierende Alt-Zeile verlustfrei,
  // statt sie nach erfolgreicher Server-Antwort in einer Replay-Schleife zu lassen.
  const clientId =
    aktuell.aktion.daten.client_id ?? `legacy-person-${aktuell.id ?? eintrag.id}-${person.id}`;
  const quittung: PersonErfassungsQuittung = {
    benutzer_id: benutzerId,
    ...mitInstanz(aktuell.instanz),
    einsatz_id: aktuell.einsatz_id,
    client_id: clientId,
    person_id: person.id,
    registrier_nr: person.registrier_nr,
    sicht: aktuell.aktion.daten.status ?? 'erfasst',
    erstellt_at: new Date().toISOString(),
  };
  await tx.objectStore('personErfassungsQuittungen').put(quittung);
  await tx.objectStore('schreibaktionen').delete(eintrag.id);
  await tx.done;
  meldeQueueAenderung();
  return quittung;
}

/** Ungelesene Personen-Erfolgsquittungen ausschließlich für die angegebene
 * Benutzer-/Einsatz-Kombination, in Abschlussreihenfolge. */
export async function personErfassungsQuittungenLaden(
  benutzerId: number,
  einsatzId: number,
  instanz?: string,
): Promise<PersonErfassungsQuittung[]> {
  const d = await db();
  const alle = await d.getAllFromIndex(
    'personErfassungsQuittungen',
    'by-benutzer-einsatz',
    benutzerEinsatz(benutzerId, einsatzId),
  );
  // Ein Tab mit altem Bundle kann bis zu seinem Neuladen noch volle Quittungen schreiben.
  return derInstanz(alle, instanz)
    .map((q) => nurKennungen(q as PersonErfassungsQuittung | Bestandsquittung) ?? q)
    .sort(
      (a, b) =>
        a.erstellt_at.localeCompare(b.erstellt_at) || a.client_id.localeCompare(b.client_id),
    );
}

/** Quittiert eine bereits in der Personen-UI dargestellte Erfolgsquittung.
 * Der zusammengesetzte Schlüssel verhindert Löschen über Benutzer- oder
 * Einsatzgrenzen hinweg. */
export async function personErfassungsQuittungEntfernen(
  benutzerId: number,
  einsatzId: number,
  clientId: string,
): Promise<boolean> {
  const d = await db();
  const schluessel: [number, number, string] = [benutzerId, einsatzId, clientId];
  const tx = d.transaction('personErfassungsQuittungen', 'readwrite');
  const vorhanden = await tx.store.get(schluessel);
  const geloescht = vorhanden != null;
  if (geloescht) await tx.store.delete(schluessel);
  await tx.done;
  return geloescht;
}

/** Höchstliegezeit für Daten ohne angemeldeten Besitzer (LFH-767, design.md D4). */
const HOECHSTLIEGEZEIT_OHNE_BESITZER_MS = 24 * 60 * 60 * 1000;

/** Abmelden und Sitzungsende (LFH-767, design.md D2): alle Quittungen gehen, die Person liegt
 * nach dem Replay ohnehin auf dem Server. Die vier Queue-Stores bleiben unberührt. */
export async function personErfassungsQuittungenRaeumen(): Promise<void> {
  const d = await db();
  await d.clear('personErfassungsQuittungen');
}

/** Start und Anmeldung (LFH-767, design.md D4): Mit bestätigter Person gehen die Quittungen
 * aller anderen; ohne Person nur die, die älter als 24 h sind. */
export async function personErfassungsQuittungenAufraeumen(
  benutzerId: number | null,
  jetzt: number,
): Promise<void> {
  const grenze = jetzt - HOECHSTLIEGEZEIT_OHNE_BESITZER_MS;
  const d = await db();
  const tx = d.transaction('personErfassungsQuittungen', 'readwrite');
  let cursor = await tx.store.openCursor();
  while (cursor) {
    const q = cursor.value;
    const verwaist =
      benutzerId === null ? Date.parse(q.erstellt_at) < grenze : q.benutzer_id !== benutzerId;
    if (verwaist) await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function schreibaktionAblehnen(
  benutzerId: number,
  eintrag: AusstehendeSchreibaktion,
  grund: string,
): Promise<boolean> {
  if (eintrag.id == null || eintrag.benutzer_id !== benutzerId) return false;
  const d = await db();
  const tx = d.transaction(['schreibaktionen', 'schreibaktionenAbgelehnt'], 'readwrite');
  const aktuell = await tx.objectStore('schreibaktionen').get(eintrag.id);
  if (!aktuell || aktuell.benutzer_id !== benutzerId) {
    await tx.done;
    return false;
  }
  const { id, ...ohneId } = aktuell;
  void id;
  await tx.objectStore('schreibaktionenAbgelehnt').add({
    ...ohneId,
    grund,
    abgelehnt_at: new Date().toISOString(),
  });
  await tx.objectStore('schreibaktionen').delete(eintrag.id);
  await tx.done;
  meldeQueueAenderung();
  return true;
}

export async function schreibaktionenAbgelehntLaden(
  benutzerId: number,
  einsatzId?: number,
  instanz?: string,
): Promise<AbgelehnteSchreibaktion[]> {
  const d = await db();
  const alle =
    einsatzId == null
      ? await d.getAllFromIndex('schreibaktionenAbgelehnt', 'by-benutzer', benutzerId)
      : await d.getAllFromIndex(
          'schreibaktionenAbgelehnt',
          'by-benutzer-einsatz',
          benutzerEinsatz(benutzerId, einsatzId),
        );
  return derInstanz(alle, instanz).sort(
    (a, b) => a.abgelehnt_at.localeCompare(b.abgelehnt_at) || (a.id ?? 0) - (b.id ?? 0),
  );
}

export async function schreibaktionAbgelehntVerwerfen(
  benutzerId: number,
  id: number,
): Promise<boolean> {
  const d = await db();
  const tx = d.transaction('schreibaktionenAbgelehnt', 'readwrite');
  const eintrag = await tx.store.get(id);
  const geloescht = eintrag?.benutzer_id === benutzerId;
  if (geloescht) await tx.store.delete(id);
  await tx.done;
  if (geloescht) meldeQueueAenderung();
  return geloescht;
}

/** Legt eine bewusst erneut versuchte Fachaktion atomar zurück in die Pending-Queue. */
export async function schreibaktionAbgelehntWiederholen(
  benutzerId: number,
  id: number,
): Promise<boolean> {
  const d = await db();
  const tx = d.transaction(['schreibaktionenAbgelehnt', 'schreibaktionen'], 'readwrite');
  const abgelehnt = await tx.objectStore('schreibaktionenAbgelehnt').get(id);
  if (!abgelehnt || abgelehnt.benutzer_id !== benutzerId) {
    await tx.done;
    return false;
  }
  await tx.objectStore('schreibaktionen').add({
    benutzer_id: abgelehnt.benutzer_id,
    ...mitInstanz(abgelehnt.instanz),
    einsatz_id: abgelehnt.einsatz_id,
    aktion: abgelehnt.aktion,
    erstellt_at: abgelehnt.erstellt_at,
  });
  await tx.objectStore('schreibaktionenAbgelehnt').delete(id);
  await tx.done;
  meldeQueueAenderung();
  return true;
}

function ohneBenutzerbindung(eintrag: { benutzer_id: number }): boolean {
  // Vor v4 fehlt das Feld zur Laufzeit, auch wenn die aktuelle DB-Typdefinition
  // es für neu geschriebene Zeilen verpflichtend macht.
  return (eintrag as { benutzer_id?: number }).benutzer_id == null;
}

const OFFLINE_STORE_NAMEN = [
  'ausstehend',
  'abgelehnt',
  'schreibaktionen',
  'schreibaktionenAbgelehnt',
] as const;

/** Gehört die Zeile keinem Benutzer dieser Instanz? Ohne `benutzer_id` (vor v4) oder mit der
 *  Kennung einer anderen Instanz (LLH-2205). Zeilen ohne Kennung, aber mit Benutzer, zählen nicht:
 *  sie warten auf die Übernahme durch ihren Benutzer. Ohne bekannte Kennung des Tabs (`instanz`
 *  `undefined`) bleibt es beim Altbestand vor v4. */
function nichtZugeordnet(
  zeile: { benutzer_id: number; instanz?: string },
  instanz: string | undefined,
): boolean {
  if (ohneBenutzerbindung(zeile)) return true;
  // Die instanzweite Kennung von vor LLH-2378 wartet wie keine auf die Übernahme (ADR-0179).
  return (
    instanz !== undefined &&
    wirksameKennung(zeile.instanz) !== undefined &&
    zeile.instanz !== instanz
  );
}

/** Liefert ausschließlich eine globale Anzahl der Zeilen, die keinem Benutzer dieser Instanz
 * gehören ({@link nichtZugeordnet}). Weder Payload, Einsatz, Art noch Zeitstempel verlassen die
 * Queue-Schicht; eine spätere Sitzung darf daraus keine fremden Rohdaten lernen.
 *
 * Seit LLH-2205 liest die Zählung die Zeilen im Speicher, weil `instanz` keinen Index hat (kein
 * Versionssprung, siehe `db()`); sie gibt davon nur die Zahl heraus. Die Mengen sind klein. */
export async function queueNichtZugeordnetZaehlen(instanz?: string): Promise<number> {
  const d = await db();
  const tx = d.transaction(OFFLINE_STORE_NAMEN, 'readonly');
  // Alle Stores in einem Zug angefragt, wie zuvor die `count()`: die Transaktion bleibt aktiv,
  // ohne dass ein Schritt auf den vorigen wartet.
  const je = await Promise.all(OFFLINE_STORE_NAMEN.map((name) => tx.objectStore(name).getAll()));
  await tx.done;
  return je.reduce(
    (summe, zeilen) => summe + zeilen.filter((z) => nichtZugeordnet(z, instanz)).length,
    0,
  );
}

/** Verwirft alle Zeilen, die {@link queueNichtZugeordnetZaehlen} zählt, in einer Transaktion.
 * Eine Übernahme in die aktuelle Sitzung ist absichtlich unmöglich. Zeilen mit bekannter
 * Benutzer-ID dieser Instanz bleiben selbst bei einem gleichzeitig geöffneten fremden Tab
 * erhalten. Wer nicht verwirft, behält die Zeilen einer anderen Instanz: Kommt das Gerät dorthin
 * zurück, sendet es sie dort. */
export async function queueNichtZugeordnetAlleVerwerfen(instanz?: string): Promise<number> {
  const d = await db();
  const tx = d.transaction(OFFLINE_STORE_NAMEN, 'readwrite');
  let geloescht = 0;
  for (const storeName of OFFLINE_STORE_NAMEN) {
    const store = tx.objectStore(storeName);
    let cursor = await store.openCursor();
    while (cursor) {
      if (nichtZugeordnet(cursor.value, instanz)) {
        await cursor.delete();
        geloescht += 1;
      }
      cursor = await cursor.continue();
    }
  }
  await tx.done;
  if (geloescht > 0) meldeQueueAenderung();
  return geloescht;
}

/**
 * Altbestand übernehmen (LLH-2205): bindet die Zeilen von `benutzerId` **ohne** Kennung an
 * `instanz`, in EINER Transaktion über alle vier Stores und die Quittungen. Aufgerufen nach einer
 * online bestätigten Sitzung (`/me` erfolgreich), nie beim Start ohne Netz. Zeilen anderer
 * Benutzer bleiben ohne Kennung, bis ihr Benutzer sich anmeldet. Zeilen, die vor `kontoErstelltAt`
 * entstanden, bleiben ebenfalls stehen: Sie gehören einem gelöschten Konto, dessen ID neu vergeben
 * wurde (LLH-2378). Restrisiko: Meldet sich dieselbe ID zuerst an einer fremden Instanz an,
 * übernimmt diese sie (ADR-0179).
 *
 * `melden: 'immer'` (Anmeldung, Start, gelernte Kennung) meldet eine Queue-Änderung auch ohne
 * Übernahme, damit Abgleich und Zähler mit der nun bekannten Kennung neu lesen; `'bei_aenderung'`
 * (jede weitere Prüfung, `AuthProvider`) nur, wenn eine Zeile übernommen wurde.
 */
export async function queueAltbestandUebernehmen(
  benutzerId: number,
  instanz: string,
  {
    melden = 'immer',
    kontoErstelltAt,
  }: { melden?: 'immer' | 'bei_aenderung'; kontoErstelltAt?: string | null } = {},
): Promise<number> {
  const d = await db();
  const stores = [...OFFLINE_STORE_NAMEN, 'personErfassungsQuittungen'] as const;
  const tx = d.transaction(stores, 'readwrite');
  let uebernommen = 0;
  for (const name of stores) {
    let cursor = await tx.objectStore(name).index('by-benutzer').openCursor(benutzerId);
    while (cursor) {
      // Ohne Kennung oder mit der instanzweiten von vor LLH-2378 (ADR-0179); nie, was vor der
      // Anlage des Kontos entstand: das gehört einem gelöschten Konto gleicher ID.
      if (
        cursor.value.instanz !== instanz &&
        wirksameKennung(cursor.value.instanz) === undefined &&
        !vorDemKonto(cursor.value.erstellt_at, kontoErstelltAt)
      ) {
        await cursor.update({ ...cursor.value, instanz });
        uebernommen += 1;
      }
      cursor = await cursor.continue();
    }
  }
  await tx.done;
  if (melden === 'immer' || uebernommen > 0) meldeQueueAenderung();
  return uebernommen;
}

/** Ein gemerktes Gerätekonto, wie die Warteschlange es sieht: Benutzer-ID und, seit LLH-2205,
 *  die Speicherkennung seiner Instanz (fehlt bei Konten von vor dem Update). */
export interface QueueKonto {
  benutzer_id: number;
  instanz?: string;
  /** Instanzweite Kennung des Kontos (LLH-2378), wo gemerkt: Gerätekonten derselben Instanz
   *  tragen seither verschiedene Speicherkennungen. */
  instanz_weit?: string;
}

/** Je Benutzer-ID die Kennungen, deren Zeilen zu den Konten gehören (`undefined` = ohne
 *  Kennung). Dieselbe ID kann an mehreren Instanzen ein Konto sein. */
function kennungenJeKonto(
  konten: readonly QueueKonto[],
  kennungen: (konto: QueueKonto) => (string | undefined)[],
): Map<number, Set<string | undefined>> {
  const je = new Map<number, Set<string | undefined>>();
  for (const konto of konten) {
    const menge = je.get(konto.benutzer_id) ?? new Set<string | undefined>();
    for (const k of kennungen(konto)) menge.add(k);
    je.set(konto.benutzer_id, menge);
  }
  return je;
}

/** Zeilen eines Kontos zum Zählen und Verwerfen (LLH-2205): nur die seiner Kennung, beim Konto
 *  ohne Kennung nur die ohne. Gleiche IDs gehören an einer anderen Instanz einer anderen Person. */
const eigeneZeilen = (konto: QueueKonto) => [konto.instanz];

/**
 * Zeilen früherer Gerätekonten dieses Browsers (LLH-1331, Change
 * `e8n4y8en-vorgemerktes-nach-kopplungsende`, D3/D4), ohne Payload herauszugeben, über alle vier
 * Stores (ausstehend und abgelehnt). Je Konto nur Zeilen seiner Kennung (LLH-2205); weil
 * `instanz` keinen Index hat, liest die Zählung die Zeilen über den Index `by-benutzer`.
 */
export async function countQueueKonten(konten: readonly QueueKonto[]): Promise<number> {
  if (konten.length === 0) return 0;
  const je = kennungenJeKonto(konten, eigeneZeilen);
  const d = await db();
  const tx = d.transaction(OFFLINE_STORE_NAMEN, 'readonly');
  const zeilen = await Promise.all(
    OFFLINE_STORE_NAMEN.flatMap((name) =>
      [...je.keys()].map((id) => tx.objectStore(name).index('by-benutzer').getAll(id)),
    ),
  );
  await tx.done;
  return zeilen.flat().filter((z) => je.get(z.benutzer_id)?.has(z.instanz) === true).length;
}

/**
 * Bindet die Zeilen der Konten `von` in EINER Transaktion an `nach` (LLH-1331, D1/D3): das neue
 * Gerätekonto derselben Stelle übernimmt, was das alte vorgemerkt hat. Danach sendet der Abgleich
 * wie gewohnt; der Server prüft mit den Rechten des neuen Kontos. Schlüssel, `client_id` und
 * Erfassungszeit bleiben. Liefert die Zahl der umgebundenen Zeilen.
 *
 * Instanz (LLH-2205): Ein Konto mit Kennung gibt seine Zeilen dieser Kennung und Altbestand ohne
 * Kennung ab (Gerätekonten melden sich nie wieder an, ohne diese Regel blieben Altzeilen beendeter
 * Kopplungen für immer liegen); seit LLH-2378 gilt ein Konto mit anderer Kennung, aber gleicher
 * instanzweiter (`instanzWeit`), als dieselbe Instanz. Ein Konto ohne Kennung gibt nur Zeilen ohne Kennung ab, sonst bekäme das
 * Gerät die Zeilen einer Person dieser Instanz mit derselben ID. Ein Konto einer anderen Instanz
 * als `instanz` (oder mit Kennung, solange `instanz` unbekannt ist) gibt nichts ab; seine Zeilen
 * bleiben „nicht zugeordnet“.
 */
export async function rebindQueueKonten(
  von: readonly QueueKonto[],
  nach: number,
  instanz?: string,
  instanzWeit?: string,
): Promise<number> {
  const quellen = von.filter(
    // Die instanzweite Kennung von vor LLH-2378 zählt wie keine (ADR-0179). Seither hat jedes
    // Gerätekonto seine eigene Kennung: dieselbe Instanz erkennt `instanz_weit`.
    (k) =>
      k.benutzer_id !== nach &&
      (!wirksameKennung(k.instanz) ||
        k.instanz === instanz ||
        (!!instanzWeit && k.instanz_weit === instanzWeit)),
  );
  if (quellen.length === 0) return 0;
  const je = kennungenJeKonto(quellen, (k) => (k.instanz ? [k.instanz, undefined] : [undefined]));
  const d = await db();
  const tx = d.transaction(OFFLINE_STORE_NAMEN, 'readwrite');
  let umgebunden = 0;
  for (const name of OFFLINE_STORE_NAMEN) {
    const index = tx.objectStore(name).index('by-benutzer');
    for (const [id, kennungen] of je) {
      let cursor = await index.openCursor(id);
      while (cursor) {
        const zeile = cursor.value;
        if (kennungen.has(zeile.instanz)) {
          await cursor.update({ ...zeile, benutzer_id: nach, ...mitInstanz(instanz) });
          umgebunden += 1;
        }
        cursor = await cursor.continue();
      }
    }
  }
  await tx.done;
  if (umgebunden > 0) meldeQueueAenderung();
  return umgebunden;
}

/** Verwirft die Zeilen der Konten in einer Transaktion (LLH-1331, D3: nur nach Rückfrage). Je
 *  Konto nur Zeilen seiner Kennung, beim Konto ohne Kennung nur die ohne (LLH-2205), wie
 *  {@link countQueueKonten}. */
export async function deleteQueueKonten(konten: readonly QueueKonto[]): Promise<number> {
  if (konten.length === 0) return 0;
  const je = kennungenJeKonto(konten, eigeneZeilen);
  const d = await db();
  const tx = d.transaction(OFFLINE_STORE_NAMEN, 'readwrite');
  let geloescht = 0;
  for (const name of OFFLINE_STORE_NAMEN) {
    const index = tx.objectStore(name).index('by-benutzer');
    for (const [id, kennungen] of je) {
      let cursor = await index.openCursor(id);
      while (cursor) {
        if (kennungen.has(cursor.value.instanz)) {
          await cursor.delete();
          geloescht += 1;
        }
        cursor = await cursor.continue();
      }
    }
  }
  await tx.done;
  if (geloescht > 0) meldeQueueAenderung();
  return geloescht;
}

export async function queueZaehlerLaden(
  benutzerId: number,
  einsatzId?: number,
  instanz?: string,
): Promise<OfflineQueueZaehler> {
  // Seit LLH-2205 Zeilen statt Schlüssel: `instanz` hat keinen Index, gefiltert wird im Code.
  const [etbOffen, etbAbgelehnt, aktionenOffen, aktionenAbgelehnt] = await Promise.all([
    queueZeilen('ausstehend', benutzerId, einsatzId),
    queueZeilen('abgelehnt', benutzerId, einsatzId),
    queueZeilen('schreibaktionen', benutzerId, einsatzId),
    queueZeilen('schreibaktionenAbgelehnt', benutzerId, einsatzId),
  ]);
  const anzahl = (zeilen: { instanz?: string }[]) => derInstanz(zeilen, instanz).length;
  // Der Zähler „nicht zugeordnet“ ist absichtlich global. Eine einsatzbezogene Anzahl würde
  // bereits Metadaten einer nicht attribuierbaren früheren Sitzung offenlegen.
  const nichtZugeordnet = await queueNichtZugeordnetZaehlen(instanz);
  return {
    ausstehend: anzahl(etbOffen) + anzahl(aktionenOffen),
    abgelehnt: anzahl(etbAbgelehnt) + anzahl(aktionenAbgelehnt),
    nicht_zugeordnet: nichtZugeordnet,
  };
}

async function queueZeilen(
  name: (typeof OFFLINE_STORE_NAMEN)[number],
  benutzerId: number,
  einsatzId?: number,
): Promise<{ instanz?: string }[]> {
  const d = await db();
  return einsatzId == null
    ? d.getAllFromIndex(name, 'by-benutzer', benutzerId)
    : d.getAllFromIndex(name, 'by-benutzer-einsatz', benutzerEinsatz(benutzerId, einsatzId));
}

/** Nur für Tests: leert beide Stores (gleiche Verbindung, kein Reconnect nötig). */
export async function queueLeerenFuerTests(): Promise<void> {
  const d = await db();
  await d.clear('ausstehend');
  await d.clear('abgelehnt');
  await d.clear('schreibaktionen');
  await d.clear('schreibaktionenAbgelehnt');
  await d.clear('personErfassungsQuittungen');
  meldeQueueAenderung();
}

/** Nur für Migrationstests: simuliert eine v3-Zeile ohne Benutzerbindung.
 * Solche Legacy-Zeilen bleiben persistent, sind aber über keinen v4-Benutzerindex erreichbar. */
export async function queueLegacyEinreihenFuerTests(
  einsatzId: number,
  eintrag: NeuerEintrag,
): Promise<void> {
  const d = await db();
  await d.add('ausstehend', {
    einsatz_id: einsatzId,
    eintrag,
    erstellt_at: new Date().toISOString(),
  } as unknown as AusstehenderEintrag);
  meldeQueueAenderung();
}

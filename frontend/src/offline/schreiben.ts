import { meldeBelegung } from '../api/betreuung';
import { sendAbmeldung, sendRegistrierung } from '../api/betreuungRegistrierung';
import { meldeStand } from '../api/evakuierung';
import {
  markiereBenachrichtigungenGelesen,
  quittiereBenachrichtigung,
} from '../api/benachrichtigungen';
import { isAntragAngenommen, type AntragAngenommen } from '../api/antragEreignis';
import { ApiError, queueSendOptionen } from '../api/client';
import { bucheEintreffen } from '../api/einsatzBereitstellungsraum';
import { bucheMaterialBewegung, type MaterialBewegungEingabe } from '../api/einsatzMaterial';
import { legeSchadenAn, type SchadenEingabe } from '../api/einsatzSchaden';
import { erledigeErinnerung, quittiereErinnerung } from '../api/erinnerungen';
import { erfasseAnruf, type AnrufEingabe } from '../api/infotelefon';
import { legePersonAn, type PersonAnlegenEingabe } from '../api/einsatzPerson';
import { legeMeldungAn } from '../api/meldungen';
import type {
  Abmeldung,
  AbmeldungEingabe,
  AusgabeEingabe,
  BelegungsmeldungEingabe,
  BezirkMeldung,
  EintreffenEingabe,
  Erinnerung,
  EintreffenErgebnis,
  Haushalt,
  InfotelefonAnruf,
  MaterialMovementResult,
  Meldung,
  NeueMeldung,
  Person,
  RegistrierungEingabe,
  Schaden,
  StandmeldungEingabe,
  StelleMeldung,
  VerpflegungAusgabeErgebnis,
} from '../api/types';
import { erfasseAusgabe } from '../api/verpflegung';
import { aktuelleSpeicherKennung } from '../auth/identitaet';
import { meldeSitzungAbgelaufen } from '../auth/sitzungsEvent';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { neueClientId } from './clientId';
import { istOfflineTransient, vormerkGrund, type VormerkGrund } from './fehler';
import { schreibaktionEinreihen } from './queue';
import { serverJetzt } from './serveruhr';
import {
  sendPersonEintrag,
  type PersonEintragAktion,
  type PersonEintragAntwort,
  type PersonEintragArt,
  type PersonEintragDaten,
} from './personEintrag';

/**
 * Ergebnis einer vormerkbaren Erfassung. `beantragt` (LLH-1492, Spec `spiegel-antraege`): der
 * Einsatz ist ein Spiegel, der Server hat mit 202 einen Antrag an die führende Instanz angelegt
 * statt der Ressource. Es gibt dann noch keine Zeile, keine Nummer und kein „Rückgängig“.
 */
export type OfflineSchreibErgebnis<T> =
  | { zustand: 'gesendet'; daten: T }
  | { zustand: 'vorgemerkt'; client_id: string; grund: VormerkGrund }
  | { zustand: 'beantragt'; antrag: AntragAngenommen['antrag'] };

/** Gesendet oder, an einem Spiegel, beantragt: die Antwort entscheidet (202 mit `antrag`). */
function gesendetOderBeantragt<T>(antwort: T | AntragAngenommen): OfflineSchreibErgebnis<T> {
  if (isAntragAngenommen(antwort)) return { zustand: 'beantragt', antrag: antwort.antrag };
  return { zustand: 'gesendet', daten: antwort as T };
}

function clientId(vorgegeben?: string | null): string {
  return vorgegeben ?? neueClientId();
}

async function vormerken(
  benutzerId: number,
  einsatzId: number,
  aktion: Parameters<typeof schreibaktionEinreihen>[2],
  client_id: string,
  grund: VormerkGrund,
): Promise<{ zustand: 'vorgemerkt'; client_id: string; grund: VormerkGrund }> {
  await schreibaktionEinreihen(benutzerId, einsatzId, aktion, aktuelleSpeicherKennung());
  return { zustand: 'vorgemerkt', client_id, grund };
}

/** Person atomar mit Initialstatus anlegen oder sicher für den späteren Flush
 * vormerken. Durch die stabile client_id ist auch Timeout-nach-Commit sicher. Die vorgemerkte
 * Aufnahme trägt ihre Erfassungszeit nach der Serveruhr (LLH-1330): sonst stünden Anlage und
 * Erst-Sichtung zur Ankunft im Verlauf, nicht zur Aufnahme. */
export function erfassePersonOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  eingabe: PersonAnlegenEingabe,
): Promise<OfflineSchreibErgebnis<Person>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    { ...eingabe, status: eingabe.status ?? 'erfasst' },
    (daten) =>
      legePersonAn(einsatzId, daten, queueSendOptionen(benutzerId, aktuelleSpeicherKennung())),
    (daten) => ({ art: 'person', daten }),
  );
}

/** Meldung senden oder sicher vormerken. Die Form darf nach `vorgemerkt`
 * geleert werden: der vollständige Wortlaut liegt dann persistent in IndexedDB. */
export async function erfasseMeldungOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  eingabe: NeueMeldung,
): Promise<OfflineSchreibErgebnis<Meldung>> {
  const daten: NeueMeldung = {
    ...eingabe,
    client_id: clientId(eingabe.client_id),
  };
  if (!navigator.onLine) {
    return vormerken(benutzerId, einsatzId, { art: 'meldung', daten }, daten.client_id!, 'offline');
  }
  try {
    return gesendetOderBeantragt(
      await legeMeldungAn(
        einsatzId,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    );
  } catch (e) {
    if (!istOfflineTransient(e)) throw e;
    if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
    return vormerken(
      benutzerId,
      einsatzId,
      { art: 'meldung', daten },
      daten.client_id!,
      vormerkGrund(e),
    );
  }
}

/** Ziel einer Meldung oder Ausgabe (Bezirk, Stelle, Zeitfenster); die Bezeichnung steht nur in
 * der Anzeige der Queue, gesendet wird sie nicht. */
interface SchreibZiel {
  id: number;
  bezeichnung: string;
}

/** Feld, in dem eine Route ihre Erfassungszeit annimmt: `zeitpunkt_at`, beim Anruf am
 *  Informationstelefon `eingang_at` (LLH-2494), bei einer Materialbewegung `recorded_at`
 *  (LLH-2535). */
type ZeitFeld = 'zeitpunkt_at' | 'eingang_at' | 'recorded_at';

/**
 * Setzt die `client_id` einmal und nimmt den Erfassungszeitpunkt nach der Serveruhr (LFH-705);
 * `vormerkenMitZeit` schreibt die Kopie mit diesem Zeitpunkt in `zeitFeld` in die Queue, falls
 * keiner eingetragen ist. Geteilt vom Senden-oder-Vormerken und vom direkten Vormerken (LLH-1032).
 */
function vormerkbar<E extends { client_id?: string | null } & Partial<Record<ZeitFeld, unknown>>>(
  benutzerId: number,
  einsatzId: number,
  eingabe: E,
  aktion: (daten: E) => Parameters<typeof schreibaktionEinreihen>[2],
  zeitFeld: ZeitFeld = 'zeitpunkt_at',
) {
  const erfasst = alsBackendZeit(serverJetzt());
  const daten: E = { ...eingabe, client_id: clientId(eingabe.client_id) };
  const vormerkenMitZeit = (grund: VormerkGrund) =>
    vormerken(
      benutzerId,
      einsatzId,
      aktion({ ...daten, [zeitFeld]: daten[zeitFeld] ?? erfasst }),
      daten.client_id!,
      grund,
    );
  return { daten, vormerkenMitZeit };
}

/**
 * Gemeinsamer Ablauf für Schreibvorgänge mit Erfassungszeitpunkt: Stand- und
 * Belegungsmeldungen (LFH-675), Verpflegungsausgaben (LFH-688), Eintreffen (LLH-1075). Die
 * `client_id` wird EINMAL vor dem Senden gesetzt: Online-Versuch und vorgemerkte Kopie tragen
 * denselben Schlüssel, ein Timeout nach dem Commit wird beim Flush zum Replay.
 *
 * Nur die vorgemerkte Kopie bekommt den Erfassungszeitpunkt (falls keiner eingetragen ist):
 * sonst stempelte der Server beim Flush „jetzt“, und eine ältere Zahl verdrängte eine neuere.
 * Online gilt die Serveruhr — eine vorgehende Tablet-Uhr machte sonst Meldungen zu 400.
 * Auch der Erfassungszeitpunkt ist nach der Serveruhr bemessen, soweit ihr Versatz bekannt ist
 * (LFH-705): sonst scheiterte er auf einem vorgehenden Gerät am Zukunftsriegel des Servers.
 */
async function mitErfassungszeitOfflineFaehig<
  E extends { client_id?: string | null } & Partial<Record<ZeitFeld, unknown>>,
  T,
>(
  benutzerId: number,
  einsatzId: number,
  eingabe: E,
  senden: (daten: E) => Promise<T>,
  aktion: (daten: E) => Parameters<typeof schreibaktionEinreihen>[2],
  zeitFeld: ZeitFeld = 'zeitpunkt_at',
): Promise<OfflineSchreibErgebnis<T>> {
  const { daten, vormerkenMitZeit } = vormerkbar(benutzerId, einsatzId, eingabe, aktion, zeitFeld);
  if (!navigator.onLine) return vormerkenMitZeit('offline');
  try {
    return gesendetOderBeantragt(await senden(daten));
  } catch (e) {
    if (!istOfflineTransient(e)) throw e;
    if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
    return vormerkenMitZeit(vormerkGrund(e));
  }
}

/** Standmeldung senden oder mit Erfassungszeitpunkt vormerken. */
export function erfasseStandOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  bezirk: SchreibZiel,
  eingabe: StandmeldungEingabe,
): Promise<OfflineSchreibErgebnis<BezirkMeldung>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      meldeStand(
        einsatzId,
        bezirk.id,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    (daten) => ({ art: 'stand', bezirk_id: bezirk.id, bezeichnung: bezirk.bezeichnung, daten }),
  );
}

/** Belegungsmeldung senden oder mit Erfassungszeitpunkt vormerken. */
export function erfasseBelegungOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  stelle: SchreibZiel,
  eingabe: BelegungsmeldungEingabe,
): Promise<OfflineSchreibErgebnis<StelleMeldung>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      meldeBelegung(
        einsatzId,
        stelle.id,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    (daten) => ({ art: 'belegung', stelle_id: stelle.id, bezeichnung: stelle.bezeichnung, daten }),
  );
}

/**
 * Einen Haushalt an einer Betreuungsstelle registrieren oder mit Erfassungszeit vormerken (LLH-1612,
 * design.md D2/D8). Der ganze Haushalt ist EINE Aktion mit EINER `client_id`: der Server liefert
 * bei jeder Wiederholung den angelegten Haushalt (auch nach dem Einsatzende), offline kommt nie ein
 * halber Haushalt an.
 */
export function saveRegistrierungOfflineCapable(
  benutzerId: number,
  einsatzId: number,
  stelle: SchreibZiel,
  eingabe: RegistrierungEingabe,
): Promise<OfflineSchreibErgebnis<Haushalt>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      sendRegistrierung(
        einsatzId,
        stelle.id,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    (daten) => ({
      art: 'registrierung',
      stelle_id: stelle.id,
      bezeichnung: stelle.bezeichnung,
      daten,
    }),
  );
}

/** Einen Haushalt oder einzelne Personen abmelden oder mit Erfassungszeit vormerken (LLH-1612, D6). */
export function saveAbmeldungOfflineCapable(
  benutzerId: number,
  einsatzId: number,
  stelle: SchreibZiel,
  eingabe: AbmeldungEingabe,
): Promise<OfflineSchreibErgebnis<Abmeldung>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      sendAbmeldung(
        einsatzId,
        stelle.id,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    (daten) => ({ art: 'abmeldung', stelle_id: stelle.id, bezeichnung: stelle.bezeichnung, daten }),
  );
}

/**
 * Eintreffen am Bereitstellungsraum senden oder mit Erfassungszeitpunkt vormerken (LLH-1075
 * Teil III): eine bekannte Kraft wie eine unangemeldete. Die `client_id` steht vor dem ersten
 * Versuch fest; der Server liefert für sie bei jeder Wiederholung die erste Buchung (Spec
 * `bereitstellungsraum-belegung`, „Eintreffen ist idempotent“), auch nach einer abgerissenen
 * Antwort. `name` nennt die Kraft nur in der Anzeige der Queue.
 */
export function erfasseEintreffenOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  br: SchreibZiel,
  name: string,
  eingabe: EintreffenEingabe,
): Promise<OfflineSchreibErgebnis<EintreffenErgebnis>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      bucheEintreffen(
        einsatzId,
        br.id,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    (daten) => ({ art: 'eintreffen', br_id: br.id, bezeichnung: br.bezeichnung, name, daten }),
  );
}

/**
 * Schaden senden oder mit `client_id` und Erfassungszeit vormerken (LLH-2495). Der Server liefert
 * für dieselbe `client_id` den schon angelegten Schaden, auch nach einer abgerissenen Antwort und
 * nach dem Abschluss des Einsatzes. `bezeichnung` steht nur in der Anzeige der Queue.
 */
export function erfasseSchadenOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  bezeichnung: string,
  eingabe: SchadenEingabe,
): Promise<OfflineSchreibErgebnis<Schaden>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      legeSchadenAn(einsatzId, daten, queueSendOptionen(benutzerId, aktuelleSpeicherKennung())),
    (daten) => ({ art: 'schaden', bezeichnung, daten }),
  );
}

/**
 * Anruf am Informationstelefon senden oder mit Erfassungszeit vormerken (LLH-2494, Entwurf
 * LLH-2315, Paket D). Das Telefon klingelt ohne Netz weiter: der Anruf geht in die Warteschlange,
 * sein Eingang ist der Zeitpunkt der Erfassung nach der Serveruhr (`eingang_at`), außer die Person
 * hat eine Uhrzeit eingetragen. Die `client_id` steht vor dem ersten Versuch fest; der Server
 * liefert für sie bei jeder Wiederholung denselben Anruf. Der Rückrufstatus bleibt online.
 */
export function erfasseAnrufOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  eingabe: AnrufEingabe,
): Promise<OfflineSchreibErgebnis<InfotelefonAnruf>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      erfasseAnruf(einsatzId, daten, queueSendOptionen(benutzerId, aktuelleSpeicherKennung())),
    (daten) => ({ art: 'anruf', daten }),
    'eingang_at',
  );
}

/** Queue-Aktion einer Verpflegungsausgabe; die Bezeichnung steht nur in der Anzeige der Queue. */
function ausgabeAktion(zeitfenster: SchreibZiel) {
  return (daten: AusgabeEingabe): Parameters<typeof schreibaktionEinreihen>[2] => ({
    art: 'ausgabe',
    zeitfenster_id: zeitfenster.id,
    bezeichnung: zeitfenster.bezeichnung,
    daten,
  });
}

/** Verpflegungsausgabe senden oder mit Erfassungszeitpunkt vormerken (LFH-688). Vorgemerkt gibt
 * es noch keine `ausgabe_id` und damit kein „Rückgängig“. */
export function erfasseVerpflegungsausgabeOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  zeitfenster: SchreibZiel,
  eingabe: AusgabeEingabe,
): Promise<OfflineSchreibErgebnis<VerpflegungAusgabeErgebnis>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      erfasseAusgabe(
        einsatzId,
        zeitfenster.id,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    ausgabeAktion(zeitfenster),
  );
}

/**
 * Verpflegungsausgabe OHNE Sendeversuch vormerken (LLH-1032, design.md D5): eine Sammlung, deren
 * Abschluss keinen Ort mehr für Erfolg oder Ablehnung hat (Wechsel des Zeitfensters, Verlassen der
 * Ansicht, verborgene Seite). Dieselbe Aktion und `client_id`-Vergabe wie oben, Erfassungszeit nach
 * der Serveruhr; das Einreihen löst `OFFLINE_QUEUE_EVENT` aus, und `useOfflineSync` sendet sofort,
 * wenn Netz da ist. Eine Ablehnung landet im Wiederherstellungsbereich. Kein `sendBeacon`: das
 * umginge `apiSend` (CSRF, Sitzung, Serveruhr).
 */
export function merkeVerpflegungsausgabeVor(
  benutzerId: number,
  einsatzId: number,
  zeitfenster: SchreibZiel,
  eingabe: AusgabeEingabe,
): Promise<{ zustand: 'vorgemerkt'; client_id: string }> {
  return vormerkbar(benutzerId, einsatzId, eingabe, ausgabeAktion(zeitfenster)).vormerkenMitZeit(
    'offline',
  );
}

/** Queue-Aktion einer Materialbewegung; die Bezeichnung des Postens steht nur in der Anzeige. */
function materialbewegungAktion(posten: SchreibZiel) {
  return (daten: MaterialBewegungEingabe): Parameters<typeof schreibaktionEinreihen>[2] => ({
    art: 'materialbewegung',
    material_id: posten.id,
    bezeichnung: posten.bezeichnung,
    daten,
  });
}

/**
 * Entnehmen oder Zurücklegen an einem Posten senden oder mit Erfassungszeit vormerken (LLH-2536).
 * Der Server rechnet die Menge auf den Stand beim Eintreffen und erkennt die `client_id` wieder
 * (LLH-2535): ein Replay nach abgerissener Antwort bucht nicht doppelt. Mehr als übrig bzw. mehr
 * zurück als ausgegeben ist 409 und geht beim Flush in den Wiederherstellungsbereich.
 */
export function erfasseMaterialbewegungOfflineFaehig(
  benutzerId: number,
  einsatzId: number,
  posten: SchreibZiel,
  eingabe: MaterialBewegungEingabe,
): Promise<OfflineSchreibErgebnis<MaterialMovementResult>> {
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      bucheMaterialBewegung(
        einsatzId,
        posten.id,
        daten,
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ),
    materialbewegungAktion(posten),
    'recorded_at',
  );
}

/**
 * Materialbewegung OHNE Sendeversuch vormerken (LLH-2536), wie {@link merkeVerpflegungsausgabeVor}:
 * eine Zählung, deren Abschluss keinen Ort mehr für Erfolg oder Ablehnung hat (Verlassen der
 * Zählseite, verborgene Seite). Die Warteschlange sendet, sobald Netz da ist.
 */
export function merkeMaterialbewegungVor(
  benutzerId: number,
  einsatzId: number,
  posten: SchreibZiel,
  eingabe: MaterialBewegungEingabe,
): Promise<{ zustand: 'vorgemerkt'; client_id: string }> {
  return vormerkbar(
    benutzerId,
    einsatzId,
    eingabe,
    materialbewegungAktion(posten),
    'recorded_at',
  ).vormerkenMitZeit('offline');
}

/**
 * Medizinischer Eintrag einer Person senden oder mit Erfassungszeit vormerken (LLH-1138, design.md
 * D8): Sichtung, Verbleib, Verlaufsnotiz, Transport, Maßnahme und Verletzung, jeweils mit
 * „Bestätigt von“, falls angegeben (Spec `geraete-kopplung`). Der Server erkennt die `client_id`
 * wieder (Spec `personen-verlauf`, „Eintrag kommt genau einmal an“) und kappt die Erfassungszeit;
 * ein älterer Eintrag steht im Verlauf, ändert aber den aktuellen Stand nicht. `person` nennt die
 * Registriernummer nur für die Anzeige der Queue.
 */
export function savePersonEintragOfflineCapable<A extends PersonEintragArt>(
  benutzerId: number,
  einsatzId: number,
  person: SchreibZiel,
  art: A,
  eingabe: PersonEintragDaten[A],
): Promise<OfflineSchreibErgebnis<PersonEintragAntwort[A]>> {
  // TypeScript verknüpft `art` und `daten` eines generischen `A` nicht mit der Union; die Aktion
  // entsteht aber genau aus diesem Paar.
  const aktion = (daten: PersonEintragDaten[A]) =>
    ({ art, person_id: person.id, bezeichnung: person.bezeichnung, daten }) as PersonEintragAktion;
  return mitErfassungszeitOfflineFaehig(
    benutzerId,
    einsatzId,
    eingabe,
    (daten) =>
      sendPersonEintrag(
        einsatzId,
        aktion(daten),
        queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
      ) as Promise<PersonEintragAntwort[A]>,
    aktion,
  );
}

/**
 * „Alle gelesen“ der Eingänge eines Einsatzes senden oder vormerken (LLH-1422). Ohne `client_id`
 * und ohne Erfassungszeit: der Server setzt nur die noch offenen Zeilen bis `bisId` auf gelesen,
 * nie einen Alarm (Spec `benachrichtigungen`, „Alle gelesen“); ein wiederholtes Senden nach einer
 * abgerissenen Antwort ändert nichts. Was danach eingeht, trägt eine höhere Kennung und bleibt
 * ungelesen. Den Benutzer bindet der Kopf des erwarteten Benutzers (LFH-387), wie bei jedem
 * Schreibweg.
 */
export async function saveEingaengeGelesenOfflineCapable(
  benutzerId: number,
  einsatzId: number,
  bisId: number,
): Promise<'gesendet' | 'vorgemerkt'> {
  const vormerkenGelesen = async () => {
    await schreibaktionEinreihen(
      benutzerId,
      einsatzId,
      {
        art: 'eingaenge_gelesen',
        daten: { bis_id: bisId },
      },
      aktuelleSpeicherKennung(),
    );
    return 'vorgemerkt' as const;
  };
  if (!navigator.onLine) return vormerkenGelesen();
  try {
    await markiereBenachrichtigungenGelesen(
      einsatzId,
      bisId,
      queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
    );
    return 'gesendet';
  } catch (e) {
    if (!istOfflineTransient(e)) throw e;
    if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
    return vormerkenGelesen();
  }
}

/**
 * Einen einzelnen Eingang quittieren oder vormerken (LLH-1477): der Sprung aus dem Verlauf, das
 * Öffnen oder Schließen eines Toasts, das ✕ im Eingangsband. Ohne `client_id` wie „Alle gelesen“:
 * der Server quittiert nur eine noch offene Zeile, ein zweites Senden ändert nichts. `einsatzId`
 * ist der Einsatz der Zentrale, in der getippt wurde; die Queue ordnet die Zeile dort ein, die
 * Route kennt nur die Kennung.
 */
export async function saveBenachrichtigungQuittiertOfflineCapable(
  benutzerId: number,
  einsatzId: number,
  benachrichtigungId: number,
): Promise<'gesendet' | 'vorgemerkt'> {
  const vormerken = async () => {
    await schreibaktionEinreihen(
      benutzerId,
      einsatzId,
      {
        art: 'benachrichtigung_quittiert',
        daten: { benachrichtigung_id: benachrichtigungId },
      },
      aktuelleSpeicherKennung(),
    );
    return 'vorgemerkt' as const;
  };
  if (!navigator.onLine) return vormerken();
  try {
    await quittiereBenachrichtigung(
      benachrichtigungId,
      queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
    );
    return 'gesendet';
  } catch (e) {
    if (!istOfflineTransient(e)) throw e;
    if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
    return vormerken();
  }
}

/**
 * Erledigen oder erübrigen einer offenen Erinnerung, ohne Netz vorgemerkt (LLH-2495, ADR-0166).
 * Ohne `client_id`: der Wechsel aus `offen` ist über Status und Erfassungszeit idempotent. Online
 * geht er ohne Zeitpunkt (der Server nimmt seine Uhr); die vorgemerkte Kopie trägt die Zeit des
 * Klicks nach der Serveruhr, gemessen vor dem Sendeversuch. Ein nicht transienter Fehler wird
 * geworfen und nichts vorgemerkt.
 */
export async function saveErinnerungAbschlussOfflineCapable(
  benutzerId: number,
  einsatzId: number,
  erinnerung: { id: number; titel: string },
  ziel: 'erledigt' | 'quittiert',
): Promise<
  { zustand: 'gesendet'; daten: Erinnerung } | { zustand: 'vorgemerkt'; grund: VormerkGrund }
> {
  const erfasst = alsBackendZeit(serverJetzt());
  const vormerkenAbschluss = async (grund: VormerkGrund) => {
    await schreibaktionEinreihen(
      benutzerId,
      einsatzId,
      {
        art: 'erinnerung_abschluss',
        erinnerung_id: erinnerung.id,
        bezeichnung: erinnerung.titel,
        daten: { ziel, zeitpunkt_at: erfasst },
      },
      aktuelleSpeicherKennung(),
    );
    return { zustand: 'vorgemerkt' as const, grund };
  };
  if (!navigator.onLine) return vormerkenAbschluss('offline');
  const senden = ziel === 'erledigt' ? erledigeErinnerung : quittiereErinnerung;
  try {
    const daten = await senden(
      einsatzId,
      erinnerung.id,
      null,
      queueSendOptionen(benutzerId, aktuelleSpeicherKennung()),
    );
    return { zustand: 'gesendet', daten };
  } catch (e) {
    if (!istOfflineTransient(e)) throw e;
    if (e instanceof ApiError && e.status === 401) meldeSitzungAbgelaufen();
    return vormerkenAbschluss(vormerkGrund(e));
  }
}

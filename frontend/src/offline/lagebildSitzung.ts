import { dehydrate, hydrate, type QueryClient } from '@tanstack/react-query';
import type { PersistedClient } from '@tanstack/query-persist-client-core';
import { haeltGeraetStand } from '../api/queryKeys';
import { gleicheIdentitaet, wirksameKennung, type SitzungsBenutzer } from '../auth/identitaet';
import { warGeraet } from '../geraet/geraetMarke';
import { fetchErfolgeVerfolgen } from './lagebildBestaetigung';
import {
  lagebildDehydrierOptionen,
  lagebildGeraetBinden,
  lagebildStandZulaessig,
} from './lagebildFilter';
import { lagebildKuerzen } from './lagebildKuerzung';
import { fassungenImVorhalt } from './fassungenVorhalt';
import { fremdebenenImBudget } from './fremdebenenBudget';
import { erzeugeLagebildPersister, type LagebildPersister } from './lagebildPersister';
import {
  lagebildAnlegen,
  lagebildBestaetigen,
  lagebildLesen,
  lagebildLoeschenPlatte,
  type LagebildBenutzer,
} from './lagebildSpeicher';
import { startEntscheidung, type MeErgebnis } from './lagebildStart';
import { serverJetztMs } from './serveruhr';
import { schwaerzungsWaechterVorbelegen } from './schwaerzungsWaechter';

/**
 * Steuerung der Lagebild-Vorhaltung je QueryClient (LFH-723, design.md D2/D5): Start nach
 * geklärter Identität, Anmeldung, Löschen. `AuthProvider` ist der einzige Aufrufer.
 *
 * Alle Schritte eines Clients laufen HINTEREINANDER (`reihe`): React ruft den Start-Effekt im
 * StrictMode zweimal, und ein Löschen, das sich mit einem noch laufenden Start überholt,
 * hinterließe einen wieder angelegten Datensatz.
 */

/** Die Bestätigung braucht keine Sekundengenauigkeit — ein Schreibvorgang je halbe Minute
 *  reicht und hält die IndexedDB aus dem Takt jedes einzelnen Abrufs heraus. */
const BESTAETIGUNG_DROSSEL_MS = 30_000;

interface Sitzung {
  benutzerId: number;
  /** Speicherkennung der Instanz (LLH-2205), soweit bekannt. */
  instanz?: string;
  persister: LagebildPersister;
  abmelden: () => void;
}

export interface SitzungsOptionen {
  /** Drosselung des Persisters, im Test kürzer. */
  drosselMs?: number;
  /** Zeitpunkt der Serverbestätigung beim Start, im Test festgelegt. */
  jetzt?: number;
  /** Ist der Aufrufer inzwischen weg (Effekt abgeräumt)? Dann tut der Start nichts mehr —
   *  sonst abonnierte ein Start, dessen Sitzungsprüfung erst nach dem Aushängen antwortet,
   *  einen verwaisten Client und legte einen Datensatz an, den niemand mehr löscht. */
  abgebrochen?: () => boolean;
}

const SITZUNGEN = new WeakMap<QueryClient, Sitzung>();

/** Speichert schon eine Sitzung genau dieser Identität? Eine laufende ohne Kennung schreibt
 *  noch ohne sie; sie wird ersetzt, sobald eine Anmeldung oder `lagebildKennungNachtragen` die
 *  Kennung bringt (LLH-2205). Von allein lernt sie sie nicht. */
function laeuftFuer(qc: QueryClient, benutzer: LagebildBenutzer): boolean {
  const laufend = SITZUNGEN.get(qc);
  return (
    laufend !== undefined &&
    laufend.benutzerId === benutzer.id &&
    laufend.instanz === benutzer.speicher_kennung
  );
}
const REIHEN = new WeakMap<QueryClient, Promise<unknown>>();

function reihe<T>(qc: QueryClient, schritt: () => Promise<T>): Promise<T> {
  const vorher = REIHEN.get(qc) ?? Promise.resolve();
  const dieser = vorher.catch(() => {}).then(schritt);
  REIHEN.set(qc, dieser);
  return dieser;
}

function leererClient(buster: string) {
  return { timestamp: Date.now(), buster, clientState: { queries: [], mutations: [] } };
}

type VorratEintrag = PersistedClient['clientState']['queries'][number];

/** Die Einträge eines gelesenen Stands, die jetzt noch gelten dürfen (Allowlist, Sperrmarke,
 *  24 h je Einzelstand), gekürzt (LFH-1095): ein Stand aus der Zeit davor geht so weder in den
 *  Speicher noch über `lagebildAnlegen` zurück auf die Platte. Wirft bei einem unlesbaren Stand. */
function zulaessigeEintraege(qc: QueryClient, eintraege: VorratEintrag[]): VorratEintrag[] {
  const jetzt = Date.now();
  return eintraege
    .filter((q) => lagebildStandZulaessig(qc, q.queryKey, q.state.dataUpdatedAt, jetzt))
    .map(lagebildKuerzen);
}

/**
 * Beginnt das Speichern für einen Benutzer. Ein bestehender Datensatz wird vorausgesetzt: der
 * Persister legt keinen an (design.md D1).
 *
 * `vorrat` ist der gelesene Stand einer SERVERBESTÄTIGTEN Sitzung, der bewusst NICHT im
 * Speicher liegt (design.md D2). Jede Speicherung führt ihn mit dem Live-Stand zusammen: der
 * Live-Stand gewinnt je `queryHash`, übrige Vorrat-Einträge kommen dazu — gefiltert und
 * gekürzt bei JEDER Speicherung (LFH-939 D3), damit ein Rechteentzug im Lauf der Sitzung (Sperrmarke) und die Höchstliegezeit
 * auch den Vorrat treffen. Ohne das Zusammenführen überschriebe die erste Speicherung den
 * Datensatz mit dem fast leeren Cache eines frisch geladenen Tabs, und offline wäre nur noch
 * da, was seit dem letzten Neuladen besucht wurde.
 */
function abonnieren(
  qc: QueryClient,
  benutzer: LagebildBenutzer,
  buster: string,
  { drosselMs }: SitzungsOptionen,
  vorrat: VorratEintrag[] = [],
): void {
  // Stände und Liste, unter denen der Vorrat gespeichert wurde (LFH-996, design.md D5): eine
  // Schwärzung zwischen zwei Sitzungen fällt bei der ersten Antwort mit höherem Stand auf, und
  // die Räummarke nimmt die älteren Einträge bei der nächsten Speicherung aus dem Vorrat.
  schwaerzungsWaechterVorbelegen(qc, vorrat);
  const benutzerId = benutzer.id;
  const instanz = benutzer.speicher_kennung;
  const persister = erzeugeLagebildPersister(benutzerId, { drosselMs, instanz });
  let rest = vorrat;
  const dehydrierOptionen = lagebildDehydrierOptionen(qc);
  // Erst der Durchlauf des Persisters ruft das (LFH-939 D1): bei vielen Ereignissen in einem
  // Drosselfenster genau ein Dehydrieren, nicht eines je Ereignis.
  const erzeuge = (): PersistedClient => {
    const clientState = dehydrate(qc, dehydrierOptionen);
    const live = new Set(clientState.queries.map((q) => q.queryHash));
    // Der Vorrat schrumpft bei jeder Speicherung (LFH-939 D3): Was live überdeckt ist, ist
    // jünger, und verlässt es den Cache, ist der ältere Vorrat-Stand auch nicht mehr gewollt.
    rest = zulaessigeEintraege(qc, rest).filter((q) => !live.has(q.queryHash));
    return {
      timestamp: Date.now(),
      buster,
      // Gekürzt wird der Live-Stand (LFH-1095, D1); der Vorrat ist es schon
      // (`zulaessigeEintraege`).
      clientState: {
        ...clientState,
        // Fremdebenen nur im Budget (LLH-2130), Fassungen der Fernmeldepläne nur die geltenden
        // und kommenden (LLH-2606), beides über Live und Vorrat zusammen.
        queries: fassungenImVorhalt(
          fremdebenenImBudget([...clientState.queries.map(lagebildKuerzen), ...rest]),
        ),
      },
    };
  };
  // Nur der Query-Cache (LFH-939 D1): Mutationen werden nie geschrieben
  // (`shouldDehydrateMutation`), ihre Ereignisse lösten nur leere Durchläufe aus. Dieselben
  // Ereignisarten wie `persistQueryClientSubscribe`.
  const speichernAbmelden = qc.getQueryCache().subscribe((ereignis) => {
    if (ereignis.type === 'added' || ereignis.type === 'removed' || ereignis.type === 'updated') {
      persister.vormerken(erzeuge);
    }
  });
  // Einmal sofort (gedrosselt): das Abonnement sieht nur KÜNFTIGE Änderungen. Serverbestätigt
  // hängen die Seiten ihre Abfragen schon ein, während der Start noch die IndexedDB liest —
  // sind sie fertig, bevor das Abonnement steht, käme sonst nie ein Ereignis, und der Stand
  // bliebe leer (gemessen an der Lagekarte, e2e `lagebild-offline.spec.ts`).
  persister.vormerken(erzeuge);
  let zuletztBestaetigt = 0;
  const bestaetigungAbmelden = fetchErfolgeVerfolgen(qc, () => {
    const jetzt = Date.now();
    if (jetzt - zuletztBestaetigt < BESTAETIGUNG_DROSSEL_MS) return;
    zuletztBestaetigt = jetzt;
    void lagebildBestaetigen(benutzerId, jetzt, instanz);
  });
  SITZUNGEN.set(qc, {
    benutzerId,
    instanz,
    persister,
    abmelden: () => {
      speichernAbmelden();
      bestaetigungAbmelden();
    },
  });
}

/**
 * Legt den vorgehaltenen Stand in den Speicher — NUR ohne Serverbestätigung (design.md D2):
 * online ist der Server die Wahrheit, und ein hydrierter älterer Stand ließe jede Stelle, die
 * „Daten da" als „geladen" liest, am alten Stand entscheiden (gemessen in der CI: die
 * Deeplink-Logik räumte `?eintrag=`, bevor der neue Eintrag geladen war).
 *
 * Eigener Schritt statt `persistQueryClientRestore`, weil gefiltert wird, UNMITTELBAR vor dem
 * `hydrate` und ohne `await` dazwischen: Allowlist, Sperrmarke, 24 h je Einzelstand, und keine
 * Query, die im Cache schon auf `error` steht — ihr Fehler ist jünger als jeder vorgehaltene
 * Stand. Ein Stand, der mit einem Leitungsfehler gespeichert wurde (`error` MIT Daten), kommt
 * als `success` zurück: die Daten sind der letzte gute Stand, der Fehler gehörte zur Sitzung
 * davor.
 *
 * Mutationen stellt der Schritt nie her — es werden keine geschrieben (`lagebildFilter.ts`).
 */
function wiederherstellen(qc: QueryClient, client: PersistedClient): void {
  const cache = qc.getQueryCache();
  // Das Budget der Fremdebenen (LLH-2130) gilt über den ganzen Stand, nie über den Vorrat allein:
  // dort fehlt die Liste, sobald der Live-Stand sie überdeckt.
  // Ebenso die Auswahl der Fassungen (LLH-2606): was inzwischen abgelöst ist, kommt nicht zurück.
  const queries = fassungenImVorhalt(
    fremdebenenImBudget(zulaessigeEintraege(qc, client.clientState.queries)),
  )
    .filter((q) => cache.find({ queryKey: q.queryKey, exact: true })?.state.status !== 'error')
    .map((q) =>
      q.state.status === 'error'
        ? { ...q, state: { ...q.state, status: 'success' as const, error: null } }
        : q,
    );
  hydrate(qc, { mutations: [], queries });
}

/** Beendet das Speichern, ohne zu löschen: ein ausstehender Durchlauf entfällt. */
async function beenden(qc: QueryClient): Promise<void> {
  const sitzung = SITZUNGEN.get(qc);
  if (!sitzung) return;
  SITZUNGEN.delete(qc);
  sitzung.abmelden();
  await sitzung.persister.abbrechen();
}

/**
 * Bindet den Client an die Kopplung des Benutzers, bevor ein Stand gelesen, wiederhergestellt
 * oder gespeichert wird (LLH-2493, ADR-0165): ein Gerät hält nur die Positivliste seiner Ansicht,
 * eine Person ihr Lagebild. Liefert, ob für diesen Benutzer überhaupt ein Stand gehalten wird —
 * nicht an einem Gerät ohne Liste (Lagemonitor, Helfer).
 */
function binden(qc: QueryClient, benutzer: LagebildBenutzer | null | undefined): boolean {
  const geraet = benutzer?.geraet;
  lagebildGeraetBinden(qc, geraet ?? null);
  return !geraet || haeltGeraetStand(geraet.ansicht);
}

async function loeschen(qc: QueryClient): Promise<void> {
  await beenden(qc);
  lagebildGeraetBinden(qc, null);
  qc.clear();
  await lagebildLoeschenPlatte();
}

/**
 * Start der App: entscheidet nach der Sitzungsprüfung, wer angemeldet ist und ob der
 * vorgehaltene Stand in den Speicher darf, und beginnt danach das Speichern.
 *
 * Muss fertig sein, BEVOR eine Seite eine Query einhängt — `AuthProvider` hält `laedt` bis
 * dahin, und `RequireAuth` rendert nichts Geschütztes. Ein Fremdstand erreicht den Speicher
 * damit nie, auch nicht kurz vor einer 401.
 */
export function lagebildStarten(
  qc: QueryClient,
  me: MeErgebnis,
  optionen: SitzungsOptionen = {},
): Promise<LagebildBenutzer | null> {
  const abgebrochen = optionen.abgebrochen ?? (() => false);
  return reihe(qc, async () => {
    if (abgebrochen()) return null;
    const jetzt = optionen.jetzt ?? Date.now();
    const buster = __APP_VERSION__;
    const satz = await lagebildLesen();
    // Ein gekoppeltes Gerät hält einen engen Stand seiner Ansicht (LLH-2493, ADR-0165, löst
    // LFH-892 D8 ab), bis höchstens zum Ende seiner Kopplung. Ohne Server gilt der Kopf auf der
    // Platte als Gerät nur, wenn er selbst eine Kopplung trägt: ein Stand einer Person an einem
    // Browser, der zuletzt gekoppelt war, geht. Eine Ansicht ohne Liste (Lagemonitor) hält nichts.
    const offlineGeraet = me.art !== 'ok' && warGeraet();
    const traeger = me.art === 'ok' ? me.benutzer : satz?.benutzer;
    const fremderStand = offlineGeraet && satz?.benutzer.geraet == null;
    if (fremderStand || !binden(qc, traeger)) {
      await beenden(qc);
      lagebildGeraetBinden(qc, null);
      if (satz) await lagebildLoeschenPlatte();
      return me.art === 'ok' ? me.benutzer : null;
    }
    const entscheidung = startEntscheidung(me, satz, jetzt, buster, serverJetztMs());
    // Beim Start nur die PLATTE: im Speicher steht noch nichts vom verworfenen Stand — er
    // wurde nicht wiederhergestellt, und `RequireAuth` hält die Seiten bis zum Ende des
    // Starts zurück. Ein `clear()` hier träfe allein Abfragen, die schon laufen (Palette,
    // Kopfleiste) — Daten der aktuellen Sitzung, nicht die des verworfenen Stands.
    if (entscheidung.loeschen) {
      await beenden(qc);
      await lagebildLoeschenPlatte();
    }
    const benutzer = entscheidung.benutzer;
    if (!benutzer) {
      lagebildGeraetBinden(qc, null);
      return null;
    }

    // Läuft schon eine Sitzung derselben Person (zweiter Effekt-Lauf im StrictMode), bleibt
    // sie stehen: nochmals wiederherzustellen, bräuchte nichts.
    if (laeuftFuer(qc, benutzer)) return benutzer;
    await beenden(qc);

    // Serverbestätigt wird NICHT hydriert, der gelesene Stand bleibt als Vorrat für die
    // Platte (design.md D2). Ohne Bestätigung ist er der einzige Stand und kommt in den
    // Speicher.
    let vorrat: VorratEintrag[] = [];
    if (entscheidung.wiederherstellen && satz) {
      try {
        if (me.art === 'ok') vorrat = zulaessigeEintraege(qc, satz.client.clientState.queries);
        else wiederherstellen(qc, satz.client);
      } catch (fehler) {
        // Ein unlesbarer Stand ist verworfen. Ohne Serverbestätigung gibt es dann auch keine
        // Offline-Anmeldung: sie verspräche einen Stand, der nicht da ist.
        console.warn('Lagebild: vorgehaltener Stand unlesbar, verworfen', fehler);
        await lagebildLoeschenPlatte();
        if (me.art !== 'ok') return null;
      }
    }
    if (abgebrochen()) return null;
    if (me.art === 'ok') {
      // Serverbestätigt: Datensatz anlegen bzw. mit frischer Identität und Bestätigung
      // fortschreiben — mit dem GEFILTERTEN Vorrat, nie dem gelesenen Stand. Ohne Server
      // (Netzfehler) bleibt der Datensatz, wie er ist.
      await lagebildAnlegen({
        benutzer,
        bestaetigtAt: jetzt,
        buster,
        client: { ...leererClient(buster), clientState: { mutations: [], queries: vorrat } },
      });
    }
    abonnieren(qc, benutzer, buster, optionen, vorrat);
    return benutzer;
  });
}

/**
 * Nach einer erfolgreichen Anmeldung (Passwort, Passkey, TOTP). Eine andere Person als die
 * der laufenden Sitzung oder des Datensatzes räumt zuerst Speicher und Platte.
 */
export function lagebildAnmelden(
  qc: QueryClient,
  benutzer: SitzungsBenutzer,
  optionen: SitzungsOptionen = {},
): Promise<void> {
  return reihe(qc, async () => {
    // Gerät ohne Liste (Lagemonitor, LLH-2493): nichts vorhalten, Stand einer Person räumen.
    if (benutzer.geraet && !haeltGeraetStand(benutzer.geraet.ansicht)) {
      await loeschen(qc);
      return;
    }
    await neuAufsetzen(qc, benutzer, optionen);
  });
}

/**
 * Der Tab hat die Speicherkennung erst nach dem Beginn der Sitzung erfahren (LLH-2205: die
 * Nachfrage nach der Anmeldung scheiterte, `AuthProvider` lernt sie bei der nächsten Prüfung).
 * Bis dahin schreiben Persister und Kopf ohne Kennung, und ein solcher Kopf gälte an jeder
 * Instanz als eigen. Setzt die Sitzung derselben Person mit Kennung neu auf, wie eine Anmeldung:
 * der Kopf bekommt die Kennung, der Stand auf der Platte bleibt als Vorrat. Sonst nichts.
 */
export function lagebildKennungNachtragen(
  qc: QueryClient,
  benutzer: SitzungsBenutzer,
  optionen: SitzungsOptionen = {},
): Promise<void> {
  return reihe(qc, async () => {
    const laufend = SITZUNGEN.get(qc);
    if (
      !benutzer.speicher_kennung ||
      laufend === undefined ||
      laufend.benutzerId !== benutzer.id ||
      laufend.instanz === benutzer.speicher_kennung ||
      // Ohne Kennung oder mit der instanzweiten von vor LLH-2378 (ADR-0179).
      wirksameKennung(laufend.instanz) !== undefined
    ) {
      return;
    }
    await neuAufsetzen(qc, benutzer, optionen);
  });
}

/**
 * Der Server nennt für dasselbe Gerät eine andere Kopplung als der Kopf (LLH-2493, Review): die
 * Einsatzleitung hat sie verlängert oder verkürzt. Der Kopf trägt das Ende, an dem ein Start ohne
 * Netz den Stand misst (`startEntscheidung`); bliebe es alt, räumte ein Gerät nach „Verlängern“
 * seinen Stand zu früh, nach einem Verkürzen zu spät. Setzt den Datensatz derselben Identität mit
 * der frischen Kopplung neu auf, wie eine Anmeldung; sonst nichts.
 */
export function lagebildKopplungAuffrischen(
  qc: QueryClient,
  benutzer: SitzungsBenutzer,
  optionen: SitzungsOptionen = {},
): Promise<void> {
  return reihe(qc, async () => {
    if (!benutzer.geraet || !laeuftFuer(qc, benutzer)) return;
    await neuAufsetzen(qc, benutzer, optionen);
  });
}

/** Legt den Datensatz für `benutzer` (neu) an und speichert für ihn; nur innerhalb von `reihe`.
 *  Fremd ist auch dieselbe ID an einer anderen Instanz (LLH-2205): dann geht zuerst alles. */
async function neuAufsetzen(
  qc: QueryClient,
  benutzer: SitzungsBenutzer,
  optionen: SitzungsOptionen,
): Promise<void> {
  const jetzt = optionen.jetzt ?? Date.now();
  const buster = __APP_VERSION__;
  const laufend = SITZUNGEN.get(qc);
  const satz = await lagebildLesen();
  const fremd =
    (laufend !== undefined &&
      !gleicheIdentitaet(
        { id: laufend.benutzerId, speicher_kennung: laufend.instanz },
        benutzer,
      )) ||
    (satz !== undefined && !gleicheIdentitaet(satz.benutzer, benutzer));
  if (fremd) await loeschen(qc);
  binden(qc, benutzer);
  const bestand = fremd ? undefined : satz;
  let vorrat: VorratEintrag[] = [];
  try {
    if (bestand && bestand.buster === buster) {
      vorrat = zulaessigeEintraege(qc, bestand.client.clientState.queries);
    }
  } catch {
    // Unlesbarer Stand: ohne Vorrat weiter, der Datensatz wird unten ersetzt.
  }
  await lagebildAnlegen({
    benutzer,
    bestaetigtAt: jetzt,
    buster,
    client: { ...leererClient(buster), clientState: { mutations: [], queries: vorrat } },
  });
  if (!laeuftFuer(qc, benutzer)) {
    await beenden(qc);
    abonnieren(qc, benutzer, buster, optionen, vorrat);
  }
}

/** Abmelden, Sitzungsablauf, Benutzerwechsel: Speicher UND Platte leeren (design.md D5). Die
 *  Offline-Queue bleibt unberührt — sie ist Beweissicherung. */
export function lagebildLoeschen(qc: QueryClient): Promise<void> {
  return reihe(qc, () => loeschen(qc));
}

/** Unterbrochene Sitzung im Betrieb (LLH-1770): das Speichern endet und die Platte wird
 *  geleert, der Query-Cache bleibt — die verdeckte Seite liest weiter aus ihm. Die Anmeldung
 *  derselben Person (`lagebildAnmelden`) legt den Datensatz neu an und speichert wieder. */
export function lagebildUnterbrechen(qc: QueryClient): Promise<void> {
  return reihe(qc, async () => {
    await beenden(qc);
    await lagebildLoeschenPlatte();
  });
}

/** Beendet das Speichern ohne zu löschen — beim Aushängen des `AuthProvider`. */
export function lagebildBeenden(qc: QueryClient): Promise<void> {
  return reihe(qc, () => beenden(qc));
}

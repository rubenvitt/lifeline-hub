import { ApiError } from '../api/client';
import { ladeWebPushStand, meldeWebPushAb, meldeWebPushAn } from '../api/webPush';
import { inHuelle } from '../huelle/faehigkeiten';
import { sicherEntfernen, sicherLesen, sicherSchreiben } from '../lib/sichererSpeicher';
import { stummeArten } from './eingaengeStumm';

/**
 * Web Push in der Seite (LLH-1223, design.md D7/D8): Schalter „Auch bei geschlossener App“,
 * Wiederanmeldung nach einer neuen Sitzung und das Schließen der Push-Meldung beim Quittieren.
 * Den Empfang macht der Service Worker (`public/alarm-sw.js`).
 *
 * Das Abo hängt am Server an der Sitzung und fällt mit ihr. Damit die Wahl ein Sitzungsende
 * überlebt, merkt sich der Browser je Person, dass Push gewählt ist ({@link pushMerker}); die
 * nächste Sitzung derselben Person meldet das Abo still wieder an.
 *
 * „Mit Absender und Wortlaut“ (LLH-1369, Spec `web-push`, „Inhalt der Meldung nur auf Wunsch“)
 * hängt am selben Abo: der Server legt dann eine Marke in die Nutzlast, und der Service Worker
 * holt den Inhalt selbst. Der Merker hält die Wahl mit ({@link MERKER_MIT_INHALT}), damit die
 * nächste Sitzung sie mit anmeldet. Vorgabe aus.
 *
 * „Stumm auf diesem Gerät“ (LLH-1482, Spec `web-push`, „Push an jedes Abo der Empfänger“) geht
 * mit jeder Anmeldung des Abos an den Server, der dann für eine stumme Art keinen Push schickt.
 * Der Service Worker kann es nicht selbst lassen: zu jedem Push muss er eine Meldung zeigen.
 * Nach dem Umschalten meldet {@link pushAbgleichen} das Abo mit der neuen Liste an.
 *
 * Am gekoppelten ELW läuft Push über den Hub (LLH-1495, Spec `web-push`, „Push-Einstellung am
 * gekoppelten ELW verweist auf den Hub“): der Server nennt ihn in `ueber_hub`, die Seite zeigt
 * statt des Schalters einen Link dorthin, und nichts wird hier angemeldet.
 */

/**
 * `fehlt`: kein Schalter (Browser ohne Push, Hülle, Server ohne `--web-push`, Gerätekonto).
 * `ueber_hub`: Push läuft über den gekoppelten Hub, kein Schalter (LLH-1495).
 */
export type PushZustand = 'fehlt' | 'aus' | 'an' | 'blockiert' | 'ueber_hub';

/** Schlüssel des Merkers im Browserspeicher; je Person, damit ein Wechsel ihn nicht erbt. */
export function pushMerker(benutzerId: number): string {
  return `lfh:web-push:${benutzerId}`;
}

/**
 * Kennung (SHA-256) des Endpunkts, den dieser Browser zuletzt angemeldet hat (LLH-1839). Der
 * Seitenstart lässt ein Abo nur stehen, wenn der Browser noch genau dieses hat; sonst hat der
 * Push-Dienst rotiert oder die Erlaubnis wurde zurückgesetzt, und der Abgleich meldet neu an.
 */
export const ENDPUNKT_MERKER = 'lfh:web-push-endpunkt';

async function endpunktKennung(endpoint: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Wert des Merkers: Push gewählt, ohne Inhalt. */
const MERKER_OHNE_INHALT = '1';
/** Wert des Merkers: Push gewählt, mit Absender und Wortlaut (LLH-1369). */
export const MERKER_MIT_INHALT = 'inhalt';

/** Der Hub, über den Push läuft (LLH-1495): Name und Adresse, wie dieser Server ihn erreicht. */
export type PushHub = { name: string; adresse: string };

/** Stand für die Schalter: Push auf diesem Gerät, ob er den Inhalt zeigt, und ggf. der Hub. */
export type PushStand = {
  zustand: PushZustand;
  inhalt: boolean;
  hub?: PushHub;
  /** Erklärung, warum es keinen Schalter gibt (iOS-Push: das Relais hat den Server gesperrt,
   *  oder bei `ueber_hub` der Weg über die App statt des Links zum Hub). */
  hinweis?: string;
  /** Android (LLH-2633): die Akku-Optimierung darf die App beenden; der Schalter zeigt den Ausweg. */
  akkuOptimiert?: boolean;
};

/** Wie lange auf den Service Worker gewartet wird; ohne Registrierung löst `ready` nie auf. */
const WORKER_FRIST_MS = 10_000;

function moeglich(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'PushManager' in window &&
    'serviceWorker' in navigator &&
    !inHuelle()
  );
}

function registrierung(): Promise<ServiceWorkerRegistration> {
  return new Promise((aufloesen, ablehnen) => {
    const frist = setTimeout(
      () => ablehnen(new Error('Service Worker nicht bereit')),
      WORKER_FRIST_MS,
    );
    navigator.serviceWorker.ready.then(
      (reg) => {
        clearTimeout(frist);
        aufloesen(reg);
      },
      (fehler: unknown) => {
        clearTimeout(frist);
        ablehnen(fehler);
      },
    );
  });
}

/** Base64url (ohne Auffüllung) in Bytes, wie `pushManager.subscribe` den Schlüssel braucht. */
function bytesVon(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const roh = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(roh, (z) => z.charCodeAt(0));
}

function gleich(a: ArrayBuffer | null, b: Uint8Array): boolean {
  // Ein Browser, der den Schlüssel nicht nennt, bekommt das Abo nicht weggenommen.
  if (a == null) return true;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/**
 * Das Abo dieses Browsers zum Schlüssel der Instanz. Ein Abo zu einem anderen Schlüssel (andere
 * Instanz, zurückgespielte Sicherung) wird gekündigt und neu angelegt.
 */
async function abonnieren(schluessel: string): Promise<PushSubscription> {
  const reg = await registrierung();
  const key = bytesVon(schluessel);
  const vorhanden = await reg.pushManager.getSubscription();
  if (vorhanden && gleich(vorhanden.options.applicationServerKey, key)) return vorhanden;
  await vorhanden?.unsubscribe();
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/** Laufende Anmeldungen, eine nach der anderen (siehe {@link anmelden}). */
let anmeldeKette: Promise<unknown> = Promise.resolve();

/**
 * Meldet das Abo an. Die Anmeldungen laufen nacheinander, und jede liest die stummen Arten erst,
 * wenn sie dran ist: Nach schnellem Umschalten könnte eine ältere Anmeldung sonst als letzte
 * ankommen, und der Server behielte den alten Stand (LLH-1482).
 */
function anmelden(abo: PushSubscription, inhalt: boolean): Promise<void> {
  const json = abo.toJSON();
  const schritt = anmeldeKette.then(async () => {
    await meldeWebPushAn({
      endpoint: abo.endpoint,
      p256dh: json.keys?.p256dh ?? '',
      auth: json.keys?.auth ?? '',
      inhalt,
      stumm: [...stummeArten()],
    });
    sicherSchreiben(ENDPUNKT_MERKER, await endpunktKennung(abo.endpoint));
  });
  anmeldeKette = schritt.catch(() => undefined);
  return schritt;
}

/** 404 (Server ohne Schalter) und 403 (Gerätekonto) heißen: hier gibt es kein Push. */
function ohnePush(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 403);
}

/** Der Stand für die Schalter. Wirft bei einem Fehler des Servers (die Seite zeigt ihn). */
export async function ladePushStand(): Promise<PushStand> {
  if (!moeglich()) return { zustand: 'fehlt', inhalt: false };
  let stand: { angemeldet: boolean; inhalt?: boolean; ueber_hub?: PushHub | null };
  try {
    stand = await ladeWebPushStand();
  } catch (e) {
    if (ohnePush(e)) return { zustand: 'fehlt', inhalt: false };
    throw e;
  }
  if (stand.ueber_hub) return { zustand: 'ueber_hub', inhalt: false, hub: stand.ueber_hub };
  if (Notification.permission === 'denied') return { zustand: 'blockiert', inhalt: false };
  return stand.angemeldet
    ? { zustand: 'an', inhalt: stand.inhalt === true }
    : { zustand: 'aus', inhalt: false };
}

/** Nur der Zustand des Push-Schalters, wie {@link ladePushStand}. */
export async function ladePushZustand(): Promise<PushZustand> {
  return (await ladePushStand()).zustand;
}

/**
 * Schalter an. Fragt zuerst die Erlaubnis, noch in der Geste des Klicks; ohne Erlaubnis bleibt
 * alles beim Alten.
 */
export async function pushEinschalten(benutzerId: number): Promise<PushZustand> {
  const erlaubnis =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (erlaubnis === 'denied') return 'blockiert';
  if (erlaubnis !== 'granted') return 'aus';
  const { schluessel } = await ladeWebPushStand();
  await anmelden(await abonnieren(schluessel), false);
  sicherSchreiben(pushMerker(benutzerId), MERKER_OHNE_INHALT);
  return 'an';
}

/**
 * „Mit Absender und Wortlaut“ (LLH-1369): meldet das Abo dieses Browsers mit der neuen Wahl
 * erneut an und merkt sie für die nächste Sitzung. Nur bei eingeschaltetem Push; wirft, wenn der
 * Server sie nicht annimmt (die Seite zeigt es).
 */
export async function pushInhaltSetzen(benutzerId: number, an: boolean): Promise<boolean> {
  const { schluessel } = await ladeWebPushStand();
  await anmelden(await abonnieren(schluessel), an);
  sicherSchreiben(pushMerker(benutzerId), an ? MERKER_MIT_INHALT : MERKER_OHNE_INHALT);
  return an;
}

/** Schalter aus: erst der Merker, damit ein halber Abbruch nicht wieder anmeldet. */
export async function pushAusschalten(benutzerId: number): Promise<PushZustand> {
  sicherEntfernen(pushMerker(benutzerId));
  sicherEntfernen(ENDPUNKT_MERKER);
  await meldeWebPushAb();
  const abo = await (await registrierung()).pushManager.getSubscription();
  await abo?.unsubscribe();
  return 'aus';
}

/** Hat dieser Browser noch das Abo, das er zuletzt angemeldet hat, zum Schlüssel der Instanz? */
async function browserHatAngemeldetesAbo(schluessel: string): Promise<boolean> {
  const gemerkt = sicherLesen(ENDPUNKT_MERKER);
  if (gemerkt == null) return false;
  const vorhanden = await (await registrierung()).pushManager.getSubscription();
  if (!vorhanden || !gleich(vorhanden.options.applicationServerKey, bytesVon(schluessel))) {
    return false;
  }
  return (await endpunktKennung(vorhanden.endpoint)) === gemerkt;
}

function gleicheArten(a: readonly string[], b: readonly string[]): boolean {
  const menge = new Set(a);
  return menge.size === new Set(b).size && b.every((art) => menge.has(art));
}

/**
 * Nach jeder bestätigten Anmeldung: Hat diese Person Push auf diesem Browser gewählt, meldet die
 * neue Sitzung das Abo wieder an (das alte fiel mit der alten Sitzung). Ebenso nach jedem
 * Umschalten von „Stumm auf diesem Gerät“ (LLH-1482), damit der Server die neue Liste kennt;
 * ohne Netz bleibt er bis zur nächsten Anmeldung beim alten Stand. Fragt nie nach der
 * Erlaubnis und wirft nie.
 *
 * `nurBeiBedarf` (Seitenstart, LLH-1839): Kennt der Server das Abo dieser Sitzung schon mit
 * derselben Wahl und hat der Browser noch den zuletzt angemeldeten Endpunkt, bleibt es stehen; ein Neuladen kostet so nur den Abruf des Stands. Nicht nach
 * einem Umschalten: dort kann der gelesene Stand eine noch laufende Anmeldung nicht kennen.
 */
export async function pushAbgleichen(
  benutzerId: number,
  { nurBeiBedarf = false }: { nurBeiBedarf?: boolean } = {},
): Promise<void> {
  try {
    const merker = moeglich() ? sicherLesen(pushMerker(benutzerId)) : null;
    if (merker == null) return;
    if (Notification.permission !== 'granted') return;
    const stand = await ladeWebPushStand();
    // Am gekoppelten ELW lehnt der Server jedes Abo ab; das alte ruht bis zum Entkoppeln.
    if (stand.ueber_hub) return;
    const inhalt = merker === MERKER_MIT_INHALT;
    if (
      nurBeiBedarf &&
      stand.angemeldet &&
      stand.inhalt === inhalt &&
      gleicheArten(stand.stumm, stummeArten()) &&
      (await browserHatAngemeldetesAbo(stand.schluessel))
    ) {
      return;
    }
    await anmelden(await abonnieren(stand.schluessel), inhalt);
  } catch {
    // Ohne Schalter am Server, offline oder ohne Worker: die App meldet weiter im Tab.
  }
}

/**
 * Schließt die Push-Meldung zu dieser Benachrichtigung (design.md D7), wenn sie in der App
 * quittiert ist. Die Meldungen des Tabs selbst schließt `desktopAlarm`; diese hier zeigte der
 * Worker. Wirft nie.
 */
export async function schliessePushMeldungen(benachrichtigungId: number): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (navigator.serviceWorker.controller == null) return;
    const liste = await (await registrierung()).getNotifications();
    for (const n of liste) {
      const daten = n.data as { benachrichtigung_id?: unknown } | null;
      if (daten?.benachrichtigung_id === benachrichtigungId) n.close();
    }
  } catch {
    // Keine Meldung zu schließen.
  }
}

import { BENUTZER_PRUEFEN, meldeSitzungAbgelaufen } from '../auth/sitzungsEvent';
import { warteAufSitzung } from '../auth/sitzungsSperre';
import { merkeServerzeit } from '../offline/serveruhr';
import type { ZeilenArt, ZeilenGrund } from './types';
import { dispatchAntragIfAngenommen } from './antragEreignis';

export type HttpMethode = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Zusätzliche Metadaten für einen schreibenden API-Aufruf.
 *
 * `offlineQueueBenutzerId` ist kein Ersatz für die Session-Authentifizierung. Der
 * Server vergleicht die erwartete Queue-Eigentümer-ID mit der aktuellen Session,
 * bevor er einen offlinefähigen Request verarbeitet. So kann ein alter Tab nach
 * einem Benutzerwechsel keine fremde lokale Queue unter der neuen Sitzung leeren. */
export interface ApiSendOptionen {
  offlineQueueBenutzerId?: number;
  /** Speicherkennung der Instanz, unter der die Queue-Zeile entstand (LLH-2205, ADR-0128). Der
   *  Server lehnt eine fremde mit 412 ab; `benutzer.id` allein trennt zwei Instanzen unter
   *  derselben Origin nicht. Fehlt sie (Altzeile, ältere Clients), geht kein Kopf. */
  offlineQueueInstanz?: string;
  /** Zusätzliche Köpfe; sie gehen den Schreibköpfen vor (die nachgeholte Abmeldung, LLH-1535,
   *  nennt so Benutzer und Sitzung, die sie beenden will, während der Tab niemanden zeigt). */
  koepfe?: Record<string, string>;
  /** Frist in ms statt 15 s, für einen Aufruf, der länger rechnen darf (Vorformulieren, LLH-2308). */
  fristMs?: number;
}

/** Optionen einer Queue-Anfrage: Besitzer und, falls bekannt, die Speicherkennung der Instanz
 *  (LLH-2205). Beim Abspielen die Kennung der Zeile, beim ersten Versuch die des Tabs. */
export function queueSendOptionen(benutzerId: number, instanz?: string): ApiSendOptionen {
  return instanz
    ? { offlineQueueBenutzerId: benutzerId, offlineQueueInstanz: instanz }
    : { offlineQueueBenutzerId: benutzerId };
}

export const OFFLINE_QUEUE_BENUTZER_HEADER = 'X-Offline-Queue-Benutzer-Id';
export const OFFLINE_QUEUE_INSTANZ_HEADER = 'X-Offline-Queue-Instanz';

/** Kopf, mit dem jede schreibende Anfrage den Benutzer nennt, den dieser Tab anzeigt (LFH-387).
 *  Das Session-Cookie gilt originweit; meldet sich in einem anderen Tab jemand anderes an,
 *  lehnt der Server Schreibanfragen dieses Tabs mit 412 ab, statt sie still unter der fremden
 *  Sitzung auszuführen (`CurrentUser`-Extractor, `crates/lifeline-einsatz/src/auth/session.rs`). */
export const ERWARTETER_BENUTZER_HEADER = 'X-Erwarteter-Benutzer-Id';

/** Der Benutzer, den dieser Tab anzeigt. Gesetzt vom `AuthProvider`, und zwar synchron an
 *  denselben Stellen wie sein `benutzer` — ein Effekt ließe ein Render-Fenster mit altem Wert. */
let erwarteterBenutzer: number | null = null;

export function setzeErwartetenBenutzer(id: number | null): void {
  erwarteterBenutzer = id;
}

/** Köpfe einer schreibenden Anfrage, die jeder Schreibweg (`apiSend`, `apiUpload`) trägt. */
function schreibKoepfe(): Record<string, string> {
  return erwarteterBenutzer == null
    ? {}
    : { [ERWARTETER_BENUTZER_HEADER]: String(erwarteterBenutzer) };
}

/**
 * Schickt einen Bericht, der das Ende der Seite überleben soll (Absturzbericht, LLH-1822,
 * `api/clientFehler.ts`; Ende der Präsenz beim Verlassen, LLH-1946, mit `DELETE`): mit `keepalive`, Sitzungscookie und den Schreibköpfen. Anders als
 * `apiSend` ohne Zeitlimit, Fehleranzeige, Benutzerprüfung oder Warteschlange; die Antwort wird
 * nicht gelesen. Ein Netzfehler wirft wie bei `fetch`, der Aufrufer verschluckt ihn. Liegt hier,
 * weil jeder Schreibweg über diese Datei läuft (`api/schreibwege.guard.test.ts`).
 */
export async function apiSendKeepalive(
  pfad: string,
  body: unknown,
  methode: 'POST' | 'DELETE' = 'POST',
): Promise<void> {
  await fetch(pfad, {
    method: methode,
    credentials: 'same-origin',
    keepalive: true,
    headers: { ...schreibKoepfe(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** `undefined` statt eines leeren Objekts — ein Upload ohne Kopf bleibt wie bisher kopflos. */
function oderNichts(koepfe: Record<string, string>): Record<string, string> | undefined {
  return Object.keys(koepfe).length > 0 ? koepfe : undefined;
}

const NETZFEHLER_TEXT = 'Keine Verbindung — die Aktion wurde NICHT abgeschickt';

/** Fehler einer API-Antwort mit Nicht-2xx-Status. Trägt den Statuscode und die
 *  Server-Meldung aus dem `{ error }`-Format. */
export class ApiError extends Error {
  status: number;
  /**
   * Hat der eigene Anwendungsserver geantwortet, erkennbar am `{error}`-Umschlag, den jede
   * `AppError`-Antwort trägt (LFH-723)? Ein 502/503/504 OHNE Umschlag ist die Fehlerseite eines
   * vorgeschalteten Gateways: der Server dahinter ist nicht erreichbar. MIT Umschlag hat er
   * geantwortet (Lastabwurf, ausgefallener Upstream wie die Pegel-Vorhersage) — er ist also da.
   */
  vomAnwendungsserver: boolean;
  /**
   * Gründe je abgelehnter Zeile einer Mengen-Anfrage (LLH-1100, Sammel-Disposition: 422 mit
   * `zeilen`). Leer, wenn die Antwort keine trägt. Der Dialog zeigt sie an der jeweiligen Kraft.
   */
  zeilen: ZeilenGrund[];
  /**
   * Die Anfrage lief ohne Sitzung mit eigenem Schlüssel (Lagebild für Externe, LLH-1496): ein
   * 401 heißt dann „Schlüssel ungültig“, nicht „Sitzung abgelaufen“, und meldet nicht ab.
   */
  ohneSitzung: boolean;
  /**
   * Maschinenlesbarer Grund eines Fehlers, wenn der Server einen mitschickt, sonst `null`
   * (LLH-1682): `nicht_in_liste` ({@link GRUND_NICHT_IN_LISTE}) unterscheidet den 404 der
   * Zeilen-Route vom 404 einer unbekannten Route.
   */
  grund: string | null;
  /**
   * Weitere Felder des `{error}`-Umschlags, roh (Helfer-App: `holder` beim 409 `tracker_taken`).
   * Leer ohne Umschlag. Wer ein Feld liest, prüft seinen Typ selbst.
   */
  details: Readonly<Record<string, unknown>>;
  constructor(
    status: number,
    message: string,
    {
      vomAnwendungsserver = false,
      zeilen = [] as ZeilenGrund[],
      ohneSitzung = false,
      grund = null as string | null,
      details = {} as Readonly<Record<string, unknown>>,
    }: {
      vomAnwendungsserver?: boolean;
      zeilen?: ZeilenGrund[];
      ohneSitzung?: boolean;
      grund?: string | null;
      details?: Readonly<Record<string, unknown>>;
    } = {},
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.vomAnwendungsserver = vomAnwendungsserver;
    this.zeilen = zeilen;
    this.ohneSitzung = ohneSitzung;
    this.grund = grund;
    this.details = details;
  }
}

/** `grund` des 404 der Zeilen-Route: die Person steht in keiner Liste dieser Sitzung
 *  (`crates/lifeline-kern/src/error.rs`, `GRUND_NICHT_IN_LISTE`, LLH-1682). */
export const GRUND_NICHT_IN_LISTE = 'nicht_in_liste';

/** Jede Art des Wire-Enums `ZeilenArt`; der `Record` macht eine neue Art hier zur Pflicht. */
const ZEILEN_ARTEN_JE: Readonly<Record<ZeilenArt, true>> = {
  personal: true,
  fahrzeug: true,
  // Material-Position einer Einheiten-Vorlage (LLH-1261).
  material: true,
  // Schicht aus „Schichten erzeugen“ im Schichtplan (LLH-1552).
  planschicht: true,
  // Zeile einer eingelesenen Schichtplan-Datei, 0 = die ganze Datei (LLH-1556).
  dateizeile: true,
};
const ZEILEN_ARTEN = Object.keys(ZEILEN_ARTEN_JE) as readonly ZeilenArt[];

/** Nur wohlgeformte Zeilen; ein schiefer Eintrag fällt weg, statt einen falschen Grund zu zeigen. */
function leseZeilen(roh: unknown): ZeilenGrund[] {
  if (!Array.isArray(roh)) return [];
  return roh.filter(
    (z): z is ZeilenGrund =>
      typeof z === 'object' &&
      z !== null &&
      ZEILEN_ARTEN.includes((z as ZeilenGrund).art) &&
      typeof (z as ZeilenGrund).id === 'number' &&
      typeof (z as ZeilenGrund).grund === 'string',
  );
}

/** Einheitlicher Fehler für nicht erreichbare bzw. abgebrochene HTTP-Verbindungen.
 *
 *  Die Ableitung von `TypeError` hält bestehende Offline-Erkennung kompatibel, die
 *  native Fetch-Netzfehler bereits über `instanceof TypeError` einordnet. Neue
 *  Aufrufer können präziser auf `NetzFehler` prüfen. */
export class NetzFehler extends TypeError {
  constructor() {
    super(NETZFEHLER_TEXT);
    this.name = 'NetzFehler';
  }
}

export const AUSGANG_UNBEKANNT_TEXT = 'Keine Antwort — ob die Aktion angekommen ist, ist unklar';

/** Text für {@link AusgangUnbekannt} einer Anfrage mit `client_id` (LLH-2696): der Server legt
 *  bei einer Wiederholung mit derselben Kennung nichts doppelt an. */
export const AUSGANG_WIEDERHOLBAR_TEXT = 'Keine Antwort — erneut senden legt nichts doppelt an';

/**
 * Die Anfrage hat das Gerät verlassen, die Antwort ist aber ausgeblieben: Leitungsabbruch oder
 * Zeitlimit, während das Gerät Netz hatte (LLH-2696), bzw. nach dem letzten Byte eines Uploads
 * (LFH-654). Ob der Server gespeichert hat, weiß der Client nicht — „NICHT abgeschickt“ wäre hier
 * falsch. Als Unterklasse bleibt sie für jede Offline-Erkennung ein {@link NetzFehler}.
 *
 * `wiederholbar`: die Anfrage trug eine `client_id`; eine Wiederholung mit derselben Kennung
 * liefert das erste Ergebnis, statt doppelt anzulegen. Der Text fordert dann nicht zum Prüfen auf.
 */
export class AusgangUnbekannt extends NetzFehler {
  readonly wiederholbar: boolean;
  constructor({ wiederholbar = false }: { wiederholbar?: boolean } = {}) {
    super();
    this.name = 'AusgangUnbekannt';
    this.wiederholbar = wiederholbar;
    this.message = wiederholbar ? AUSGANG_WIEDERHOLBAR_TEXT : AUSGANG_UNBEKANNT_TEXT;
  }
}

/** Bedienbarer Fehlertext für schreibende Aktionen; fachliche API-Meldungen bleiben erhalten. */
export function fehlerText(e: unknown, standard = 'Aktion fehlgeschlagen'): string {
  if (e instanceof AusgangUnbekannt) return e.message;
  if (e instanceof NetzFehler) return NETZFEHLER_TEXT;
  if (e instanceof ApiError) return e.message;
  return standard;
}

/**
 * Hängt die gesetzten Parameter als Query an (`URLSearchParams`-Kodierung). Ohne Wert gilt
 * `undefined`, `null`, `''` und `false`; eine `0` bleibt stehen.
 */
export function mitParametern(
  pfad: string,
  parameter: Record<string, string | number | boolean | null | undefined>,
): string {
  const p = new URLSearchParams();
  for (const [name, wert] of Object.entries(parameter)) {
    if (wert != null && wert !== '' && wert !== false) p.set(name, String(wert));
  }
  const q = p.toString();
  return q ? `${pfad}?${q}` : pfad;
}

/** True, wenn der Fehler ein optimistischer Sperrkonflikt (HTTP 409) ist: der Datensatz wurde
 *  seit dem Laden von jemand anderem geändert. Der Aufrufer bietet dann „neu laden vs.
 *  überschreiben“ an. */
export function istKonflikt(e: unknown): e is ApiError {
  return e instanceof ApiError && e.status === 409;
}

/** `grund` der Einsatz-Lesesperre (403, `crates/lifeline-kern/src/error.rs`, `LeseSperre`, LLH-1819): weder Mitglied
 *  noch höhere Berechtigung. Ein 403 ohne `grund` gilt im Client wie dieser. */
export const GRUND_KEIN_MITGLIED = 'kein_mitglied';
/** `grund` der Einsatz-Lesesperre: Mitglied ohne Einsatzleitung nach der Nachlauffrist. */
export const GRUND_NACHLAUF_ABGELAUFEN = 'nachlauf_abgelaufen';
/** `grund` der Einsatz-Lesesperre: Löschvermerk oder abgelaufene Aufbewahrungsfrist. */
export const GRUND_NICHT_MEHR_LESBAR = 'nicht_mehr_lesbar';

/** `grund` des Sperrkonflikts (409, `crates/lifeline-kern/src/error.rs`, `GRUND_VERALTET`, LLH-1920). */
export const GRUND_VERALTET = 'veraltet';

/**
 * `grund` des 409 beim Deaktivieren eines Kontos, das als letzte aktive Person laufender Einsätze
 * den Zugriff verwalten darf (`crates/lifeline-kern/src/error.rs`, `GRUND_LETZTE_EINSATZLEITUNG`, LLH-2198; seit LLH-2282
 * nach dem Recht `incident:members`, der Wire-Name bleibt).
 */
export const GRUND_LETZTE_EINSATZLEITUNG = 'letzte_einsatzleitung';

/** Ein Einsatz im 409 `letzte_einsatzleitung` oder `rolle_vergeben` (`incidents`). */
export interface BetroffenerEinsatz {
  id: number;
  name: string;
}

/**
 * Die betroffenen Einsätze, wenn `e` der 409 `letzte_einsatzleitung` ist (LLH-2198), sonst
 * `null`. Die Liste kommt roh aus dem Umschlag (`details.incidents`) und wird hier geprüft.
 */
export function letzteEinsatzleitungVon(e: unknown): BetroffenerEinsatz[] | null {
  if (!istKonflikt(e) || e.grund !== GRUND_LETZTE_EINSATZLEITUNG) return null;
  return betroffeneEinsaetze(e.details.incidents);
}

/** Die Einsätze aus `incidents` eines 409-Umschlags, roh geprüft. */
function betroffeneEinsaetze(roh: unknown): BetroffenerEinsatz[] {
  if (!Array.isArray(roh)) return [];
  return roh.filter(
    (x): x is BetroffenerEinsatz =>
      typeof x === 'object' &&
      x !== null &&
      typeof (x as BetroffenerEinsatz).id === 'number' &&
      typeof (x as BetroffenerEinsatz).name === 'string',
  );
}

/**
 * `grund` des 409 beim Löschen einer eigenen Einsatzrolle, die in laufenden Einsätzen vergeben ist
 * (`crates/lifeline-kern/src/error.rs`, `GRUND_ROLLE_VERGEBEN`, LLH-2528).
 */
export const GRUND_ROLLE_VERGEBEN = 'rolle_vergeben';

/** Die Einsätze, wenn `e` der 409 `rolle_vergeben` ist (LLH-2528), sonst `null`. */
export function rolleVergebenVon(e: unknown): BetroffenerEinsatz[] | null {
  if (!istKonflikt(e) || e.grund !== GRUND_ROLLE_VERGEBEN) return null;
  return betroffeneEinsaetze(e.details.incidents);
}

/**
 * Der Sperrkonflikt einer Route, die ihn auszeichnet (409 mit `grund: "veraltet"`, LLH-1920): nur
 * er fragt „Zwischenzeitlich geändert“. Ein anderer 409 derselben Route (storniert, doppelte
 * Bezeichnung) ist ein Grund, keine Rückfrage. Routen ohne Auszeichnung trennt nur `istKonflikt`.
 */
export function isVeraltet(e: unknown): e is ApiError {
  return istKonflikt(e) && e.grund === GRUND_VERALTET;
}

/** Die Sitzungsprüfung selbst: eine 403 darauf stößt keine neue Prüfung an, sonst liefe der
 *  Provider in eine Schleife (`AuthContext`, `pruefe` holt nach jedem Anstoß nach). */
const ME_PFAD = '/api/auth/me';
/** Lesewege ohne Sitzung; sie warten nie an der Sitzungssperre (LLH-1770): `/me` hinge sonst
 *  an sich selbst, der Dialog „Sitzung beendet“ braucht die Anbieterliste. Angemeldete Lesewege
 *  unter `/api/auth/` (Sitzungen, Passkeys …) warten wie jede andere Leseanfrage. */
const OHNE_SPERRE: ReadonlySet<string> = new Set([ME_PFAD, '/api/auth/providers']);

/** Ob eine 403 auf diese Anfrage die Benutzerprüfung anstößt (LLH-1360): nur bei lesenden
 *  Anfragen. Schreibende tragen den erwarteten Benutzer und bekämen nach einem Wechsel 412, ihre
 *  403 ist ein echtes Rechteproblem. So bleibt auch eine abgelehnte Server-Abmeldung (POST)
 *  ohne Prüfung, deren Nachlauf die lokale Abmeldung sonst wieder aufhöbe. */
function lese403Pruefen(methode: string, pfad: string): boolean {
  return methode === 'GET' && pfad !== ME_PFAD;
}

async function fehlerWerfen(res: Response, lese403: boolean, ohneSitzung = false): Promise<never> {
  // 412 heißt: die Sitzung gehört (vielleicht) nicht mehr dem Benutzer, den dieser Tab zeigt.
  // Nie abmelden — nur prüfen lassen; das entscheidet der AuthProvider (LFH-387).
  // 403 auf eine Leseanfrage ebenso (LLH-1360): Leseanfragen sind nicht an den Benutzer gebunden
  // und laufen nach einem Wechsel im anderen Tab still unter der fremden Sitzung. Fehlt der neuen
  // Person das Recht, ist die 403 das einzige Zeichen, und die Seite zeigte „Keine Berechtigung“
  // statt des Konflikts. Ein echtes Rechteproblem kostet nur eine `/me`-Abfrage, gleichzeitige
  // Anstöße fasst der Provider zusammen.
  // Nur solange der Tab jemanden zeigt: ohne angezeigten Benutzer gibt es nichts zu vergleichen,
  // und eine verspätete 403 nach dem Abmelden übernähme sonst über `/me` die Sitzung erneut.
  if (res.status === 412 || (res.status === 403 && lese403 && erwarteterBenutzer != null)) {
    window.dispatchEvent(new CustomEvent(BENUTZER_PRUEFEN));
  }
  let message = `Serverfehler (${res.status})`;
  let vomAnwendungsserver = false;
  let zeilen: ZeilenGrund[] = [];
  let grund: string | null = null;
  let details: Record<string, unknown> = {};
  try {
    const body = (await res.json()) as {
      error?: unknown;
      zeilen?: unknown;
      grund?: unknown;
      reason?: unknown;
    };
    if (typeof body.error === 'string') {
      message = body.error;
      vomAnwendungsserver = true;
      zeilen = leseZeilen(body.zeilen);
      // Neue Routen nennen den Grund englisch (`reason`, ADR-0097: neue Wire-Felder englisch).
      if (typeof body.grund === 'string') grund = body.grund;
      else if (typeof body.reason === 'string') grund = body.reason;
      details = body;
    }
  } catch {
    // keine JSON-Antwort — generische Meldung beibehalten
  }
  throw new ApiError(res.status, message, {
    vomAnwendungsserver,
    zeilen,
    grund,
    details,
    ohneSitzung,
  });
}

/** Fetch wirft bei einem Leitungsfehler `TypeError`, bei Abbruch je nach Browser
 *  `AbortError` und für `AbortSignal.timeout` in aktuellen Engines `TimeoutError`. */
function istLeitungsfehler(e: unknown): boolean {
  // DOMException stammt in jsdom und in eingebetteten Browser-Kontexten nicht zwingend
  // aus demselben Realm wie `Error`; der standardisierte `name` ist hier verlässlicher
  // als ein `instanceof DOMException`-/`Error`-Test.
  const name =
    typeof e === 'object' && e !== null && 'name' in e ? (e as { name?: unknown }).name : undefined;
  return e instanceof TypeError || name === 'AbortError' || name === 'TimeoutError';
}

function netzFehlerWerfen(e: unknown): never {
  if (istLeitungsfehler(e)) throw new NetzFehler();
  throw e;
}

/** War das Gerät beim Absenden ohne Netz? Nur dann steht fest, dass eine Anfrage nicht hinausging
 *  (LLH-2696). `onLine === true` beweist umgekehrt nichts (`offline/verbindung.ts`). */
function geraetOhneNetz(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Leitungsfehler einer schreibenden Anfrage (LLH-2696). Der Browser trennt nicht, ob die Anfrage
 * nie hinausging oder nur die Antwort verloren ging. „NICHT abgeschickt“ ({@link NetzFehler}) also
 * nur, wenn das Gerät beim Absenden ohne Netz war; sonst {@link AusgangUnbekannt}.
 */
function schreibNetzFehlerWerfen(e: unknown, ohneNetz: boolean, wiederholbar: boolean): never {
  if (!istLeitungsfehler(e)) throw e;
  throw ohneNetz ? new NetzFehler() : new AusgangUnbekannt({ wiederholbar });
}

/** Trägt der Rumpf eine `client_id`? Der Server liefert bei derselben Kennung das erste Ergebnis. */
function mitClientId(body: unknown): boolean {
  if (typeof body !== 'object' || body === null) return false;
  const id = (body as { client_id?: unknown }).client_id;
  return typeof id === 'string' && id !== '';
}

/** Wirft die 401 einer Leseanfrage, die an der Sitzungssperre nicht weiterkam. */
function sitzungBeendetWerfen(): never {
  throw new ApiError(401, 'Sitzung beendet');
}

/**
 * Leseanfrage. Bei unterbrochener Sitzung (LLH-1770, `auth/sitzungsSperre.ts`) wartet sie auf
 * die Neuanmeldung, statt mit 401 zu scheitern: vor dem Abruf, wenn schon gesperrt ist, und nach
 * einer ersten 401, die über `meldeSitzungAbgelaufen` synchron die Sperre setzt (die
 * Sitzungswache unterbricht im selben Takt). Wiederholt wird höchstens einmal; eine 401 darauf
 * wird geworfen und beginnt über den QueryClient eine neue Unterbrechung (`auth/AGENTS.md`,
 * „Sitzung beendet im Betrieb“). `/me` und die Anbieterliste warten nie (`OHNE_SPERRE`).
 */
export async function apiGet<T>(pfad: string): Promise<T> {
  const ohneSperre = OHNE_SPERRE.has(pfad);
  const wartend = ohneSperre ? null : warteAufSitzung();
  if (wartend && !(await wartend)) sitzungBeendetWerfen();
  try {
    return await apiGetEinmal<T>(pfad);
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401 || ohneSperre) throw e;
    meldeSitzungAbgelaufen();
    const sperre = warteAufSitzung();
    if (!sperre || !(await sperre)) throw e;
    return apiGetEinmal<T>(pfad);
  }
}

async function apiGetEinmal<T>(pfad: string): Promise<T> {
  try {
    // Bewusst ohne `cache`-Option: bedingte Abrufe (ETag → `If-None-Match` → 304, LFH-594)
    // erledigt der HTTP-Cache des Browsers und reicht die gespeicherte Antwort als 200 durch.
    // `no-store`/`reload` machten jeden Fachebenen-Poll wieder zur vollen Nutzlast
    // (`e2e/fachebenen-bedingt.spec.ts`).
    const res = await fetch(pfad, {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(15_000),
    });
    // Jede Antwort des Servers, auch eine Ablehnung, nennt seine Uhr (LFH-705).
    merkeServerzeit(res);
    if (!res.ok) return fehlerWerfen(res, lese403Pruefen('GET', pfad));
    return (await res.json()) as T;
  } catch (e) {
    netzFehlerWerfen(e);
  }
}

interface DateiOptionen {
  /**
   * Frist bis zur Antwort des Servers (Status und Köpfe). Default 15 s; ein Vollexport, den der
   * Server erst baut, braucht mehr. Danach gibt es keine feste Gesamtdauer: der Rumpf darf
   * beliebig lange fließen und bricht erst nach {@link DOWNLOAD_STALL_TIMEOUT_MS} ohne neue
   * Portion ab (LLH-2342).
   */
  timeoutMs?: number;
}

/**
 * Lädt eine Datei (CSV-Export u. ä., LFH-728) als `Blob`. Fehler wie bei {@link apiGet}: der
 * Aufrufer zeigt sie an der Seite, statt eine Fehlerantwort als Datei zu speichern.
 *
 * `no-store`, anders als `apiGet`: ein Export ist eine Momentaufnahme (der Personen-Export wird
 * je Abruf auditiert) und hat im HTTP-Cache des Browsers nichts verloren.
 */
export async function apiDatei(pfad: string, optionen: DateiOptionen = {}): Promise<Blob> {
  return (await apiDateiMitName(pfad, optionen)).datei;
}

/**
 * Wie {@link apiDatei}, dazu der Dateiname aus `Content-Disposition` derselben Antwort (`null`
 * ohne). Für Dateien, deren Name erst der Server festlegt (Archivblock, LLH-1494).
 */
export async function apiDateiMitName(
  pfad: string,
  optionen: DateiOptionen = {},
): Promise<{ datei: Blob; dateiname: string | null }> {
  try {
    const { res, datei } = await ladeBlob(pfad, {
      cache: 'no-store',
      kopfFristMs: optionen.timeoutMs,
      pruefe: async (res) => {
        if (!res.ok) await fehlerWerfen(res, lese403Pruefen('GET', pfad));
      },
    });
    const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '');
    return { datei, dateiname: name ? name[1] : null };
  } catch (e) {
    netzFehlerWerfen(e);
  }
}

/**
 * So lange darf ein Download ohne neue Portion bleiben (LLH-2342). Gleich der Leerlauf-Frist des
 * Servers (`LEERLAUF_FRIST` in `crates/lifeline-fachmodule/src/transfer.rs`): solange der Server liefert, bricht der Client
 * nicht ab; über eine schwache Funkstrecke dauern 25 MiB gut 17 min.
 */
export const DOWNLOAD_STALL_TIMEOUT_MS = 60_000;

interface BlobAbrufOptionen {
  /** Frist bis zur Antwort (Status und Köpfe). Default 15 s wie ein Abruf. */
  kopfFristMs?: number;
  /** Bricht zusätzlich jederzeit ab (Query verlassen, Einsatzwechsel). */
  signal?: AbortSignal;
  cache?: RequestCache;
  /**
   * Prüft die Antwort, bevor der Rumpf als Datei gelesen wird, und wirft bei einer Absage (der
   * Fehlerrumpf liegt dann noch ungelesen in `res`). Läuft schon unter der Frist je Portion.
   */
  pruefe?: (res: Response) => void | Promise<void>;
}

/**
 * Lädt eine Datei (same-origin, mit Cookies) als `Blob` OHNE feste Gesamtdauer (LLH-2342): bis
 * zur Antwort gilt `kopfFristMs`, danach wird der Rumpf als Stream gelesen und jede neue Portion
 * setzt die Frist von {@link DOWNLOAD_STALL_TIMEOUT_MS} zurück — das Gegenstück zu
 * {@link apiUploadMitFortschritt} (LLH-2221). Eine abgelaufene Frist bricht mit einem
 * `TimeoutError` ab, `signal` mit seinem Grund; beides wirft wie `fetch` selbst, die Einordnung
 * (etwa {@link NetzFehler}) bleibt beim Aufrufer. `Blob.type` ist der `Content-Type` der Antwort.
 */
export async function ladeBlob(
  pfad: string,
  optionen: BlobAbrufOptionen = {},
): Promise<{ res: Response; datei: Blob }> {
  const ctrl = new AbortController();
  // Wer zuerst abbricht, gewinnt; `abgebrochen` lässt auch ein `fetch` oder `pruefe` los, das
  // nicht am Signal hängt.
  const abgebrochen = new Promise<never>((_ok, fehler) =>
    ctrl.signal.addEventListener('abort', () => fehler(ctrl.signal.reason), { once: true }),
  );
  abgebrochen.catch(() => undefined);
  let frist: ReturnType<typeof setTimeout> | undefined;
  const setzeFrist = (ms: number) => {
    clearTimeout(frist);
    frist = setTimeout(
      () => ctrl.abort(new DOMException('Download ohne Fortschritt', 'TimeoutError')),
      ms,
    );
  };
  const aussen = optionen.signal;
  const vonAussen = () => ctrl.abort(aussen?.reason);
  if (aussen?.aborted) vonAussen();
  else aussen?.addEventListener('abort', vonAussen, { once: true });

  try {
    setzeFrist(optionen.kopfFristMs ?? 15_000);
    const res = await Promise.race([
      fetch(pfad, {
        credentials: 'same-origin',
        ...(optionen.cache ? { cache: optionen.cache } : {}),
        signal: ctrl.signal,
      }),
      abgebrochen,
    ]);
    setzeFrist(DOWNLOAD_STALL_TIMEOUT_MS);
    try {
      await Promise.race([optionen.pruefe?.(res), abgebrochen]);
    } catch (e) {
      // Eine Absage liest den Rumpf nicht (ganz): die Verbindung sofort freigeben.
      if (!res.bodyUsed) res.body?.cancel().catch(() => undefined);
      throw e;
    }
    const typ = res.headers.get('Content-Type') ?? '';
    const leser = res.body?.getReader();
    if (!leser) return { res, datei: new Blob([], { type: typ }) };
    // Ein Hörer für den ganzen Rumpf statt eines `Promise.race` je Portion (das hinge an
    // `abgebrochen` je Portion einen Handler an, bei 25 MiB in kleinen Portionen tausende).
    // `cancel` beendet ein hängendes `read()` mit `done`; das Signal entscheidet dann, dass es ein
    // Abbruch war und kein Ende.
    const lesenAbbrechen = () => leser.cancel(ctrl.signal.reason).catch(() => undefined);
    ctrl.signal.addEventListener('abort', lesenAbbrechen, { once: true });
    const teile: Uint8Array[] = [];
    try {
      for (;;) {
        if (ctrl.signal.aborted) throw ctrl.signal.reason;
        const { done, value } = await leser.read();
        if (ctrl.signal.aborted) throw ctrl.signal.reason;
        if (done) break;
        if (value.byteLength > 0) {
          teile.push(value);
          setzeFrist(DOWNLOAD_STALL_TIMEOUT_MS);
        }
      }
    } catch (e) {
      leser.cancel(e).catch(() => undefined);
      throw ctrl.signal.aborted ? ctrl.signal.reason : e;
    } finally {
      ctrl.signal.removeEventListener('abort', lesenAbbrechen);
    }
    return { res, datei: new Blob(teile as BlobPart[], { type: typ }) };
  } finally {
    clearTimeout(frist);
    aussen?.removeEventListener('abort', vonAussen);
  }
}

export interface UploadOptionen {
  /** Abbruch nach dieser Zeit. Default 15 s; große Dateien mit AV-Scan brauchen mehr. */
  timeoutMs?: number;
  /** Default `POST`; `PUT` für eine Route, die genau eine Datei ersetzt (UHS-Plan, LFH-999). */
  methode?: 'POST' | 'PUT';
}

/** Lädt Dateien per multipart/form-data hoch. Setzt KEINEN Content-Type-Header,
 *  damit der Browser die Multipart-Boundary selbst bestimmt. Fehler werden wie bei
 *  apiSend/apiGet als {@link ApiError} geworfen. */
export async function apiUpload<T>(
  pfad: string,
  formData: FormData,
  optionen: UploadOptionen = {},
): Promise<T> {
  const ohneNetz = geraetOhneNetz();
  try {
    const res = await fetch(pfad, {
      method: optionen.methode ?? 'POST',
      credentials: 'same-origin',
      headers: oderNichts(schreibKoepfe()),
      body: formData,
      signal: AbortSignal.timeout(optionen.timeoutMs ?? 15_000),
    });
    merkeServerzeit(res);
    if (!res.ok) return fehlerWerfen(res, false);
    return (await res.json()) as T;
  } catch (e) {
    schreibNetzFehlerWerfen(e, ohneNetz, false);
  }
}

/**
 * Stand einer Übertragung (LFH-654): `senden` mit dem Anteil der übertragenen Bytes (0…1, `null`,
 * wenn der Browser die Gesamtgröße nicht kennt), danach `pruefen` — das letzte Byte ist beim
 * Server, die Antwort (Virenscan, Speichern) steht noch aus.
 */
export type UploadFortschritt = { phase: 'senden'; anteil: number | null } | { phase: 'pruefen' };

export interface UploadMitFortschrittOptionen extends UploadOptionen {
  /**
   * Hier die Frist für die Antwort NACH dem letzten Byte (Virenscan, Speichern), nicht für den
   * ganzen Upload (LLH-2221). Default 15 s.
   */
  timeoutMs?: number;
  onFortschritt?: (stand: UploadFortschritt) => void;
  /**
   * Upload ohne Sitzung mit einem Code als `Authorization: Bearer` (Dokumenten-Eingang für
   * Externe, LLH-2292): ohne Schreibköpfe der Sitzung, und eine 401 meldet keine abgelaufene
   * Anmeldung (`ohneSitzung`).
   */
  bearer?: string;
}

/**
 * So lange darf ein Upload beim Senden ohne neues Byte bleiben (LLH-2221). Gleich dem
 * Durchsatzfenster des Servers (`DURCHSATZ_FENSTER` in `crates/lifeline-fachmodule/src/transfer.rs`): der Client ist nie
 * strenger als der Server, über den Mindestdurchsatz entscheidet allein der Server (408).
 */
export const UPLOAD_STALL_TIMEOUT_MS = 60_000;

/** Status, deren `Response` keinen Body tragen darf. */
const OHNE_BODY = new Set([204, 205, 304]);

/**
 * Upload mit Byte-Fortschritt (LFH-654) über `XMLHttpRequest`: `fetch` meldet keinen
 * Upload-Fortschritt, ein Stream-Body (`duplex: 'half'`) fehlt in Safari/iOS. Köpfe, Cookie und
 * Fehlerformat wie {@link apiUpload} — eine Nicht-2xx-Antwort läuft durch dasselbe
 * `fehlerWerfen`. Darüber laden Dokumentenablage, ETB- und Erfassungs-Anhänge (Schaden, Tier,
 * UHS, Person; LFH-878), Kartenhintergründe und Chat-Anhänge (LFH-1021); `apiUpload` trägt nur
 * noch das kleine Organisationslogo.
 *
 * Eine feste Gesamtdauer gibt es nicht (LLH-2221): Solange Bytes fließen, darf das Senden über
 * eine schwache Funkstrecke beliebig lange dauern. Abgebrochen wird beim Senden nach
 * {@link UPLOAD_STALL_TIMEOUT_MS} ohne neues Byte, nach dem letzten Byte nach `timeoutMs` ohne
 * Antwort.
 *
 * Bricht die Leitung ab oder läuft eine Frist ab, entscheidet die Phase: vor dem letzten Byte
 * {@link NetzFehler} („nicht abgeschickt“), danach {@link AusgangUnbekannt}.
 */
export function apiUploadMitFortschritt<T>(
  pfad: string,
  formData: FormData,
  optionen: UploadMitFortschrittOptionen = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let uebertragen = false;
    let gesendetBytes = 0;
    // Eine Frist statt `xhr.timeout`: dessen Uhr läuft ab dem Start, nicht ab dem letzten Byte.
    // Läuft sie ab, meldet `abort` den Abbruch über denselben Weg wie ein Leitungsfehler.
    let frist: ReturnType<typeof setTimeout> | undefined;
    const setzeFrist = (ms: number) => {
      clearTimeout(frist);
      frist = setTimeout(() => xhr.abort(), ms);
    };
    xhr.open(optionen.methode ?? 'POST', pfad);
    xhr.withCredentials = optionen.bearer == null;
    xhr.timeout = 0;
    if (optionen.bearer != null) {
      xhr.setRequestHeader('Authorization', `Bearer ${optionen.bearer}`);
    } else {
      for (const [name, wert] of Object.entries(schreibKoepfe())) xhr.setRequestHeader(name, wert);
    }

    xhr.upload.addEventListener('progress', (e) => {
      if (!uebertragen && e.loaded > gesendetBytes) {
        gesendetBytes = e.loaded;
        setzeFrist(UPLOAD_STALL_TIMEOUT_MS);
      }
      const anteil = e.lengthComputable && e.total > 0 ? e.loaded / e.total : null;
      optionen.onFortschritt?.({ phase: 'senden', anteil });
    });
    xhr.upload.addEventListener('load', () => {
      uebertragen = true;
      setzeFrist(optionen.timeoutMs ?? 15_000);
      optionen.onFortschritt?.({ phase: 'pruefen' });
    });

    const leitungWeg = () => {
      clearTimeout(frist);
      reject(uebertragen ? new AusgangUnbekannt() : new NetzFehler());
    };
    xhr.addEventListener('error', leitungWeg);
    xhr.addEventListener('timeout', leitungWeg);
    xhr.addEventListener('abort', leitungWeg);
    xhr.addEventListener('load', () => {
      clearTimeout(frist);
      // Status 0 nach `load` gibt es nur ohne Antwort (z. B. CORS-Abbruch) — Leitung, nicht Server.
      if (xhr.status === 0) return leitungWeg();
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve((xhr.responseText.length === 0 ? undefined : JSON.parse(xhr.responseText)) as T);
        } catch (e) {
          reject(e);
        }
        return;
      }
      const body = OHNE_BODY.has(xhr.status) ? null : xhr.responseText;
      fehlerWerfen(
        new Response(body, { status: xhr.status }),
        false,
        optionen.bearer != null,
      ).catch(reject);
    });

    setzeFrist(UPLOAD_STALL_TIMEOUT_MS);
    xhr.send(formData);
  });
}

export async function apiSend<T>(
  pfad: string,
  methode: HttpMethode,
  body?: unknown,
  optionen: ApiSendOptionen = {},
): Promise<T> {
  const ohneNetz = geraetOhneNetz();
  try {
    const headers: Record<string, string> = methode === 'GET' ? {} : schreibKoepfe();
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (optionen.offlineQueueBenutzerId != null) {
      headers[OFFLINE_QUEUE_BENUTZER_HEADER] = String(optionen.offlineQueueBenutzerId);
    }
    if (optionen.offlineQueueInstanz) {
      headers[OFFLINE_QUEUE_INSTANZ_HEADER] = optionen.offlineQueueInstanz;
    }
    Object.assign(headers, optionen.koepfe);
    const res = await fetch(pfad, {
      method: methode,
      credentials: 'same-origin',
      headers: oderNichts(headers),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(optionen.fristMs ?? 15_000),
    });
    merkeServerzeit(res);
    if (!res.ok) return fehlerWerfen(res, lese403Pruefen(methode, pfad));
    // Leerer Body: nicht nur 204, sondern auch 200/201 ohne Json (z. B. WebAuthn-Finish). Aufrufer
    // solcher Endpunkte MÜSSEN T = void verwenden, nur dann ist der Cast sicher; `res.json()`
    // würfe auf leerem Body einen SyntaxError.
    const text = await res.text();
    if (text.length === 0) return undefined as T;
    const daten: unknown = JSON.parse(text);
    // Am Spiegel wird eine Erfassung zum Antrag (LLH-1492, 202): Antragsliste und Hinweisband
    // gleichen ab, gleich ob die Erfassung direkt oder aus der Warteschlange kam.
    if (res.status === 202) dispatchAntragIfAngenommen(pfad, daten);
    return daten as T;
  } catch (e) {
    // Ein verlorener Abruf richtet nichts an; nur Schreibwege unterscheiden (LLH-2696).
    if (methode === 'GET') netzFehlerWerfen(e);
    schreibNetzFehlerWerfen(e, ohneNetz, mitClientId(body));
  }
}

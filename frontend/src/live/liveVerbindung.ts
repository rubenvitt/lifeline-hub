import { SITZUNG_WIEDERHERGESTELLT, meldeSitzungAbgelaufen } from '../auth/sitzungsEvent';
import { GATEWAY_NICHT_ERREICHBAR, beiServerBeleg } from '../offline/verbindung';

/**
 * Verbindungsstatus des Live-Feeds, gemeldet per window-CustomEvent `lfh:live-status`, damit
 * die Hooks render-state-frei und bei EINER EventSource bleiben. Es ist immer höchstens ein
 * Strom offen (Einsatz-Strom oder Org-Strom, LFH-734), der Status ist also eindeutig.
 */
export type LiveVerbindungsStatus = 'idle' | 'open' | 'connecting' | 'lost';

/** Exponentieller Backoff (ms) für den manuellen Reconnect, wenn der Browser aufgibt
    (readyState CLOSED) und die Session noch gültig ist. Jede Stufe bekommt einen Zufallsaufschlag
    bis {@link RECONNECT_STREUUNG}, damit Tabs nach einem Neustart verteilt zurückkommen (LFH-922). */
const RECONNECT_BACKOFF_MS = [1000, 3000, 10000, 30000];
const RECONNECT_STREUUNG = 0.5;

/**
 * Mindestabstand zum letzten Verbindungsversuch, wenn ein Beleg des Servers den Rückzug abkürzt:
 * Ein Server, der beim Neustart schwankt, bekommt keine Versuche im Takt der Abrufe. Jeder
 * vorgezogene Versuch verdoppelt ihn bis {@link SOFORT_HOECHSTABSTAND_MS}: Kommt der Server nach
 * kurzem Schwanken zurück, steht der Strom bald wieder.
 */
export const SOFORT_MINDESTABSTAND_MS = 5000;
const SOFORT_HOECHSTABSTAND_MS = 20_000;
/** Kam so lange kein Beleg, war der Server weg und schwankte nicht: Der Abstand beginnt von vorn. */
const STILLE_MS = 30_000;

/**
 * Schonfrist, bevor ein Neuverbinden des Browsers als „wird aufgebaut“ sichtbar wird
 * (LFH-922, design.md D5), ebenso ein Aufbau, der weder öffnet noch scheitert. Liegt über dem
 * längsten `retry:` des Servers (5 s, LFH-920) plus Verbindungsaufbau: das planmäßige Ende eines
 * Stroms und ein kurzer Funkabriss bleiben so unsichtbar. „Unterbrochen“ (der Browser gibt auf)
 * erscheint weiter sofort.
 */
export const WIEDERAUFBAU_SCHONFRIST_MS = 8000;

/**
 * Aufbaufrist (LLH-2677): Gibt ein Versuch so lange gar kein Zeichen, weder `open` noch `error`,
 * hängt er (puffernder Proxy, zu viele Verbindungen des Browsers über HTTP/1.1). Dann wird er
 * geschlossen und läuft über den Rückzug wie ein aufgegebener Strom. Jeder `error` startet die
 * Frist neu: Ein Browser, der sich selbst neu verbindet, arbeitet und hängt nicht.
 *
 * Gegen die Schleife auf einer langsamen Leitung verdoppelt sich die Frist mit jedem Hänger in
 * Folge bis {@link AUFBAU_FRIST_HOECHST_MS} und ist nie kürzer als das Doppelte des längsten
 * Aufbaus, der auf dieser Seite schon glückte. Ein `open` setzt die Stufe zurück.
 */
export const AUFBAU_FRIST_MS = 20_000;
export const AUFBAU_FRIST_HOECHST_MS = 120_000;

/**
 * Lebenszeichen des Servers (LLH-1935): Einsatz- und Org-Strom senden es alle 15 s
 * (`HEARTBEAT_INTERVAL` in `crates/lifeline-einsatz/src/live/strom.rs`). Trifft nach dem `open` einer Verbindung so lange
 * KEIN Ereignis ein (drei verpasste Schläge), gilt die Leitung als stumm, etwa ein halboffenes
 * TCP im Funkloch, das der Browser nicht bemerkt: `connecting` sofort, Neuaufbau mit Vollabgleich
 * (`openspec/changes/archive/2026-11-17-l39v43md-sse-herzschlag/design.md`, D3).
 */
export const HEARTBEAT_EVENT = 'heartbeat';
export const HEARTBEAT_TIMEOUT_MS = 45_000;

/** Je offener Verbindung ihr Zugang für {@link pausiereLiveStroeme} (LFH-1105). */
const pausierbare = new Set<() => (() => void) | null>();

/**
 * Schließt jeden offenen Live-Strom SOFORT (synchron) und liefert die Fortsetzung, oder `null`,
 * wenn keiner offen war. Für den Druck in Safari (LFH-1105, `components/druck/druckDialog.ts`):
 * eine offene `EventSource` hält dort `window.print()` zurück.
 *
 * Die Fortsetzung baut eine NEUE Verbindung auf (ohne `Last-Event-ID`): sie gleicht ab wie jeder
 * Neuaufbau (`beiWiederaufbau`), verpasste Ereignisse gehen so nicht verloren. Status wird beim
 * Pausieren keiner gemeldet, die Pause dauert nur den Druckdialog.
 */
export function pausiereLiveStroeme(): (() => void) | null {
  const fortsetzungen = [...pausierbare].flatMap((pausieren) => pausieren() ?? []);
  if (fortsetzungen.length === 0) return null;
  let fortgesetzt = false;
  return () => {
    if (fortgesetzt) return;
    fortgesetzt = true;
    fortsetzungen.forEach((fortsetzen) => fortsetzen());
  };
}

export interface LiveVerbindungOptionen {
  url: string;
  /** Ereignisname → Handler; angehängt an jede (auch jede neu aufgebaute) EventSource. */
  listeners: readonly (readonly [string, EventListener])[];
  /**
   * Läuft nach dem `open` einer neuen Verbindung (manueller Neuaufbau nach CLOSED): sie hat keine
   * `Last-Event-ID`, verpasste Ereignisse sind möglich, also Vollabgleich wie bei `lagged`, ohne Ton.
   */
  beiWiederaufbau: () => void;
  /**
   * Läuft, wenn der Browser dieselbe `EventSource` neu verbunden hat (LFH-922, design.md D3). Er
   * schickt die zuletzt bekannte `Last-Event-ID`, der Server liefert nach oder meldet `lagged`.
   * Vorgabe: {@link beiWiederaufbau}.
   */
  beiNachlieferung?: () => void;
  /**
   * Ereignis, mit dem der Server die Position des Stroms meldet (Einsatz-Strom: `position`,
   * LFH-922). Ist es gesetzt, gilt {@link beiNachlieferung} nur, wenn die Quelle ihre Position
   * erhalten hat: sonst kennt der Browser keine `Last-Event-ID` (Abriss vor der Position), und
   * der Neuaufbau gleicht ab wie eine neue Verbindung.
   */
  positionsEreignis?: string;
  /**
   * Läuft nur beim ersten `open`. Beim Wechsel zwischen Einsatz- und Org-Strom (LFH-734) kann
   * ein Org-Ereignis zwischen beiden Verbindungen verloren gehen; der neue Strom gleicht deshalb
   * gleich zu Beginn die Org-Keys ab (`openspec/changes/archive/2026-10-01-lfh-734-org-live-ereignis/design.md`, D4).
   * `nachFehlversuch`: vor diesem `open` scheiterte ein Versuch, oder er dauerte länger als die
   * Schonfrist; es lag also Zeit dazwischen (LLH-1839, `merkeOrgStand`).
   */
  beimErstenOpen?: (nachFehlversuch: boolean) => void;
  /**
   * Läuft bei jedem Ereignis der offenen Quelle, auch beim Herzschlag, den sonst niemand sieht: der
   * Server antwortet (`live/erholung.ts`).
   */
  beiLebenszeichen?: () => void;
  /**
   * Nach einem CLOSED-Fehler bei gültiger Sitzung: ist das Ziel endgültig weg (LFH-732, etwa ein
   * gelöschter Einsatz)? Dann kein Reconnect, Status `idle` statt `lost` und `beiEndzustand`.
   */
  istEndzustand?: () => Promise<boolean>;
  beiEndzustand?: () => void;
}

/**
 * Öffnet EINE Live-Verbindung samt sichtbarem Fehlerpfad und liefert die Aufräumfunktion.
 * Gemeinsamer Bau für den Einsatz-Strom und den Org-Strom (LFH-734).
 *
 * - `ersterOpen` ist lokal in diesem Aufruf (im Effekt, kein useRef), sonst hielte ein
 *   StrictMode-Doppelmount den Erst-Open des zweiten Mounts für einen Reconnect.
 * - `onerror` bei CONNECTING → der Browser reconnectet selbst, `connecting` erst nach der
 *   {@link WIEDERAUFBAU_SCHONFRIST_MS}; bei CLOSED hat er aufgegeben (typisch 401) → sofort
 *   `lost`, Auth proben, dann Login-Flow (401) oder manueller Reconnect per Backoff.
 * - Wartet sie nach CLOSED im Backoff und belegt ein gelungener Abruf den Server
 *   (`offline/verbindung.ts`), verbindet sie sofort statt nach bis zu 45 s, einmal je Ausfall:
 *   Scheitert nur der Strom, gilt danach wieder der Backoff; sonst triebe jeder Abruf einen
 *   Versuch. Den Ausfall meldet ein gescheiterter Abruf oder die eigene Probe, denn auf einer
 *   ruhigen Seite fragt sonst niemand. Der Abstand zum letzten Versuch beginnt bei
 *   {@link SOFORT_MINDESTABSTAND_MS} und wächst mit jedem Vorzug bis
 *   {@link SOFORT_HOECHSTABSTAND_MS}, bis ein Strom seinen ersten Herzschlag brachte oder der Server
 *   lange schwieg.
 * - Beim Aufräumen meldet sie `idle`: die Betriebszeile bleibt global gemountet, und ohne `idle`
 *   stünde ein früheres `lost` nach dem Verlassen des Stroms weiter da.
 * - Ab dem `open` wacht {@link HEARTBEAT_TIMEOUT_MS} über die Leitung (LLH-1935): jedes Ereignis
 *   der Quelle setzt die Wache zurück, Stille baut neu auf. Vor dem ersten `open` wacht sie nicht;
 *   nach `onerror` übernimmt der Neuaufbau des Browsers.
 * - Öffnet ein Aufbau nicht innerhalb der Schonfrist, meldet er `connecting`: Ein Proxy, der puffert,
 *   oder zu viele Verbindungen des Browsers lösen weder `open` noch `error` aus, und `idle` hieße
 *   für die Alarmzeile Ruhe. `lost` bleibt dabei stehen.
 * - Gibt ein Aufbau innerhalb der {@link AUFBAU_FRIST_MS} gar kein Zeichen, schließt sie ihn und
 *   geht den Weg nach CLOSED (Probe, Backoff, Vorzug durch einen Beleg), ohne neuen Status
 *   (LLH-2677). Die Frist wächst mit jedem Hänger und lernt den längsten geglückten Aufbau: eine
 *   langsame Leitung wird nicht immer wieder abgebrochen.
 */
export function oeffneLiveVerbindung(opt: LiveVerbindungOptionen): () => void {
  let isGetrennt = false;
  const meldeStatus = (status: LiveVerbindungsStatus) => {
    isGetrennt = status === 'lost';
    window.dispatchEvent(new CustomEvent('lfh:live-status', { detail: { status } }));
  };

  let ersterOpen = true;
  // Scheiterte vor dem ersten `open` ein Versuch oder dauerte er länger als die Schonfrist, lag Zeit
  // dazwischen: Was die Seite inzwischen geladen hat, kann Ereignisse verpasst haben (LLH-1839).
  let fehlversuchVorOpen = false;
  let abgebrochen = false;
  let backoffStufe = 0;
  let backoffTimer: ReturnType<typeof setTimeout> | null = null;
  let schonfristTimer: ReturnType<typeof setTimeout> | null = null;
  let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
  // Abläufe der Wache in Folge, deren Quelle seit dem `open` kein einziges Ereignis lieferte
  // (design.md D6): ab dem zweiten wartet der Neuaufbau gestaffelt.
  let silentStreak = 0;
  let aktuelle: EventSource | null = null;
  let letzterVersuch = -Infinity;
  /** Ende des laufenden Backoffs nach CLOSED. Die Staffel der Wache zählt nicht: ihr Weg öffnet. */
  let backoffEnde: number | null = null;
  /**
   * Beleg des Servers seit dem Abriss: einer zählt je Ausfall, der nächste nach einem `open` oder
   * einem gemeldeten Verbindungsfehler.
   */
  let beleg: 'offen' | 'gemeldet' | 'verbraucht' = 'offen';
  let letzterBeleg = -Infinity;
  /** Vorgezogene Versuche seit dem letzten stabilen Strom; jeder verdoppelt den Abstand. */
  let vorzuege = 0;
  /** Hört nach einer 401 auf die Wiederherstellung der Sitzung (LLH-1770); `null` sonst. */
  let wiederherstellungAbmelden: (() => void) | null = null;
  let aufbauTimer: ReturnType<typeof setTimeout> | null = null;
  /** Abgebrochene Aufbauten in Folge; jeder verdoppelt die nächste Aufbaufrist. */
  let haenger = 0;
  /** Längster Aufbau dieser Leitung, der glückte (ms); die Frist bleibt doppelt so lang. */
  let laengsterAufbau = 0;

  const schonfristBeenden = () => {
    if (schonfristTimer) clearTimeout(schonfristTimer);
    schonfristTimer = null;
  };
  /** Eine laufende Frist verlängert sich nicht. */
  const schonfristStarten = () => {
    schonfristTimer ??= setTimeout(() => {
      schonfristTimer = null;
      if (ersterOpen) fehlversuchVorOpen = true;
      meldeStatus('connecting');
    }, WIEDERAUFBAU_SCHONFRIST_MS);
  };

  const stopWatchdog = () => {
    if (watchdogTimer) clearTimeout(watchdogTimer);
    watchdogTimer = null;
  };

  const aufbaufristBeenden = () => {
    if (aufbauTimer) clearTimeout(aufbauTimer);
    aufbauTimer = null;
  };
  const aufbaufrist = () =>
    Math.min(
      Math.max(AUFBAU_FRIST_MS * 2 ** haenger, 2 * laengsterAufbau),
      AUFBAU_FRIST_HOECHST_MS,
    );

  const probeUndReconnect = async (tote: EventSource) => {
    if (abgebrochen) return;
    let sessionGueltig = true;
    let isServerWeg: boolean;
    try {
      const res = await fetch('/api/auth/me', {
        credentials: 'same-origin',
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401) sessionGueltig = false;
      // Auch die eigene 503 (Lastabwurf, `crates/lifeline-einsatz/src/zulassung.rs`) gibt den Vorzug wieder frei. Das
      // kostet höchstens einen Versuch mehr, und den bremst der Abstand.
      isServerWeg = GATEWAY_NICHT_ERREICHBAR.has(res.status);
    } catch {
      // Netzfehler bei der Probe → wie gültige Session behandeln und per Backoff weiter versuchen.
      isServerWeg = true;
    }
    if (abgebrochen) return;
    // Der verbrauchte Beleg stammte von vor dem Ausfall; der erste danach zählt wieder. Ein Beleg,
    // der während der Probe kam, bleibt gemeldet.
    if (isServerWeg && beleg === 'verbraucht') beleg = 'offen';
    if (!sessionGueltig) {
      // Session abgelaufen → die Sitzungswache übernimmt (ein 401-Pfad für SSE und HTTP).
      meldeSitzungAbgelaufen();
      // Meldet sich dieselbe Person im Dialog wieder an, bleibt die Seite montiert und baut
      // nichts neu auf (LLH-1770): die Leitung tut es selbst, mit Abgleich wie jeder Neuaufbau.
      const beiWiederherstellung = () => {
        wiederherstellungAbmelden?.();
        if (abgebrochen) return;
        tote.close();
        backoffStufe = 0;
        verbinde();
      };
      window.addEventListener(SITZUNG_WIEDERHERGESTELLT, beiWiederherstellung);
      wiederherstellungAbmelden = () => {
        window.removeEventListener(SITZUNG_WIEDERHERGESTELLT, beiWiederherstellung);
        wiederherstellungAbmelden = null;
      };
      return;
    }
    if (opt.istEndzustand) {
      const weg = await opt.istEndzustand();
      if (abgebrochen) return;
      if (weg) {
        tote.close();
        // `idle` statt `lost`: die Seite sagt den Fehler, die Betriebszeile soll keine
        // unterbrochene Leitung danebenstellen (LFH-331 · B3).
        meldeStatus('idle');
        opt.beiEndzustand?.();
        return;
      }
    }
    tote.close();
    const basis = RECONNECT_BACKOFF_MS[Math.min(backoffStufe, RECONNECT_BACKOFF_MS.length - 1)];
    const wartezeit = Math.round(basis * (1 + Math.random() * RECONNECT_STREUUNG));
    backoffStufe += 1;
    backoffTimer = setTimeout(verbinde, wartezeit);
    backoffEnde = performance.now() + wartezeit;
    belegEinloesen();
  };

  /** Zieht den nächsten Versuch vor, wenn ein Beleg vorliegt und der Backoff läuft. */
  const belegEinloesen = () => {
    if (beleg !== 'gemeldet' || backoffEnde === null) return;
    const abstand = Math.min(SOFORT_MINDESTABSTAND_MS * 2 ** vorzuege, SOFORT_HOECHSTABSTAND_MS);
    const frueh = Math.max(performance.now(), letzterVersuch + abstand);
    if (frueh >= backoffEnde) {
      // Der Backoff ist ohnehin kürzer: Der Beleg bleibt für einen späteren, längeren.
      beleg = 'offen';
      return;
    }
    beleg = 'verbraucht';
    if (backoffTimer) clearTimeout(backoffTimer);
    backoffTimer = setTimeout(() => {
      // Erst hier gezählt: Weitere Belege bis dahin planen denselben Zeitpunkt noch einmal.
      vorzuege += 1;
      verbinde();
    }, frueh - performance.now());
  };
  const belegAbmelden = beiServerBeleg((erreichbar) => {
    if (erreichbar) {
      if (performance.now() - letzterBeleg >= STILLE_MS) vorzuege = 0;
      letzterBeleg = performance.now();
    }
    if (!erreichbar) beleg = 'offen';
    else if (beleg === 'offen' && aktuelle?.readyState === EventSource.CLOSED) {
      beleg = 'gemeldet';
      belegEinloesen();
    }
  });

  const verbinde = () => {
    const quelle = new EventSource(opt.url);
    aktuelle = quelle;
    letzterVersuch = performance.now();
    backoffEnde = null;
    if (beleg === 'gemeldet') beleg = 'offen';
    if (!isGetrennt) schonfristStarten();
    // Beginn des laufenden Aufbaus: das Anlegen oder der letzte `error` vor dem Neuaufbau des Browsers.
    let aufbauBeginn = performance.now();
    const aufbaufristStarten = () => {
      aufbaufristBeenden();
      aufbauBeginn = performance.now();
      aufbauTimer = setTimeout(() => {
        aufbauTimer = null;
        if (abgebrochen || aktuelle !== quelle) return;
        // Kein Zeichen in der Frist: schließen und über den Rückzug neu versuchen. `aktuelle` bleibt
        // die geschlossene Quelle, damit ein Beleg des Servers den Versuch vorziehen kann. Die
        // Anzeige bleibt, wie sie ist: „wird aufgebaut“ meldete die kürzere Schonfrist schon, ein
        // „unterbrochen“ von vorher bleibt stehen. Gescheitert ist nichts, gestanden hat nichts.
        haenger += 1;
        if (ersterOpen) fehlversuchVorOpen = true;
        schonfristBeenden();
        trenne(quelle);
        void probeUndReconnect(quelle);
      }, aufbaufrist());
    };
    aufbaufristStarten();
    // Hat DIESE Quelle schon einmal geöffnet? Dann ist der nächste `open` ein Neuaufbau des
    // Browsers mit `Last-Event-ID`, kein neuer Strom.
    let quelleWarOffen = false;
    let positionBekannt = false;
    const positionErhalten = () => {
      positionBekannt = true;
    };
    // Die Wache: eine stumme Leitung wird geschlossen und neu aufgebaut. Die neue Quelle hat keine
    // `Last-Event-ID`, ihr `open` gleicht deshalb voll ab (`beiWiederaufbau`).
    let delivered = false;
    const startWatchdog = () => {
      stopWatchdog();
      watchdogTimer = setTimeout(() => {
        watchdogTimer = null;
        if (abgebrochen || aktuelle !== quelle) return;
        schonfristBeenden();
        meldeStatus('connecting');
        aktuelle = null;
        trenne(quelle);
        // Ein Weg, der öffnet, aber nie liefert (puffernder Proxy), soll nicht alle 45 s voll
        // abgleichen: ab dem zweiten stummen Ablauf in Folge gestaffelt warten (design.md D6).
        silentStreak = delivered ? 0 : silentStreak + 1;
        if (silentStreak < 2) {
          verbinde();
          return;
        }
        const basis =
          RECONNECT_BACKOFF_MS[Math.min(silentStreak - 2, RECONNECT_BACKOFF_MS.length - 1)];
        backoffTimer = setTimeout(
          () => {
            if (!abgebrochen) verbinde();
          },
          Math.round(basis * (1 + Math.random() * RECONNECT_STREUUNG)),
        );
      }, HEARTBEAT_TIMEOUT_MS);
    };
    // Jedes Ereignis zählt als Lebenszeichen, nicht nur `heartbeat`. Eine Wache läuft nur, solange
    // die Quelle offen ist; eine getrennte Quelle meldet nichts mehr, ihre Lauscher bleiben hängen.
    const resetWatchdog = () => {
      if (aktuelle !== quelle) return;
      delivered = true;
      if (watchdogTimer) startWatchdog();
      opt.beiLebenszeichen?.();
    };
    new Set([
      HEARTBEAT_EVENT,
      ...(opt.positionsEreignis ? [opt.positionsEreignis] : []),
      ...opt.listeners.map(([event]) => event),
    ]).forEach((event) => quelle.addEventListener(event, resetWatchdog));
    // Der erste Schlag kommt 15 s nach dem `open`: Der Strom ist stabil.
    quelle.addEventListener(HEARTBEAT_EVENT, () => {
      vorzuege = 0;
    });
    if (opt.positionsEreignis) quelle.addEventListener(opt.positionsEreignis, positionErhalten);
    opt.listeners.forEach(([event, handler]) => quelle.addEventListener(event, handler));
    quelle.onopen = () => {
      schonfristBeenden();
      aufbaufristBeenden();
      laengsterAufbau = Math.max(laengsterAufbau, performance.now() - aufbauBeginn);
      haenger = 0;
      startWatchdog();
      meldeStatus('open');
      backoffStufe = 0;
      beleg = 'offen';
      if (ersterOpen) {
        ersterOpen = false;
        opt.beimErstenOpen?.(fehlversuchVorOpen);
      } else if (quelleWarOffen && (!opt.positionsEreignis || positionBekannt)) {
        (opt.beiNachlieferung ?? opt.beiWiederaufbau)();
      } else {
        opt.beiWiederaufbau();
      }
      quelleWarOffen = true;
    };
    quelle.onerror = () => {
      stopWatchdog();
      if (ersterOpen) fehlversuchVorOpen = true;
      if (quelle.readyState === EventSource.CONNECTING) {
        // Browser reconnectet selbst; sichtbar erst, wenn es länger dauert.
        schonfristStarten();
        aufbaufristStarten();
      } else if (quelle.readyState === EventSource.CLOSED) {
        schonfristBeenden();
        aufbaufristBeenden();
        meldeStatus('lost');
        void probeUndReconnect(quelle);
      }
    };
  };

  const trenne = (quelle: EventSource) => {
    opt.listeners.forEach(([event, handler]) => quelle.removeEventListener(event, handler));
    quelle.onopen = null;
    quelle.onerror = null;
    quelle.close();
  };

  // Nur eine lebende Quelle wird pausiert. Nach CLOSED läuft schon Probe oder Backoff, die
  // Quelle lädt nicht mehr und hält den Druck nicht auf.
  const pausieren = () => {
    const quelle = aktuelle;
    if (!quelle || quelle.readyState === EventSource.CLOSED) return null;
    schonfristBeenden();
    aufbaufristBeenden();
    aktuelle = null;
    trenne(quelle);
    return () => {
      if (!abgebrochen && aktuelle === null) verbinde();
    };
  };
  pausierbare.add(pausieren);

  verbinde();

  return () => {
    abgebrochen = true;
    pausierbare.delete(pausieren);
    belegAbmelden();
    wiederherstellungAbmelden?.();
    if (backoffTimer) clearTimeout(backoffTimer);
    schonfristBeenden();
    aufbaufristBeenden();
    stopWatchdog();
    if (aktuelle) trenne(aktuelle);
    meldeStatus('idle');
  };
}

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUFBAU_FRIST_HOECHST_MS,
  AUFBAU_FRIST_MS,
  HEARTBEAT_TIMEOUT_MS,
  oeffneLiveVerbindung,
  pausiereLiveStroeme,
  SOFORT_MINDESTABSTAND_MS,
  WIEDERAUFBAU_SCHONFRIST_MS,
  type LiveVerbindungsStatus,
} from './liveVerbindung';
import {
  SITZUNG_ABGELAUFEN,
  meldeSitzungWiederhergestellt,
  sitzungsMeldungZuruecksetzen,
} from '../auth/sitzungsEvent';
import { meldeServerErreichbar, verbindungZuruecksetzenFuerTests } from '../offline/verbindung';

/** Zeichnet Verbindungen auf; `oeffne` spielt das `open` ein. */
class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instanzen: FakeEventSource[] = [];
  static offene(): FakeEventSource[] {
    return FakeEventSource.instanzen.filter((q) => q.readyState !== FakeEventSource.CLOSED);
  }
  readyState = FakeEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private lauscher: Record<string, EventListener[]> = {};
  constructor(readonly url: string) {
    FakeEventSource.instanzen.push(this);
  }
  addEventListener(typ: string, cb: EventListener) {
    (this.lauscher[typ] ??= []).push(cb);
  }
  removeEventListener(typ: string, cb: EventListener) {
    this.lauscher[typ] = (this.lauscher[typ] ?? []).filter((l) => l !== cb);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  oeffne() {
    this.readyState = FakeEventSource.OPEN;
    this.onopen?.();
  }
  /** Spielt ein Ereignis ein, wie es eine offene Quelle ihren Listenern meldet. */
  sende(typ: string, data = '{}') {
    (this.lauscher[typ] ?? []).forEach((cb) => cb(new MessageEvent(typ, { data })));
  }
  fehler(readyState: number) {
    this.readyState = readyState;
    this.onerror?.();
  }
}

/** Zeichnet die gemeldeten Zustände auf (`lfh:live-status`). */
const gemeldet: LiveVerbindungsStatus[] = [];
const statusMerken = (e: Event) =>
  gemeldet.push((e as CustomEvent<{ status: LiveVerbindungsStatus }>).detail.status);
window.addEventListener('lfh:live-status', statusMerken);

/** Der zuletzt gemeldete Zustand. */
const zuletzt = () => gemeldet[gemeldet.length - 1];

/** Räumt auch die Leitung eines roten Falls ab; sonst hörte sie in den nächsten weiter mit. */
let raeumeAuf: (() => void) | null = null;

afterEach(() => {
  raeumeAuf?.();
  raeumeAuf = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  FakeEventSource.instanzen = [];
  gemeldet.length = 0;
});

function verbinde(listeners: readonly (readonly [string, EventListener])[] = []) {
  vi.stubGlobal('EventSource', FakeEventSource);
  const beiWiederaufbau = vi.fn();
  const beimErstenOpen = vi.fn();
  const schliessen = oeffneLiveVerbindung({
    url: '/api/live',
    listeners,
    beiWiederaufbau,
    beimErstenOpen,
    positionsEreignis: 'position',
  });
  raeumeAuf = schliessen;
  return { schliessen, beiWiederaufbau, beimErstenOpen };
}

describe('Erst-Open nach Fehlversuch (LLH-1839)', () => {
  it('meldet dem Erst-Open, ob vorher ein Versuch scheiterte', () => {
    const { schliessen, beimErstenOpen } = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    expect(beimErstenOpen).toHaveBeenCalledWith(false);
    schliessen();
  });

  it('nach einem gescheiterten Versuch vor dem ersten open heißt es: es lag Zeit dazwischen', () => {
    const { schliessen, beimErstenOpen } = verbinde();
    const quelle = FakeEventSource.instanzen[0];
    quelle.fehler(FakeEventSource.CONNECTING);
    quelle.oeffne();
    expect(beimErstenOpen).toHaveBeenCalledWith(true);
    schliessen();
  });
});

describe('pausiereLiveStroeme (LFH-1105)', () => {
  it('liefert null, wenn kein Strom offen ist', () => {
    expect(pausiereLiveStroeme()).toBeNull();
  });

  it('schließt den offenen Strom synchron und baut ihn beim Fortsetzen neu auf, mit Abgleich', () => {
    const { schliessen, beiWiederaufbau, beimErstenOpen } = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    expect(beimErstenOpen).toHaveBeenCalledTimes(1);

    const fortsetzen = pausiereLiveStroeme();
    expect(FakeEventSource.offene()).toHaveLength(0);

    fortsetzen!();
    fortsetzen!();
    expect(FakeEventSource.instanzen).toHaveLength(2);
    expect(FakeEventSource.offene()).toHaveLength(1);
    FakeEventSource.instanzen[1].oeffne();
    // Neue Verbindung ohne `Last-Event-ID`: Vollabgleich wie jeder Neuaufbau.
    expect(beiWiederaufbau).toHaveBeenCalledTimes(1);
    schliessen();
  });

  it('baut nach dem Aufräumen während der Pause nichts mehr auf', () => {
    const { schliessen } = verbinde();
    const fortsetzen = pausiereLiveStroeme();
    schliessen();
    fortsetzen!();
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(pausiereLiveStroeme()).toBeNull();
  });

  it('lässt einen aufgegebenen Strom (CLOSED) liegen', () => {
    const { schliessen } = verbinde();
    FakeEventSource.instanzen[0].close();
    expect(pausiereLiveStroeme()).toBeNull();
    schliessen();
  });
});

// Spec `live-abgleich`, „Eine stumme Live-Leitung gilt als abgerissen“ (LLH-1935, Change
// `l39v43md-sse-herzschlag`, design.md D3).
describe('Wache gegen eine stumme Leitung (LLH-1935)', () => {
  it('meldet nach 45 s Stille sofort „connecting“ und baut eine neue Verbindung auf', () => {
    vi.useFakeTimers();
    const { schliessen, beiWiederaufbau, beimErstenOpen } = verbinde();
    const erste = FakeEventSource.instanzen[0];
    erste.oeffne();
    expect(beimErstenOpen).toHaveBeenCalledTimes(1);
    expect(HEARTBEAT_TIMEOUT_MS).toBe(45_000);

    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(zuletzt()).toBe('open');

    vi.advanceTimersByTime(1);
    expect(zuletzt()).toBe('connecting');
    expect(erste.readyState).toBe(FakeEventSource.CLOSED);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    expect(FakeEventSource.offene()).toHaveLength(1);

    FakeEventSource.instanzen[1].oeffne();
    expect(zuletzt()).toBe('open');
    // Die neue Verbindung hat keine `Last-Event-ID`: Vollabgleich, genau einmal.
    expect(beiWiederaufbau).toHaveBeenCalledTimes(1);
    expect(beimErstenOpen).toHaveBeenCalledTimes(1);
    schliessen();
  });

  it('hält die Leitung, solange Lebenszeichen, Position oder Fach-Ereignisse eintreffen', () => {
    vi.useFakeTimers();
    const etb = vi.fn();
    const { schliessen } = verbinde([['etb', etb]]);
    const quelle = FakeEventSource.instanzen[0];
    quelle.oeffne();
    const schritt = HEARTBEAT_TIMEOUT_MS - 1000;
    for (const typ of ['heartbeat', 'position', 'etb', 'heartbeat', 'heartbeat']) {
      vi.advanceTimersByTime(schritt);
      quelle.sende(typ);
    }
    expect(etb).toHaveBeenCalledTimes(1);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(gemeldet).not.toContain('connecting');

    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(zuletzt()).toBe('connecting');
    schliessen();
  });

  it('baut vor dem ersten „open“ nichts wegen Stille neu auf (Kaltstart)', () => {
    vi.useFakeTimers();
    const { schliessen } = verbinde();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS * 3);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    schliessen();
  });

  it('übergibt nach einem Fehler an den Neuaufbau des Browsers und wacht nach dessen „open“ wieder', () => {
    vi.useFakeTimers();
    const { schliessen } = verbinde();
    const quelle = FakeEventSource.instanzen[0];
    quelle.oeffne();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS - 1000);
    quelle.fehler(FakeEventSource.CONNECTING);
    // Bis kurz vor die Aufbaufrist (danach bricht sie ab, LLH-2677), über das Ende der Wache hinaus.
    vi.advanceTimersByTime(AUFBAU_FRIST_MS - 1);
    // Nur die Schonfrist des Browser-Neuaufbaus meldet sich, die Wache baut nichts eigenes auf.
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(gemeldet.filter((s) => s === 'connecting')).toHaveLength(1);

    quelle.oeffne();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    schliessen();
  });

  // design.md D6: ein Weg, der öffnet, aber nie liefert (puffernder Proxy), läuft nicht in eine
  // Schleife aus Neuaufbau und Vollabgleich alle 45 s.
  it('staffelt den Neuaufbau, solange neue Leitungen nie ein Ereignis liefern', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { schliessen } = verbinde();
    const ablaufen = (i: number) => {
      FakeEventSource.instanzen[i].oeffne();
      vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    };

    ablaufen(0);
    // Der erste stumme Ablauf baut sofort neu auf.
    expect(FakeEventSource.instanzen).toHaveLength(2);

    ablaufen(1);
    expect(zuletzt()).toBe('connecting');
    expect(FakeEventSource.instanzen).toHaveLength(2);
    vi.advanceTimersByTime(999);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instanzen).toHaveLength(3);

    ablaufen(2);
    // Gelungene Abrufe belegen den Server, nicht diesen Weg: Sie kürzen die Staffel nicht ab.
    meldeServerErreichbar(false);
    meldeServerErreichbar(true);
    vi.advanceTimersByTime(2999);
    expect(FakeEventSource.instanzen).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(FakeEventSource.instanzen).toHaveLength(4);

    // Liefert die Leitung wieder, beginnt die Staffel von vorn: der nächste Ablauf baut sofort neu auf.
    FakeEventSource.instanzen[3].oeffne();
    FakeEventSource.instanzen[3].sende('heartbeat');
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(FakeEventSource.instanzen).toHaveLength(5);
    schliessen();
  });

  it('baut nach dem Aufräumen während der gestaffelten Wartezeit nichts mehr auf', () => {
    vi.useFakeTimers();
    const { schliessen } = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    FakeEventSource.instanzen[1].oeffne();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    schliessen();
    vi.advanceTimersByTime(60_000);
    expect(FakeEventSource.instanzen).toHaveLength(2);
  });

  it('feuert nach dem Pausieren und nach dem Aufräumen nicht mehr', () => {
    vi.useFakeTimers();
    const { schliessen } = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    const fortsetzen = pausiereLiveStroeme();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS * 2);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(gemeldet).not.toContain('connecting');

    fortsetzen!();
    FakeEventSource.instanzen[1].oeffne();
    schliessen();
    vi.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS * 2);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    expect(gemeldet).not.toContain('connecting');
  });
});

// Ein puffernder Proxy oder zu viele Verbindungen des Browsers: weder `open` noch `error`.
describe('Aufbau, der nicht öffnet', () => {
  it('zählt nach der Schonfrist als unterbrochen, vorher blitzt nichts auf', () => {
    vi.useFakeTimers();
    const { schliessen, beimErstenOpen } = verbinde();
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS - 1);
    expect(gemeldet).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(gemeldet).toEqual(['connecting']);
    FakeEventSource.instanzen[0].oeffne();
    expect(zuletzt()).toBe('open');
    // Seit dem Laden der Seite lag Zeit dazwischen: Der Aufrufer gleicht voll ab.
    expect(beimErstenOpen).toHaveBeenCalledExactlyOnceWith(true);
    schliessen();
  });

  it('öffnet er rechtzeitig oder endet er vorher, meldet die Frist nichts nach', () => {
    vi.useFakeTimers();
    const { schliessen } = verbinde();
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS - 1);
    FakeEventSource.instanzen[0].oeffne();
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS);
    expect(gemeldet).toEqual(['open']);
    schliessen();

    gemeldet.length = 0;
    verbinde().schliessen();
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS * 2);
    expect(gemeldet).toEqual(['idle']);
  });

  it('gilt auch nach der Pause für den Druck; ein getrennter Strom bleibt „getrennt“', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
    );
    const { schliessen } = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    pausiereLiveStroeme()?.();
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS);
    expect(gemeldet).toEqual(['open', 'connecting']);

    FakeEventSource.instanzen[1].fehler(FakeEventSource.CLOSED);
    await vi.advanceTimersByTimeAsync(2000);
    expect(FakeEventSource.instanzen).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(WIEDERAUFBAU_SCHONFRIST_MS * 2);
    expect(zuletzt()).toBe('lost');
    schliessen();
  });
});

// Ein Aufbau ohne jedes Zeichen wird nach der Aufbaufrist abgebrochen und neu versucht (LLH-2677).
describe('Aufbaufrist gegen einen hängenden Aufbau (LLH-2677)', () => {
  afterEach(verbindungZuruecksetzenFuerTests);

  const juengste = () => FakeEventSource.instanzen[FakeEventSource.instanzen.length - 1];

  function haengend() {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 200 }))),
    );
    return verbinde();
  }

  it('bricht nach der Frist ab und erholt sich über den Rückzug, ohne Neuladen', async () => {
    const { schliessen, beimErstenOpen } = haengend();
    const erste = FakeEventSource.instanzen[0];
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS - 1);
    expect(erste.readyState).toBe(FakeEventSource.CONNECTING);
    expect(gemeldet).toEqual(['connecting']);
    await vi.advanceTimersByTimeAsync(1);
    expect(erste.readyState).toBe(FakeEventSource.CLOSED);
    // Die Sitzung wird geprüft, dann folgt der erste Schritt des Rückzugs.
    expect(fetch).toHaveBeenCalledWith('/api/auth/me', expect.anything());
    expect(FakeEventSource.instanzen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    // Gescheitert ist nichts, gestanden hat die Leitung nicht: weiter „wird aufgebaut“.
    expect(gemeldet).toEqual(['connecting']);
    juengste().oeffne();
    expect(zuletzt()).toBe('open');
    expect(beimErstenOpen).toHaveBeenCalledExactlyOnceWith(true);
    schliessen();
  });

  it('ein Beleg des Servers zieht den Versuch vor', async () => {
    const { schliessen } = haengend();
    // Drei Hänger in Folge: Der Rückzug steht bei 10 s.
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS + 1000);
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS * 2 + 3000);
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS * 4);
    expect(FakeEventSource.instanzen).toHaveLength(3);
    expect(juengste().readyState).toBe(FakeEventSource.CLOSED);
    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS);
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.instanzen).toHaveLength(4);
    schliessen();
  });

  it('bricht ein langsames erstes Öffnen über 8 s nicht ab', async () => {
    const { schliessen } = haengend();
    await vi.advanceTimersByTimeAsync(15_000);
    FakeEventSource.instanzen[0].oeffne();
    expect(gemeldet).toEqual(['connecting', 'open']);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
    schliessen();
  });

  it('die Frist wächst je Hänger in Folge bis zur Höchstfrist', async () => {
    const { schliessen } = haengend();
    const fristen: number[] = [];
    for (let i = 0; i < 5; i++) {
      const quelle = juengste();
      const anzahl = FakeEventSource.instanzen.length;
      let ms = 0;
      while (quelle.readyState !== FakeEventSource.CLOSED) {
        await vi.advanceTimersByTimeAsync(1000);
        ms += 1000;
      }
      fristen.push(ms);
      while (FakeEventSource.instanzen.length === anzahl) await vi.advanceTimersByTimeAsync(1000);
    }
    expect(fristen).toEqual([
      AUFBAU_FRIST_MS,
      AUFBAU_FRIST_MS * 2,
      AUFBAU_FRIST_MS * 4,
      AUFBAU_FRIST_HOECHST_MS,
      AUFBAU_FRIST_HOECHST_MS,
    ]);
    schliessen();
  });

  it('eine Leitung, die erst nach der Frist öffnet, landet nicht in einer Schleife', async () => {
    const { schliessen } = haengend();
    // Der Weg braucht 30 s bis zum `open`: Der erste Versuch fällt der Frist zum Opfer, der zweite steht.
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS + 1000);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(30_000);
    juengste().oeffne();
    // Der Strom endet planmäßig, der Browser baut neu auf und braucht wieder 30 s: Seit dem
    // gelungenen Aufbau gilt das Doppelte davon, die Stufe allein (20 s) bräche ab.
    juengste().fehler(FakeEventSource.CONNECTING);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(juengste().readyState).toBe(FakeEventSource.CONNECTING);
    juengste().oeffne();
    expect(FakeEventSource.instanzen).toHaveLength(2);
    expect(zuletzt()).toBe('open');
    schliessen();
  });

  it('jeder Fehler startet die Frist neu: Ein Browser, der sich selbst neu verbindet, hängt nicht', async () => {
    const { schliessen } = haengend();
    const quelle = FakeEventSource.instanzen[0];
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS - 1000);
      quelle.fehler(FakeEventSource.CONNECTING);
    }
    expect(quelle.readyState).toBe(FakeEventSource.CONNECTING);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    // Kommt danach gar nichts mehr, greift die Frist.
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS);
    expect(quelle.readyState).toBe(FakeEventSource.CLOSED);
    schliessen();
  });

  it('eine offene Leitung kennt keine Aufbaufrist, nur die Wache', async () => {
    const { schliessen } = haengend();
    FakeEventSource.instanzen[0].oeffne();
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(HEARTBEAT_TIMEOUT_MS - 1000);
      FakeEventSource.instanzen[0].sende('heartbeat');
    }
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(FakeEventSource.instanzen[0].readyState).toBe(FakeEventSource.OPEN);
    schliessen();
  });

  it('nach dem Aufräumen und nach der Pause greift keine Frist mehr', async () => {
    const { schliessen } = haengend();
    schliessen();
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_HOECHST_MS * 2);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();

    gemeldet.length = 0;
    FakeEventSource.instanzen = [];
    const zweite = haengend();
    const fortsetzen = pausiereLiveStroeme();
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS * 2);
    expect(fetch).not.toHaveBeenCalled();
    expect(FakeEventSource.instanzen).toHaveLength(1);
    // Die Fortsetzung baut neu auf, und für sie gilt die Frist wieder.
    fortsetzen?.();
    expect(FakeEventSource.instanzen).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(AUFBAU_FRIST_MS);
    expect(juengste().readyState).toBe(FakeEventSource.CLOSED);
    zweite.schliessen();
  });
});

describe('Neuaufbau nach wiederhergestellter Sitzung (LLH-1770)', () => {
  /** Lässt die Quelle aufgeben und die Auth-Probe mit 401 antworten. */
  async function gibAufMit401() {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status: 401 }))),
    );
    const v = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    FakeEventSource.instanzen[0].fehler(FakeEventSource.CLOSED);
    await vi.waitFor(() => expect(sitzungsMeldungZaehler).toBeGreaterThan(0));
    return v;
  }

  let sitzungsMeldungZaehler = 0;
  const zaehle = () => sitzungsMeldungZaehler++;
  afterEach(() => {
    window.removeEventListener(SITZUNG_ABGELAUFEN, zaehle);
    sitzungsMeldungZuruecksetzen();
    sitzungsMeldungZaehler = 0;
  });

  it('baut nach 401 und Wiederherstellung neu auf und gleicht ab', async () => {
    window.addEventListener(SITZUNG_ABGELAUFEN, zaehle);
    const { schliessen, beiWiederaufbau } = await gibAufMit401();
    expect(FakeEventSource.offene()).toHaveLength(0);
    meldeSitzungWiederhergestellt();
    expect(FakeEventSource.offene()).toHaveLength(1);
    FakeEventSource.offene()[0].oeffne();
    expect(beiWiederaufbau).toHaveBeenCalledTimes(1);
    // Nur einmal: eine zweite Meldung baut nicht noch eine Leitung.
    meldeSitzungWiederhergestellt();
    expect(FakeEventSource.offene()).toHaveLength(1);
    schliessen();
  });

  it('eine abgeräumte Verbindung reagiert nicht mehr', async () => {
    window.addEventListener(SITZUNG_ABGELAUFEN, zaehle);
    const { schliessen } = await gibAufMit401();
    schliessen();
    meldeSitzungWiederhergestellt();
    expect(FakeEventSource.offene()).toHaveLength(0);
  });
});

describe('Sofort neu verbinden beim ersten Beleg des Servers', () => {
  afterEach(verbindungZuruecksetzenFuerTests);

  const juengste = () => FakeEventSource.instanzen[FakeEventSource.instanzen.length - 1];

  /** Die jüngste Quelle gibt auf; die Probe der Sitzung scheitert mit am Gateway. */
  async function gibAuf() {
    juengste().fehler(FakeEventSource.CLOSED);
    await vi.advanceTimersByTimeAsync(0);
  }

  const probeAntwortet = (status: number) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(null, { status }))),
    );

  /** Lange Störung: eben scheiterte der dritte Versuch, der nächste käme erst in 30 s. */
  async function lange() {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    probeAntwortet(502);
    const v = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    await gibAuf();
    for (const ms of [1000, 3000, 10_000]) {
      await vi.advanceTimersByTimeAsync(ms);
      await gibAuf();
    }
    expect(FakeEventSource.instanzen).toHaveLength(4);
    return v;
  }

  it('der Beleg kürzt den langen Rückzug ab; danach wird voll abgeglichen', async () => {
    const { schliessen, beiWiederaufbau } = await lange();
    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS);
    expect(FakeEventSource.instanzen).toHaveLength(4);
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.instanzen).toHaveLength(5);
    FakeEventSource.instanzen[4].oeffne();
    expect(zuletzt()).toBe('open');
    expect(beiWiederaufbau).toHaveBeenCalledTimes(1);
    // Der abgekürzte Rückzug baut nicht noch eine zweite Leitung auf.
    await vi.advanceTimersByTimeAsync(40_000);
    expect(FakeEventSource.instanzen).toHaveLength(5);
    schliessen();
  });

  it('ein Beleg gleich nach dem letzten Versuch wartet den Mindestabstand ab, nicht den Rückzug', async () => {
    const { schliessen } = await lange();
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS - 100);
    expect(FakeEventSource.instanzen).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(100);
    expect(FakeEventSource.instanzen).toHaveLength(5);
    schliessen();
  });

  it('kommt der Beleg während der Probe, zählt er danach', async () => {
    const { schliessen } = await lange();
    await vi.advanceTimersByTimeAsync(30_000);
    let antworte: (r: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((r) => (antworte = r))),
    );
    const vorher = FakeEventSource.instanzen.length;
    await gibAuf();
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS);
    expect(FakeEventSource.instanzen).toHaveLength(vorher);
    antworte(new Response(null, { status: 200 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.instanzen).toHaveLength(vorher + 1);
    schliessen();
  });

  it('scheitert nur der Strom, treiben die Belege ihn nicht: ein Vorzug je Ausfall', async () => {
    const { schliessen } = await lange();
    probeAntwortet(200);
    const beginn = FakeEventSource.instanzen.length;
    // Fünf Minuten Betrieb: jede Sekunde ein gelungener Abruf, der Strom scheitert jedes Mal.
    for (let s = 0; s < 300; s += 1) {
      meldeServerErreichbar(true);
      await vi.advanceTimersByTimeAsync(1000);
      if (FakeEventSource.offene().length > 0) await gibAuf();
    }
    // Ohne Belege wären es höchstens zehn (Rückzug mindestens 30 s), dazu der eine Vorzug.
    expect(FakeEventSource.instanzen.length - beginn).toBeLessThanOrEqual(11);
    // Ein neuer Ausfall und seine Rückkehr geben wieder einen Vorzug, mit doppeltem Abstand: der
    // erste war vergeblich.
    const vorher = FakeEventSource.instanzen.length;
    meldeServerErreichbar(false);
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS * 2);
    expect(FakeEventSource.instanzen.length).toBe(vorher + 1);
    schliessen();
  });

  // Der Server startet neu: Ein Abruf, der noch lief, endet kurz nach dem Abriss mit Erfolg. Auf
  // einer ruhigen Seite meldet danach nichts den Ausfall, nur die Probe der Leitung selbst.
  it.each([
    ['am Gateway', () => Promise.resolve(new Response(null, { status: 502 }))],
    ['ohne Netz', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('ein Beleg von kurz vor dem Ausfall verbraucht den Vorzug nicht (%s)', async (_f, probe) => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    vi.stubGlobal('fetch', vi.fn(probe));
    const { schliessen } = verbinde();
    FakeEventSource.instanzen[0].oeffne();
    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS);

    juengste().fehler(FakeEventSource.CLOSED);
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.instanzen).toHaveLength(2);
    // Der sofortige Versuch scheitert, dann bleibt der Server lange weg.
    await gibAuf();
    for (const ms of [3000, 10_000, 30_000]) {
      await vi.advanceTimersByTimeAsync(ms);
      await gibAuf();
    }
    expect(FakeEventSource.instanzen).toHaveLength(5);

    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS);
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeEventSource.instanzen).toHaveLength(6);
    schliessen();
  });

  /** Der Server schwankt: je Sekunde ein gelungener und ein gescheiterter Abruf, nie ein Strom. */
  async function schwanke(sekunden: number) {
    for (let s = 0; s < sekunden; s += 1) {
      meldeServerErreichbar(s % 2 === 0);
      await vi.advanceTimersByTimeAsync(1000);
      if (FakeEventSource.offene().length > 0) await gibAuf();
    }
  }

  it('schwankt der Server, wächst der Abstand bis 20 s', async () => {
    const { schliessen } = await lange();
    const beginn = FakeEventSource.instanzen.length;
    await schwanke(300);
    // Vorzüge nach 5 und 10 s, danach alle 20 s statt nach den 30 s des Rückzugs.
    expect(FakeEventSource.instanzen.length - beginn).toBeLessThanOrEqual(16);
    schliessen();
  });

  it('nach Schwanken kommt der Strom spätestens 20 s nach dem letzten Versuch zurück', async () => {
    const { schliessen } = await lange();
    await schwanke(120);
    const versuche = FakeEventSource.instanzen.length;
    while (FakeEventSource.instanzen.length === versuche) await schwanke(1);
    // Jetzt steht der Server wieder; der gewöhnliche Rückzug wartete noch 30 bis 45 s.
    const vorher = FakeEventSource.instanzen.length;
    for (let s = 0; s < 20; s += 1) {
      meldeServerErreichbar(true);
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(FakeEventSource.instanzen).toHaveLength(vorher + 1);
    schliessen();
  });

  it('nach Schwanken und langer Stille wirkt der erste Beleg wieder früh', async () => {
    const { schliessen } = await lange();
    await schwanke(120);
    // Zwei Minuten antwortet niemand.
    for (let s = 0; s < 120; s += 1) {
      await vi.advanceTimersByTimeAsync(1000);
      if (FakeEventSource.offene().length > 0) await gibAuf();
    }
    await vi.advanceTimersToNextTimerAsync();
    await gibAuf();
    const vorher = FakeEventSource.instanzen.length;
    meldeServerErreichbar(true);
    await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS);
    expect(FakeEventSource.instanzen).toHaveLength(vorher + 1);
    schliessen();
  });

  it('erst ein stabiler Strom setzt den Abstand zurück, nicht jedes „open“', async () => {
    const { schliessen } = await lange();
    await schwanke(120);
    /** Der Strom öffnet, reißt ab, und der Server schwankt weiter: Versuche der nächsten 40 s. */
    const versucheNachOpen = async (isStabil: boolean) => {
      while (FakeEventSource.offene().length === 0) {
        meldeServerErreichbar(true);
        await vi.advanceTimersByTimeAsync(1000);
      }
      juengste().oeffne();
      if (isStabil) juengste().sende('heartbeat');
      await gibAuf();
      const vorher = FakeEventSource.instanzen.length;
      await schwanke(40);
      return FakeEventSource.instanzen.length - vorher;
    };
    // Der gewöhnliche Rückzug nach 1, 3 und 10 s, dann ein Vorzug nach 20 s.
    expect(await versucheNachOpen(false)).toBe(4);
    // Mit Vorzügen: nach 1, 3, 5, 10 und 20 s.
    expect(await versucheNachOpen(true)).toBe(5);
    schliessen();
  });

  it('eine offene, eine sich selbst verbindende und eine abgeräumte Leitung bleiben, wie sie sind', async () => {
    const { schliessen } = await lange();
    await vi.advanceTimersByTimeAsync(30_000);
    const quelle = juengste();
    const anzahl = FakeEventSource.instanzen.length;
    const belege = async () => {
      meldeServerErreichbar(false);
      meldeServerErreichbar(true);
      await vi.advanceTimersByTimeAsync(SOFORT_MINDESTABSTAND_MS);
      expect(FakeEventSource.instanzen).toHaveLength(anzahl);
    };
    quelle.oeffne();
    await belege();
    quelle.fehler(FakeEventSource.CONNECTING);
    await belege();
    await gibAuf();
    schliessen();
    await belege();
  });
});

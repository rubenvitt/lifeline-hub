import { onlineManager, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetzFehler } from '../api/client';
import { einsatzKeys, MANUAL_ONLY_KEYS } from '../api/queryKeys';
import { neuerQueryClient } from '../test/utils';
import {
  ERHOLUNG_ABSTAND_MS,
  ERHOLUNG_FENSTER_MS,
  ERHOLUNG_MINDESTABSTAND_MS,
  starteErholung,
  type Erholung,
} from './erholung';

const PERSONEN = einsatzKeys.personen(1);
const TIERE = einsatzKeys.tiere(1);

const sichtbarkeit = (stand: 'visible' | 'hidden') =>
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => stand });

let raeumen: (() => void)[] = [];

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  raeumen.forEach((r) => r());
  raeumen = [];
  sichtbarkeit('visible');
  vi.useRealTimers();
});

/** Ein Client mit beobachteten Abfragen, deren Antwort der Test je Key umstellt. */
function aufbau() {
  const qc = neuerQueryClient();
  const abfrage = async (key: readonly unknown[], fehler: Error | null, enabled = true) => {
    const a = { fehler, abrufe: 0 };
    const beobachter = new QueryObserver(qc, {
      queryKey: key,
      queryFn: async () => {
        a.abrufe += 1;
        if (a.fehler) throw a.fehler;
        return ['neu'];
      },
      enabled,
    });
    raeumen.push(beobachter.subscribe(() => {}));
    await vi.advanceTimersByTimeAsync(0);
    return a;
  };
  const starte = (): Erholung => {
    const e = starteErholung(qc, 1);
    raeumen.push(e.raeumen);
    return e;
  };
  return { qc, abfrage, starte };
}

const fenster = () => vi.advanceTimersByTimeAsync(ERHOLUNG_FENSTER_MS);

describe('starteErholung', () => {
  it('ein Scheitern allein löst nie einen Abruf aus', async () => {
    const { abfrage, starte } = aufbau();
    starte();
    const personen = await abfrage(PERSONEN, new NetzFehler());
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(personen.abrufe).toBe(1);
  });

  it.each<[string, (e: Erholung) => void]>([
    ['`open`', (e) => e.geoeffnet()],
    ['ein Lebenszeichen des Stroms', (e) => e.belegt()],
  ])('%s lädt die gescheiterten Abfragen gebündelt, die übrigen nicht', async (_fall, beleg) => {
    const { abfrage, starte } = aufbau();
    const vorher = await abfrage(TIERE, new ApiError(504, 'x'));
    const e = starte();
    const personen = await abfrage(PERSONEN, new NetzFehler());
    const gut = await abfrage(einsatzKeys.schaeden(1), null);
    // Der gelungene Abruf davor ist selbst ein Beleg; hier zählt nur der Rest danach.
    vorher.fehler = null;
    personen.fehler = null;
    for (let i = 0; i < 20; i += 1) beleg(e);
    await fenster();
    expect([vorher.abrufe, personen.abrufe, gut.abrufe]).toEqual([2, 2, 1]);
    for (let i = 0; i < 20; i += 1) beleg(e);
    await vi.advanceTimersByTimeAsync(600_000);
    expect([vorher.abrufe, personen.abrufe, gut.abrufe]).toEqual([2, 2, 1]);
  });

  it('ein gelungener Abruf belegt die Rückkehr, ein von Hand gesetzter Stand nicht', async () => {
    const { qc, abfrage, starte } = aufbau();
    starte();
    const personen = await abfrage(PERSONEN, new ApiError(502, 'x'));
    qc.setQueryData(TIERE, []);
    await fenster();
    expect(personen.abrufe).toBe(1);
    await abfrage(einsatzKeys.schaeden(1), null);
    await fenster();
    expect(personen.abrufe).toBe(2);
  });

  it.each([
    ['403', new ApiError(403, 'x')],
    ['404', new ApiError(404, 'x')],
    ['500', new ApiError(500, 'x')],
    ['die 503 des eigenen Servers', new ApiError(503, 'x', { vomAnwendungsserver: true })],
  ])('%s ist eine Antwort und lädt nie neu', async (_fall, fehler) => {
    const { abfrage, starte } = aufbau();
    const e = starte();
    const personen = await abfrage(PERSONEN, fehler);
    // Eine echte Verbindungslücke daneben, damit überhaupt etwas läuft.
    const tiere = await abfrage(TIERE, new NetzFehler());
    e.geoeffnet();
    await fenster();
    expect([personen.abrufe, tiere.abrufe]).toEqual([1, 2]);
  });

  it('wird aus dem Verbindungsfehler eine Ablehnung, endet das Nachladen', async () => {
    const { abfrage, starte } = aufbau();
    const e = starte();
    const personen = await abfrage(PERSONEN, new NetzFehler());
    personen.fehler = new ApiError(403, 'x');
    for (let i = 0; i < 40; i += 1) {
      e.geoeffnet();
      await vi.advanceTimersByTimeAsync(15_000);
    }
    expect(personen.abrufe).toBe(2);
  });

  it('ein dauerhaft scheiternder Pfad kostet mit wachsendem Abstand höchstens einen Abruf je Minute', async () => {
    const { qc, abfrage, starte } = aufbau();
    const e = starte();
    const personen = await abfrage(PERSONEN, new ApiError(502, 'x'));
    await abfrage(TIERE, null);
    const zeiten: number[] = [];
    let zuletzt = personen.abrufe;
    // Zehn Minuten Betrieb: jede Sekunde ein gelungener Abruf und ein Ereignis des Stroms.
    for (let s = 0; s < 600; s += 1) {
      void qc.refetchQueries({ queryKey: TIERE });
      e.belegt();
      await vi.advanceTimersByTimeAsync(1000);
      if (personen.abrufe > zuletzt) zeiten.push(s);
      zuletzt = personen.abrufe;
    }
    const abstaende = zeiten.slice(1).map((z, i) => z - zeiten[i]);
    expect(abstaende.length).toBeGreaterThan(5);
    ERHOLUNG_ABSTAND_MS.forEach((ms, i) => expect(abstaende[i]).toBeGreaterThanOrEqual(ms / 1000));
    expect(Math.min(...abstaende.slice(2))).toBeGreaterThanOrEqual(60);
    expect(zeiten.length).toBeLessThanOrEqual(12);
  });

  it('ein flatternder Strom treibt die Abrufe nicht', async () => {
    const { abfrage, starte } = aufbau();
    const e = starte();
    const personen = await abfrage(PERSONEN, new NetzFehler());
    for (let s = 0; s < 60; s += 1) {
      e.geoeffnet();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(personen.abrufe).toBeLessThanOrEqual(2 + 60_000 / ERHOLUNG_MINDESTABSTAND_MS);
  });

  it('nach einer Rückkehr gilt der lange Abstand eines Ausfalls nicht mehr', async () => {
    const { qc, abfrage, starte } = aufbau();
    const e = starte();
    const personen = await abfrage(PERSONEN, new NetzFehler());
    // Der eigene Abruftakt der Seite scheitert während des Ausfalls weiter.
    for (let i = 0; i < 5; i += 1) {
      await qc.refetchQueries({ queryKey: PERSONEN });
      await vi.advanceTimersByTimeAsync(10_000);
    }
    personen.fehler = null;
    e.belegt();
    await fenster();
    expect(personen.abrufe).toBe(6);
    e.geoeffnet();
    await fenster();
    expect(personen.abrufe).toBe(7);
  });

  it('ein laufender Abruf wird weder abgebrochen noch verdoppelt', async () => {
    const { qc, abfrage, starte } = aufbau();
    const e = starte();
    const personen = await abfrage(PERSONEN, new NetzFehler());
    e.geoeffnet();
    await vi.advanceTimersByTimeAsync(ERHOLUNG_FENSTER_MS - 1);
    personen.fehler = null;
    void qc.refetchQueries({ queryKey: PERSONEN });
    await vi.advanceTimersByTimeAsync(ERHOLUNG_FENSTER_MS);
    expect(personen.abrufe).toBe(2);
  });

  // Jeder Abruf dieser Keys steht im Zugriffsprotokoll oder ersetzt einen Schnappschuss.
  it.each(MANUAL_ONLY_KEYS)('`%s` lädt nur die Person neu, nie die Erholung', async (prefix) => {
    const { abfrage, starte } = aufbau();
    const vorher = await abfrage([prefix, 1, 7], new ApiError(502, 'x'));
    const e = starte();
    const danach = await abfrage([prefix, 1, 8], new NetzFehler());
    const liste = await abfrage(PERSONEN, new NetzFehler());
    for (let i = 0; i < 10; i += 1) {
      e.geoeffnet();
      e.belegt();
      await vi.advanceTimersByTimeAsync(60_000);
    }
    expect(liste.abrufe).toBeGreaterThan(1);
    expect([vorher.abrufe, danach.abrufe]).toEqual([1, 1]);
  });

  it('ein verdeckter Tab, ein fremder Einsatz und eine abgeschaltete Abfrage laden nicht', async () => {
    const { qc, abfrage, starte } = aufbau();
    const e = starte();
    const personen = await abfrage(PERSONEN, new NetzFehler());
    const fremd = await abfrage(einsatzKeys.personen(2), new NetzFehler());
    const aus = await abfrage(TIERE, new NetzFehler(), false);
    await qc
      .fetchQuery({ queryKey: TIERE, queryFn: () => Promise.reject(new NetzFehler()) })
      .catch(() => {});
    sichtbarkeit('hidden');
    e.geoeffnet();
    await fenster();
    expect(personen.abrufe).toBe(1);
    sichtbarkeit('visible');
    e.belegt();
    await fenster();
    expect([personen.abrufe, fremd.abrufe, aus.abrufe]).toEqual([2, 1, 0]);
  });

  it('ohne Netz angehalten bleibt TanStacks Sache, nach dem Aufräumen läuft nichts mehr', async () => {
    const { abfrage, starte } = aufbau();
    const e = starte();
    try {
      onlineManager.setOnline(false);
      const angehalten = await abfrage(PERSONEN, null);
      e.geoeffnet();
      await fenster();
      expect(angehalten.abrufe).toBe(0);
    } finally {
      onlineManager.setOnline(true);
    }
    const tiere = await abfrage(TIERE, new NetzFehler());
    e.geoeffnet();
    e.raeumen();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tiere.abrufe).toBe(1);
  });
});

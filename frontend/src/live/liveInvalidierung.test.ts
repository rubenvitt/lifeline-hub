import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireEinsatzSammler,
  erzeugeLiveSammler,
  LIVE_SAMMELFENSTER_MS,
  ZAEHLER_SAMMELFENSTER_MS,
} from './liveInvalidierung';

/** Setzt `document.visibilityState`, wie der Browser es beim Verdecken des Tabs tut. */
function sichtbarkeit(wert: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => wert });
}

beforeEach(() => {
  vi.useFakeTimers();
  sichtbarkeit('visible');
});

afterEach(() => {
  vi.useRealTimers();
  sichtbarkeit('visible');
});

function aufbau() {
  const qc = new QueryClient();
  const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
  return { qc, spy, sammler: erzeugeLiveSammler(qc) };
}

describe('erzeugeLiveSammler (LFH-922)', () => {
  it('das Sammelfenster liegt im Ticketrahmen von 250 bis 500 ms', () => {
    expect(LIVE_SAMMELFENSTER_MS).toBe(300);
  });

  it('invalidiert denselben Key nach dem Fenster genau einmal, ohne laufende Abrufe abzubrechen', () => {
    const { spy, sammler } = aufbau();
    for (let i = 0; i < 50; i += 1) sammler.vormerken(['etb', 1]);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS - 1);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      { queryKey: ['etb', 1], refetchType: 'active' },
      { cancelRefetch: false },
    );
  });

  it('invalidiert verschiedene Keys je einmal', () => {
    const { spy, sammler } = aufbau();
    sammler.vormerken(['etb', 1]);
    sammler.vormerken(['einsaetze']);
    sammler.vormerken(['etb', 1]);
    sammler.vormerken(['etb', 2]);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([
      ['etb', 1],
      ['einsaetze'],
      ['etb', 2],
    ]);
  });

  it('hält das Fenster fest: ein Dauerstrom verschiebt den Abgleich nicht', () => {
    const { spy, sammler } = aufbau();
    sammler.vormerken(['etb', 1]);
    vi.advanceTimersByTime(200);
    sammler.vormerken(['etb', 1]);
    vi.advanceTimersByTime(100);
    expect(spy).toHaveBeenCalledTimes(1);
    // Was danach kommt, öffnet ein neues Fenster.
    sammler.vormerken(['etb', 1]);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('ein verdeckter Tab markiert nur, ruft aber nicht ab', () => {
    const { spy, sammler } = aufbau();
    sichtbarkeit('hidden');
    sammler.vormerken(['etb', 1]);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(
      { queryKey: ['etb', 1], refetchType: 'none' },
      { cancelRefetch: false },
    );
  });

  it('liest die Sichtbarkeit am Ende des Fensters, nicht beim Ereignis', () => {
    const { spy, sammler } = aufbau();
    sammler.vormerken(['etb', 1]);
    sichtbarkeit('hidden');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(
      { queryKey: ['etb', 1], refetchType: 'none' },
      { cancelRefetch: false },
    );
  });

  it('räumen vor dem Ablauf markiert das Vorgemerkte nur und beendet das Fenster', () => {
    const { spy, sammler } = aufbau();
    sammler.vormerken(['etb', 1]);
    sammler.vormerken(['etb', 1]);
    sammler.raeumen();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      { queryKey: ['etb', 1], refetchType: 'none' },
      { cancelRefetch: false },
    );
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS * 2);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('räumen ohne Vorgemerktes ruft nichts auf', () => {
    const { spy, sammler } = aufbau();
    sammler.raeumen();
    expect(spy).not.toHaveBeenCalled();
  });

  it('legt einen Key mit laufendem Abruf ins nächste Fenster, statt sich anzuhängen', () => {
    const { qc, spy, sammler } = aufbau();
    const laeuft = vi.spyOn(qc, 'isFetching').mockReturnValueOnce(1).mockReturnValue(0);
    sammler.vormerken(['etb', 1]);
    sammler.vormerken(['einsaetze']);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(laeuft).toHaveBeenCalledWith({ queryKey: ['etb', 1] });
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([['einsaetze']]);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([['einsaetze'], ['etb', 1]]);
    expect(spy).toHaveBeenLastCalledWith(
      { queryKey: ['etb', 1], refetchType: 'active' },
      { cancelRefetch: false },
    );
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS * 3);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('markiert die Abfrage tatsächlich als veraltet', () => {
    const qc = new QueryClient();
    qc.setQueryData(['etb', 1], []);
    const sammler = erzeugeLiveSammler(qc);
    sammler.vormerken(['etb', 1]);
    expect(qc.getQueryState(['etb', 1])?.isInvalidated).toBe(false);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(qc.getQueryState(['etb', 1])?.isInvalidated).toBe(true);
  });
});

describe('Fächer, die ein kürzerer Key deckt', () => {
  it('gehen mit ihm in einem Abgleich auf, in welcher Folge sie auch kamen', () => {
    const { spy, sammler } = aufbau();
    sammler.vormerken(['etb', 1, 'timeline']);
    sammler.vormerken(['etb', 1]);
    sammler.vormerken(['etb', 1, 'liste', { q: 'x' }]);
    sammler.vormerken(['etb', 2, 'timeline']);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([
      ['etb', 1],
      ['etb', 2, 'timeline'],
    ]);
  });

  it('auch wenn dessen Abruf noch läuft: Ihm folgt genau einer', () => {
    const { qc, spy, sammler } = aufbau();
    vi.spyOn(qc, 'isFetching').mockReturnValueOnce(1).mockReturnValue(0);
    sammler.vormerken(['etb', 1]);
    sammler.vormerken(['etb', 1, 'timeline']);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS * 3);
    expect(spy.mock.calls.map((c) => c[0]?.queryKey)).toEqual([['etb', 1]]);
  });
});

describe('Der gemeinsame Sammler des Einsatzes', () => {
  it('bündelt über alle, die ihn halten; je Client einen', () => {
    const { qc, spy } = aufbau();
    const [a, b] = [acquireEinsatzSammler(qc), acquireEinsatzSammler(qc)];
    a.vormerken(['etb', 1]);
    vi.advanceTimersByTime(200);
    b.vormerken(['etb', 1]);
    acquireEinsatzSammler(new QueryClient()).vormerken(['etb', 1]);
    vi.advanceTimersByTime(100);
    expect(spy).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS * 2);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('geht einer, fragt er für die anderen weiter; erst der letzte markiert nur', () => {
    const { qc, spy } = aufbau();
    const [a, b] = [acquireEinsatzSammler(qc), acquireEinsatzSammler(qc)];
    a.vormerken(['etb', 1]);
    a.raeumen();
    a.raeumen();
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenLastCalledWith(
      { queryKey: ['etb', 1], refetchType: 'active' },
      { cancelRefetch: false },
    );
    b.vormerken(['etb', 2]);
    b.raeumen();
    expect(spy).toHaveBeenLastCalledWith(
      { queryKey: ['etb', 2], refetchType: 'none' },
      { cancelRefetch: false },
    );
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('eigenes Fenster je Sammler (LFH-935)', () => {
  it('das Fenster der Modulzähler liegt im Ticketrahmen von 1 bis 2 s', () => {
    expect(ZAEHLER_SAMMELFENSTER_MS).toBe(1000);
  });

  it('gleicht mit eigenem Fenster erst nach dessen Ablauf ab', () => {
    const qc = new QueryClient();
    const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
    const sammler = erzeugeLiveSammler(qc, ZAEHLER_SAMMELFENSTER_MS);
    for (let i = 0; i < 10; i += 1) sammler.vormerken(['einsatz-modul-zaehler', 1]);
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ZAEHLER_SAMMELFENSTER_MS - LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(
      { queryKey: ['einsatz-modul-zaehler', 1], refetchType: 'active' },
      { cancelRefetch: false },
    );
  });
});

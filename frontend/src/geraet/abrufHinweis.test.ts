import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ABRUF_VIBRATION_MS, neueAbrufe, useAbrufHinweis } from './abrufHinweis';

vi.mock('../alarm/alarmTon', () => ({ spieleAlarmTon: vi.fn() }));
import { spieleAlarmTon } from '../alarm/alarmTon';

/** Hinweis am Tablet des Bereitstellungsraums auf einen neuen Abruf (LLH-2277, Stelle 2b). */
describe('neueAbrufe', () => {
  it('meldet beim ersten Stand nichts', () => {
    expect(neueAbrufe(null, [1, 2])).toEqual([]);
  });
  it('meldet nur, was noch nicht bekannt war', () => {
    expect(neueAbrufe(new Set([1]), [1, 2, 3])).toEqual([2, 3]);
  });
});

describe('useAbrufHinweis', () => {
  const vibrate = vi.fn();
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
  afterEach(() => {
    vibrate.mockClear();
    vi.mocked(spieleAlarmTon).mockClear();
  });

  const start = (aktiv: boolean, ids: readonly number[] | undefined) =>
    renderHook(({ aktiv: a, ids: i }) => useAbrufHinweis(a, i), {
      initialProps: { aktiv, ids },
    });

  it('vibriert, tönt kurz und hebt hervor, nur bei einem neuen Abruf nach dem Laden', () => {
    const h = start(true, undefined);
    h.rerender({ aktiv: true, ids: [1] });
    expect(vibrate).not.toHaveBeenCalled();
    expect(h.result.current.hervorgehoben.size).toBe(0);

    h.rerender({ aktiv: true, ids: [1, 2] });
    expect(vibrate).toHaveBeenCalledWith(ABRUF_VIBRATION_MS);
    expect(spieleAlarmTon).toHaveBeenCalledWith('dezent');
    expect([...h.result.current.hervorgehoben]).toEqual([2]);

    act(() => h.result.current.gesehen(2));
    expect(h.result.current.hervorgehoben.size).toBe(0);
  });

  it('bleibt still bei einem eigenen Abruf und außerhalb des Raum-Tablets', () => {
    const h = start(true, [1]);
    act(() => h.result.current.merkeEigenen(2));
    h.rerender({ aktiv: true, ids: [1, 2] });
    expect(vibrate).not.toHaveBeenCalled();
    expect(h.result.current.hervorgehoben.size).toBe(0);

    const aus = start(false, [1]);
    aus.rerender({ aktiv: false, ids: [1, 3] });
    expect(vibrate).not.toHaveBeenCalled();
    expect(spieleAlarmTon).not.toHaveBeenCalled();
  });

  it('nimmt die Hervorhebung, wenn die Kraft nicht mehr abgerufen ist', () => {
    const h = start(true, [1]);
    h.rerender({ aktiv: true, ids: [1, 2] });
    expect(h.result.current.hervorgehoben.has(2)).toBe(true);
    h.rerender({ aktiv: true, ids: [1] });
    expect(h.result.current.hervorgehoben.size).toBe(0);
  });
});

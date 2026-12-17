import { act, renderHook } from '@testing-library/react';
import dayjs from 'dayjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UNGEWOEHNLICH_SPERRE_MS,
  ereignisZukunft,
  setzeUngewoehnlichSperre,
  trotzdemText,
  useUngewoehnlich,
  useUngewoehnlichFelder,
  type UngewoehnlichPruefungen,
} from './ungewoehnlich';

const pruefe = (n: number) => (n > 10 ? `liegt ${n - 10} über der Grenze` : null);

describe('useUngewoehnlich (LLH-2276)', () => {
  it('ein üblicher Wert sendet sofort und hat keinen Grund', () => {
    const { result } = renderHook(() => useUngewoehnlich<number>(5, pruefe));
    expect(result.current.grund).toBeNull();
    expect(result.current.vorAbsenden()).toBe(true);
    expect(result.current.bereit).toBe(false);
  });

  it('der erste Druck fragt an, der zweite sendet', () => {
    const { result } = renderHook(() => useUngewoehnlich(12, pruefe));
    expect(result.current.grund).toBe('liegt 2 über der Grenze');
    let gesendet = true;
    act(() => {
      gesendet = result.current.vorAbsenden();
    });
    expect(gesendet).toBe(false);
    expect(result.current.bereit).toBe(true);
    expect(trotzdemText(result.current, 'Speichern', 'speichern')).toBe('Trotzdem speichern');
    expect(result.current.vorAbsenden()).toBe(true);
  });

  it('ein geänderter Wert fragt erneut an', () => {
    const { result, rerender } = renderHook(({ wert }) => useUngewoehnlich(wert, pruefe), {
      initialProps: { wert: 12 },
    });
    act(() => {
      result.current.vorAbsenden();
    });
    rerender({ wert: 13 });
    expect(result.current.bereit).toBe(false);
    let gesendet = true;
    act(() => {
      gesendet = result.current.vorAbsenden();
    });
    expect(gesendet).toBe(false);
    expect(result.current.bereit).toBe(true);
  });

  it('der übergebene Wert gilt vor dem des Renders, zuruecksetzen verwirft die Anfrage', () => {
    const { result } = renderHook(() => useUngewoehnlich<number>(5, pruefe));
    let gesendet = true;
    act(() => {
      gesendet = result.current.vorAbsenden(20);
    });
    expect(gesendet).toBe(false);
    expect(result.current.vorAbsenden(20)).toBe(true);
    act(() => result.current.zuruecksetzen());
    act(() => {
      gesendet = result.current.vorAbsenden(20);
    });
    expect(gesendet).toBe(false);
  });
});

interface Mengen {
  menge: number;
  kisten: number;
}
const mengenPruefungen: UngewoehnlichPruefungen<Mengen> = {
  // Wert und Werte können fehlen (vor dem ersten Wert des Formulars): dann ist nichts ungewöhnlich.
  menge: (n) => (n !== undefined && n > 100 ? `ist mit ${n} ungewöhnlich hoch` : null),
  kisten: (n, werte) =>
    n !== undefined && werte.menge !== undefined && n > werte.menge
      ? `mehr Kisten (${n}) als Menge`
      : null,
};

describe('useUngewoehnlichFelder (LLH-2425)', () => {
  it('ohne Prüfungen gibt es keinen Grund, und der erste Druck sendet', () => {
    const { result } = renderHook(() =>
      useUngewoehnlichFelder<Mengen>({ menge: 500, kisten: 1 }, undefined),
    );
    expect(result.current.gruende).toEqual({});
    expect(result.current.erstesFeld).toBeNull();
    expect(result.current.vorAbsenden({ menge: 500, kisten: 1 })).toBe(true);
  });

  it('der erste Druck fragt an, der zweite sendet', () => {
    const werte = { menge: 500, kisten: 1 };
    const { result } = renderHook(() => useUngewoehnlichFelder(werte, mengenPruefungen));
    expect(result.current.gruende).toEqual({ menge: 'ist mit 500 ungewöhnlich hoch' });
    expect(result.current.erstesFeld).toBe('menge');
    expect(result.current.bereit).toBe(false);
    let gesendet = true;
    act(() => {
      gesendet = result.current.vorAbsenden(werte);
    });
    expect(gesendet).toBe(false);
    expect(result.current.bereit).toBe(true);
    expect(result.current.vorAbsenden(werte)).toBe(true);
  });

  it('ein anderer ungewöhnlicher Wert fragt erneut an', () => {
    const { result, rerender } = renderHook(
      ({ werte }) => useUngewoehnlichFelder(werte, mengenPruefungen),
      { initialProps: { werte: { menge: 500, kisten: 1 } } },
    );
    act(() => {
      result.current.vorAbsenden({ menge: 500, kisten: 1 });
    });
    rerender({ werte: { menge: 600, kisten: 1 } });
    expect(result.current.bereit).toBe(false);
    let gesendet = true;
    act(() => {
      gesendet = result.current.vorAbsenden({ menge: 600, kisten: 1 });
    });
    expect(gesendet).toBe(false);
  });

  it('zwei ungewöhnliche Felder: das erste der Prüfungen ist das Ziel, ein Druck bestätigt beide', () => {
    const werte = { menge: 500, kisten: 900 };
    const { result } = renderHook(() => useUngewoehnlichFelder(werte, mengenPruefungen));
    expect(Object.keys(result.current.gruende)).toEqual(['menge', 'kisten']);
    expect(result.current.erstesFeld).toBe('menge');
    act(() => {
      result.current.vorAbsenden(werte);
    });
    expect(result.current.vorAbsenden(werte)).toBe(true);
  });

  it('mit Ausgangswerten fragt nur ein geändertes Feld', () => {
    const { result, rerender } = renderHook(
      ({ werte }) => useUngewoehnlichFelder(werte, mengenPruefungen, { menge: 500, kisten: 1 }),
      { initialProps: { werte: { menge: 500, kisten: 1 } } },
    );
    expect(result.current.gruende).toEqual({});
    expect(result.current.vorAbsenden({ menge: 500, kisten: 1 })).toBe(true);
    rerender({ werte: { menge: 600, kisten: 1 } });
    expect(result.current.gruende).toEqual({ menge: 'ist mit 600 ungewöhnlich hoch' });
  });

  it('zurücksetzen verwirft die Bestätigung', () => {
    const werte = { menge: 500, kisten: 1 };
    const { result } = renderHook(() => useUngewoehnlichFelder(werte, mengenPruefungen));
    act(() => {
      result.current.vorAbsenden(werte);
    });
    act(() => result.current.zuruecksetzen());
    expect(result.current.bereit).toBe(false);
  });
});

describe('Ein Druck ohne Lesen bestätigt nicht (LLH-2475)', () => {
  beforeEach(() => {
    // `performance.now()` mit stellen: die Sperrzeit läuft an der gefälschten Uhr.
    vi.useFakeTimers();
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const enter = (art: 'keydown' | 'keyup', repeat = false) =>
    document.body.dispatchEvent(new KeyboardEvent(art, { key: 'Enter', repeat, bubbles: true }));

  it('useUngewoehnlich: ein Druck in der Sperrzeit sendet nicht, der Knopf heißt schon „Trotzdem“', () => {
    const { result } = renderHook(() => useUngewoehnlich(12, pruefe));
    act(() => {
      result.current.vorAbsenden();
    });
    expect(result.current.bereit).toBe(true);
    vi.advanceTimersByTime(UNGEWOEHNLICH_SPERRE_MS - 1);
    expect(result.current.vorAbsenden()).toBe(false);
    expect(result.current.bereit).toBe(true);
    // Der gesperrte Druck verlängert die Sperre nicht.
    vi.advanceTimersByTime(1);
    expect(result.current.vorAbsenden()).toBe(true);
  });

  it('useUngewoehnlichFelder: ein Druck in der Sperrzeit sendet nicht, danach sendet er', () => {
    const werte = { menge: 500, kisten: 1 };
    const { result } = renderHook(() => useUngewoehnlichFelder(werte, mengenPruefungen));
    act(() => {
      result.current.vorAbsenden(werte);
    });
    vi.advanceTimersByTime(100);
    expect(result.current.vorAbsenden(werte)).toBe(false);
    expect(result.current.bereit).toBe(true);
    vi.advanceTimersByTime(UNGEWOEHNLICH_SPERRE_MS);
    expect(result.current.vorAbsenden(werte)).toBe(true);
  });

  it('ein üblicher Wert sendet sofort, auch gleich nach einer Rückfrage', () => {
    const { result, rerender } = renderHook(({ wert }) => useUngewoehnlich(wert, pruefe), {
      initialProps: { wert: 12 },
    });
    act(() => {
      result.current.vorAbsenden();
    });
    rerender({ wert: 5 });
    expect(result.current.vorAbsenden()).toBe(true);
  });

  it('eine gehaltene Enter-Taste bestätigt nie, auch nach dem Loslassen; ein neuer Druck schon', () => {
    const werte = { menge: 500, kisten: 1 };
    const { result } = renderHook(() => ({
      einzeln: useUngewoehnlich(12, pruefe),
      felder: useUngewoehnlichFelder(werte, mengenPruefungen),
    }));
    enter('keydown');
    act(() => {
      result.current.einzeln.vorAbsenden();
      result.current.felder.vorAbsenden(werte);
    });
    vi.advanceTimersByTime(2 * UNGEWOEHNLICH_SPERRE_MS);
    enter('keydown', true);
    expect(result.current.einzeln.vorAbsenden()).toBe(false);
    expect(result.current.felder.vorAbsenden(werte)).toBe(false);
    // Der Sendeweg der letzten Wiederholung kann nach dem Loslassen ankommen.
    enter('keyup');
    expect(result.current.einzeln.vorAbsenden()).toBe(false);
    enter('keydown');
    expect(result.current.einzeln.vorAbsenden()).toBe(true);
    expect(result.current.felder.vorAbsenden(werte)).toBe(true);
  });

  it('ein Zeiger nach der gehaltenen Taste bestätigt', () => {
    const { result } = renderHook(() => useUngewoehnlich(12, pruefe));
    act(() => {
      result.current.vorAbsenden();
    });
    vi.advanceTimersByTime(UNGEWOEHNLICH_SPERRE_MS);
    enter('keydown', true);
    expect(result.current.vorAbsenden()).toBe(false);
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(result.current.vorAbsenden()).toBe(true);
  });
});

describe('ereignisZukunft (LLH-2468)', () => {
  it('nennt eine Zeit mehr als 60 s nach der Serveruhr, sonst nichts', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-11T10:00:00Z'));
    try {
      expect(ereignisZukunft(dayjs('2026-06-11T10:25:00Z'))).toBe('liegt 25 min in der Zukunft');
      expect(ereignisZukunft(dayjs('2026-06-11T10:00:30Z'))).toBeNull();
      expect(ereignisZukunft(dayjs('2026-06-11T09:00:00Z'))).toBeNull();
      expect(ereignisZukunft(null)).toBeNull();
      expect(ereignisZukunft(undefined)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

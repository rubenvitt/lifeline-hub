import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { trotzdemText, useUngewoehnlich } from './ungewoehnlich';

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

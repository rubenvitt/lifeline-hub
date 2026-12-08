import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  etbOrdnungVergessenFuerTests,
  leseEtbOrdnung,
  setzeEtbOrdnung,
  useEtbOrdnung,
} from './ordnungStore';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  etbOrdnungVergessenFuerTests();
});

describe('ordnungStore (LLH-2289)', () => {
  it('ohne Eintrag gilt die Nummer', () => {
    expect(leseEtbOrdnung()).toBe('nr');
    const { result } = renderHook(() => useEtbOrdnung());
    expect(result.current).toBe('nr');
  });

  it('setzen wirkt reaktiv und bleibt auf dem Gerät gespeichert', () => {
    const { result } = renderHook(() => useEtbOrdnung());
    act(() => setzeEtbOrdnung('zeit'));
    expect(result.current).toBe('zeit');
    expect(leseEtbOrdnung()).toBe('zeit');
    expect(localStorage.getItem('lifeline.etb.ordnung')).toBe('zeit');
  });

  it('ein ungültiger gespeicherter Wert gilt als Nummer', () => {
    localStorage.setItem('lifeline.etb.ordnung', 'rueckwaerts');
    expect(leseEtbOrdnung()).toBe('nr');
  });

  it('versagt der Speicher, gilt die Wahl trotzdem im Modul', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('voll', 'QuotaExceededError');
    });
    const a = renderHook(() => useEtbOrdnung());
    const b = renderHook(() => useEtbOrdnung());
    expect(() => act(() => setzeEtbOrdnung('zeit'))).not.toThrow();
    expect(a.result.current).toBe('zeit');
    expect(b.result.current).toBe('zeit');
    expect(leseEtbOrdnung()).toBe('zeit');
  });

  it('localStorage ist null: Lesen liefert Nummer, Setzen wirkt bis zum Neuladen', () => {
    vi.stubGlobal('localStorage', null);
    expect(leseEtbOrdnung()).toBe('nr');
    setzeEtbOrdnung('zeit');
    expect(leseEtbOrdnung()).toBe('zeit');
  });
});

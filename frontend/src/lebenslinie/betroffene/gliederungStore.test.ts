import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveGliederung, useGliederung } from './gliederungStore';

const KEY = 'lfh:betroffene:gliederung';

afterEach(() => {
  vi.restoreAllMocks();
  // Nimmt der Speicher wieder an, vergisst das Modul, was es nur selbst trug.
  saveGliederung('sichtung');
  localStorage.clear();
});

describe('gliederungStore', () => {
  it('gliedert ohne Eintrag und bei einem unbekannten nach Sichtung', () => {
    expect(renderHook(() => useGliederung()).result.current).toBe('sichtung');
    for (const wert of ['quer', 'toString']) {
      localStorage.setItem(KEY, wert);
      expect(renderHook(() => useGliederung()).result.current).toBe('sichtung');
    }
  });

  it('eine Wahl gilt sofort und bleibt auf dem Gerät', () => {
    const { result } = renderHook(() => useGliederung());
    act(() => saveGliederung('ort'));
    expect(result.current).toBe('ort');
    expect(localStorage.getItem(KEY)).toBe('ort');
  });

  it('nimmt der Speicher nichts an, gilt sie bis zum Neuladen', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('voll', 'QuotaExceededError');
    });
    const { result } = renderHook(() => useGliederung());
    act(() => saveGliederung('ohne'));
    expect(result.current).toBe('ohne');
  });
});

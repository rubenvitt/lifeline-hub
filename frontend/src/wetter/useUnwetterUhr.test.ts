import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { merkeServerzeit } from '../offline/serveruhr';
import { mitVorgehenderGeraeteuhr, VORLAUF_MS } from '../test/vorgehendeUhr';
import { useUnwetterUhr } from './useUnwetterUhr';

const SERVER = Date.parse('2026-12-03T12:00:00Z');

describe('useUnwetterUhr nach der Serveruhr (LLH-2417)', () => {
  mitVorgehenderGeraeteuhr(SERVER);

  it('liest die Serverzeit, nicht die vorgehende Geräteuhr', () => {
    const { result } = renderHook(() => useUnwetterUhr(null));
    // `Date` hat Sekundenauflösung: die Messung legt die Serverzeit in die Mitte der Sekunde.
    expect(result.current).toBe(SERVER + 500);
    expect(Date.now() - result.current).toBe(VORLAUF_MS - 500);
  });

  it('liest neu, sobald sich der Versatz ändert', () => {
    const { result } = renderHook(() => useUnwetterUhr(null));
    // Neue Messung: die Serveruhr steht 2 min weiter, als das Gerät dachte.
    act(() => {
      merkeServerzeit(
        new Response(null, { headers: { Date: new Date(SERVER + 2 * 60_000).toUTCString() } }),
      );
    });
    expect(result.current).toBe(SERVER + 2 * 60_000 + 500);
  });
});

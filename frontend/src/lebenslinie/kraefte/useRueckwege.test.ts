import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useRueckwege } from './useRueckwege';

const auth = vi.hoisted(() => ({ benutzer: { id: 1 } as { id: number } | null }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => auth }));
const melde = vi.hoisted(() => vi.fn());
vi.mock('../bausteine', () => ({ useQuittung: () => melde }));

beforeEach(() => {
  auth.benutzer = { id: 1 };
  melde.mockReset();
});

describe('useRueckwege', () => {
  it('hält den Rückweg nur für die Person, die es getan hat', () => {
    const { result, rerender } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', zuruecknehmen: vi.fn() }));
    expect(result.current.get('a')?.text).toBe('A');
    auth.benutzer = { id: 2 };
    rerender();
    expect(result.current.get('a')).toBeUndefined();
  });

  it('läuft aus Quittung und Eintrag zusammen nur einmal und nach einem Fehler wieder', async () => {
    const zuruecknehmen = vi
      .fn()
      .mockRejectedValueOnce(new Error('weg'))
      .mockResolvedValue(undefined);
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', zuruecknehmen }));
    const amEintrag = result.current.get('a')!.zuruecknehmen;
    const inQuittung = melde.mock.calls[0][0].zuruecknehmen;
    await act(() => Promise.allSettled([amEintrag(), inQuittung()]));
    expect(zuruecknehmen).toHaveBeenCalledTimes(1);
    expect(result.current.get('a')).toBeDefined();
    await act(() => Promise.all([amEintrag(), inQuittung()]));
    expect(zuruecknehmen).toHaveBeenCalledTimes(2);
    expect(result.current.get('a')).toBeUndefined();
  });

  it('ein neuer Schritt am selben Eintrag ersetzt den alten, dessen Ende nimmt ihn nicht mit', async () => {
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', zuruecknehmen: () => Promise.resolve() }));
    const alt = result.current.get('a')!;
    act(() => result.current.add('a', { text: 'B', zuruecknehmen: () => Promise.resolve() }));
    await act(() => alt.zuruecknehmen());
    expect(result.current.get('a')?.text).toBe('B');
  });
});

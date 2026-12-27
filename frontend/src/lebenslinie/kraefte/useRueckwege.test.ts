import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NetzFehler } from '../../api/client';
import type { Einheit } from '../../api/types';
import { useRueckwege, type GezeigterStand } from './useRueckwege';

const auth = vi.hoisted(() => ({ benutzer: { id: 1 } as { id: number } | null }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => auth }));
const melde = vi.hoisted(() => vi.fn());
const withdraw = vi.hoisted(() => vi.fn());
const release = vi.hoisted(() => vi.fn());
const hold = vi.hoisted(() => vi.fn());
const meldeGelungen = vi.hoisted(() => vi.fn());
/** Woran gerade etwas läuft, wie im Rahmen. */
const belegt = vi.hoisted(() => new Set<string>());
vi.mock('../bausteine', () => ({
  useQuittung: () => melde,
  useWithdrawQuittung: () => withdraw,
  useHoldQuittung: () => hold,
  useAblehnungen: () => ({ meldeGelungen }),
  useIsBelegt: () => (sache: string) => belegt.has(sache),
}));

beforeEach(() => {
  auth.benutzer = { id: 1 };
  melde.mockReset();
  withdraw.mockReset();
  meldeGelungen.mockReset();
  belegt.clear();
  release.mockReset().mockImplementation(() => belegt.clear());
  hold.mockReset().mockImplementation((...sachen: string[]) => {
    sachen.forEach((sache) => belegt.add(sache));
    return release;
  });
});

const gilt = () => true;
const STAND: GezeigterStand = {
  einheit: () => undefined,
  fuehrer: () => null,
  fahrzeug: null,
  personal: null,
  material: null,
};

describe('useRueckwege', () => {
  it('hält den Rückweg nur für die Person, die es getan hat', () => {
    const { result, rerender } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt, zuruecknehmen: vi.fn() }));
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
    act(() => result.current.add('a', { text: 'A', gilt, zuruecknehmen }));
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
    act(() => result.current.add('a', { text: 'A', gilt, zuruecknehmen: () => Promise.resolve() }));
    const alt = result.current.get('a')!;
    act(() => result.current.add('a', { text: 'B', gilt, zuruecknehmen: () => Promise.resolve() }));
    await act(() => alt.zuruecknehmen());
    expect(result.current.get('a')?.text).toBe('B');
  });

  it('geht samt Quittung, sobald sein Ergebnis nicht mehr dasteht, und erst dann', () => {
    let steht = false;
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt: () => steht, zuruecknehmen: vi.fn() }));
    // Gleich nach der Antwort zeigt die Seite noch den Stand davor.
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeDefined();
    steht = true;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeDefined();
    expect(withdraw).not.toHaveBeenCalled();
    steht = false;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeUndefined();
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(melde).toHaveBeenCalledTimes(1);
  });

  it('bleibt, solange sein Ergebnis im gezeigten oder im jetzigen Stand steht', () => {
    const EINER: GezeigterStand = { ...STAND, einheit: () => ({ id: 1 }) as Einheit };
    const { result } = renderHook(() => useRueckwege());
    act(() =>
      result.current.add('a', {
        text: 'A',
        gilt: ({ einheit }) => !einheit(1),
        zuruecknehmen: vi.fn(),
      }),
    );
    act(() => result.current.check(STAND, STAND));
    act(() => result.current.check(STAND, EINER));
    act(() => result.current.check(EINER, STAND));
    expect(result.current.get('a')).toBeDefined();
    act(() => result.current.check(EINER, EINER));
    expect(result.current.get('a')).toBeUndefined();
  });

  it('ein eigener Schritt am selben Eintrag zählt erst, wenn er zu Ende ist', async () => {
    let steht = true;
    let ende!: () => void;
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt: () => steht, zuruecknehmen: vi.fn() }));
    act(() => result.current.check(STAND));
    let lauf!: Promise<void>;
    act(() => {
      lauf = result.current.track('a', () => new Promise<void>((r) => (ende = r)));
    });
    steht = false;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeDefined();
    await act(async () => {
      ende();
      await lauf;
    });
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeUndefined();
  });

  it('das eigene Zurücknehmen ändert den Stand und lässt den Rückweg, bis es fertig ist', async () => {
    let steht = true;
    let lehneAb!: (e: Error) => void;
    const zuruecknehmen = () => new Promise<void>((_, nein) => (lehneAb = nein));
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt: () => steht, zuruecknehmen }));
    act(() => result.current.check(STAND));
    const lauf = result.current.get('a')!.zuruecknehmen();
    steht = false;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeDefined();
    lehneAb(new Error('weg'));
    await expect(lauf).rejects.toThrow('weg');
    steht = true;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeDefined();
    expect(withdraw).not.toHaveBeenCalled();
  });

  it('belegt seine Sache und ihre Quittung, solange ein Schritt läuft, auch wenn er scheitert', async () => {
    let lehneAb!: (e: Error) => void;
    const { result } = renderHook(() => useRueckwege());
    let lauf!: Promise<void>;
    act(() => {
      lauf = result.current.track('a', () => new Promise<void>((_, nein) => (lehneAb = nein)));
    });
    expect(result.current.isBelegt('a')).toBe(true);
    expect(result.current.isBelegt('b')).toBe(false);
    expect(hold).toHaveBeenCalledExactlyOnceWith('a');
    expect(release).not.toHaveBeenCalled();
    await act(async () => {
      lehneAb(new Error('weg'));
      await expect(lauf).rejects.toThrow('weg');
    });
    expect(result.current.isBelegt('a')).toBe(false);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('belegt seine Sache auch beim Zurücknehmen und ruft danach, was auf das Gelingen wartet', async () => {
    let entscheide!: { ok: () => void; nein: (e: Error) => void };
    const zuruecknehmen = () =>
      new Promise<void>((ok, nein) => (entscheide = { ok: () => ok(), nein }));
    const danach = vi.fn();
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt, zuruecknehmen }));
    const weg = result.current.get('a')!;
    weg.onGelungen(danach);
    let lauf = weg.zuruecknehmen();
    expect(result.current.isBelegt('a')).toBe(true);
    await act(async () => {
      entscheide.nein(new Error('weg'));
      await expect(lauf).rejects.toThrow('weg');
    });
    expect(result.current.isBelegt('a')).toBe(false);
    expect(danach).not.toHaveBeenCalled();
    await act(async () => {
      lauf = weg.zuruecknehmen();
      entscheide.ok();
      await lauf;
    });
    expect(danach).toHaveBeenCalledTimes(1);
    expect(result.current.isBelegt('a')).toBe(false);
  });

  it('zählt je Sache, was gelungen zurückgenommen ist', async () => {
    const zuruecknehmen = vi
      .fn()
      .mockRejectedValueOnce(new Error('weg'))
      .mockResolvedValue(undefined);
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt, zuruecknehmen }));
    const weg = result.current.get('a')!;
    await act(() => expect(weg.zuruecknehmen()).rejects.toThrow('weg'));
    expect(result.current.zurueckgenommen('a')).toBe(0);
    await act(() => weg.zuruecknehmen());
    expect(result.current.zurueckgenommen('a')).toBe(1);
    expect(result.current.zurueckgenommen('b')).toBe(0);
  });

  it('liest nach einer verlorenen Antwort neu; steht der alte Stand da, ist es zurückgenommen', async () => {
    let platz = 2;
    const reload = vi.fn();
    const danach = vi.fn();
    const { result } = renderHook(() => useRueckwege(reload));
    act(() =>
      result.current.add('a', {
        text: 'A',
        gilt: () => platz === 2,
        davor: () => platz === 1,
        zuruecknehmen: () => Promise.reject(new NetzFehler()),
        betrifft: ['x'],
      }),
    );
    act(() => result.current.check(STAND));
    const weg = result.current.get('a')!;
    await act(() => expect(weg.zuruecknehmen()).rejects.toThrow(NetzFehler));
    weg.onGelungen(danach);
    expect(reload).toHaveBeenCalledTimes(1);
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeDefined();
    platz = 1;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeUndefined();
    expect(melde).toHaveBeenLastCalledWith({ text: 'Zurückgenommen: A' });
    expect(meldeGelungen).toHaveBeenLastCalledWith(['x']);
    expect(result.current.zurueckgenommen('a')).toBe(1);
    expect(danach).toHaveBeenCalledTimes(1);
  });

  it('nach einer Ablehnung heißt der alte Stand nur, dass es nichts mehr zurückzunehmen gibt', async () => {
    let platz = 2;
    const { result } = renderHook(() => useRueckwege());
    act(() =>
      result.current.add('a', {
        text: 'A',
        gilt: () => platz === 2,
        davor: () => platz === 1,
        zuruecknehmen: () => Promise.reject(new Error('voll')),
      }),
    );
    act(() => result.current.check(STAND));
    await act(() => expect(result.current.get('a')!.zuruecknehmen()).rejects.toThrow('voll'));
    platz = 1;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeUndefined();
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(melde).toHaveBeenCalledTimes(1);
  });
});

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, NetzFehler } from '../../api/client';
import type { Einheit } from '../../api/types';
import { auftragWeg, RUECKWEG_MS, useRueckwege, type GezeigterStand } from './useRueckwege';

const auth = vi.hoisted(() => ({ benutzer: { id: 1 } as { id: number } | null }));
vi.mock('../../auth/AuthContext', () => ({ useAuth: () => auth }));
const melde = vi.hoisted(() => vi.fn());
const withdraw = vi.hoisted(() => vi.fn());
const release = vi.hoisted(() => vi.fn());
const hold = vi.hoisted(() => vi.fn());
const meldeGelungen = vi.hoisted(() => vi.fn());
const isUeberholt = vi.hoisted(() => vi.fn());
/** Woran gerade etwas läuft, wie im Rahmen. */
const belegt = vi.hoisted(() => new Set<string>());
vi.mock('../bausteine', async () => ({
  ...(await vi.importActual('../bausteine/ohneAntwort')),
  useQuittung: () => melde,
  useWithdrawQuittung: () => withdraw,
  useHoldQuittung: () => hold,
  useAblehnungen: () => ({ meldeGelungen, merke: () => new Map() }),
  useIsUeberholt: () => isUeberholt,
  useIsBelegt: () => (sache: string) => belegt.has(sache),
}));

beforeEach(() => {
  auth.benutzer = { id: 1 };
  melde.mockReset();
  withdraw.mockReset();
  meldeGelungen.mockReset();
  isUeberholt.mockReset().mockReturnValue(false);
  belegt.clear();
  release.mockReset().mockImplementation(() => belegt.clear());
  hold.mockReset().mockImplementation((...sachen: string[]) => {
    sachen.forEach((sache) => belegt.add(sache));
    return release;
  });
});

const gilt = () => true;
/** Ein Stand, der erst jetzt geladen ist. */
const neu = (): GezeigterStand => ({ ...STAND, geladenAt: Date.now() + 1 });
const STAND: GezeigterStand = {
  geladenAt: 0,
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

  it('geht auch, wenn schon der erste neu geladene Stand sein Ergebnis nicht zeigt', () => {
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt: () => false, zuruecknehmen: vi.fn() }));
    // Der Server führte den Schritt anders aus, und das Neuladen war schneller als die Anzeige.
    act(() => result.current.check(neu(), STAND));
    expect(result.current.get('a')).toBeUndefined();
    expect(withdraw).toHaveBeenCalledTimes(1);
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

  /** Ein Schritt von Platz 1 nach 2, dessen Zurücknehmen keine Antwort bekommt. */
  const ohneAntwort = async (vorbehalt?: { text: string }) => {
    const platz = { jetzt: 2 };
    const reload = vi.fn();
    const { result, rerender } = renderHook(() => useRueckwege(reload));
    act(() =>
      result.current.add('a', {
        text: 'A',
        gilt: () => platz.jetzt === 2,
        davor: () => platz.jetzt === 1,
        ohneAntwort: vorbehalt,
        zuruecknehmen: () => Promise.reject(new NetzFehler()),
        betrifft: ['x'],
      }),
    );
    act(() => result.current.check(STAND));
    const weg = result.current.get('a')!;
    await act(() => expect(weg.zuruecknehmen()).rejects.toThrow('Keine Antwort'));
    expect(reload).toHaveBeenCalledTimes(1);
    return { result, rerender, platz, weg };
  };

  it('entscheidet nach einer verlorenen Antwort am ersten neu geladenen Stand', async () => {
    const { result, platz, weg } = await ohneAntwort();
    const danach = vi.fn();
    weg.onGelungen(danach);
    // Was eben noch dastand oder halb geladen ist, entscheidet nichts.
    platz.jetzt = 1;
    act(() => result.current.check(STAND));
    expect(result.current.get('a')).toBeDefined();
    act(() => result.current.check(neu()));
    expect(result.current.get('a')).toBeUndefined();
    expect(melde).toHaveBeenLastCalledWith({ text: 'Zurückgenommen: A' });
    expect(meldeGelungen).toHaveBeenLastCalledWith(['x']);
    expect(result.current.zurueckgenommen('a')).toBe(1);
    expect(danach).toHaveBeenCalledTimes(1);
  });

  it('nennt am Eintrag, was ungewiss ist, bis es entschieden ist, der nächste Schritt kommt oder jemand schließt', async () => {
    const { result, rerender, platz } = await ohneAntwort();
    expect(result.current.ungewiss('a')).toBe('A');
    auth.benutzer = { id: 2 };
    rerender();
    expect(result.current.ungewiss('a')).toBeUndefined();
    platz.jetzt = 1;
    // Für eine andere Person entscheidet sich auch nichts.
    act(() => result.current.check(neu()));
    expect(melde).toHaveBeenCalledTimes(1);
    auth.benutzer = { id: 1 };
    rerender();
    isUeberholt.mockReturnValue(true);
    rerender();
    expect(result.current.ungewiss('a')).toBeUndefined();
    isUeberholt.mockReturnValue(false);
    act(() => result.current.check(neu()));
    expect(result.current.ungewiss('a')).toBeUndefined();

    const zweiter = await ohneAntwort();
    act(() => zweiter.result.current.end('a', 'B'));
    expect(zweiter.result.current.ungewiss('a')).toBeUndefined();

    const dritter = await ohneAntwort();
    act(() => dritter.result.current.closeUngewiss('a'));
    expect(dritter.result.current.ungewiss('a')).toBeUndefined();
  });

  it.each([
    ['es kam an', 1, undefined, 'Zurückgenommen: A'],
    ['es kam nicht an', 2, 'A', 'A'],
  ])(
    'nach zehn Minuten gibt es keinen Rückweg mehr, entschieden wird es trotzdem: %s',
    async (_, jetzt, ungewiss, gemeldet) => {
      vi.useFakeTimers();
      try {
        const { result, platz } = await ohneAntwort();
        act(() => vi.advanceTimersByTime(RUECKWEG_MS));
        expect(result.current.get('a')).toBeUndefined();
        expect(result.current.ungewiss('a')).toBe('A');
        platz.jetzt = jetzt;
        act(() => result.current.check(neu()));
        expect(result.current.ungewiss('a')).toBe(ungewiss);
        expect(melde.mock.lastCall![0].text).toBe(gemeldet);
        expect(result.current.get('a')).toBeUndefined();
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ['eine Menge bucht mit derselben Kennung, der Server hat entschieden', undefined, undefined],
    ['sonst kann der erste Druck gelungen sein, der neue Stand entscheidet', () => false, 'A'],
  ])('lehnt der Server den zweiten Druck ab: %s', async (_, davor, ungewiss) => {
    const zuruecknehmen = vi
      .fn()
      .mockRejectedValueOnce(new NetzFehler())
      .mockRejectedValueOnce(new ApiError(409, 'Einsatz ist beendet'));
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt, davor, zuruecknehmen }));
    const druecke = () => act(() => Promise.allSettled([result.current.get('a')!.zuruecknehmen()]));
    await druecke();
    expect(result.current.ungewiss('a')).toBe('A');
    await druecke();
    expect(result.current.ungewiss('a')).toBe(ungewiss);
  });

  it('stellt jemand anders erst danach den alten Stand her, war es nicht mein Zurücknehmen', async () => {
    const { result, platz } = await ohneAntwort();
    act(() => result.current.check(neu()));
    expect(result.current.get('a')).toBeDefined();
    platz.jetzt = 1;
    act(() => result.current.check(neu()));
    expect(result.current.get('a')).toBeUndefined();
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(melde).toHaveBeenCalledTimes(1);
  });

  it('hält, was dabei offenblieb, bis es jemand schließt, auch über den nächsten Schritt', async () => {
    const { result, rerender, platz } = await ohneAntwort({ text: 'A ist da, ungewiss, ob ganz' });
    platz.jetzt = 1;
    act(() => result.current.check(neu()));
    expect(melde).toHaveBeenLastCalledWith({ text: 'A ist da, ungewiss, ob ganz' });
    expect(result.current.vorbehalt('a')?.text).toBe('A ist da, ungewiss, ob ganz');
    act(() => result.current.add('a', { text: 'B', gilt, zuruecknehmen: vi.fn() }));
    expect(result.current.vorbehalt('a')).toBeDefined();
    // Eine andere Person am selben Gerät sieht ihn nicht.
    auth.benutzer = { id: 2 };
    rerender();
    expect(result.current.vorbehalt('a')).toBeUndefined();
    auth.benutzer = { id: 1 };
    rerender();
    expect(result.current.vorbehalt('a')).toBeDefined();
    act(() => result.current.closeVorbehalt('a'));
    expect(result.current.vorbehalt('a')).toBeUndefined();
  });

  it('ein Schritt ohne Rückweg löst den davor samt seiner Quittung ab, an anderen Einträgen nicht', () => {
    const { result } = renderHook(() => useRueckwege());
    act(() => result.current.add('a', { text: 'A', gilt, zuruecknehmen: vi.fn() }));
    act(() => result.current.add('b', { text: 'B', gilt, zuruecknehmen: vi.fn() }));
    act(() => result.current.end('a', 'C'));
    expect(result.current.get('a')).toBeUndefined();
    expect(result.current.get('b')).toBeDefined();
    expect(melde).toHaveBeenLastCalledWith({ text: 'C' });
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

  it('jede Seite prüft nur die Rückwege ihres Bereichs', () => {
    const { result } = renderHook(() => useRueckwege());
    const nie = () => false;
    act(() => {
      result.current.add('einheit-1', { text: 'A', gilt: nie, zuruecknehmen: vi.fn() });
      result.current.add('meldung-1', {
        bereich: 'meldungen',
        text: 'B',
        gilt: ({ offene }) => offene(1) !== undefined,
        zuruecknehmen: vi.fn(),
      });
    });
    act(() => result.current.check(neu()));
    expect(result.current.get('einheit-1')).toBeUndefined();
    expect(result.current.get('meldung-1')?.text).toBe('B');
    act(() =>
      result.current.checkMeldungen({ geladenAt: Date.now() + 1, offene: () => undefined }),
    );
    expect(result.current.get('meldung-1')).toBeUndefined();
  });

  it('kennt Aufträge als eigenen Bereich', () => {
    const { result } = renderHook(() => useRueckwege());
    act(() =>
      result.current.add(auftragWeg(1), {
        bereich: 'auftraege',
        text: 'C',
        gilt: ({ auftrag }) => auftrag(1) !== undefined,
        zuruecknehmen: vi.fn(),
      }),
    );
    act(() => {
      result.current.check(neu());
      result.current.checkMeldungen({ geladenAt: Date.now() + 1, offene: () => undefined });
    });
    expect(result.current.get(auftragWeg(1))?.text).toBe('C');
    act(() =>
      result.current.checkAuftraege({ geladenAt: Date.now() + 1, auftrag: () => undefined }),
    );
    expect(result.current.get(auftragWeg(1))).toBeUndefined();
  });
});

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ThemeModeProvider, useThemeMode, type ThemeModus } from '../../theme/ThemeModeProvider';
import type { Dichte } from '../../theme/tokens';
import { lichtImRahmen, useUmstaende, type Hand, type Licht } from './useUmstaende';

const THEME = 'lifeline-hub.theme';
const NACHT = 'lifeline-hub.nacht';
const DICHTE = 'lifeline-hub.dichte';

/** Beide Seiten der einen Wahrheit: `neu` liest der neue Rahmen, `alt` das alte Benutzermenü. */
function renderBeide() {
  const { result } = renderHook(() => ({ neu: useUmstaende(), alt: useThemeMode() }), {
    wrapper: ThemeModeProvider,
  });
  return {
    neu: () => result.current.neu,
    alt: () => result.current.alt,
  };
}

/** Das Gerät meldet Dunkel; `change` stellt es im Betrieb um. */
function geraetDunkel(dunkel: boolean) {
  const echt = window.matchMedia;
  const hoerer = new Set<(e: MediaQueryListEvent) => void>();
  vi.spyOn(window, 'matchMedia').mockImplementation((abfrage) =>
    abfrage === '(prefers-color-scheme: dark)'
      ? ({
          matches: dunkel,
          addEventListener: (_: string, f: (e: MediaQueryListEvent) => void) => hoerer.add(f),
          removeEventListener: (_: string, f: (e: MediaQueryListEvent) => void) => hoerer.delete(f),
        } as unknown as MediaQueryList)
      : echt(abfrage),
  );
  return {
    change: (matches: boolean) =>
      act(() => hoerer.forEach((f) => f({ matches } as MediaQueryListEvent))),
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Licht und Hand sind die Speicher der alten Oberfläche (F3)', () => {
  test.each<[Licht, ThemeModus, string | null]>([
    ['tag', 'light', null],
    ['daemmerung', 'dark', null],
    ['nacht', 'dark', '1'],
  ])('Licht %s schreibt %s', (licht, modus, nacht) => {
    // Vorher das Gegenteil, damit jede Wahl etwas ändert.
    localStorage.setItem(THEME, modus === 'dark' ? 'light' : 'dark');
    if (licht === 'tag') localStorage.setItem(NACHT, '1');
    const { neu, alt } = renderBeide();
    act(() => neu().setLicht(licht));
    expect(neu().licht).toBe(licht);
    expect(alt().modus).toBe(modus);
    expect(document.documentElement.dataset.theme).toBe(modus);
    expect([localStorage.getItem(THEME), localStorage.getItem(NACHT)]).toEqual([modus, nacht]);
    // Das nächste Laden der Seite, auch in einem zweiten Tab.
    expect(renderBeide().neu().licht).toBe(licht);
  });

  test.each<ThemeModus>(['light', 'dark', 'system'])(
    'wer in der alten Oberfläche %s wählt, macht die Nacht aus',
    (modus) => {
      const { neu, alt } = renderBeide();
      act(() => neu().setLicht('nacht'));
      act(() => alt().setModus(modus));
      expect(neu().licht).toBe(modus === 'dark' ? 'daemmerung' : 'tag');
      expect(localStorage.getItem(NACHT)).toBeNull();
      expect(localStorage.getItem(THEME)).toBe(modus);
    },
  );

  test.each<[Dichte, Hand]>([
    ['kompakt', 'maus'],
    ['komfortabel', 'hand'],
    ['handschuh', 'handschuh'],
  ])('Dichte %s ist die Hand %s, in beide Richtungen', (dichte, hand) => {
    const vorher: Dichte = dichte === 'kompakt' ? 'handschuh' : 'kompakt';
    const { neu, alt } = renderBeide();
    act(() => alt().setDichte(vorher));
    act(() => neu().setHand(hand));
    expect(alt().dichte).toBe(dichte);
    expect(localStorage.getItem(DICHTE)).toBe(dichte);
    act(() => alt().setDichte(vorher));
    act(() => alt().setDichte(dichte));
    expect(neu().hand).toBe(hand);
  });

  test('wie das Gerät: Das Licht folgt ihm, gespeichert wird nichts', () => {
    localStorage.setItem(THEME, 'system');
    const geraet = geraetDunkel(true);
    const { neu, alt } = renderBeide();
    expect(neu().licht).toBe('daemmerung');
    geraet.change(false);
    expect(neu().licht).toBe('tag');
    expect(alt().modus).toBe('system');
    expect(localStorage.getItem(THEME)).toBe('system');
    expect(localStorage.getItem(NACHT)).toBeNull();
  });
});

describe('Die vier Zustände des Speichers', () => {
  test.each<[string, string | null, string | null, Licht]>([
    ['fehlt', null, null, 'daemmerung'],
    ['unbekannter Wert', 'dark', 'ja', 'daemmerung'],
    ['Nacht neben Hell gilt nicht', 'light', '1', 'tag'],
    ['Nacht neben System gilt nicht', 'system', '1', 'daemmerung'],
    ['Nacht ohne gespeichertes Theme', null, '1', 'nacht'],
    ['Nacht', 'dark', '1', 'nacht'],
  ])('%s', (_fall, theme, nacht, licht) => {
    geraetDunkel(true);
    if (theme) localStorage.setItem(THEME, theme);
    if (nacht) localStorage.setItem(NACHT, nacht);
    expect(renderBeide().neu().licht).toBe(licht);
    // Lesen allein schreibt nichts.
    expect([localStorage.getItem(THEME), localStorage.getItem(NACHT)]).toEqual([theme, nacht]);
  });

  test('Zugriff wirft: Dämmerung, und jede Wahl gilt bis zum Neuladen', () => {
    const wirf = () => {
      throw new DOMException('gesperrt', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: wirf, setItem: wirf, removeItem: wirf });
    const { neu } = renderBeide();
    expect(neu().licht).toBe('daemmerung');
    for (const licht of ['nacht', 'tag', 'daemmerung'] as const) {
      act(() => neu().setLicht(licht));
      expect(neu().licht).toBe(licht);
    }
  });

  test('gelöscht im Betrieb: Die Wahl steht bis zum Neuladen, danach gilt die Vorgabe', () => {
    const { neu } = renderBeide();
    act(() => neu().setLicht('nacht'));
    localStorage.clear();
    expect(neu().licht).toBe('nacht');
    expect(renderBeide().neu().licht).toBe('daemmerung');
  });
});

test('auf einer alten Seite zeigt der Rahmen statt Nacht Dämmerung, sonst die Wahl', () => {
  const lichter: Licht[] = ['tag', 'daemmerung', 'nacht'];
  expect(lichter.map((l) => lichtImRahmen(l, true))).toEqual(['tag', 'daemmerung', 'daemmerung']);
  expect(lichter.map((l) => lichtImRahmen(l, false))).toEqual(lichter);
});

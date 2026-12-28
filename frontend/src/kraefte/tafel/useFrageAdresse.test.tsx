import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { frageZiel, useFrageAdresse } from './useFrageAdresse';

function mitAdresse(url: string) {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  );
}

function lauf(url: string, behalte?: readonly string[], ohneAuftrag = false) {
  return renderHook(
    () => {
      const [aktiv, setze] = useFrageAdresse({
        ...(behalte ? { behalte } : {}),
        ohneAuftrag,
      });
      const ort = useLocation();
      return { aktiv, setze, suche: ort.search };
    },
    { wrapper: mitAdresse(url) },
  );
}

describe('useFrageAdresse (LLH-2540)', () => {
  it('liest ?frage= und ignoriert Unbekanntes', () => {
    expect([...lauf('/k?frage=frei').result.current.aktiv]).toEqual(['frei']);
    expect([...lauf('/k?frage=quatsch').result.current.aktiv]).toEqual([]);
  });

  it('liest alte Sichten weiter (LLH-2241)', () => {
    expect([...lauf('/k?sicht=frei').result.current.aktiv]).toEqual(['frei']);
    expect([...lauf('/k?sicht=aufmerksamkeit').result.current.aktiv]).toEqual([
      'rueckmeldung',
      'abloesung',
      'ausfall',
    ]);
    expect(lauf('/k?rueckmeldung_fehlt=1').result.current.aktiv.size).toBe(3);
  });

  it('schreibt nur noch frage und räumt die alten Parameter', () => {
    const { result } = lauf('/k?sicht=aufmerksamkeit&q=x&ansicht=verlauf');
    act(() => result.current.setze('ausfall'));
    expect(result.current.suche).toBe('?ansicht=verlauf&frage=ausfall');
    act(() => result.current.setze(null));
    expect(result.current.suche).toBe('?ansicht=verlauf');
  });

  it('behält auf Wunsch einen Parameter, den die Seite selbst nutzt (LLH-2547: Suche der Liste)', () => {
    const { result } = lauf('/k?ansicht=personen&q=M%C3%BCller&sicht=frei', ['q']);
    act(() => result.current.setze('rueckmeldung'));
    expect(result.current.suche).toBe('?ansicht=personen&q=M%C3%BCller&frage=rueckmeldung');
  });

  it('kennt „ohne Auftrag“ nur, wo die Seite sie anbietet, auch aus dem alten Link', () => {
    for (const url of ['/k?frage=ohne_auftrag', '/k?ohne_auftrag=1']) {
      expect([...lauf(url).result.current.aktiv]).toEqual([]);
      expect([...lauf(url, undefined, true).result.current.aktiv]).toEqual(['ohne_auftrag']);
    }
    expect([...lauf('/k?frage=da', undefined, true).result.current.aktiv]).toEqual(['da']);
    const { result } = lauf('/k?ohne_auftrag=1', undefined, true);
    act(() => result.current.setze(null));
    expect(result.current.suche).toBe('');
  });
});

describe('frageZiel (LLH-2547)', () => {
  it('gibt eine Frage als frage, alte Sammelsicht als hinweise, sonst nichts weiter', () => {
    expect(frageZiel(new Set(['frei'] as const))).toEqual({ frage: 'frei' });
    expect(frageZiel(new Set(['rueckmeldung', 'abloesung', 'ausfall'] as const))).toEqual({
      hinweise: true,
    });
    expect(frageZiel(new Set())).toEqual({});
  });
});

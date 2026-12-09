import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { useFrageAdresse } from './useFrageAdresse';

function mitAdresse(url: string) {
  return ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  );
}

function lauf(url: string) {
  return renderHook(
    () => {
      const [aktiv, setze] = useFrageAdresse();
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
});

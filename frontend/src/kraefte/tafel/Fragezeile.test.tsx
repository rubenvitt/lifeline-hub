import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import type { FrageSchluessel, FrageWert } from './fragen';
import Fragezeile from './Fragezeile';

const leer = {
  einheitIds: new Set<number>(),
  personalIds: new Set<number>(),
  nachforderungIds: new Set<number>(),
};

function w(teil: Partial<FrageWert>): FrageWert {
  return {
    ...leer,
    zustand: 'daten',
    grund: null,
    zahl: 0,
    zahlText: '0',
    zusatz: null,
    ton: 'neutral',
    ...teil,
  };
}

const FRAGEN: Record<FrageSchluessel, FrageWert> = {
  da: w({ zahl: 14, zahlText: '14', zusatz: 'Personen in 4 Einheiten' }),
  frei: w({ zahl: 2, zahlText: '2', zusatz: '1 Einheit · 1 Person', ton: 'normal' }),
  rueckmeldung: w({ zahl: 1, zahlText: '1', zusatz: 'E2, 40 min', ton: 'alarm' }),
  abloesung: w({ zustand: 'laden', zahl: null, zahlText: null }),
  ausfall: w({ zustand: 'fehler', zahl: null, zahlText: null }),
  erwartet: w({
    zustand: 'gesperrt',
    zahl: null,
    zahlText: null,
    grund: 'Nachforderungen nicht freigegeben',
  }),
};

describe('Fragezeile (LLH-2540)', () => {
  it('zeigt sechs Fragen mit Zahl und Zusatz, unbekannte Zahlen nie als 0', () => {
    renderMitProviders(<Fragezeile fragen={FRAGEN} aktiv={new Set()} onWahl={() => {}} />);
    const knoepfe = screen.getAllByRole('button');
    expect(knoepfe).toHaveLength(6);
    expect(
      screen.getByRole('button', { name: /Wer ist da\s*14\s*Personen in 4 Einheiten/ }),
    ).toBeEnabled();
    expect(screen.getByRole('button', { name: /Ablösung fällig/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Ausfall\s*\?\s*Stand unbekannt/ })).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /Erwartet\s*—\s*Nachforderungen nicht freigegeben/ }),
    ).toBeDisabled();
  });

  it('meldet die Wahl und zeigt die gewählte Frage als gedrückt', async () => {
    const onWahl = vi.fn();
    renderMitProviders(<Fragezeile fragen={FRAGEN} aktiv={new Set(['frei'])} onWahl={onWahl} />);
    const frei = screen.getByRole('button', { name: /Wer ist frei/ });
    expect(frei).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /Wer ist da/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await userEvent.click(screen.getByRole('button', { name: /Ohne Rückmeldung/ }));
    expect(onWahl).toHaveBeenCalledWith('rueckmeldung');
  });

  it('trägt Alarm in Wort und Kante, nicht nur in der Farbe (Prüfliste 6)', () => {
    renderMitProviders(<Fragezeile fragen={FRAGEN} aktiv={new Set()} onWahl={() => {}} />);
    const rm = screen.getByRole('button', { name: /Ohne Rückmeldung/ });
    expect(rm).toHaveAttribute('data-ton', 'alarm');
    expect(rm.style.boxShadow).toMatch(/6px 0px inset/);
    expect(rm).toHaveAttribute('title', 'E2, 40 min');
  });
});

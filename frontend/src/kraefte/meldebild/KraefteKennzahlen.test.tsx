import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import KraefteKennzahlen, { type KennzahlWert, type FahrzeugZahl } from './KraefteKennzahlen';

const kennzahl = (titel: string) =>
  screen
    .getAllByText(titel)
    .map((el) => el.closest('[data-lfh="kennzahl"]') as HTMLElement)
    .find(Boolean)!;

const FAHRZEUGE: KennzahlWert<FahrzeugZahl> = {
  zustand: 'daten',
  wert: { anzahl: 8, gebunden: 5, frei: 2, ausfall: 1 },
};

const basis = {
  einheiten: { zustand: 'daten', wert: { anzahl: 5, frei: 2, ohneAuftrag: 1 } } as const,
  kraefte: {
    zustand: 'daten',
    wert: { fuehrer: 1, unterfuehrer: 3, mannschaft: 8 },
  } as const,
  fahrzeuge: FAHRZEUGE,
  zulauf: null,
  onNeuladen: () => undefined,
};

describe('KraefteKennzahlen', () => {
  it('Einheiten, Kräfte, Fahrzeuge mit Notiz', () => {
    renderMitProviders(<KraefteKennzahlen {...basis} />);
    expect(kennzahl('Einheiten')).toHaveTextContent('5');
    expect(kennzahl('Einheiten')).toHaveTextContent('2 frei · 1 ohne Auftrag');
    expect(kennzahl('Kräfte')).toHaveTextContent('12');
    expect(kennzahl('Kräfte')).toHaveTextContent('1/3/8//12');
    expect(kennzahl('Fahrzeuge')).toHaveTextContent('5 gebunden · 2 frei · 1 nicht einsatzbereit');
  });

  it('eine unlesbare Teilzahl entfällt in der Notiz', () => {
    renderMitProviders(
      <KraefteKennzahlen
        {...basis}
        einheiten={{ zustand: 'daten', wert: { anzahl: 5, frei: 2, ohneAuftrag: null } }}
      />,
    );
    expect(kennzahl('Einheiten')).toHaveTextContent('2 frei');
    expect(kennzahl('Einheiten')).not.toHaveTextContent('ohne Auftrag');
  });

  it('gesperrt: „—“ mit Grund, nie 0', () => {
    renderMitProviders(
      <KraefteKennzahlen
        {...basis}
        fahrzeuge={{ zustand: 'gesperrt', grund: 'Modul Fahrzeuge gesperrt' }}
      />,
    );
    expect(kennzahl('Fahrzeuge')).toHaveTextContent('—');
    expect(kennzahl('Fahrzeuge')).toHaveTextContent('Modul Fahrzeuge gesperrt');
    expect(kennzahl('Fahrzeuge')).not.toHaveTextContent(/\b0\b/);
  });

  it('laden: keine Zahl; Fehler: Erneut abrufen', () => {
    const onNeuladen = vi.fn();
    renderMitProviders(
      <KraefteKennzahlen
        {...basis}
        einheiten={{ zustand: 'laden' }}
        kraefte={{ zustand: 'fehler' }}
        onNeuladen={onNeuladen}
      />,
    );
    expect(kennzahl('Einheiten')).not.toHaveTextContent(/\d/);
    fireEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
    expect(onNeuladen).toHaveBeenCalled();
  });

  it('Zulauf nur mit Zulauf', () => {
    const { rerender } = renderMitProviders(<KraefteKennzahlen {...basis} />);
    expect(screen.queryByText('Zulauf')).toBeNull();
    rerender(
      <KraefteKennzahlen
        {...basis}
        zulauf={{ wert: 2, notiz: '2 RTW, Eintreffen 2030', ton: 'neutral', eintraege: [] }}
      />,
    );
    expect(kennzahl('Zulauf')).toHaveTextContent('+2');
    expect(kennzahl('Zulauf')).toHaveTextContent('2 RTW, Eintreffen 2030');
  });
});

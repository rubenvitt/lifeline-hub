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

  describe('Ausweg der Kennzahl (LLH-2431, „Ein Hinweis trägt seinen Ausweg“)', () => {
    const OHNE_AUFTRAG = '/einsaetze/1/kraefteuebersicht?sicht=ohne-auftrag';
    const AUSFALL = '/einsaetze/1/fahrzeuge?f.status=nicht_verfuegbar';

    it('„ohne Auftrag“ führt auf die eingegrenzte Liste und nennt Zahl und Ziel', () => {
      renderMitProviders(
        <KraefteKennzahlen {...basis} einheitenZiel={OHNE_AUFTRAG} fahrzeugeZiel={AUSFALL} />,
      );
      const link = screen.getByRole('link', {
        name: 'Einheiten 5, 2 frei · 1 ohne Auftrag: ohne Auftrag zeigen',
      });
      expect(link).toHaveAttribute('href', OHNE_AUFTRAG);
    });

    it('„nicht einsatzbereit“ führt auf die gefilterten Fahrzeuge', () => {
      renderMitProviders(
        <KraefteKennzahlen {...basis} einheitenZiel={OHNE_AUFTRAG} fahrzeugeZiel={AUSFALL} />,
      );
      const link = screen.getByRole('link', {
        name: 'Fahrzeuge 8, 5 gebunden · 2 frei · 1 nicht einsatzbereit: nicht einsatzbereite zeigen',
      });
      expect(link).toHaveAttribute('href', AUSFALL);
    });

    it('ohne Betroffene kein Sprung: die Zelle bleibt Text', () => {
      renderMitProviders(
        <KraefteKennzahlen
          {...basis}
          einheiten={{ zustand: 'daten', wert: { anzahl: 5, frei: 5, ohneAuftrag: 0 } }}
          fahrzeuge={{ zustand: 'daten', wert: { anzahl: 8, gebunden: 5, frei: 3, ausfall: 0 } }}
          einheitenZiel={OHNE_AUFTRAG}
          fahrzeugeZiel={AUSFALL}
        />,
      );
      expect(screen.queryByRole('link')).toBeNull();
    });

    it('eine unlesbare Teilzahl oder ein gesperrtes Modul trägt keinen Sprung', () => {
      renderMitProviders(
        <KraefteKennzahlen
          {...basis}
          einheiten={{ zustand: 'daten', wert: { anzahl: 5, frei: 2, ohneAuftrag: null } }}
          fahrzeuge={{ zustand: 'gesperrt', grund: 'Modul Fahrzeuge gesperrt' }}
          einheitenZiel={OHNE_AUFTRAG}
          fahrzeugeZiel={AUSFALL}
        />,
      );
      expect(screen.queryByRole('link')).toBeNull();
    });

    it('ohne Ziel (Sprung gesperrt) bleibt die Zelle Text', () => {
      renderMitProviders(<KraefteKennzahlen {...basis} />);
      expect(screen.queryByRole('link')).toBeNull();
    });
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

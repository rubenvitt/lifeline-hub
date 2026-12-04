import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import { verschachtelteZiele } from '../../test/verschachtelteZiele';
import GliederungsPaneel, { GLIEDERUNG_KLASSE, type Gliederungszeile } from './GliederungsPaneel';

const ZEILEN: Gliederungszeile[] = [
  {
    schluessel: 1,
    ziel: '/abschnitt/1',
    kante: { farbe: 'rgb(255, 0, 0)', rolle: 'alarm' },
    titel: 'EA 1 Brandbekämpfung',
    kopf: (
      <>
        <span>kritisch</span>
        <a href="/kraefte?filter_abschnitt=1">1 Ausfall</a>
      </>
    ),
    inhalt: <span>Riegelstellung halten</span>,
    zahl: <span>1/2/9//12</span>,
  },
  {
    schluessel: 2,
    ziel: '/abschnitt/2',
    kante: null,
    titel: 'EA 2 Wasserversorgung',
    zahl: <span>0/1/4//5</span>,
  },
];

function rendere(zustand: 'daten' | 'laden' | 'fehler' | 'leer' | 'gesperrt' = 'daten') {
  return renderMitProviders(
    <GliederungsPaneel
      titel="Einsatzabschnitte"
      kennung="abschnitt"
      zustand={zustand}
      zeilen={ZEILEN}
      vorspann={<div data-testid="legende">Einheiten nach Status</div>}
      leerText="Noch keine Abschnitte."
      gesperrtText="Modul Einsatzabschnitte nicht freigegeben."
      onNeuladen={vi.fn()}
    />,
  );
}

describe('GliederungsPaneel', () => {
  it('jede Zeile trägt einen Link auf ihren Teil; sein Name ist der Inhalt der Zeile', () => {
    rendere();
    const link = screen.getByRole('link', { name: /EA 1 Brandbekämpfung/ });
    expect(link).toHaveAttribute('href', '/abschnitt/1');
    expect(link).toHaveClass(GLIEDERUNG_KLASSE.ziel);
    // Der Link umschließt nur den Titel, heißt aber wie die ganze Zeile (Kopf · Inhalt · Zahl).
    expect(link).toHaveTextContent(/^EA 1 Brandbekämpfung$/);
    expect(link).toHaveAccessibleName(
      /^EA 1 Brandbekämpfung\s*kritisch\s*1 Ausfall\s+Riegelstellung halten\s+1\/2\/9\/\/12$/,
    );
    const zeile = link.closest<HTMLElement>('[data-lfh="abschnitt"]')!;
    expect(zeile.tagName).toBe('LI');
    expect(zeile).toHaveClass(GLIEDERUNG_KLASSE.zeile);
    expect(zeile).toHaveTextContent('kritisch');
    expect(zeile).toHaveTextContent('Riegelstellung halten');
    expect(zeile).toHaveTextContent('1/2/9//12');
    expect(screen.getByTestId('legende')).toBeInTheDocument();
  });

  it('die Fläche des Links ist die Zeile: sie ist der Bezug der Auflage (LLH-2430)', () => {
    rendere();
    const zeile = screen
      .getByRole('link', { name: /EA 2 Wasserversorgung/ })
      .closest<HTMLElement>('[data-lfh="abschnitt"]')!;
    // `::after` des Links deckt die Zeile (`gliederungsPaneel.css`); ohne `relative` deckte es
    // das Paneel.
    expect(zeile).toHaveStyle({ position: 'relative' });
  });

  it('ein Ziel im Kopf ist ein eigener Link neben dem der Zeile, keiner steckt im anderen (LLH-2430)', () => {
    const { container } = rendere();
    const zeile = screen
      .getByRole('link', { name: /EA 1 Brandbekämpfung/ })
      .closest<HTMLElement>('[data-lfh="abschnitt"]')!;
    const neben = within(zeile).getByRole('link', { name: '1 Ausfall' });
    expect(neben).toHaveAttribute('href', '/kraefte?filter_abschnitt=1');
    expect(within(zeile).getAllByRole('link')).toHaveLength(2);
    expect(verschachtelteZiele(container)).toEqual([]);
  });

  it('die Lagekante trägt nur Farbe (Wort steht im Kopf), ohne Beurteilung durchsichtig', () => {
    const { container } = rendere();
    const kanten = container.querySelectorAll<HTMLElement>('[data-lfh="abschnitt-kante"]');
    expect(kanten[0]).toHaveAttribute('aria-hidden', 'true');
    expect(kanten[0]).toHaveAttribute('data-rolle', 'alarm');
    expect(kanten[0].style.background).toBe('rgb(255, 0, 0)');
    expect(kanten[1].style.backgroundColor).toBe('transparent');
  });

  it('Laden, Fehler, Leer, Gesperrt ohne Zeilen', () => {
    for (const z of ['laden', 'fehler', 'leer', 'gesperrt'] as const) {
      const { unmount } = rendere(z);
      expect(screen.queryByRole('link')).toBeNull();
      unmount();
    }
  });
});

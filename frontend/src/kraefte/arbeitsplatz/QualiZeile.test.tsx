import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import type { QualiZahl } from './arbeitsplatzKern';
import QualiZeile, { QualiDeckung } from './QualiZeile';

// Deckung des Qualifikationssolls (LLH-2548): Besatzung als Zahl, Kopfdaten als Wort.

const quali: QualiZahl[] = [
  { label: 'Sanitäter', ist: 2, soll: 2, fehlt: false },
  { label: 'Notfallsanitäter', ist: 0, soll: 1, fehlt: true },
  { label: 'Atemschutz', ist: 3, soll: null, fehlt: false },
];

describe('QualiZeile', () => {
  it('Soll als gedeckt/Soll, das Fehlende mit Wort, übrige als Zahl', () => {
    const { container } = renderMitProviders(<QualiZeile quali={quali} />);
    const eintraege = [...container.querySelectorAll('[data-lfh="einheit-quali-eintrag"]')];
    expect(eintraege.map((e) => e.textContent)).toEqual([
      'Sanitäter 2/2',
      'Notfallsanitäter 0/1 fehlt',
      'Atemschutz 3',
    ]);
    expect(screen.queryByText('kumuliert')).toBeNull();
  });

  it('mit Untereinheiten steht „kumuliert“ dabei', () => {
    renderMitProviders(<QualiZeile quali={quali} kumuliert />);
    expect(screen.getByText('kumuliert')).toBeInTheDocument();
  });
});

describe('QualiDeckung', () => {
  it('je Forderung „gedeckt“ oder „n fehlt“, ohne die Qualifikationen ohne Soll', () => {
    const { container } = renderMitProviders(<QualiDeckung quali={quali} kumuliert />);
    const zeile = container.querySelector('[data-lfh="einheit-quali-deckung"]')!;
    expect(zeile.textContent).toBe('Sanitäter gedecktNotfallsanitäter 1 fehltkumuliert');
    expect(zeile.querySelector('[data-fehlt]')?.textContent).toBe('Notfallsanitäter 1 fehlt');
  });

  it('ohne Soll nichts', () => {
    const { container } = renderMitProviders(<QualiDeckung quali={[quali[2]]} />);
    expect(container.querySelector('[data-lfh="einheit-quali-deckung"]')).toBeNull();
  });
});

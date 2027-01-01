import { screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { renderMitProviders } from '../test/utils';
import BetroffeneWeiche from './BetroffeneWeiche';

vi.mock('../lebenslinie/betroffene/BetroffeneSeite', () => ({
  default: () => <p>Neue Betroffene</p>,
}));

const RAHMEN = { gerippe: (): ReactNode => <p>Neues Gerippe</p>, handy: null };

const renderWeiche = (isNeu: boolean, suche = '?filter=vermisst') =>
  renderMitProviders(
    <NeuerRahmenContext value={isNeu ? RAHMEN : null}>
      <Routes>
        <Route
          path="/einsaetze/:id/personen"
          element={<BetroffeneWeiche alt={<p>Alte Betroffene</p>} />}
        />
      </Routes>
    </NeuerRahmenContext>,
    { route: `/einsaetze/7/personen${suche}` },
  );

describe('BetroffeneWeiche', () => {
  it('zeigt im alten Rahmen die alte Seite', () => {
    renderWeiche(false);
    expect(screen.getByText('Alte Betroffene')).toBeInTheDocument();
    expect(screen.queryByText(/^Neue/)).toBeNull();
  });

  it('zeigt im neuen Rahmen erst dessen Gerippe, dann die neue Seite', async () => {
    renderWeiche(true);
    expect(screen.getByText('Neues Gerippe')).toBeInTheDocument();
    expect(await screen.findByText('Neue Betroffene')).toBeInTheDocument();
    expect(screen.queryByText('Alte Betroffene')).toBeNull();
  });

  it.each(['ansicht=karte', 'ansicht=anmeldung', 'liste=bisher'])(
    'lässt ?%s der alten Seite',
    (suche) => {
      renderWeiche(true, `?${suche}`);
      expect(screen.getByText('Alte Betroffene')).toBeInTheDocument();
      expect(screen.queryByText(/^Neue/)).toBeNull();
    },
  );
});

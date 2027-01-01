import { screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { renderMitProviders } from '../test/utils';
import AuftraegeWeiche from './AuftraegeWeiche';

vi.mock('../lebenslinie/auftraege/AuftraegeSeite', () => ({
  default: () => <p>Neue Aufträge</p>,
}));

const RAHMEN = { gerippe: (): ReactNode => <p>Neues Gerippe</p>, handy: null };

const renderWeiche = (isNeu: boolean) =>
  renderMitProviders(
    <NeuerRahmenContext value={isNeu ? RAHMEN : null}>
      <Routes>
        <Route
          path="/einsaetze/:id/auftraege"
          element={<AuftraegeWeiche alt={<p>Alte Aufträge</p>} />}
        />
      </Routes>
    </NeuerRahmenContext>,
    { route: '/einsaetze/7/auftraege?auftrag=4' },
  );

describe('AuftraegeWeiche', () => {
  it('zeigt im alten Rahmen die alte Seite', () => {
    renderWeiche(false);
    expect(screen.getByText('Alte Aufträge')).toBeInTheDocument();
    expect(screen.queryByText(/^Neue/)).toBeNull();
  });

  it('zeigt im neuen Rahmen erst dessen Gerippe, dann die neue Seite', async () => {
    renderWeiche(true);
    expect(screen.getByText('Neues Gerippe')).toBeInTheDocument();
    expect(await screen.findByText('Neue Aufträge')).toBeInTheDocument();
    expect(screen.queryByText('Alte Aufträge')).toBeNull();
  });
});

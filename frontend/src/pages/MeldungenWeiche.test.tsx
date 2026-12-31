import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { Link, Outlet, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ModulWechselGerippe from '../einsatz/ModulWechselGerippe';
import { modulAusPfad } from '../einsatz/modulRegistry';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { renderMitProviders } from '../test/utils';
import MeldungenWeiche from './MeldungenWeiche';

let gezeichnet = 0;
vi.mock('../lebenslinie/meldungen/MeldungenSeite', () => ({
  default: function Neu({ sicht }: { sicht: string }) {
    const [nr] = useState(() => ++gezeichnet);
    return (
      <p>
        Neue Seite {nr}, {sicht}
      </p>
    );
  },
}));

const RAHMEN = { gerippe: (): ReactNode => <p>Neues Gerippe</p>, handy: null };

function Rahmen({ isNeu }: { isNeu: boolean }) {
  const { pathname } = useLocation();
  return (
    <NeuerRahmenContext value={isNeu ? RAHMEN : null}>
      <Link to="/einsaetze/7/meldungen">zu Meldungen</Link>
      <Link to="/einsaetze/7/lagemeldungen">zu Lagemeldungen</Link>
      <ModulWechselGerippe modul={modulAusPfad(pathname)}>
        <Outlet />
      </ModulWechselGerippe>
    </NeuerRahmenContext>
  );
}

const renderWeiche = (route: string, isNeu = true) =>
  renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id" element={<Rahmen isNeu={isNeu} />}>
        <Route
          path="meldungen"
          element={<MeldungenWeiche sicht="meldungen" alt={<p>Alte Meldungen</p>} />}
        />
        <Route
          path="lagemeldungen"
          element={<MeldungenWeiche sicht="lage" alt={<p>Alte Lagemeldungen</p>} />}
        />
      </Route>
    </Routes>,
    { route: `/einsaetze/7/${route}` },
  );

describe('MeldungenWeiche', () => {
  it.each([
    ['meldungen', 'Alte Meldungen'],
    ['lagemeldungen', 'Alte Lagemeldungen'],
  ])('zeigt im alten Rahmen an %s die alte Seite', (route, text) => {
    renderWeiche(route, false);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText(/Neue Seite|Neues Gerippe/)).toBeNull();
  });

  it.each([
    ['meldungen', 'meldungen'],
    ['lagemeldungen?meldung=4', 'lage'],
  ])('zeigt im neuen Rahmen an %s die neue Seite', async (route, sicht) => {
    renderWeiche(route);
    expect(await screen.findByText(/^Neue Seite/)).toHaveTextContent(sicht);
    expect(screen.queryByText(/^Alte/)).toBeNull();
  });

  it('behält die Seite zwischen beiden Adressen, ohne Gerippe dazwischen', async () => {
    const gesehen: string[] = [];
    const beobachter = new MutationObserver(() => gesehen.push(document.body.textContent ?? ''));
    renderWeiche('meldungen');
    const nummer = /\d+/.exec((await screen.findByText(/^Neue Seite/)).textContent!)![0];
    beobachter.observe(document.body, { childList: true, subtree: true, characterData: true });
    await userEvent.click(screen.getByRole('link', { name: 'zu Lagemeldungen' }));
    expect(screen.getByText(`Neue Seite ${nummer}, lage`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'zu Meldungen' }));
    expect(screen.getByText(`Neue Seite ${nummer}, meldungen`)).toBeInTheDocument();
    beobachter.disconnect();
    expect(gesehen.filter((t) => t.includes('Gerippe'))).toEqual([]);
  });
});

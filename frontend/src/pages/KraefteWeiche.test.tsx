import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactNode } from 'react';
import { Link, Outlet, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import ModulWechselGerippe from '../einsatz/ModulWechselGerippe';
import { modulAusPfad } from '../einsatz/modulRegistry';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { isAlteKraefteAnsicht } from '../kraefte/kraefteWeiche';
import { renderMitProviders } from '../test/utils';
import KraefteWeiche from './KraefteWeiche';

let gezeichnet = 0;
vi.mock('../lebenslinie/kraefte/KraefteSeite', () => ({
  default: function Neu() {
    const [nr] = useState(() => ++gezeichnet);
    return <p>Neue Tafel {nr}</p>;
  },
}));

const GERIPPE = {
  gerippe: (ort: { pathname: string; search: string }): ReactNode =>
    isAlteKraefteAnsicht(ort) ? null : <p>Neues Gerippe</p>,
};

function Rahmen({ isNeu }: { isNeu: boolean }) {
  const { pathname, search } = useLocation();
  return (
    <NeuerRahmenContext value={isNeu ? GERIPPE : null}>
      <output>{pathname + search}</output>
      <Link to="/einsaetze/7/kraefteuebersicht">zur Tafel</Link>
      <Link to="/einsaetze/7/einheiten/6">zur Einheit</Link>
      <Link to="/einsaetze/7/einheiten/6?ansicht=seite">zur Seite</Link>
      <Link to="/einsaetze/7/kraefteuebersicht?ansicht=personen">zu Personen</Link>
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
        <Route path="kraefteuebersicht" element={<KraefteWeiche alt={<p>Alte Kräfte</p>} />} />
        <Route path="einheiten/:einheitId" element={<KraefteWeiche alt={<p>Alte Einheit</p>} />} />
        <Route path="material" element={<p>Material</p>} />
      </Route>
    </Routes>,
    { route: `/einsaetze/7/${route}` },
  );
const adresse = () => screen.getByRole('status').textContent;

describe('KraefteWeiche', () => {
  it.each([
    ['kraefteuebersicht', 'Alte Kräfte'],
    ['einheiten/6', 'Alte Einheit'],
  ])('zeigt im alten Rahmen an %s die alte Seite', (route, text) => {
    renderWeiche(route, false);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it.each(['kraefteuebersicht?frage=frei', 'einheiten/6'])(
    'zeigt im neuen Rahmen an %s die neue Tafel, beim Laden ihr Gerippe',
    async (route) => {
      renderWeiche(route);
      expect(await screen.findByText(/^Neue Tafel/)).toBeInTheDocument();
      expect(adresse()).toBe(`/einsaetze/7/${route}`);
    },
  );

  it.each([
    ['kraefteuebersicht?ansicht=personen', 'Alte Kräfte'],
    ['kraefteuebersicht?ansicht=verlauf', 'Alte Kräfte'],
    ['einheiten/6?ansicht=seite', 'Alte Einheit'],
  ])('lässt im neuen Rahmen %s alt', (route, text) => {
    renderWeiche(route);
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('hält einen alten Link mit Feld auf der alten Seite, auch wenn diese das Feld räumt', () => {
    renderWeiche('einheiten/6?feld=telefon');
    expect(screen.getByText('Alte Einheit')).toBeInTheDocument();
    expect(adresse()).toBe('/einsaetze/7/einheiten/6?feld=telefon&ansicht=seite');
  });

  it('behält die Tafel zwischen beiden Adressen, ohne Gerippe dazwischen', async () => {
    const gesehen: string[] = [];
    const beobachter = new MutationObserver(() => gesehen.push(document.body.textContent ?? ''));
    renderWeiche('kraefteuebersicht');
    const tafel = (await screen.findByText(/^Neue Tafel/)).textContent!;
    beobachter.observe(document.body, { childList: true, subtree: true });
    await userEvent.click(screen.getByRole('link', { name: 'zur Einheit' }));
    expect(adresse()).toBe('/einsaetze/7/einheiten/6');
    expect(screen.getByText(tafel)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'zur Tafel' }));
    expect(screen.getByText(tafel)).toBeInTheDocument();
    beobachter.disconnect();
    expect(gesehen.filter((t) => t.includes('Gerippe'))).toEqual([]);
  });
});

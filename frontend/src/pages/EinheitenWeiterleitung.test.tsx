import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import { renderMitProviders } from '../test/utils';
import EinheitenWeiterleitung from './EinheitenWeiterleitung';

function Ort() {
  const l = useLocation();
  return <output data-testid="ort">{`${l.pathname}${l.search}`}</output>;
}

function oeffne(route: string) {
  renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einheiten" element={<EinheitenWeiterleitung />} />
      <Route path="*" element={<Ort />} />
    </Routes>,
    { route },
  );
}

/** Die Seite „Einheiten“ ist seit LLH-2542 die Tafel; `?einheit=` öffnet den Arbeitsplatz. */
describe('EinheitenWeiterleitung', () => {
  it('führt zur Tafel der Seite „Kräfte“', async () => {
    oeffne('/einsaetze/1/einheiten');
    expect(await screen.findByTestId('ort')).toHaveTextContent('/einsaetze/1/kraefteuebersicht');
  });

  it('der Bestands-Deeplink ?einheit=<id> öffnet den Arbeitsplatz der Einheit', async () => {
    oeffne('/einsaetze/1/einheiten?einheit=4');
    expect(await screen.findByTestId('ort')).toHaveTextContent('/einsaetze/1/einheiten/4');
  });

  it('eine unlesbare Kennung führt zur Tafel', async () => {
    oeffne('/einsaetze/1/einheiten?einheit=abc');
    expect(await screen.findByTestId('ort')).toHaveTextContent('/einsaetze/1/kraefteuebersicht');
  });
});

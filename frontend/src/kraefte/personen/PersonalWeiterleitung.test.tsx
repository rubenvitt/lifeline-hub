import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import { renderMitProviders } from '../../test/utils';
import PersonalWeiterleitung from './PersonalWeiterleitung';

function Ziel() {
  const { pathname, search } = useLocation();
  return <div data-testid="ziel">{`${pathname}${search}`}</div>;
}

function zeige(route: string) {
  renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/personal" element={<PersonalWeiterleitung />} />
      <Route path="/einsaetze/:id/kraefteuebersicht" element={<Ziel />} />
      <Route path="/einsaetze" element={<div data-testid="ziel">Einsätze</div>} />
    </Routes>,
    { route },
  );
}

/** Alte Links auf die Seite Personal landen in der Ansicht „Personen“ der Kräfte (LLH-2543). */
describe('PersonalWeiterleitung', () => {
  it('leitet die Liste auf die Ansicht „Personen“', async () => {
    zeige('/einsaetze/7/personal');
    expect(await screen.findByTestId('ziel')).toHaveTextContent(
      '/einsaetze/7/kraefteuebersicht?ansicht=personen',
    );
  });

  it('nimmt die Zeilenmarke ?personal= mit', async () => {
    zeige('/einsaetze/7/personal?personal=12');
    expect(await screen.findByTestId('ziel')).toHaveTextContent(
      '/einsaetze/7/kraefteuebersicht?ansicht=personen&personal=12',
    );
  });

  it('lässt eine verbogene Zeilenmarke fallen', async () => {
    zeige('/einsaetze/7/personal?personal=abc');
    expect(await screen.findByTestId('ziel')).toHaveTextContent(
      /^\/einsaetze\/7\/kraefteuebersicht\?ansicht=personen$/,
    );
  });

  it('führt bei ungültiger Einsatz-ID auf die Einsatzliste', async () => {
    zeige('/einsaetze/abc/personal');
    expect(await screen.findByTestId('ziel')).toHaveTextContent('Einsätze');
  });
});

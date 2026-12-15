import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import { renderMitProviders } from '../test/utils';
import FernmeldewesenStart from './FernmeldewesenStart';

vi.mock('../pages/KommunikationsplanPage', () => ({
  default: () => <div>Kommunikationsplan-Inhalt</div>,
}));

function PfadAnzeige() {
  const { pathname, search, hash } = useLocation();
  return <span data-testid="pfad">{`${pathname}${search}${hash}`}</span>;
}

function rendere(route: string) {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/fernmeldewesen" element={<FernmeldewesenStart />} />
      <Route path="/einsaetze/:id/fernmeldewesen/funkplan" element={<PfadAnzeige />} />
    </Routes>,
    { route },
  );
}

/** LLH-2601: die Modulroute zeigt den Kommunikationsplan; alte Funkplan-Adressen leiten um. */
describe('FernmeldewesenStart', () => {
  it('zeigt ohne ?ansicht= den Kommunikationsplan', () => {
    rendere('/einsaetze/7/fernmeldewesen');
    expect(screen.getByText('Kommunikationsplan-Inhalt')).toBeInTheDocument();
  });

  it('leitet ?ansicht= samt übriger Parameter und Anker auf den Funkplan um', async () => {
    rendere('/einsaetze/7/fernmeldewesen?ansicht=skizze&x=1#oben');
    expect(await screen.findByTestId('pfad')).toHaveTextContent(
      '/einsaetze/7/fernmeldewesen/funkplan?ansicht=skizze&x=1#oben',
    );
  });

  it('leitet die frühere Darstellung „Sprechgruppen“ auf den Funkplan um (LLH-2602)', async () => {
    rendere('/einsaetze/7/fernmeldewesen?ansicht=sprechgruppen');
    expect(await screen.findByTestId('pfad')).toHaveTextContent(
      '/einsaetze/7/fernmeldewesen/funkplan?ansicht=sprechgruppen',
    );
  });

  it('eine unbekannte Darstellung zeigt den Kommunikationsplan', () => {
    rendere('/einsaetze/7/fernmeldewesen?ansicht=quatsch');
    expect(screen.getByText('Kommunikationsplan-Inhalt')).toBeInTheDocument();
  });
});

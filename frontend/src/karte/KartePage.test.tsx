import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import type { KartenflaecheProps } from '../pages/lagekarte/Kartenflaeche';
import { FACHEBENEN } from '../pages/lagekarte/fachebenen';
import KartePage from './KartePage';

// Kein WebGL: die Karte ist ein Stub, der zeigt, was die Seite ihr gibt (wie in
// `pages/LagekartePage.test.tsx`).
vi.mock('../pages/lagekarte/Kartenflaeche', async () => {
  const { forwardRef } = await import('react');
  return {
    default: forwardRef(function KartenStub(props: Partial<KartenflaecheProps>) {
      return (
        <div data-testid="kartenflaeche-stub">
          <div data-testid="suchnadel">{JSON.stringify(props.suchnadel ?? null)}</div>
          <div data-testid="messen">{props.messen ?? 'aus'}</div>
        </div>
      );
    }),
  };
});

/** Jede Anfrage der Seite, als URL. */
let anfragen: string[] = [];
const merken = ({ request }: { request: Request }) => {
  anfragen.push(request.url);
};

beforeEach(() => {
  anfragen = [];
  server.events.on('request:start', merken);
  server.use(
    http.get('/api/map/config', () =>
      HttpResponse.json({
        online_styles: [],
        offline_verfuegbar: false,
        fachebenen_abgeschaltet: [],
      }),
    ),
    http.get('/api/place-search', ({ request }) =>
      HttpResponse.json({
        zustand: 'ok',
        treffer: [
          {
            lat: 51.5,
            lon: 9.9,
            name: `Treffer zu ${new URL(request.url).searchParams.get('q')}`,
          },
        ],
      }),
    ),
    http.get('/api/map/overlays/:quelle', () =>
      HttpResponse.json({
        status: 'ok',
        abgerufen: '2026-12-11T08:00:00Z',
        attribution: 'Quelle',
        features: { type: 'FeatureCollection', features: [] },
      }),
    ),
  );
});

afterEach(() => {
  server.events.removeListener('request:start', merken);
});

describe('KartePage — Karte ohne Einsatz (LLH-2574)', () => {
  it('sucht Orte über /api/place-search und setzt die Suchnadel', async () => {
    renderMitProviders(<KartePage />);
    await userEvent.type(await screen.findByLabelText('Ort suchen'), 'Marktplatz 3{Enter}');
    await waitFor(() =>
      expect(screen.getByTestId('suchnadel').textContent).toContain('Treffer zu Marktplatz 3'),
    );
    expect(anfragen.some((u) => new URL(u).pathname === '/api/place-search')).toBe(true);
  });

  it('spricht nicht von Kartenobjekten, die es hier nicht gibt', async () => {
    renderMitProviders(<KartePage />);
    await userEvent.type(await screen.findByLabelText('Ort suchen'), 'Rathaus');
    expect(screen.queryByText(/Kartenobjekt|Alles verortet|Nicht verortet/)).toBeNull();
  });

  it('ruft ohne Einsatz keine Einsatzroute', async () => {
    renderMitProviders(<KartePage />);
    await userEvent.type(await screen.findByLabelText('Ort suchen'), 'Rathaus{Enter}');
    // Ein Treffer: Direktflug, Name in Liste und Suchnadel-Band — auf die Nadel warten.
    await waitFor(() =>
      expect(screen.getByTestId('suchnadel').textContent).toContain('Treffer zu Rathaus'),
    );
    // Die Gruppen sind per Vorgabe zugeklappt (`useBaumKlapp`).
    await userEvent.click(screen.getByRole('button', { name: /^Fachebenen/ }));
    await userEvent.click(screen.getByRole('button', { name: /^Wasser/ }));
    await userEvent.click(screen.getByRole('switch', { name: FACHEBENEN.pegelonline.label }));
    await waitFor(() => expect(anfragen.some((u) => u.includes('/api/map/overlays/'))).toBe(true));
    expect(anfragen.filter((u) => u.includes('/api/incidents/'))).toEqual([]);
  });

  it('misst, zeichnet aber nicht', async () => {
    renderMitProviders(<KartePage />);
    await userEvent.click(await screen.findByRole('button', { name: /Messen/ }));
    expect(screen.getByTestId('messen').textContent).toBe('strecke');
    expect(screen.queryByRole('button', { name: /Zeichnen|Zeichenwerkzeuge/ })).toBeNull();
  });
});

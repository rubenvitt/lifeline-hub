import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../api/queryKeys';
import type { GeraetAnzeige } from '../api/types';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import GeraetAbschnittKarte from './GeraetAbschnittKarte';

// Die Karte selbst braucht WebGL; hier zählt nur, ob sie steht.
vi.mock('../pages/lagekarte/Kartenflaeche', () => ({ default: () => null }));

const GERAET = {
  kopplung_id: 4,
  einsatz_id: 7,
  ansicht: 'einsatzabschnitt',
  stelle_id: 20,
  stelle: 'EA Nord',
} as unknown as GeraetAnzeige;

describe('GeraetAbschnittKarte', () => {
  it('ein Verbindungsfehler verdrängt die gezeichnete Karte nicht, eine Ablehnung schon', async () => {
    server.use(
      meHandler({ ...benutzerFixture({ id: 60 }), geraet: GERAET }),
      http.get('/api/map/config', () =>
        HttpResponse.json({
          online_styles: [],
          offline_verfuegbar: false,
          offline_tiles_url: null,
          offline_attribution: null,
          offline_regionen: [],
          karten_bau_verfuegbar: false,
        }),
      ),
      http.get('/api/incidents/7', () => HttpResponse.json(einsatzFixture({ id: 7 }))),
      http.get('/api/incidents/7/sectors', () => HttpResponse.json([])),
      http.get('/api/incidents/7/units', () => HttpResponse.json([])),
      http.get('/api/incidents/7/zones', () => HttpResponse.json([])),
    );
    const { client } = renderMitProviders(<GeraetAbschnittKarte />);
    const karte = () => document.querySelector('[data-lfh="geraet-abschnitt-karte"]');
    await waitFor(() => expect(karte()).not.toBeNull());

    server.use(http.get('/api/incidents/7/sectors', () => HttpResponse.error()));
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.abschnitte(7) }));
    expect(await screen.findByText(/Stand womöglich veraltet/)).toBeInTheDocument();
    expect(karte()).not.toBeNull();

    // Ein Serverfehler lässt sie ebenso stehen (LLH-2673), erst eine Ablehnung nimmt sie weg.
    server.use(
      http.get('/api/incidents/7/sectors', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.abschnitte(7) }));
    expect(await screen.findByText(/Server antwortet nicht richtig/)).toBeInTheDocument();
    expect(karte()).not.toBeNull();

    server.use(
      http.get('/api/incidents/7/sectors', () =>
        HttpResponse.json({ error: 'weg' }, { status: 404 }),
      ),
    );
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.abschnitte(7) }));
    expect(await screen.findByText('Karte konnte nicht geladen werden')).toBeInTheDocument();
  });
});

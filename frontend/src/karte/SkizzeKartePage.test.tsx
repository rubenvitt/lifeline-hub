import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import type { KartenflaecheProps } from '../pages/lagekarte/Kartenflaeche';
import { waehleMenueEintrag } from '../test/menue';
import SkizzeKartePage from './SkizzeKartePage';

vi.mock('../pages/lagekarte/Kartenflaeche', async () => {
  const { forwardRef } = await import('react');
  return {
    default: forwardRef(function KartenStub(props: Partial<KartenflaecheProps>) {
      return (
        <>
          <div data-testid="zonen">
            {(props.zonen ?? []).map((z) => `${z.typ}:${z.label ?? ''}`).join('|')}
          </div>
          <div data-testid="start">
            {props.startAnsicht === undefined ? 'offen' : JSON.stringify(props.startAnsicht)}
          </div>
        </>
      );
    }),
  };
});

const ZONE = {
  id: 1,
  sketch_id: 3,
  kind: 'sperrgebiet',
  geometry_type: 'Polygon',
  geometry: JSON.stringify({
    type: 'Polygon',
    coordinates: [
      [
        [9.9, 51.5],
        [9.91, 51.5],
        [9.91, 51.51],
        [9.9, 51.5],
      ],
    ],
  }),
  label: 'Bühne',
  color: null,
  note: null,
  circle_center_lat: null,
  circle_center_lon: null,
  circle_radius_m: null,
  created_at: '2026-12-13T08:00:00Z',
  updated_at: '2026-12-13T08:00:00Z',
};

const skizze = (eigen: boolean) => ({
  id: 3,
  name: 'Aufbau',
  shared: !eigen,
  is_own: eigen,
  created_by_name: eigen ? 'Admin' : 'Zugführer',
  can_delete: eigen,
  zone_count: 1,
  symbol_count: 0,
  created_at: '2026-12-13T08:00:00Z',
  updated_at: '2026-12-13T08:00:00Z',
});

function zeige() {
  return renderMitProviders(
    <Routes>
      <Route path="/karte/skizzen/:skizzeId" element={<SkizzeKartePage />} />
    </Routes>,
    { route: '/karte/skizzen/3' },
  );
}

beforeEach(() => {
  server.use(
    http.get('/api/map/config', () =>
      HttpResponse.json({
        online_styles: [],
        offline_verfuegbar: false,
        fachebenen_abgeschaltet: [],
      }),
    ),
    http.get('/api/sketches/3/zones', () => HttpResponse.json([ZONE])),
    http.get('/api/sketches/3/free-symbols', () => HttpResponse.json([])),
  );
});

describe('SkizzeKartePage (LLH-2583)', () => {
  it('die eigene Skizze: zeichnen, teilen, übernehmen, löschen', async () => {
    let patch: unknown = null;
    server.use(
      http.get('/api/sketches/3', () => HttpResponse.json(skizze(true))),
      http.patch('/api/sketches/3', async ({ request }) => {
        patch = await request.json();
        return HttpResponse.json({ ...skizze(true), shared: true });
      }),
    );
    zeige();
    await waitFor(() => expect(screen.getByTestId('zonen').textContent).toBe('sperrgebiet:Bühne'));
    expect(screen.getByRole('button', { name: /Zeichenwerkzeuge/ })).toBeTruthy();
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Aufbau' }),
      'Für die Organisation teilen',
    );
    await waitFor(() => expect(patch).toEqual({ shared: true }));
  });

  it('eine fremde geteilte Skizze nur lesen, aber übernehmen', async () => {
    server.use(http.get('/api/sketches/3', () => HttpResponse.json(skizze(false))));
    zeige();
    await waitFor(() => expect(screen.getByTestId('zonen').textContent).toBe('sperrgebiet:Bühne'));
    expect(screen.queryByRole('button', { name: /Zeichenwerkzeuge/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Aufbau' }));
    expect(await screen.findByRole('menuitem', { name: 'In Einsatz übernehmen' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Umbenennen' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Skizze löschen' })).toBeNull();
  });

  it('passt die Karte nach dem Laden auf die Zeichnungen ein (LLH-2594)', async () => {
    server.use(http.get('/api/sketches/3', () => HttpResponse.json(skizze(true))));
    zeige();
    await waitFor(() =>
      expect(JSON.parse(screen.getByTestId('start').textContent ?? 'null')).toEqual({
        art: 'rahmen',
        west: 9.9,
        sued: 51.5,
        ost: 9.91,
        nord: 51.51,
      }),
    );
  });

  it('eine leere Skizze behält die Startansicht (LLH-2594)', async () => {
    server.use(
      http.get('/api/sketches/3', () => HttpResponse.json(skizze(true))),
      http.get('/api/sketches/3/zones', () => HttpResponse.json([])),
    );
    zeige();
    await waitFor(() => expect(screen.getByTestId('start').textContent).toBe('null'));
  });

  it('eine unbekannte Skizze', async () => {
    server.use(
      http.get('/api/sketches/3', () =>
        HttpResponse.json({ error: 'Nicht gefunden' }, { status: 404 }),
      ),
    );
    zeige();
    expect(await screen.findByText('Diese Skizze gibt es nicht')).toBeTruthy();
  });
});

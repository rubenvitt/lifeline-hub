import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { globalKeys } from '../api/queryKeys';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import type { SkizzenEntwurf } from '../pages/lagekarte/zeichnungsAblage';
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
          <div data-testid="zonen">
            {(props.zonen ?? []).map((z) => `${z.typ}:${z.label ?? ''}`).join('|')}
          </div>
          <div data-testid="marker">{(props.markers ?? []).map((m) => m.label).join('|')}</div>
          <div data-testid="start">
            {props.startAnsicht === undefined ? 'offen' : JSON.stringify(props.startAnsicht)}
          </div>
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
    http.get('/api/sketches', () => HttpResponse.json([])),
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

  it('misst und zeichnet mit den Zonentypen der reinen Zeichnung', async () => {
    renderMitProviders(<KartePage />);
    await userEvent.click(await screen.findByRole('button', { name: /Messen/ }));
    expect(screen.getByTestId('messen').textContent).toBe('strecke');
    await userEvent.click(screen.getByRole('button', { name: /Messen/ }));
    await userEvent.click(screen.getByRole('button', { name: /Zeichenwerkzeuge/ }));
    expect(await screen.findByRole('button', { name: 'Absperrbereich' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gefahrengebiet' })).toBeNull();
    // Ohne Zeichnung gibt es nichts abzulegen.
    expect(screen.queryByRole('button', { name: 'Ablegen' })).toBeNull();
  });
});

describe('KartePage — Skizzen (LLH-2583)', () => {
  const ZONE = JSON.stringify({
    type: 'Polygon',
    coordinates: [
      [
        [9.9, 51.5],
        [9.91, 51.5],
        [9.91, 51.51],
        [9.9, 51.5],
      ],
    ],
  });
  const entwurf: SkizzenEntwurf = {
    zonen: [
      {
        id: 1,
        einsatz_id: 0,
        typ: 'absperrbereich',
        geometrie_typ: 'Polygon',
        geometrie: ZONE,
        label: 'Festmeile',
        farbe: null,
        notiz: null,
        gefahrengebiet_id: null,
        ansicht_id: null,
        evakuierungsbezirk_id: null,
        kreis_mitte_lat: null,
        kreis_mitte_lon: null,
        kreis_radius_m: null,
        erstellt_at: '2026-12-13T08:00:00Z',
        erstellt_von: 0,
        geaendert_at: '2026-12-13T08:00:00Z',
      },
    ],
    zeichen: [],
    naechsteId: 2,
  };
  const skizze = (id: number, name: string, eigen = true) => ({
    id,
    name,
    shared: !eigen,
    is_own: eigen,
    created_by_name: eigen ? 'Admin' : 'Zugführer',
    can_delete: eigen,
    zone_count: 1,
    symbol_count: 0,
    created_at: '2026-12-13T08:00:00Z',
    updated_at: '2026-12-13T08:00:00Z',
  });

  it('zeigt eigene und geteilte Skizzen in der Leiste', async () => {
    server.use(
      http.get('/api/sketches', () =>
        HttpResponse.json([skizze(3, 'Aufbau'), skizze(4, 'Absperrung Ost', false)]),
      ),
    );
    renderMitProviders(<KartePage />);
    const aufbau = await screen.findByRole('link', { name: /Aufbau/ });
    expect(aufbau.getAttribute('href')).toBe('/karte/skizzen/3');
    expect(screen.getByRole('link', { name: /Absperrung Ost/ }).textContent).toContain(
      'Geteilt · Zugführer',
    );
  });

  it('legt den Entwurf mit Namen ab und leert ihn', async () => {
    let body: unknown = null;
    server.use(
      http.post('/api/sketches', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(skizze(9, 'Stadtfest'), { status: 201 });
      }),
    );
    const client = neuerQueryClient();
    client.setQueryData(globalKeys.skizzeEntwurf(), entwurf);
    renderMitProviders(<KartePage />, { client });
    await waitFor(() =>
      expect(screen.getByTestId('zonen').textContent).toBe('absperrbereich:Festmeile'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Ablegen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Stadtfest');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ablegen' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toEqual({
      name: 'Stadtfest',
      zones: [
        {
          kind: 'absperrbereich',
          geometry_type: 'Polygon',
          geometry: ZONE,
          label: 'Festmeile',
          color: null,
          note: null,
        },
      ],
      symbols: [],
    });
    await waitFor(() =>
      expect(client.getQueryData<SkizzenEntwurf>(globalKeys.skizzeEntwurf())?.zonen).toEqual([]),
    );
  });
});

describe('KartePage mit Planung — Karte der Planung (LLH-2582)', () => {
  const planung = { id: 7, bezeichnung: 'Stadtfest', schreibbar: true };
  beforeEach(() => {
    server.use(
      http.get('/api/plans/7/zones', () =>
        HttpResponse.json([
          {
            id: 1,
            plan_id: 7,
            kind: 'absperrbereich',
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
            label: 'Festmeile',
            color: null,
            note: null,
            circle_center_lat: null,
            circle_center_lon: null,
            circle_radius_m: null,
            created_at: '2026-12-12T08:00:00Z',
            updated_at: '2026-12-12T08:00:00Z',
          },
        ]),
      ),
      http.get('/api/plans/7/free-symbols', () =>
        HttpResponse.json([
          {
            id: 2,
            plan_id: 7,
            lat: 51.5,
            lon: 9.9,
            symbol_spec: '{}',
            label: 'Sanitätsstation',
            created_at: '2026-12-12T08:00:00Z',
            updated_at: '2026-12-12T08:00:00Z',
          },
        ]),
      ),
    );
  });

  it('zeigt Zonen und Zeichen der Planung, ohne eine Einsatzroute zu rufen', async () => {
    renderMitProviders(<KartePage planung={planung} />);
    await waitFor(() =>
      expect(screen.getByTestId('zonen').textContent).toBe('absperrbereich:Festmeile'),
    );
    await waitFor(() => expect(screen.getByTestId('marker').textContent).toBe('Sanitätsstation'));
    expect(
      screen.getByText('Stadtfest', { selector: '[data-lfh="seitenkopf-meta"]' }),
    ).toBeTruthy();
    expect(anfragen.filter((u) => u.includes('/api/incidents/'))).toEqual([]);
  });

  it('passt die Karte erst nach Zonen und Zeichen auf beide ein (LLH-2594)', async () => {
    renderMitProviders(<KartePage planung={planung} />);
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

  it('bietet nur die Zonentypen der reinen Zeichnung an', async () => {
    renderMitProviders(<KartePage planung={planung} />);
    await userEvent.click(await screen.findByRole('button', { name: /Zeichenwerkzeuge/ }));
    expect(await screen.findByRole('button', { name: 'Absperrbereich' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Absperrgrenze' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sperrgebiet' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Gefahrengebiet' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Evakuierungsbezirk' })).toBeNull();
  });

  it('nach der Übernahme nur lesen: keine Zeichenknöpfe', async () => {
    renderMitProviders(<KartePage planung={{ ...planung, schreibbar: false }} />);
    await waitFor(() =>
      expect(screen.getByTestId('zonen').textContent).toBe('absperrbereich:Festmeile'),
    );
    expect(screen.queryByRole('button', { name: /Zeichenwerkzeuge/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Messen/ })).toBeTruthy();
  });
});

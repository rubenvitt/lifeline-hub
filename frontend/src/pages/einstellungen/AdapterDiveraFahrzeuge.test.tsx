import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { oeffne, optionenVon, waehle } from '../../test/auswahlListe';
import type { DiveraFahrzeugZeile, DiveraZuordnung } from '../../api/types';
import AdapterDiveraFahrzeuge, { geaenderteZuordnung } from './AdapterDiveraFahrzeuge';

/** Paneel „Fahrzeuge“ der Art „Divera 24/7 · Fahrzeugstatus“ (LLH-2670). */

const zeile = (extra: Partial<DiveraFahrzeugZeile>): DiveraFahrzeugZeile => ({
  divera_id: 1,
  name: 'FL MUS 1/83-1',
  vehicle_type: 'RTW',
  vehicle_id: null,
  suggested_vehicle_id: null,
  fms: 2,
  fms_at: '2026-12-29 08:00:00',
  in_divera: true,
  has_catalog_status: true,
  ...extra,
});

const ZUORDNUNG: DiveraZuordnung = {
  divera_vehicles: [
    zeile({ divera_id: 1, suggested_vehicle_id: 10 }),
    zeile({ divera_id: 2, name: 'FL MUS 1/46-1', vehicle_type: 'LF', vehicle_id: 11, fms: 3 }),
    zeile({
      divera_id: 3,
      name: 'FL MUS 1/11-1',
      vehicle_type: 'ELW',
      fms: 7,
      has_catalog_status: false,
      in_divera: false,
    }),
  ],
  vehicles: [
    { id: 10, funkrufname: 'FL MUS 1/83-1', fahrzeugtyp: 'RTW' },
    { id: 11, funkrufname: 'FL MUS 1/46-1', fahrzeugtyp: 'LF 20' },
    { id: 12, funkrufname: 'FL MUS 1/11-1', fahrzeugtyp: null },
  ],
};

function stelleBereit(start: DiveraZuordnung) {
  const gesendet: unknown[] = [];
  let stand = start;
  server.use(
    http.get('/api/admin/adapter/a1/vehicles', () => HttpResponse.json(stand)),
    http.put('/api/admin/adapter/a1/vehicles', async ({ request }) => {
      const body = (await request.json()) as {
        assignments: { divera_id: number; vehicle_id: number | null }[];
      };
      gesendet.push(body);
      stand = {
        ...stand,
        divera_vehicles: stand.divera_vehicles.map((d) => {
          const e = body.assignments.find((a) => a.divera_id === d.divera_id);
          return e ? { ...d, vehicle_id: e.vehicle_id, suggested_vehicle_id: null } : d;
        }),
      };
      return HttpResponse.json(stand);
    }),
  );
  return gesendet;
}

const zeilen = () => [...document.querySelectorAll<HTMLElement>('[data-lfh="divera-fahrzeug"]')];

describe('AdapterDiveraFahrzeuge', () => {
  it('zeigt Fahrzeuge mit Status, Vorschlag und Marken', async () => {
    stelleBereit(ZUORDNUNG);
    renderMitProviders(<AdapterDiveraFahrzeuge adapterId="a1" darfSchreiben />);
    await waitFor(() => expect(zeilen()).toHaveLength(3));
    const [eins, zwei, drei] = zeilen();
    expect(eins).toHaveTextContent('FL MUS 1/83-1');
    expect(eins.querySelector('[data-lfh="divera-fms"]')!.textContent).toMatch(/^S2 · /);
    expect(eins.querySelector('[data-lfh="divera-vorschlag"]')).toHaveTextContent('Vorschlag');
    expect(zwei.querySelector('[data-lfh="divera-vorschlag"]')).toBeNull();
    expect(drei).toHaveTextContent('nicht mehr in Divera');
    expect(drei.querySelector('[data-lfh="divera-ohne-katalog"]')).toHaveTextContent(
      'Status ohne Gegenstück im Katalog',
    );
    expect(eins.querySelector('[data-lfh="divera-ohne-katalog"]')).toBeNull();
  });

  it('speichert erst mit „Speichern“, auch den Vorschlag', async () => {
    const gesendet = stelleBereit(ZUORDNUNG);
    renderMitProviders(<AdapterDiveraFahrzeuge adapterId="a1" darfSchreiben />);
    await waitFor(() => expect(zeilen()).toHaveLength(3));
    await waehle('Stammfahrzeug für FL MUS 1/11-1', 'FL MUS 1/11-1');
    expect(gesendet).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      assignments: [
        { divera_id: 1, vehicle_id: 10 },
        { divera_id: 3, vehicle_id: 12 },
      ],
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled());
    expect(document.querySelector('[data-lfh="divera-vorschlag"]')).toBeNull();
  });

  it('sperrt ein Stammfahrzeug, das schon eine andere Zeile hat', async () => {
    stelleBereit(ZUORDNUNG);
    renderMitProviders(<AdapterDiveraFahrzeuge adapterId="a1" darfSchreiben />);
    await waitFor(() => expect(zeilen()).toHaveLength(3));
    await oeffne('Stammfahrzeug für FL MUS 1/11-1');
    expect(optionenVon('Stammfahrzeug für FL MUS 1/11-1', '-disabled')).toEqual([
      'FL MUS 1/83-1 · RTW',
      'FL MUS 1/46-1 · LF 20',
    ]);
  });

  it('zeigt ohne Schreibrecht nur', async () => {
    stelleBereit(ZUORDNUNG);
    renderMitProviders(<AdapterDiveraFahrzeuge adapterId="a1" darfSchreiben={false} />);
    await waitFor(() => expect(zeilen()).toHaveLength(3));
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
    for (const z of zeilen()) {
      expect(within(z).getByRole('combobox')).toBeDisabled();
    }
  });

  it('nennt nur geänderte Zeilen', () => {
    expect(geaenderteZuordnung(ZUORDNUNG, {})).toEqual([{ divera_id: 1, vehicle_id: 10 }]);
    expect(geaenderteZuordnung(ZUORDNUNG, { 1: null, 2: null })).toEqual([
      { divera_id: 2, vehicle_id: null },
    ]);
  });
});

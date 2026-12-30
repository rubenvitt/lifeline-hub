import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import {
  akte,
  API,
  clearStand,
  druecke,
  fahrzeug,
  KATALOG,
  note,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './akteUmgebung';

// Das Druckblatt steht hier nicht zur Prüfung; es nennte jede Einheit ein zweites Mal.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const EINS = 'Musterstadt 83-1';
const ZWEI = 'Musterstadt 83-2';
const KAPUTT = {
  id: 6,
  label: 'Nicht einsatzbereit',
  fms_anker: 6,
  kategorie: 'nicht_verfuegbar',
  sortier: 4,
};

type Wunsch = { ef_id: number; erwartet_status_id: number | null };
type Beleg = { ef_id: number; status_id: number; vorher_status_id: number | null };

/** Der Sammelweg des Servers: setzt, was noch so steht, wie die Person es sah. */
const sammelweg = () =>
  server.use(
    http.post(`${API}/units/:eid/vehicles/status`, async ({ request }) => {
      const { status_id, fahrzeuge } = (await note(request)) as {
        status_id: number;
        fahrzeuge: Wunsch[];
      };
      const gesetzt: object[] = [];
      const uebersprungen: object[] = [];
      for (const { ef_id, erwartet_status_id } of fahrzeuge) {
        const f = stand.fahrzeuge.find((x) => x.id === ef_id)!;
        if ((f.status_id ?? null) !== erwartet_status_id) {
          uebersprungen.push({
            ef_id,
            funkrufname: f.funkrufname,
            grund: 'veraltet',
            status_id: f.status_id,
            status_label: f.status_label,
          });
          continue;
        }
        const neu = fahrzeug(f.id, f.funkrufname, f.einheit_id ?? null, status_id);
        stand.fahrzeuge = stand.fahrzeuge.map((x) => (x.id === f.id ? neu : x));
        gesetzt.push({
          ...neu,
          status_ruecknahme: { status_id, vorher_status_id: f.status_id, status_seit: 'x' },
        });
      }
      return HttpResponse.json({ gesetzt, uebersprungen });
    }),
    http.post(`${API}/units/:eid/vehicles/status/undo`, async ({ request }) => {
      const { belege } = (await note(request)) as { belege: Beleg[] };
      const zurueckgenommen = belege.map(({ ef_id, vorher_status_id }) => {
        const f = stand.fahrzeuge.find((x) => x.id === ef_id)!;
        const neu = fahrzeug(f.id, f.funkrufname, f.einheit_id ?? null, vorher_status_id);
        stand.fahrzeuge = stand.fahrzeuge.map((x) => (x.id === f.id ? neu : x));
        return neu;
      });
      return HttpResponse.json({ zurueckgenommen, nicht_zurueckgenommen: [] });
    }),
  );

beforeEach(() => {
  localStorage.clear();
  resetStand();
  sammelweg();
});
afterEach(clearStand);

const block = async () =>
  within(await akte()).findByRole('region', { name: 'Fahrzeuge und Besatzung' });
const oeffne = async () => {
  const b = await block();
  await druecke('Alle setzen', b);
  return b;
};
const waehle = async (b: HTMLElement, status: string) => {
  const gruppe = await within(b).findByRole('radiogroup', { name: 'Status für alle Fahrzeuge' });
  await userEvent.click(within(gruppe).getByRole('radio', { name: status }));
};
const haken = (b: HTMLElement, name: string) => within(b).getByRole('checkbox', { name });
const gesendet = (pfad: string) => stand.gesendet.filter(([w]) => w === pfad).map(([, b]) => b);

describe('Alle Fahrzeuge der Einheit setzen', () => {
  it('steht erst ab zwei Fahrzeugen', async () => {
    stand.fahrzeuge = [fahrzeug(20, EINS, 1, 2)];
    renderSeite();
    const b = await block();
    await within(b).findByRole('group', { name: EINS });
    expect(within(b).queryByRole('button', { name: 'Alle setzen' })).toBeNull();
  });

  it('nennt je Fahrzeug alt → neu und setzt alle mit dem gesehenen Status', async () => {
    renderSeite();
    const b = await oeffne();
    await waehle(b, 'S3');
    expect(haken(b, EINS)).toHaveAttribute('aria-checked', 'true');
    expect(haken(b, EINS)).toHaveAccessibleDescription('S2 → S3');
    expect(haken(b, ZWEI)).toHaveAccessibleDescription('S4 → S3');
    await druecke('2 Fahrzeuge auf S3 setzen', b);

    expect(gesendet('POST units/1/vehicles/status')).toEqual([
      {
        status_id: 3,
        fahrzeuge: [
          { ef_id: 20, erwartet_status_id: 2 },
          { ef_id: 21, erwartet_status_id: 4 },
        ],
      },
    ]);
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug: S3 für 2 Fahrzeuge'));
    // Die Wahl ist zu, die Fahrzeuge zeigen den neuen Stand.
    expect(within(b).queryByRole('radiogroup', { name: 'Status für alle Fahrzeuge' })).toBeNull();
    await waitFor(() => expect(within(b).getAllByText(/S3 Auf Anfahrt/)).toHaveLength(2));
  });

  it('lässt aus, was schon so steht, und wählt „nicht verfügbar“ nicht vor', async () => {
    server.use(http.get('/api/vehicle-statuses', () => HttpResponse.json([...KATALOG, KAPUTT])));
    stand.fahrzeuge = [
      fahrzeug(20, EINS, 1, 4),
      fahrzeug(21, ZWEI, 1, 6),
      fahrzeug(22, 'Musterstadt 83-3', 1, 2),
    ];
    renderSeite();
    const b = await oeffne();
    await waehle(b, 'S4');
    expect(haken(b, EINS)).toHaveAttribute('aria-checked', 'false');
    expect(haken(b, EINS)).toHaveAttribute('aria-disabled', 'true');
    expect(haken(b, EINS)).toHaveAccessibleDescription(/S4 steht/);
    expect(haken(b, ZWEI)).toHaveAttribute('aria-checked', 'false');
    expect(haken(b, 'Musterstadt 83-3')).toHaveAttribute('aria-checked', 'true');
    await within(b).findByRole('button', { name: '1 Fahrzeug auf S4 setzen' });

    await userEvent.click(haken(b, ZWEI));
    await druecke('2 Fahrzeuge auf S4 setzen', b);
    expect(gesendet('POST units/1/vehicles/status')).toEqual([
      {
        status_id: 4,
        fahrzeuge: [
          { ef_id: 21, erwartet_status_id: 6 },
          { ef_id: 22, erwartet_status_id: 2 },
        ],
      },
    ]);
  });

  it('nennt, was inzwischen jemand anders gesetzt hat', async () => {
    renderSeite();
    const b = await oeffne();
    await waehle(b, 'S3');
    // Am Funk gesetzt, die Akte zeigt noch den alten Stand.
    stand.fahrzeuge = stand.fahrzeuge.map((f) => (f.id === 21 ? fahrzeug(21, ZWEI, 1, 2) : f));
    await druecke('2 Fahrzeuge auf S3 setzen', b);

    await within(b).findByText(`${ZWEI} nicht gesetzt: inzwischen S2`);
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug: S3 für 1 Fahrzeug'));
  });

  it('nimmt mit einem Druck alle zurück', async () => {
    renderSeite();
    const b = await oeffne();
    await waehle(b, 'S3');
    await druecke('2 Fahrzeuge auf S3 setzen', b);
    await waitFor(() => expect(quittung()).toHaveTextContent('S3 für 2 Fahrzeuge'));

    await druecke('Zurücknehmen', b);
    await waitFor(() =>
      expect(gesendet('POST units/1/vehicles/status/undo')).toEqual([
        {
          belege: [
            { ef_id: 20, status_id: 3, vorher_status_id: 2, status_seit: 'x' },
            { ef_id: 21, status_id: 3, vorher_status_id: 4, status_seit: 'x' },
          ],
        },
      ]),
    );
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen'));
    await within(b).findByText(/S2 Frei auf Wache/);
    await within(b).findByText(/S4 Am Einsatzort/);
  });

  it('schließt mit „Behalten“, ohne zu senden', async () => {
    renderSeite();
    const b = await oeffne();
    await waehle(b, 'S3');
    await druecke('Behalten', b);
    expect(within(b).queryByRole('radiogroup', { name: 'Status für alle Fahrzeuge' })).toBeNull();
    expect(within(b).getByRole('button', { name: 'Alle setzen' })).toHaveFocus();
    expect(gesendet('POST units/1/vehicles/status')).toEqual([]);
    expect(screen.queryByText(/S3 für/)).toBeNull();
  });
});

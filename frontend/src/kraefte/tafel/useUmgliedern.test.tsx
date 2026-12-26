import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, EinsatzPersonal } from '../../api/types';
import { server } from '../../test/server';
import { namenAus, type Schritt } from './umgliedernKern';
import { QUITTUNG_MS, RUECKGAENGIG_VERALTET, useUmgliedern } from './useUmgliedern';

/**
 * Umgliedern mit Quittung (LLH-2541): optimistisch, Feld-CAS mit Konfliktdialog, Rückgängig als
 * Gegenschritt mit dem gesetzten Stand als `expected`.
 */

const EINHEITEN = [
  { id: 2, name: 'Betreuungsgruppe', abschnitt_id: 10, ueber_einheit_id: null },
  { id: 3, name: 'Logistik', abschnitt_id: null, ueber_einheit_id: null },
] as unknown as Einheit[];
const namen = namenAus(
  EINHEITEN,
  [{ id: 20, funkrufname: 'Musterstadt 19-1' }],
  [
    { id: 10, name: 'Betreuung' },
    { id: 11, name: 'Logistik' },
  ],
);

const UMSETZEN: Schritt = {
  art: 'person',
  epId: 7,
  name: 'Tim Exempel',
  von: { unit_id: 3, vehicle_id: null },
  nach: { unit_id: 2, vehicle_id: 20 },
};

let personal: EinsatzPersonal[];
let bodies: unknown[];

function platz(antwort?: (body: { expected?: unknown }) => Response | Promise<Response>) {
  server.use(
    http.put('/api/incidents/1/personnel/7/placement', async ({ request }) => {
      const body = (await request.json()) as {
        unit_id: number | null;
        vehicle_id: number | null;
        expected?: { unit_id: number | null; vehicle_id: number | null };
      };
      bodies.push(body);
      if (antwort) return antwort(body);
      const p = personal[0];
      if (
        body.expected &&
        (body.expected.unit_id !== (p.einheit_id ?? null) ||
          body.expected.vehicle_id !== (p.fahrzeug_id ?? null))
      ) {
        return HttpResponse.json({ error: 'veraltet', grund: 'veraltet' }, { status: 409 });
      }
      personal[0] = { ...p, einheit_id: body.unit_id, fahrzeug_id: body.vehicle_id };
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json(personal)),
    http.get('/api/incidents/1/units', () => HttpResponse.json(EINHEITEN)),
  );
}

function setup() {
  // Ohne Beobachter hielte `gcTime: 0` die Listen nicht über die Invalidierung hinweg.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(einsatzKeys.personal(1), personal);
  client.setQueryData(einsatzKeys.einheiten(1), EINHEITEN);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AntApp>{children}</AntApp>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => useUmgliedern(1, namen), { wrapper });
  return { client, result };
}

const personIm = (client: ReturnType<typeof setup>['client']) =>
  client.getQueryData<EinsatzPersonal[]>(einsatzKeys.personal(1))?.[0];

beforeEach(() => {
  bodies = [];
  personal = [{ id: 7, name: 'Tim Exempel', einheit_id: 3, fahrzeug_id: null } as EinsatzPersonal];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useUmgliedern (LLH-2541)', () => {
  it('zeigt den neuen Platz vor der Antwort und quittiert danach', async () => {
    let frei!: () => void;
    const gehalten = new Promise<void>((r) => (frei = r));
    platz(async () => {
      await gehalten;
      personal[0] = { ...personal[0], einheit_id: 2, fahrzeug_id: 20 };
      return new HttpResponse(null, { status: 204 });
    });
    const { client, result } = setup();
    act(() => result.current.fuehreAus(UMSETZEN));
    expect(personIm(client)).toMatchObject({ einheit_id: 2, fahrzeug_id: 20 });
    expect(result.current.quittung).toMatchObject({
      text: 'Tim Exempel → Betreuungsgruppe (19-1)',
      laeuft: true,
    });
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      unit_id: 2,
      vehicle_id: 20,
      expected: { unit_id: 3, vehicle_id: null },
    });
    frei();
    await waitFor(() => expect(result.current.quittung?.laeuft).toBe(false));
    expect(result.current.quittung?.fehler).toBeNull();
  });

  it('nimmt die Anzeige bei einem Fehler zurück und nennt den Grund', async () => {
    platz(() => HttpResponse.json({ error: 'Fahrzeug gehört nicht zur Einheit' }, { status: 422 }));
    const { client, result } = setup();
    act(() => result.current.fuehreAus(UMSETZEN));
    await waitFor(() =>
      expect(result.current.quittung?.fehler).toBe('Fahrzeug gehört nicht zur Einheit'),
    );
    expect(personIm(client)).toMatchObject({ einheit_id: 3, fahrzeug_id: null });
  });

  it('fragt bei 409 „Zwischenzeitlich geändert“', async () => {
    platz();
    personal[0] = { ...personal[0], einheit_id: 2, fahrzeug_id: null };
    const { result } = setup();
    act(() => result.current.fuehreAus(UMSETZEN));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Zwischenzeitlich geändert');
    expect(dialog).toHaveTextContent('Platz von „Tim Exempel“ inzwischen: „Betreuungsgruppe“');
  });

  it('ein 409 trägt nur die eigene Einheit frisch ein, und so bleibt sie stehen', async () => {
    let weiter!: () => void;
    const gehalten = new Promise<void>((r) => (weiter = r));
    // Ein anderer hat die Betreuungsgruppe herausgenommen.
    const stand = [{ ...EINHEITEN[0], abschnitt_id: null }, EINHEITEN[1]];
    server.use(
      http.patch('/api/incidents/1/units/2', () =>
        HttpResponse.json({ error: 'veraltet', grund: 'veraltet' }, { status: 409 }),
      ),
      http.patch('/api/incidents/1/units/3', async () => {
        await gehalten;
        stand[1] = { ...stand[1], abschnitt_id: 10 };
        return HttpResponse.json(stand[1]);
      }),
      http.get('/api/incidents/1/units', () => HttpResponse.json(stand)),
    );
    const { client, result } = setup();
    const plaetze = () =>
      client.getQueryData<Einheit[]>(einsatzKeys.einheiten(1))?.map((e) => e.abschnitt_id);
    act(() =>
      result.current.fuehreAus({ art: 'abschnitt', eid: 3, name: 'Logistik', von: null, nach: 10 }),
    );
    act(() =>
      result.current.fuehreAus({
        art: 'abschnitt',
        eid: 2,
        name: 'Betreuungsgruppe',
        von: 10,
        nach: 11,
      }),
    );
    expect(await screen.findByRole('dialog')).toHaveTextContent('inzwischen: ohne Angabe');
    expect(plaetze()).toEqual([null, 10]);
    fireEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() => expect(result.current.quittung).toBeNull());
    expect(plaetze()).toEqual([null, 10]);
    weiter();
    await waitFor(() => expect(client.isMutating() + client.isFetching()).toBe(0));
    expect(plaetze()).toEqual([null, 10]);
  });

  it('schickt beim Rückgängig den Gegenschritt mit dem gesetzten Stand', async () => {
    platz();
    const { client, result } = setup();
    act(() => result.current.fuehreAus(UMSETZEN));
    await waitFor(() => expect(result.current.quittung?.laeuft).toBe(false));
    act(() => result.current.rueckgaengig());
    await waitFor(() => expect(result.current.quittung).toBeNull());
    expect(bodies[1]).toEqual({
      unit_id: 3,
      vehicle_id: null,
      expected: { unit_id: 2, vehicle_id: 20 },
    });
    await waitFor(() => expect(personIm(client)).toMatchObject({ einheit_id: 3 }));
  });

  it('nennt einen Konflikt beim Rückgängig in der Zeile', async () => {
    platz();
    const { result } = setup();
    act(() => result.current.fuehreAus(UMSETZEN));
    await waitFor(() => expect(result.current.quittung?.laeuft).toBe(false));
    // Ein anderer Arbeitsplatz setzt die Person inzwischen woanders hin.
    personal[0] = { ...personal[0], einheit_id: 3, fahrzeug_id: null };
    act(() => result.current.rueckgaengig());
    await waitFor(() => expect(result.current.quittung?.fehler).toBe(RUECKGAENGIG_VERALTET));
    expect(result.current.quittung?.richtung).toBe('zurueck');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('räumt die Quittung nach 10 Minuten und beim nächsten Schritt', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    platz();
    const { result } = setup();
    act(() => result.current.fuehreAus(UMSETZEN));
    await waitFor(() => expect(result.current.quittung?.laeuft).toBe(false));
    act(() => vi.advanceTimersByTime(QUITTUNG_MS - 1000));
    expect(result.current.quittung).not.toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.quittung).toBeNull();

    act(() => result.current.fuehreAus({ ...UMSETZEN, von: UMSETZEN.nach, nach: UMSETZEN.von }));
    expect(result.current.quittung?.text).toBe('Tim Exempel → Logistik');
  });

  it('sendet nichts für einen Schritt ohne Wirkung', () => {
    platz();
    const { result } = setup();
    act(() => result.current.fuehreAus({ ...UMSETZEN, nach: UMSETZEN.von }));
    expect(result.current.quittung).toBeNull();
    expect(bodies).toHaveLength(0);
  });

  it('setzt den Abschnitt einer Einheit per PATCH mit erwartet', async () => {
    const patches: unknown[] = [];
    server.use(
      http.patch('/api/incidents/1/units/2', async ({ request }) => {
        patches.push(await request.json());
        return HttpResponse.json({ ...EINHEITEN[0], abschnitt_id: 11 });
      }),
      http.get('/api/incidents/1/units', () => HttpResponse.json(EINHEITEN)),
    );
    const { client, result } = setup();
    act(() =>
      result.current.fuehreAus({
        art: 'abschnitt',
        eid: 2,
        name: 'Betreuungsgruppe',
        von: 10,
        nach: 11,
      }),
    );
    expect(client.getQueryData<Einheit[]>(einsatzKeys.einheiten(1))?.[0]).toMatchObject({
      abschnitt_id: 11,
    });
    await waitFor(() => expect(result.current.quittung?.laeuft).toBe(false));
    expect(result.current.quittung?.text).toBe('Betreuungsgruppe → Logistik');
    expect(patches).toEqual([{ abschnitt_id: 11, erwartet: { abschnitt_id: 10 } }]);
  });

  it('Rückgängig nach dem Entlassen einer Einheit ruft die Rücknahme und schließt die Zeile', async () => {
    let gerufen = 0;
    server.use(
      http.post('/api/incidents/1/units/2/stand-down/undo', () => {
        gerufen += 1;
        return HttpResponse.json({ ausgelassen: [] });
      }),
      http.get('/api/incidents/1/units', () => HttpResponse.json(EINHEITEN)),
      http.get('/api/incidents/1/personnel', () => HttpResponse.json(personal)),
    );
    const { result } = setup();
    act(() => result.current.zeigeEntlassung(2, 'Betreuungsgruppe'));
    expect(result.current.quittung).toMatchObject({ text: 'Betreuungsgruppe entlassen' });
    act(() => result.current.rueckgaengig());
    await waitFor(() => expect(result.current.quittung).toBeNull());
    expect(gerufen).toBe(1);
  });

  it('nennt nach der Rücknahme, was nicht zurückkam, und bietet kein zweites Rückgängig', async () => {
    server.use(
      http.post('/api/incidents/1/units/2/stand-down/undo', () =>
        HttpResponse.json({
          ausgelassen: [{ bezeichnung: 'Tim Exempel', grund: 'inzwischen neu disponiert' }],
        }),
      ),
      http.get('/api/incidents/1/units', () => HttpResponse.json(EINHEITEN)),
      http.get('/api/incidents/1/personnel', () => HttpResponse.json(personal)),
    );
    const { result } = setup();
    act(() => result.current.zeigeEntlassung(2, 'Betreuungsgruppe'));
    act(() => result.current.rueckgaengig());
    await waitFor(() => expect(result.current.quittung?.laeuft).toBe(false));
    expect(result.current.quittung).toMatchObject({
      text: 'Betreuungsgruppe wieder im Einsatz, ohne Tim Exempel (inzwischen neu disponiert)',
      endgueltig: true,
      fehler: null,
    });
  });

  it('eine abgelehnte Rücknahme steht als Grund in der Zeile', async () => {
    server.use(
      http.post('/api/incidents/1/units/2/stand-down/undo', () =>
        HttpResponse.json({ error: 'Die Frist ist abgelaufen' }, { status: 409 }),
      ),
      http.get('/api/incidents/1/units', () => HttpResponse.json(EINHEITEN)),
      http.get('/api/incidents/1/personnel', () => HttpResponse.json(personal)),
    );
    const { result } = setup();
    act(() => result.current.zeigeEntlassung(2, 'Betreuungsgruppe'));
    act(() => result.current.rueckgaengig());
    await waitFor(() => expect(result.current.quittung?.fehler).toBeTruthy());
    expect(result.current.quittung).toMatchObject({
      text: 'Betreuungsgruppe entlassen',
      richtung: 'zurueck',
    });
  });
});

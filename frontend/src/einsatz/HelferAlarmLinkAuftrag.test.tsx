import { http, HttpResponse } from 'msw';
import { act, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { rechteFuer } from '../test/rechte';
import type { EinsatzAnzeige } from '../api/types';
import HelferAlarmLinkAuftrag from './HelferAlarmLinkAuftrag';

/**
 * Link-Auftrag `?helfer-alarm` (LLH-2580): öffnet im Einsatz den Dialog „Helfer alarmieren“, nur
 * mit Recht, einmal, und räumt sich weg. Ausgelöst wird nichts (ADR-0176).
 */

const einsatz = (over: Partial<EinsatzAnzeige> = {}): EinsatzAnzeige =>
  ({
    id: 5,
    bezeichnung: 'MANV15 Musterstadt',
    status: 'aktiv',
    begonnen_at: '2026-12-24 08:00:00',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
    ...over,
  }) as EinsatzAnzeige;

function Adresse() {
  const { pathname, search } = useLocation();
  return <span data-testid="adresse">{`${pathname}${search}`}</span>;
}

function aufbau(route: string, e: EinsatzAnzeige = einsatz()) {
  const alarme: unknown[] = [];
  server.use(
    http.get('/api/incidents/5/helper-alarms/reachability', () =>
      HttpResponse.json([{ group_id: 7, name: 'Sanität', devices: 4, reachable: 3 }]),
    ),
    http.post('/api/incidents/5/helper-alarms', async ({ request }) => {
      alarme.push(await request.json());
      return HttpResponse.json({ id: 1, devices: 4, reachable: 3 }, { status: 201 });
    }),
  );
  renderMitProviders(
    <Routes>
      <Route
        path="/einsaetze/:id/*"
        element={
          <>
            <HelferAlarmLinkAuftrag einsatz={e} />
            <Adresse />
          </>
        }
      />
    </Routes>,
    { route },
  );
  return alarme;
}

describe('HelferAlarmLinkAuftrag (LLH-2580)', () => {
  it('öffnet den Dialog, räumt den Auftrag und alarmiert nicht von selbst', async () => {
    const alarme = aufbau('/einsaetze/5/etb?helfer-alarm=1');
    const dialog = await screen.findByRole('dialog', { name: 'Helfer alarmieren' });
    expect(await within(dialog).findByText('Sanität')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('adresse')).toHaveTextContent(/etb$/));
    // Nichts vorgewählt, nichts ausgelöst.
    expect(within(dialog).getByRole('button', { name: 'Alarm auslösen' })).toBeDisabled();
    expect(alarme).toEqual([]);
  });

  it('ohne Recht „Helfer“ räumt er nur', async () => {
    aufbau('/einsaetze/5/etb?helfer-alarm=1', einsatz({ meine_rechte: [] }));
    await waitFor(() => expect(screen.getByTestId('adresse')).toHaveTextContent(/etb$/));
    expect(screen.queryByRole('dialog', { name: 'Helfer alarmieren' })).toBeNull();
  });

  it('am abgeschlossenen Einsatz räumt er nur', async () => {
    aufbau('/einsaetze/5/etb?helfer-alarm=1', einsatz({ status: 'abgeschlossen' }));
    await waitFor(() => expect(screen.getByTestId('adresse')).toHaveTextContent(/etb$/));
    expect(screen.queryByRole('dialog', { name: 'Helfer alarmieren' })).toBeNull();
  });

  it('auf der Index-Route wartet er auf die Weiche', async () => {
    aufbau('/einsaetze/5?helfer-alarm=1');
    // Ein Takt für Effekte: der Auftrag bleibt stehen, der Dialog zu.
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.getByTestId('adresse')).toHaveTextContent('/einsaetze/5?helfer-alarm=1');
    expect(screen.queryByRole('dialog', { name: 'Helfer alarmieren' })).toBeNull();
  });

  it('ohne Auftrag bleibt der Dialog zu', async () => {
    aufbau('/einsaetze/5/etb');
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByRole('dialog', { name: 'Helfer alarmieren' })).toBeNull();
  });
});

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import { http, HttpResponse } from 'msw';
import { appRouten } from '../App';
import { meHandler, server } from '../test/server';
import { neuerQueryClient } from '../test/utils';
import { benutzerFixture, einsatzFixture } from '../test/fixtures';
import { FakeEventSource } from '../test/eventSource';
import type { LagemonitorAnzeige } from '../api/types';
import { ThemeModeProvider } from '../theme/ThemeModeProvider';
import { spieleAlarmTon } from '../alarm/alarmTon';
import { rechteFuer } from '../test/rechte';

vi.mock('../alarm/alarmTon', async (original) => ({
  ...(await original<typeof import('../alarm/alarmTon')>()),
  spieleAlarmTon: vi.fn(),
}));
vi.mock('hls.js', () => ({ default: { isSupported: () => false } }));
// jsdom hat kein WebGL: die Karte selbst prüft `e2e/geraet-lagemonitor.spec.ts`.
vi.mock('../geraet/LagemonitorKarte', async (original) => ({
  ...(await original<typeof import('../geraet/LagemonitorKarte')>()),
  default: () => <div data-lfh="lagemonitor-karte" />,
}));

/**
 * Die Wand (LLH-2730): die Fläche des Lagemonitors für eine Person, ohne Rahmen, nur Ansehen, nur
 * „Vollbild“ und „Wand schließen“.
 */

const lage: LagemonitorAnzeige = {
  stand_at: '2026-10-04 10:00:00',
  betroffene: {
    gesamt: 12,
    patienten: 5,
    sk1: 1,
    sk2: 2,
    sk3: 1,
    sk4: 1,
    tot: 0,
    unverletzt: 4,
    ohne: 3,
    vermisst: 2,
    abgeschlossen: 0,
  },
  kraefte: { einheiten: 4, personal: 38, staerke: { fuehrer: 2, unterfuehrer: 6, mannschaft: 30 } },
  uhs: [],
  zonen: [],
  abschnitte: [],
  sofortmeldungen_offen: 0,
  programm: [],
};

const abrufe: string[] = [];

function bereit() {
  abrufe.length = 0;
  server.use(
    meHandler(benutzerFixture({ id: 3, anzeigename: 'Lage Leiter' })),
    http.get('/api/incidents/:id', ({ params }) =>
      HttpResponse.json(
        einsatzFixture({
          id: Number(params.id),
          bezeichnung: `Einsatz ${String(params.id)}`,
          meine_rolle: 'einsatzleitung',
          meine_rechte: rechteFuer('einsatzleitung'),
        }),
      ),
    ),
    http.get('/api/incidents/:id/situation-monitor', ({ params, request }) => {
      abrufe.push(new URL(request.url).pathname);
      return HttpResponse.json({
        ...lage,
        betroffene: { ...lage.betroffene, gesamt: Number(params.id) },
      });
    }),
  );
}

function renderApp(route: string) {
  const router = createMemoryRouter(appRouten, { initialEntries: [route] });
  render(
    <QueryClientProvider client={neuerQueryClient()}>
      <ThemeModeProvider>
        <ConfigProvider>
          <AntApp>
            <RouterProvider router={router} />
          </AntApp>
        </ConfigProvider>
      </ThemeModeProvider>
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  vi.stubGlobal('EventSource', FakeEventSource);
  Object.defineProperty(document.documentElement, 'requestFullscreen', {
    configurable: true,
    value: vi.fn(async () => undefined),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(spieleAlarmTon).mockClear();
  FakeEventSource.zuruecksetzen();
  localStorage.clear();
});

describe('Wand (LLH-2730)', () => {
  it('zeigt die Fläche des Lagemonitors ohne Rahmen, mit „Wand“ in der Statusleiste', async () => {
    bereit();
    renderApp('/einsaetze/7/wand');
    const betroffene = await screen.findByRole('region', { name: 'Betroffene' });
    expect(betroffene).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Kräfte' })).toBeInTheDocument();
    const leiste = document.querySelector('[data-lfh="monitor-statusleiste"]') as HTMLElement;
    expect(within(leiste).getByText('Wand')).toBeInTheDocument();
    expect(await within(leiste).findByText('Einsatz 7')).toBeInTheDocument();
    // Kein Rahmen: keine Navigation, keine Schreibzeile, kein „Anzeige starten“.
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Anzeige starten' })).toBeNull();
    // Bedienbar sind nur „Vollbild“ und „Wand schließen“.
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Vollbild',
      'Wand schließen',
    ]);
    expect(abrufe).toEqual(['/api/incidents/7/situation-monitor']);
  });

  it('Kacheln nehmen keinen Klick an, und die Wand spielt keinen Ton', async () => {
    bereit();
    const router = renderApp('/einsaetze/7/wand');
    const betroffene = await screen.findByRole('region', { name: 'Betroffene' });
    expect(betroffene.closest('main')).toHaveStyle({ pointerEvents: 'none' });
    fireEvent.click(betroffene);
    // Langes Drücken auf die Statusleiste öffnet kein Menü.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const leiste = document.querySelector('[data-lfh="monitor-statusleiste"]') as HTMLElement;
    fireEvent.pointerDown(leiste);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    vi.useRealTimers();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.state.location.pathname).toBe('/einsaetze/7/wand');
    expect(spieleAlarmTon).not.toHaveBeenCalled();
  });

  it('„Vollbild“ fordert Vollbild an, „Wand schließen“ schließt das Fenster', async () => {
    bereit();
    const schliessen = vi.fn();
    vi.stubGlobal('close', schliessen);
    const router = renderApp('/einsaetze/7/wand');
    fireEvent.click(await screen.findByRole('button', { name: 'Vollbild' }));
    expect(document.documentElement.requestFullscreen).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Wand schließen' }));
    expect(schliessen).toHaveBeenCalled();
    // Bleibt das Fenster offen (Adresse von Hand), geht es zurück in den Einsatz.
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/einsaetze/7/wand'));
    expect(router.state.location.pathname.startsWith('/einsaetze/7')).toBe(true);
  });

  it('Abmelden in einem anderen Fenster schließt die Wand', async () => {
    bereit();
    const schliessen = vi.fn();
    vi.stubGlobal('close', schliessen);
    renderApp('/einsaetze/7/wand');
    await screen.findByRole('region', { name: 'Betroffene' });
    // Ein zweiter Kanal spielt das andere Fenster.
    const anderes = new BroadcastChannel('lfh-auth');
    anderes.postMessage({ art: 'abgemeldet', anlass: 'abmelden' });
    await waitFor(() => expect(schliessen).toHaveBeenCalled());
    anderes.close();
  });

  it('wechselt mit der Adresse den Einsatz und holt dessen Lagebild', async () => {
    bereit();
    const router = renderApp('/einsaetze/7/wand');
    await screen.findByRole('region', { name: 'Betroffene' });
    await act(async () => {
      await router.navigate('/einsaetze/9/wand');
    });
    await waitFor(() => expect(abrufe).toContain('/api/incidents/9/situation-monitor'));
    const leiste = document.querySelector('[data-lfh="monitor-statusleiste"]') as HTMLElement;
    expect(await within(leiste).findByText('Einsatz 9')).toBeInTheDocument();
  });
});

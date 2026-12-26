import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Link, Route, Routes } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { CLIENT_FEHLER_PFAD } from '../api/clientFehler';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { FakeEventSource } from '../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import EinsatzRahmenWahl from './EinsatzRahmenWahl';

vi.mock('./useModulZaehler', async (original) => ({
  ...(await original<typeof import('./useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
// Der Chunk des neuen Rahmens hängt: Er scheitert nicht, er kommt nur nicht.
const chunk = vi.hoisted(() => {
  let arrive!: () => void;
  const arrived = new Promise<void>((r) => (arrive = r));
  return { arrive, arrived };
});
vi.mock('../lebenslinie/rahmen/Rahmen', async () => {
  await chunk.arrived;
  return { default: () => <div data-testid="neuer-rahmen" /> };
});

afterEach(() => {
  vi.useRealTimers();
});

it('hängt der neue Rahmen, steht nach 10 s der alte, und ein später Chunk ändert nichts mehr', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const berichte: { meldung?: string }[] = [];
  const uebung = (id: number) =>
    einsatzFixture({ id, bezeichnung: `Übung ${id}`, einsatzart: 'uebung' });
  server.use(
    meHandler(benutzerFixture({ neue_oberflaeche: true })),
    http.get('/api/incidents', () => HttpResponse.json([])),
    http.get('/api/incidents/:id', async ({ params }) => {
      await gate;
      return HttpResponse.json(uebung(Number(params.id)));
    }),
    http.get('/api/incidents/:id/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
    http.post(CLIENT_FEHLER_PFAD, async ({ request }) => {
      berichte.push((await request.json()) as { meldung?: string });
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const { client } = renderMitProviders(
    <CommandPaletteProvider>
      <Routes>
        <Route path="/einsaetze/:id" element={<EinsatzRahmenWahl />}>
          <Route
            path="etb"
            element={
              <>
                <input aria-label="Text" />
                <Link to="/einsaetze/9/etb">Zu 9</Link>
              </>
            }
          />
        </Route>
      </Routes>
    </CommandPaletteProvider>,
    { route: '/einsaetze/7/etb' },
  );
  const kopf = () => document.querySelector('[data-lfh="rahmen-kopf"]');

  const gerippe = await screen.findByTestId('rahmen-gerippe');
  release();
  // Der Einsatz ist da, also wartet das Gerippe jetzt nur noch auf den Chunk. Es ist dasselbe: ein
  // neues begänne seine Verzögerung von vorn und verschwände kurz.
  await waitFor(() => expect(client.getQueryData(['einsatz', 7])).toBeDefined());
  await act(() => vi.advanceTimersByTimeAsync(50));
  expect(screen.getByTestId('rahmen-gerippe')).toBe(gerippe);
  await act(() => vi.advanceTimersByTimeAsync(8_900));
  expect(screen.getByTestId('rahmen-gerippe')).toBeInTheDocument();
  expect(kopf()).toBeNull();

  await act(() => vi.advanceTimersByTimeAsync(1_000));
  await waitFor(() => expect(kopf()).toHaveTextContent('Übung 7'));
  await waitFor(() => expect(berichte.map((b) => b.meldung)).toEqual(['TimeoutError']));
  await user.type(await screen.findByLabelText('Text'), 'angefangen');

  chunk.arrive();
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(screen.queryByTestId('neuer-rahmen')).toBeNull();
  expect(screen.getByLabelText('Text')).toHaveValue('angefangen');
  expect(FakeEventSource.instanzen.filter((q) => q.url.includes('/incidents/7/live'))).toHaveLength(
    1,
  );

  // Auch die nächste Übung dieses Seitenaufrufs steht im alten Rahmen.
  await user.click(screen.getByRole('link', { name: 'Zu 9' }));
  await waitFor(() => expect(kopf()).toHaveTextContent('Übung 9'));
  expect(screen.queryByTestId('neuer-rahmen')).toBeNull();
  expect(berichte).toHaveLength(1);
});

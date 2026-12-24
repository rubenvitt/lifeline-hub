import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router';
import { expect, it, vi } from 'vitest';
import { CLIENT_FEHLER_PFAD } from '../api/clientFehler';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { FakeEventSource } from '../test/eventSource';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import EinsatzRahmenWahl from './EinsatzRahmenWahl';

vi.mock('./useModulZaehler', async (original) => ({
  ...(await original<typeof import('./useModulZaehler')>()),
  useModulZaehler: () => ({}),
}));
// Der Chunk des neuen Rahmens lädt nicht: Netz weg oder eine neue Version ausgerollt.
vi.mock('../lebenslinie/rahmen/Rahmen', () => {
  throw new Error('Chunk nicht geladen');
});

it('lädt der neue Rahmen nicht, geht die Arbeit im alten weiter, und der Server erfährt es', async () => {
  setzeViewportBreite(1440);
  FakeEventSource.zuruecksetzen();
  vi.stubGlobal('EventSource', FakeEventSource);
  const berichte: unknown[] = [];
  server.use(
    meHandler(benutzerFixture({ neue_oberflaeche: true })),
    http.get('/api/incidents', () => HttpResponse.json([])),
    http.get('/api/incidents/7', () =>
      HttpResponse.json(einsatzFixture({ id: 7, bezeichnung: 'Übung Nord', einsatzart: 'uebung' })),
    ),
    http.get('/api/incidents/7/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
    http.post(CLIENT_FEHLER_PFAD, async ({ request }) => {
      berichte.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderMitProviders(
    <CommandPaletteProvider>
      <Routes>
        <Route path="/einsaetze/:id" element={<EinsatzRahmenWahl />}>
          <Route path="etb" element={<div>ETB-Inhalt</div>} />
          <Route path="personen" element={<div>Personen-Inhalt</div>} />
        </Route>
      </Routes>
    </CommandPaletteProvider>,
    { route: '/einsaetze/7/etb' },
  );

  expect(await screen.findByText('ETB-Inhalt')).toBeInTheDocument();
  expect(document.querySelector('[data-lfh="rahmen-kopf"]')).toHaveTextContent('Übung Nord');
  await waitFor(() => expect(berichte).toHaveLength(1));
  // Der Kern läuft auch im Rückfall genau einmal.
  const stroeme = FakeEventSource.instanzen.filter((q) => q.url.includes('/incidents/7/live'));
  expect(stroeme.map((q) => q.closed)).toEqual([false]);

  await userEvent.click(await screen.findByRole('link', { name: 'Betroffene & Schäden' }));
  expect(await screen.findByText('Personen-Inhalt')).toBeInTheDocument();
});

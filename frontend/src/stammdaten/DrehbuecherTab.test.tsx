import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { adminFixture } from '../test/fixtures';
import DrehbuecherTab from './DrehbuecherTab';

/** Stammdaten „Drehbücher“ (LLH-2716): Liste, Einlesen, Titel neu vergeben. */

const KOPF = {
  id: 5,
  title: 'Starkregen Musterstadt – Abend der Pegelspitze',
  cast: [
    { role: 'Sanitätszug', kind: 'einheit' },
    { role: 'Rettungsstaffel', kind: 'einheit' },
    { role: 'Leitstelle', kind: 'leitstelle' },
  ],
  inject_count: 13,
  duration_ms: 4_320_000,
};

function setup(eingelesen: unknown[]) {
  server.use(
    meHandler(adminFixture()),
    http.get('/api/exercise-scripts', () => HttpResponse.json([KOPF])),
    http.post('/api/exercise-scripts', async ({ request }) => {
      const body = (await request.json()) as { title: string };
      eingelesen.push(body);
      if (body.title === KOPF.title) {
        return HttpResponse.json(
          { error: 'Ein Drehbuch mit diesem Titel gibt es schon' },
          { status: 409 },
        );
      }
      return HttpResponse.json({ id: 6, script: body });
    }),
  );
  renderMitProviders(<DrehbuecherTab />, { route: '/admin/stammdaten/drehbuecher' });
}

describe('DrehbuecherTab (LLH-2716)', () => {
  it('listet Titel, Besetzung, Einlagen und Dauer', async () => {
    setup([]);
    expect(await screen.findByRole('link', { name: KOPF.title })).toBeInTheDocument();
    expect(screen.getByText('2 Einheiten · Leitstelle')).toBeInTheDocument();
    expect(screen.getByText('13')).toBeInTheDocument();
    expect(screen.getByText('T+1:12:00')).toBeInTheDocument();
  });

  it('Einlesen mit vergebenem Titel fragt einen neuen ab', async () => {
    const eingelesen: unknown[] = [];
    setup(eingelesen);
    await screen.findByRole('link', { name: KOPF.title });
    const datei = new File(
      [JSON.stringify({ format: 'lifeline-hub/drehbuch', version: 1, title: KOPF.title })],
      'drehbuch.json',
      { type: 'application/json' },
    );
    await userEvent.upload(screen.getByLabelText('Drehbuch-Datei'), datei);
    const dialog = await screen.findByRole('dialog');
    const titel = within(dialog).getByLabelText('Titel');
    expect(titel).toHaveValue(`${KOPF.title} (2)`);
    await userEvent.clear(titel);
    await userEvent.type(titel, 'Starkregen – zweiter Abend');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Einlesen' }));
    await waitFor(() => expect(eingelesen).toHaveLength(2));
    expect(eingelesen[1]).toMatchObject({ title: 'Starkregen – zweiter Abend' });
  });
});

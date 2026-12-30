import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { adminFixture } from '../test/fixtures';
import type { Drehbuch } from '../api/types';
import DrehbuchEditorPage from './DrehbuchEditorPage';
import { drehbuchDetailPfad } from './stammdatenDetail';

/** Editor eines Drehbuchs (LLH-2716): Kopf, Besetzung, Einlagen; gespeichert als Ganzes. */

const DOK: Drehbuch = {
  format: 'lifeline-hub/drehbuch',
  version: 1,
  title: 'Sanitätsdienst Stadtfest – Nachmittag auf der Festmeile',
  seed: 2026,
  cast: [
    { role: 'UHS Festplatz', kind: 'uhs' },
    { role: 'Streife 1', kind: 'einheit' },
  ],
  injects: [
    {
      at_ms: 120_000,
      channel: 'funk',
      from: { role: 'Streife 1' },
      text: 'Person mit Kreislaufproblemen am Brunnen.',
      expect: ['etb'],
    },
  ],
};

function setup(gespeichert: unknown[]) {
  server.use(
    meHandler(adminFixture()),
    http.get('/api/exercise-scripts/5', () => HttpResponse.json({ id: 5, script: DOK })),
    http.put('/api/exercise-scripts/5', async ({ request }) => {
      const body = (await request.json()) as Drehbuch;
      gespeichert.push(body);
      return HttpResponse.json({ id: 5, script: body });
    }),
  );
  return renderMitProviders(
    <Routes>
      <Route path="/admin/stammdaten/drehbuecher/:drehbuchId" element={<DrehbuchEditorPage />} />
    </Routes>,
    { route: drehbuchDetailPfad(5), datenRouter: true },
  );
}

describe('DrehbuchEditorPage (LLH-2716)', () => {
  it('Umbenennen einer Rolle zieht den Absender mit; Einlage anfügen; Speichern sendet das Ganze', async () => {
    const gespeichert: unknown[] = [];
    setup(gespeichert);
    const rollen = await screen.findAllByLabelText('Rolle');
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await userEvent.clear(rollen[1]);
    await userEvent.type(rollen[1], 'Streife Nord');

    await userEvent.click(screen.getByRole('button', { name: 'Einlage hinzufügen' }));
    const dialog = await screen.findByRole('dialog');
    const zeit = within(dialog).getByLabelText('Zeit (T+)');
    await userEvent.clear(zeit);
    await userEvent.type(zeit, '1:00');
    await userEvent.type(
      within(dialog).getByLabelText('Wortlaut'),
      'Lautsprecherdurchsage gestört.',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));

    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gespeichert).toHaveLength(1));
    const doc = gespeichert[0] as Drehbuch;
    expect(doc.cast[1].role).toBe('Streife Nord');
    // Nach Übungszeit sortiert: die neue Einlage bei T+1:00 steht vorn.
    expect(doc.injects.map((e) => [e.at_ms, e.from])).toEqual([
      [60_000, { role: 'UHS Festplatz' }],
      [120_000, { role: 'Streife Nord' }],
    ]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled());
  });

  it('ungültige Zeit sperrt Übernehmen', async () => {
    setup([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Einlage hinzufügen' }));
    const dialog = await screen.findByRole('dialog');
    const zeit = within(dialog).getByLabelText('Zeit (T+)');
    await userEvent.clear(zeit);
    await userEvent.type(zeit, '1:75');
    await userEvent.type(within(dialog).getByLabelText('Wortlaut'), 'Text');
    expect(within(dialog).getByRole('button', { name: 'Übernehmen' })).toBeDisabled();
  });
});

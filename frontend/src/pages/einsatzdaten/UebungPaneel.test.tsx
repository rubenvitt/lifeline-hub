import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { einsatzFixture } from '../../test/fixtures';
import type { EinsatzAnzeige } from '../../api/types';
import UebungPaneel, { TRAININGSMODUS_AUS } from './UebungPaneel';

/** Paneel „Übung“ auf den Einsatzdaten (LLH-2715): Knöpfe je Zustand, ohne Recht nur Ansicht. */

const uebung = (overrides: Partial<EinsatzAnzeige> = {}): EinsatzAnzeige =>
  einsatzFixture({ id: 7, einsatzart: 'uebung', ...overrides });

function setup(einsatz: EinsatzAnzeige, trainingsmodus = true) {
  const gesendet: string[] = [];
  server.use(
    http.get('/api/incidents/7/settings', () =>
      HttpResponse.json({ org_defaults: { org_id: 1, trainingsmodus } }),
    ),
    http.post('/api/incidents/7/exercise*', ({ request }) => {
      gesendet.push(new URL(request.url).pathname);
      return HttpResponse.json({ id: 1, state: 'vorbereitet', exercise_time_ms: 0 });
    }),
  );
  renderMitProviders(<UebungPaneel einsatz={einsatz} />, { route: '/einsaetze/7/einsatzdaten' });
  return gesendet;
}

describe('UebungPaneel (LLH-2715)', () => {
  it('steht nur in einer aktiven Übung', () => {
    setup(uebung({ einsatzart: 'realeinsatz' }));
    expect(screen.queryByText('Übung vorbereiten')).toBeNull();
  });

  it('ohne Übung: vorbereiten', async () => {
    const gesendet = setup(uebung());
    expect(screen.getByText('Keine Übung vorbereitet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Übung vorbereiten' }));
    await waitFor(() => expect(gesendet).toEqual(['/api/incidents/7/exercise']));
  });

  it('läuft: Anhalten, Springen, Beenden; kein Starten', async () => {
    const gesendet = setup(
      uebung({
        exercise: {
          id: 1,
          state: 'laeuft',
          exercise_time_ms: 0,
          running_since: '2026-12-28T12:00:00.000Z',
        },
      }),
    );
    expect(screen.getByText('Läuft')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Starten' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Beenden…' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Minuten'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Springen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Anhalten' }));
    await waitFor(() =>
      expect(gesendet).toEqual([
        '/api/incidents/7/exercise/jump',
        '/api/incidents/7/exercise/pause',
      ]),
    );
    expect(screen.getByLabelText('Minuten')).toHaveValue('');
  });

  it('angehalten: Stand und Fortsetzen', () => {
    setup(uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 754_000 } }));
    expect(screen.getByText('Angehalten')).toBeInTheDocument();
    expect(screen.getByText('T+12:34')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fortsetzen' })).toBeInTheDocument();
  });

  it('ohne „Übung leiten“: Nur Ansicht, keine Knöpfe', () => {
    setup(
      uebung({
        meine_rolle: 'fuehrungspersonal',
        exercise: { id: 1, state: 'pausiert', exercise_time_ms: 60_000 },
      }),
    );
    expect(screen.getByText(/ohne Recht „Übung leiten“/)).toBeInTheDocument();
    expect(screen.getByText('T+1:00')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ein ungültiger Sprungwert springt nicht', async () => {
    setup(uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 0 } }));
    await userEvent.type(screen.getByLabelText('Minuten'), '90');
    expect(screen.getByRole('button', { name: 'Springen' })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('Minuten'));
    await userEvent.type(screen.getByLabelText('Minuten'), '45');
    expect(screen.getByRole('button', { name: 'Springen' })).toBeEnabled();
  });

  it('am Spiegel: Zustand ohne Knöpfe und ohne Rechte-Hinweis', () => {
    setup(
      uebung({
        exercise: { id: 1, state: 'pausiert', exercise_time_ms: 60_000 },
        spiegel: {
          gegenstelle: 'ELW 1',
          beendet: false,
          antraege_ausstehend: 0,
          antraege_abgelehnt: 0,
        },
      } as Partial<EinsatzAnzeige>),
    );
    expect(screen.getByText('T+1:00')).toBeInTheDocument();
    expect(screen.queryByText(/ohne Recht/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Trainingsmodus aus: alles gesperrt außer Beenden', async () => {
    setup(uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 0 } }), false);
    expect(await screen.findByText(TRAININGSMODUS_AUS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fortsetzen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Beenden…' })).toBeEnabled();
  });
});

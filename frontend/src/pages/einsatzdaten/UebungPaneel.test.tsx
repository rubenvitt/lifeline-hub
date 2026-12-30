import { http, HttpResponse } from 'msw';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { einsatzFixture } from '../../test/fixtures';
import type { EinsatzAnzeige } from '../../api/types';
import UebungPaneel from './UebungPaneel';

/**
 * Paneel „Übung“ auf den Einsatzdaten (LLH-2715, schmal seit LLH-2717): Zustand, Uhr, Drehbuch
 * und „Regie öffnen“; gesteuert wird auf der Seite „Regie“ (`regie/RegiePage.test.tsx`).
 */

const uebung = (overrides: Partial<EinsatzAnzeige> = {}): EinsatzAnzeige =>
  einsatzFixture({ id: 7, einsatzart: 'uebung', ...overrides });

function setup(einsatz: EinsatzAnzeige) {
  server.use(
    http.get('/api/incidents/7/exercises', () => HttpResponse.json([])),
    http.get('/api/incidents/7/exercise/cast', () =>
      HttpResponse.json({
        script_title: 'Sanitätsdienst Stadtfest – Nachmittag auf der Festmeile',
        inject_count: 12,
        cast: [],
      }),
    ),
  );
  renderMitProviders(<UebungPaneel einsatz={einsatz} />, { route: '/einsaetze/7/einsatzdaten' });
}

describe('UebungPaneel (LLH-2715, LLH-2717)', () => {
  it('steht nur in einer aktiven Übung', () => {
    setup(uebung({ einsatzart: 'realeinsatz' }));
    expect(screen.queryByText('Übung')).toBeNull();
  });

  it('ohne Übung: Hinweis und „Regie öffnen“', () => {
    setup(uebung());
    expect(screen.getByText('Keine Übung vorbereitet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Regie öffnen' })).toBeInTheDocument();
  });

  it('angehalten: Stand, Zustand und Drehbuch, keine Steuerung', async () => {
    setup(uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 754_000 } }));
    expect(screen.getByText('Angehalten')).toBeInTheDocument();
    expect(screen.getByText('T+12:34')).toBeInTheDocument();
    expect(
      await screen.findByText('Sanitätsdienst Stadtfest – Nachmittag auf der Festmeile'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fortsetzen' })).toBeNull();
  });

  it('nach einer beendeten Übung: Weg in die Auswertung (LLH-2724)', async () => {
    setup(uebung());
    server.use(
      http.get('/api/incidents/7/exercises', () =>
        HttpResponse.json([{ id: 1, state: 'beendet', injects: 2 }]),
      ),
    );
    expect(await screen.findByRole('button', { name: 'Auswertung' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Regie öffnen' })).toBeInTheDocument();
  });

  it('ohne „Übung leiten“: Zustand und Uhr, kein Weg in die Regie', () => {
    setup(
      uebung({
        meine_rolle: 'fuehrungspersonal',
        exercise: { id: 1, state: 'pausiert', exercise_time_ms: 60_000 },
      }),
    );
    expect(screen.getByText('T+1:00')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

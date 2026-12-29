import { http, HttpResponse, type HttpHandler } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { einsatzFixture } from '../../test/fixtures';
import { waehle } from '../../test/auswahlListe';
import type { EinsatzAnzeige } from '../../api/types';
import UebungPaneel, { TRAININGSMODUS_AUS } from './UebungPaneel';

/** Paneel „Übung“ auf den Einsatzdaten (LLH-2715): Knöpfe je Zustand, ohne Recht nur Ansicht. */

const uebung = (overrides: Partial<EinsatzAnzeige> = {}): EinsatzAnzeige =>
  einsatzFixture({ id: 7, einsatzart: 'uebung', ...overrides });

function setup(einsatz: EinsatzAnzeige, trainingsmodus = true, ...eigene: HttpHandler[]) {
  const gesendet: string[] = [];
  server.use(
    http.get('/api/incidents/7/settings', () =>
      HttpResponse.json({ org_defaults: { org_id: 1, trainingsmodus } }),
    ),
    http.get('/api/incidents/7/exercise/scripts', () => HttpResponse.json([])),
    http.get('/api/incidents/7/exercise/cast', () =>
      HttpResponse.json({ inject_count: 0, cast: [] }),
    ),
    http.post('/api/incidents/7/exercise*', ({ request }) => {
      gesendet.push(new URL(request.url).pathname);
      return HttpResponse.json({ id: 1, state: 'vorbereitet', exercise_time_ms: 0 });
    }),
  );
  // Später angemeldete Handler gehen vor: die des Tests nach den Vorgaben.
  server.use(...eigene);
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

/** Drehbuch beim Vorbereiten und Zuordnung der Rollen (LLH-2716). */
describe('UebungPaneel mit Drehbuch (LLH-2716)', () => {
  const kopf = {
    id: 3,
    title: 'Sanitätsdienst Stadtfest – Nachmittag auf der Festmeile',
    cast: [
      { role: 'UHS Festplatz', kind: 'uhs', suggest: 'UHS Festplatz' },
      { role: 'Streife 1', kind: 'einheit' },
      { role: 'Streife 2', kind: 'einheit' },
      { role: 'Leitstelle', kind: 'leitstelle' },
    ],
    inject_count: 12,
    duration_ms: 3_480_000,
  };
  const einheit = (id: number, name: string) => ({ id, name, aufgeloest_at: null });

  const stellen = [
    http.get('/api/incidents/7/units', () =>
      HttpResponse.json([einheit(21, 'Streife 1'), einheit(22, 'Fußtrupp Nord')]),
    ),
    http.get('/api/incidents/7/uhs', () =>
      HttpResponse.json([{ id: 31, bezeichnung: 'UHS Festplatz', storniert_at: null }]),
    ),
  ];

  it('Drehbuch wählen, fehlende Stelle nennen, mit Zuordnung vorbereiten', async () => {
    const bodies: unknown[] = [];
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/scripts', () => HttpResponse.json([kopf])),
      http.post('/api/incidents/7/exercise', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ id: 1, state: 'vorbereitet', exercise_time_ms: 0 });
      }),
    ];
    setup(uebung(), true, ...handler);
    await waehle('Drehbuch', kopf.title);
    expect(screen.getByText('12 Einlagen · T+58:00 Dauer')).toBeInTheDocument();
    expect(screen.getByText('spielt die Regie')).toBeInTheDocument();
    // Vorschlag nach Namen: UHS und Streife 1 stehen, Streife 2 fehlt.
    expect(screen.getByText('Der Rolle „Streife 2“ fehlt eine Einheit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Übung vorbereiten' })).toBeDisabled();
    await waehle('Stelle für Streife 2', 'Fußtrupp Nord');
    await userEvent.click(screen.getByRole('button', { name: 'Übung vorbereiten' }));
    await waitFor(() =>
      expect(bodies).toEqual([
        {
          script_id: 3,
          cast: [
            { role: 'UHS Festplatz', uhs_id: 31 },
            { role: 'Streife 1', unit_id: 21 },
            { role: 'Streife 2', unit_id: 22 },
            { role: 'Leitstelle' },
          ],
        },
      ]),
    );
  });

  it('vorbereitet: Drehbuch und Zuordnung, Zuordnung ändern', async () => {
    const bodies: unknown[] = [];
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/cast', () =>
        HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          cast: [
            { nr: 1, role: 'Streife 1', kind: 'einheit', unit_id: 21 },
            { nr: 2, role: 'Leitstelle', kind: 'leitstelle' },
          ],
        }),
      ),
      http.put('/api/incidents/7/exercise/cast', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          cast: [
            { nr: 1, role: 'Streife 1', kind: 'einheit', unit_id: 22 },
            { nr: 2, role: 'Leitstelle', kind: 'leitstelle' },
          ],
        });
      }),
    ];
    setup(
      uebung({ exercise: { id: 1, state: 'vorbereitet', exercise_time_ms: 0 } }),
      true,
      ...handler,
    );
    expect(await screen.findByText(kopf.title)).toBeInTheDocument();
    // Rolle und zugeordnete Einheit heißen hier gleich.
    await waitFor(() => expect(screen.getAllByText('Streife 1')).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Zuordnung ändern' }));
    await waehle('Stelle für Streife 1', 'Fußtrupp Nord');
    await userEvent.click(screen.getByRole('button', { name: 'Zuordnung speichern' }));
    await waitFor(() =>
      expect(bodies).toEqual([
        { cast: [{ role: 'Streife 1', unit_id: 22 }, { role: 'Leitstelle' }] },
      ]),
    );
    expect(await screen.findByText('Fußtrupp Nord')).toBeInTheDocument();
  });

  it('läuft: Zuordnung nur zur Ansicht', async () => {
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/cast', () =>
        HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          cast: [{ nr: 1, role: 'Streife 1', kind: 'einheit', unit_id: 21 }],
        }),
      ),
    ];
    setup(
      uebung({
        exercise: {
          id: 1,
          state: 'laeuft',
          exercise_time_ms: 0,
          running_since: '2026-12-28T12:00:00.000Z',
        },
      }),
      true,
      ...handler,
    );
    expect(await screen.findByText(kopf.title)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Zuordnung ändern' })).toBeNull();
  });

  it('läuft: Stelle von gespielt auf besetzt umschalten (LLH-2718)', async () => {
    const bodies: unknown[] = [];
    const rolle = { nr: 1, role: 'Streife 1', kind: 'einheit', unit_id: 21 };
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/cast', () =>
        HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          cast: [{ ...rolle, played: true, state: 'Streife unterwegs' }],
        }),
      ),
      http.put('/api/incidents/7/exercise/cast/1/played', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          cast: [{ ...rolle, played: false, state: 'Streife unterwegs' }],
        });
      }),
    ];
    setup(
      uebung({
        exercise: {
          id: 1,
          state: 'laeuft',
          exercise_time_ms: 0,
          running_since: '2026-12-28T12:00:00.000Z',
        },
      }),
      true,
      ...handler,
    );
    const leiste = await screen.findByRole('radiogroup', {
      name: 'Streife 1 gespielt oder besetzt',
    });
    expect(screen.getByText('Streife unterwegs')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'gespielt' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'besetzt' }));
    await waitFor(() => expect(bodies).toEqual([{ played: false }]));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'besetzt' })).toBeChecked());
    // Besetzt: Der Zustand des Modells gilt nicht mehr.
    expect(screen.queryByText('Streife unterwegs')).toBeNull();
    expect(leiste).toBeInTheDocument();
  });

  it('beendet oder ohne Recht: kein Schalter', async () => {
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/cast', () =>
        HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          cast: [{ nr: 1, role: 'Streife 1', kind: 'einheit', unit_id: 21, played: true }],
        }),
      ),
    ];
    setup(uebung({ exercise: { id: 1, state: 'beendet', exercise_time_ms: 0 } }), true, ...handler);
    expect(await screen.findByText(kopf.title)).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: /gespielt oder besetzt/ })).toBeNull();
  });
});

import type { ReactNode } from 'react';
import { http, HttpResponse, type HttpHandler } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { server } from '../../../test/server';
import { HandyRahmen } from '../../../test/HandyRahmen';
import { renderMitProviders } from '../../../test/utils';
import { einsatzFixture } from '../../../test/fixtures';
import { waehle } from '../../../test/auswahlListe';
import { Route, Routes } from 'react-router';
import type { EinsatzAnzeige, UebungEinlage } from '../../../api/types';
import { TRAININGSMODUS_AUS } from '../UebungPaneel';
import RegiePage from './RegiePage';

/**
 * Regie der Übung (LLH-2717): Uhrsteuerung (vorher im Paneel „Übung“, LLH-2715), Einlagen und
 * Stellen. Ohne „Übung leiten“ nur Zustand und Uhr.
 */

const uebung = (overrides: Partial<EinsatzAnzeige> = {}): EinsatzAnzeige =>
  einsatzFixture({ id: 7, einsatzart: 'uebung', ...overrides });

function setup(einsatz: EinsatzAnzeige, trainingsmodus = true, ...eigene: HttpHandler[]) {
  return setupIn(({ children }) => children, einsatz, trainingsmodus, ...eigene);
}

function setupIn(
  Rahmen: (props: { children: ReactNode }) => ReactNode,
  einsatz: EinsatzAnzeige,
  trainingsmodus = true,
  ...eigene: HttpHandler[]
) {
  const gesendet: string[] = [];
  server.use(
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/7/exercise/injects', () =>
      HttpResponse.json({ self_run: false, injects: [] }),
    ),
    http.get('/api/incidents/7/settings', () =>
      HttpResponse.json({ org_defaults: { org_id: 1, trainingsmodus } }),
    ),
    http.get('/api/incidents/7/exercise/scripts', () => HttpResponse.json([])),
    http.get('/api/incidents/7/exercises', () => HttpResponse.json([])),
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
  renderMitProviders(
    <Rahmen>
      <Routes>
        <Route path="/einsaetze/:id/einsatzdaten/regie" element={<RegiePage />} />
      </Routes>
    </Rahmen>,
    { route: '/einsaetze/7/einsatzdaten/regie' },
  );
  return gesendet;
}

describe('RegiePage: Übungsuhr (LLH-2715, LLH-2717)', () => {
  it('steht nur in einer aktiven Übung', async () => {
    setup(uebung({ einsatzart: 'realeinsatz' }));
    expect(await screen.findByText('Regie gibt es nur in einer Übung')).toBeInTheDocument();
    expect(screen.queryByText('Übung vorbereiten')).toBeNull();
  });

  it('ohne Übung: vorbereiten', async () => {
    const gesendet = setup(uebung());
    expect(await screen.findByText('Keine Übung vorbereitet')).toBeInTheDocument();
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
    expect(await screen.findByText('Läuft')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Starten' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Beenden…' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Springen …' }));
    await userEvent.type(screen.getByLabelText('Minuten'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Springen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Anhalten' }));
    await waitFor(() =>
      expect(gesendet).toEqual([
        '/api/incidents/7/exercise/jump',
        '/api/incidents/7/exercise/pause',
      ]),
    );
    // Nach dem Sprung klappt die Eingabe zu.
    expect(screen.queryByLabelText('Minuten')).toBeNull();
  });

  it('angehalten: Stand und Fortsetzen', async () => {
    setup(uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 754_000 } }));
    expect(await screen.findByText('Angehalten')).toBeInTheDocument();
    expect(screen.getByText('T+12:34')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fortsetzen' })).toBeInTheDocument();
  });

  it('am Handy im neuen Rahmen steht „Fortsetzen“ unten', async () => {
    setupIn(
      HandyRahmen,
      uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 754_000 } }),
    );
    const taste = await screen.findByRole('button', { name: 'Fortsetzen' });
    expect(screen.getByTestId('haupt-platz')).toContainElement(taste);
  });

  it('ohne „Übung leiten“: Nur Ansicht, keine Knöpfe und keine Einlagen', async () => {
    setup(
      uebung({
        meine_rolle: 'fuehrungspersonal',
        exercise: { id: 1, state: 'pausiert', exercise_time_ms: 60_000 },
      }),
    );
    expect(await screen.findByText(/ohne Recht „Übung leiten“/)).toBeInTheDocument();
    expect(screen.getByText('T+1:00')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fortsetzen' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Einlagen' })).toBeNull();
  });

  it('ein ungültiger Sprungwert springt nicht', async () => {
    setup(uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 0 } }));
    await userEvent.click(await screen.findByRole('button', { name: 'Springen …' }));
    await userEvent.type(screen.getByLabelText('Minuten'), '90');
    expect(screen.getByRole('button', { name: 'Springen' })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText('Minuten'));
    await userEvent.type(screen.getByLabelText('Minuten'), '45');
    expect(screen.getByRole('button', { name: 'Springen' })).toBeEnabled();
  });

  it('am Spiegel: Zustand ohne Knöpfe und ohne Rechte-Hinweis', async () => {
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
    expect(await screen.findByText('T+1:00')).toBeInTheDocument();
    expect(screen.queryByText(/ohne Recht/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fortsetzen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Beenden…' })).toBeNull();
  });

  it('Trainingsmodus aus: alles gesperrt außer Beenden', async () => {
    setup(uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 0 } }), false);
    expect(await screen.findByText(TRAININGSMODUS_AUS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fortsetzen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Beenden…' })).toBeEnabled();
  });
});

/** Drehbuch beim Vorbereiten und Zuordnung der Rollen (LLH-2716). */
describe('RegiePage: Drehbuch und Stellen (LLH-2716)', () => {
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
    expect((await screen.findAllByText(kopf.title)).length).toBeGreaterThan(0);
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
    expect((await screen.findAllByText(kopf.title)).length).toBeGreaterThan(0);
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
    expect(
      await screen.findByRole('radiogroup', { name: 'Streife 1 gespielt oder besetzt' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Streife unterwegs')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'gespielt' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'besetzt' }));
    await waitFor(() => expect(bodies).toEqual([{ played: false }]));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'besetzt' })).toBeChecked());
    // Besetzt: Der Zustand des Modells gilt nicht mehr.
    expect(screen.queryByText('Streife unterwegs')).toBeNull();
  });

  it('läuft: Faktenblatt der gespielten Stelle aufklappen (LLH-2722)', async () => {
    const rolle = { nr: 1, role: 'UHS Festplatz', kind: 'uhs', uhs_id: 31, played: true };
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/cast', () =>
        HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          cast: [
            {
              ...rolle,
              state: '6 von 8 Plätzen belegt',
              facts: ['in Betrieb', '2 von 8 Behandlungsplätzen frei, 6 belegt'],
            },
            { nr: 2, role: 'Streife 1', kind: 'einheit', unit_id: 21, played: true, facts: [] },
          ],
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
    const knopf = await screen.findByRole('button', { name: 'Faktenblatt UHS Festplatz' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('in Betrieb')).toBeNull();
    // Ohne Fakten kein Knopf.
    expect(screen.queryByRole('button', { name: 'Faktenblatt Streife 1' })).toBeNull();
    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('in Betrieb')).toBeInTheDocument();
    expect(screen.getByText('2 von 8 Behandlungsplätzen frei, 6 belegt')).toBeInTheDocument();
  });

  it('läuft: Sprachmodell formuliert umschalten, Wortlaut je Stelle (LLH-2723)', async () => {
    const bodies: unknown[] = [];
    const rolle = {
      nr: 1,
      role: 'UHS Festplatz',
      kind: 'uhs',
      uhs_id: 31,
      played: true,
      wording: { model: 12, template: 3 },
    };
    const antwort = (an: boolean) => ({
      script_title: kopf.title,
      inject_count: 12,
      language_model: an,
      language_model_available: true,
      cast: [rolle],
    });
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/cast', () => HttpResponse.json(antwort(true))),
      http.put('/api/incidents/7/exercise/language-model', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(antwort(false));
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
    const schalter = await screen.findByRole('switch', { name: 'Sprachmodell formuliert' });
    expect(schalter).toBeChecked();
    expect(screen.getByText('12 × Sprachmodell · 3 × Textbaustein')).toBeInTheDocument();
    await userEvent.click(schalter);
    await waitFor(() => expect(bodies).toEqual([{ enabled: false }]));
    await waitFor(() => expect(schalter).not.toBeChecked());
  });

  it('ohne Anbindung „Sprachmodell“: kein Schalter, kein Wortlaut (LLH-2723)', async () => {
    const handler = [
      ...stellen,
      http.get('/api/incidents/7/exercise/cast', () =>
        HttpResponse.json({
          script_title: kopf.title,
          inject_count: 12,
          language_model: true,
          language_model_available: false,
          cast: [
            {
              nr: 1,
              role: 'Streife 1',
              kind: 'einheit',
              unit_id: 21,
              played: true,
              wording: { model: 0, template: 4 },
            },
          ],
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
    expect(
      await screen.findByRole('radiogroup', { name: 'Streife 1 gespielt oder besetzt' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'Sprachmodell formuliert' })).toBeNull();
    expect(screen.queryByText(/× Textbaustein/)).toBeNull();
  });

  it('beendet: kein Schalter gespielt/besetzt (LLH-2718)', async () => {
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
    expect((await screen.findAllByText(kopf.title)).length).toBeGreaterThan(0);
    expect(screen.queryByRole('radiogroup', { name: /gespielt oder besetzt/ })).toBeNull();
  });
});

/** Einlagen der Regie (LLH-2717): fällig, kommend, gelaufen und was die Regie damit tut. */
describe('RegiePage: Einlagen (LLH-2717)', () => {
  const einlage = (
    e: Partial<UebungEinlage> & Pick<UebungEinlage, 'nr' | 'at_ms'>,
  ): UebungEinlage => ({
    channel: 'funk',
    from: { role: 'UHS Festplatz' },
    text: 'Wortlaut',
    expect: [],
    state: 'offen',
    output: 'sprechzettel',
    ...e,
  });
  const einlagen = {
    self_run: false,
    injects: [
      einlage({
        nr: 1,
        at_ms: 0,
        channel: 'digital',
        output: 'digital',
        state: 'eingespielt',
        done_at: '2026-12-28T12:00:00Z',
        done_exercise_time_ms: 0,
        report_id: 40,
        report_no: 12,
      }),
      einlage({
        nr: 2,
        at_ms: 300_000,
        state: 'uebersprungen',
        done_at: '2026-12-28T12:05:00Z',
        done_exercise_time_ms: 300_000,
      }),
      einlage({
        nr: 3,
        at_ms: 600_000,
        to: 'Abschnitt Nord',
        text: 'Am Festplatz drei Personen aus dem Wasser geholt.',
        expect: ['etb', 'meldung'],
        note: 'Bei Rückfrage: Person ansprechbar.',
      }),
      einlage({
        nr: 4,
        at_ms: 900_000,
        channel: 'telefon',
        from: { name: 'Polizei' },
        output: 'digital',
        output_choice: 'digital',
      }),
    ],
  } satisfies { self_run: boolean; injects: UebungEinlage[] };

  function mitEinlagen() {
    const aufrufe: { pfad: string; body: unknown }[] = [];
    const merke = async ({ request }: { request: Request }) => {
      aufrufe.push({
        pfad: new URL(request.url).pathname,
        body: request.headers.get('content-type')?.includes('json') ? await request.json() : null,
      });
      return HttpResponse.json(einlagen);
    };
    setup(
      uebung({ exercise: { id: 1, state: 'pausiert', exercise_time_ms: 610_000 } }),
      true,
      http.get('/api/incidents/7/exercise/injects', () => HttpResponse.json(einlagen)),
      http.post('/api/incidents/7/exercise/injects/:nr/:schritt', merke),
      http.put('/api/incidents/7/exercise/injects/:nr/output', merke),
      http.put('/api/incidents/7/exercise/self-run', merke),
      http.post('/api/incidents/7/exercise/jump', async ({ request }) => {
        aufrufe.push({ pfad: '/api/incidents/7/exercise/jump', body: await request.json() });
        return HttpResponse.json({ id: 1, state: 'pausiert', exercise_time_ms: 900_000 });
      }),
    );
    return aufrufe;
  }

  it('teilt nach der Uhr in fällig, kommend und gelaufen', async () => {
    mitEinlagen();
    const faellig = await screen.findByRole('article', { name: 'Einlage 03' });
    expect(faellig).toHaveTextContent('UHS Festplatz → Abschnitt Nord');
    expect(faellig).toHaveTextContent('„Am Festplatz drei Personen aus dem Wasser geholt.“');
    expect(faellig).toHaveTextContent('ETB · Meldung');
    expect(faellig).toHaveTextContent('Bei Rückfrage: Person ansprechbar.');
    const kommend = document.querySelectorAll('[data-lfh="regie-kommend-zeile"]');
    expect(kommend).toHaveLength(1);
    expect(kommend[0]).toHaveTextContent('Polizei → Einsatzleitung');
    const gelaufen = document.querySelectorAll('[data-lfh="regie-gelaufen-zeile"]');
    expect([...gelaufen].map((z) => z.textContent)).toEqual([
      expect.stringContaining('übersprungen'),
      expect.stringContaining('eingespielt'),
    ]);
    expect(screen.getByRole('link', { name: 'Meldung 12' })).toHaveAttribute(
      'href',
      '/einsaetze/7/meldungen?meldung=40',
    );
  });

  it('Vorgelesen, Jetzt einspielen, Überspringen, Wieder aufnehmen', async () => {
    const aufrufe = mitEinlagen();
    await screen.findByRole('article', { name: 'Einlage 03' });
    await userEvent.click(screen.getByRole('button', { name: 'Vorgelesen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Jetzt einspielen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    await userEvent.click(screen.getByRole('button', { name: 'Wieder aufnehmen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(3));
    expect(aufrufe.map((a) => a.pfad)).toEqual([
      '/api/incidents/7/exercise/injects/3/play',
      '/api/incidents/7/exercise/injects/4/play',
      '/api/incidents/7/exercise/injects/2/reopen',
    ]);
  });

  it('Ausgabe wählen: die Vorgabe geht als null', async () => {
    const aufrufe = mitEinlagen();
    await screen.findByRole('article', { name: 'Einlage 03' });
    // Einlage 4 (Telefon) ist auf Digital gestellt; Sprechzettel ist ihre Vorgabe.
    const wahl = screen.getByRole('radiogroup', { name: 'Ausgabe der Einlage 04' });
    await userEvent.click(within(wahl).getByRole('radio', { name: 'Sprechzettel' }));
    // Einlage 3 (Funk) von der Vorgabe Sprechzettel auf Digital.
    const wahl3 = screen.getByRole('radiogroup', { name: 'Ausgabe der Einlage 03' });
    await userEvent.click(within(wahl3).getByRole('radio', { name: 'Digital' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe).toEqual([
      { pfad: '/api/incidents/7/exercise/injects/4/output', body: { output: null } },
      { pfad: '/api/incidents/7/exercise/injects/3/output', body: { output: 'digital' } },
    ]);
  });

  it('Zur nächsten Einlage springt auf deren Zeit; Selbstlauf schaltet', async () => {
    const aufrufe = mitEinlagen();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Zur nächsten Einlage · T+15:00' }),
    );
    await userEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe).toEqual([
      { pfad: '/api/incidents/7/exercise/jump', body: { to: 'next_inject' } },
      { pfad: '/api/incidents/7/exercise/self-run', body: { self_run: true } },
    ]);
  });
});

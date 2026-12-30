import type { ReactNode } from 'react';
import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { server } from '../../../test/server';
import { HandyRahmen } from '../../../test/HandyRahmen';
import { renderMitProviders } from '../../../test/utils';
import { einsatzFixture } from '../../../test/fixtures';
import type { EinsatzAnzeige, UebungAuswertung } from '../../../api/types';
import AuswertungPage from './AuswertungPage';

/**
 * Auswertung der Übung (LLH-2724): Zusammenfassung, Einlagen mit Zeiten und erwarteten
 * Reaktionen, Ereignisse gespielter Stellen; die Regie hängt „Erfasst“ um und setzt Reaktionen
 * von Hand. Ohne „Übung leiten“ „Nur Ansicht“ ohne Inhalt.
 */

const uebung = (overrides: Partial<EinsatzAnzeige> = {}): EinsatzAnzeige =>
  einsatzFixture({ id: 7, einsatzart: 'uebung', ...overrides });

const AT = '2026-12-29T18:00:00.000Z';

function auswertung(overrides: Partial<UebungAuswertung> = {}): UebungAuswertung {
  return {
    exercise: {
      id: 3,
      state: 'beendet',
      title: 'Starkregen Musterstadt',
      started_at: AT,
      ended_at: '2026-12-29T19:42:00.000Z',
      exercise_time_ms: 6_120_000,
    },
    editable: true,
    clock_exact: true,
    summary: {
      injects: 2,
      digital: 1,
      read_out: 1,
      skipped: 0,
      not_run: 0,
      events: 1,
      reactions_expected: 3,
      reactions_met: 2,
      open_items: 1,
      to_seen: { count: 2, median_ms: 100_000, longest: [{ ms: 120_000, inject_nr: 4 }] },
      to_done: { count: 1, median_ms: 545_000, longest: [{ ms: 545_000, inject_nr: 1 }] },
    },
    injects: [
      {
        nr: 1,
        at_ms: 0,
        channel: 'digital',
        from: 'UHS 1',
        text: 'Pegel steigt',
        state: 'eingespielt',
        output: 'digital',
        received: { at: AT, exercise_time_ms: 0 },
        captured: { source: 'digital' },
        report: { kind: 'meldung', id: 11, no: 12 },
        seen: { at: AT, exercise_time_ms: 80_000, after_ms: 80_000 },
        done: { at: AT, exercise_time_ms: 545_000, after_ms: 545_000 },
        reactions: [
          {
            kind: 'meldung',
            state: 'entfaellt',
            source: 'digital',
          },
          {
            kind: 'etb',
            state: 'erfuellt',
            source: 'regel',
            proof: { kind: 'etb', id: 34 },
          },
        ],
      },
      {
        nr: 4,
        at_ms: 600_000,
        channel: 'funk',
        from: 'Abschnitt Nord',
        to: 'S2',
        text: 'Keller vollgelaufen',
        state: 'eingespielt',
        output: 'sprechzettel',
        received: { at: AT, exercise_time_ms: 602_000 },
        captured: {
          source: 'regel',
          record: { kind: 'meldung', id: 18, no: 18 },
          step: { at: AT, exercise_time_ms: 690_000, after_ms: 88_000 },
        },
        seen: { at: AT, exercise_time_ms: 722_000, after_ms: 120_000 },
        reactions: [{ kind: 'nachforderung', state: 'offen', source: 'regel' }],
      },
    ],
    events: [
      {
        report: { kind: 'meldung', id: 20, no: 21 },
        station: 'UHS 1',
        text: 'Zwei Verletzte',
        received: { at: AT, exercise_time_ms: 900_000 },
      },
    ],
    candidates: [
      {
        record: { kind: 'meldung', id: 19, no: 19 },
        from: 'Abschnitt Nord',
        text: 'Keller',
        step: { at: AT, exercise_time_ms: 700_000, after_ms: 98_000 },
      },
    ],
    ...overrides,
  };
}

function setup(
  einsatz: EinsatzAnzeige,
  daten: UebungAuswertung = auswertung(),
  Rahmen: (props: { children: ReactNode }) => ReactNode = ({ children }) => children,
) {
  const gesendet: { pfad: string; body: unknown }[] = [];
  server.use(
    http.get('/api/incidents/7', () => HttpResponse.json(einsatz)),
    http.get('/api/incidents/7/exercises', () =>
      HttpResponse.json([
        {
          id: 3,
          state: 'beendet',
          title: 'Starkregen Musterstadt',
          started_at: AT,
          ended_at: '2026-12-29T19:42:00.000Z',
          injects: 2,
        },
      ]),
    ),
    http.get('/api/incidents/7/exercises/3/evaluation', () => HttpResponse.json(daten)),
    http.put('/api/incidents/7/exercises/3/evaluation/*', async ({ request }) => {
      gesendet.push({ pfad: new URL(request.url).pathname, body: await request.json() });
      return HttpResponse.json(daten);
    }),
  );
  renderMitProviders(
    <Rahmen>
      <Routes>
        <Route path="/einsaetze/:id/einsatzdaten/regie/auswertung" element={<AuswertungPage />} />
      </Routes>
    </Rahmen>,
    { route: '/einsaetze/7/einsatzdaten/regie/auswertung' },
  );
  return gesendet;
}

describe('AuswertungPage (LLH-2724)', () => {
  it('zeigt Zusammenfassung, Einlagen und Ereignisse', async () => {
    setup(uebung());
    const band = await screen.findByRole('group', { name: 'Zusammenfassung der Übung' });
    expect(within(band).getByText('Erwartet erfüllt')).toBeInTheDocument();
    expect(within(band).getByText('von 3')).toBeInTheDocument();
    expect(within(band).getByText('1:40')).toBeInTheDocument();
    expect(screen.getByText('Meldung 18 · Vorschlag')).toBeInTheDocument();
    expect(screen.getByText('vorgelesen')).toBeInTheDocument();
    expect(screen.getByText(/ETB erfüllt · ETB 34$/)).toBeInTheDocument();
    expect(screen.getByText('Nachforderung offen')).toBeInTheDocument();
    expect(screen.getByText('Zwei Verletzte')).toBeInTheDocument();
  });

  it('am Handy im neuen Rahmen: Karten statt Tabellen, ohne Mittelpunkt', async () => {
    setup(uebung(), auswertung(), HandyRahmen);
    const karten = await screen.findAllByRole('article');
    expect(screen.queryByRole('table')).toBeNull();
    expect(karten).toHaveLength(3);
    expect(within(karten[2]!).getByText('Zwei Verletzte')).toBeInTheDocument();
    expect(screen.getByText('Median bis gesichtet')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('·');
  });

  it('hängt „Erfasst“ um: nicht erfasst', async () => {
    const gesendet = setup(uebung());
    const feld = await screen.findByRole('combobox', { name: 'Erfasst zu Einlage 04' });
    await userEvent.click(feld);
    await userEvent.click(await screen.findByTitle('nicht erfasst'));
    await waitFor(() =>
      expect(gesendet).toEqual([
        {
          pfad: '/api/incidents/7/exercises/3/evaluation/injects/4/captured',
          body: { none: true },
        },
      ]),
    );
  });

  it('am Handy im neuen Rahmen misst „von Hand setzen“ die Trefffläche der Dichte (nj8658vv)', async () => {
    setup(uebung(), auswertung(), HandyRahmen);
    const taste = await screen.findByRole('button', { name: 'Nachforderung von Hand setzen' });
    expect(parseFloat(taste.style.minHeight)).toBeGreaterThanOrEqual(32);
  });

  it('setzt eine Reaktion von Hand mit Notiz', async () => {
    const gesendet = setup(uebung());
    await userEvent.click(
      await screen.findByRole('button', { name: 'Nachforderung von Hand setzen' }),
    );
    await userEvent.click(await screen.findByRole('radio', { name: 'Erfüllt' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Notiz' }), 'per Funk');
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() =>
      expect(gesendet).toEqual([
        {
          pfad: '/api/incidents/7/exercises/3/evaluation/injects/4/reactions/nachforderung',
          body: { met: true, note: 'per Funk' },
        },
      ]),
    );
  });

  it('nur lesbar: keine Auswahl, kein Setzen', async () => {
    setup(uebung(), auswertung({ editable: false }));
    expect(await screen.findByText('Nur Ansicht')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Erfasst zu Einlage/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /von Hand setzen/ })).toBeNull();
  });

  it('genähert, wenn der Uhrverlauf fehlt', async () => {
    setup(uebung(), auswertung({ clock_exact: false }));
    expect(await screen.findByText('Zeiten genähert')).toBeInTheDocument();
  });

  it('ohne „Übung leiten“: Nur Ansicht ohne Inhalt', async () => {
    setup(uebung({ meine_rolle: 'fuehrungspersonal' }));
    expect(await screen.findByText('Nur Ansicht')).toBeInTheDocument();
    expect(screen.queryByText('Zusammenfassung')).toBeNull();
  });
});

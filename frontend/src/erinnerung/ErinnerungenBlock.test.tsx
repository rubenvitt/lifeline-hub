import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { Erinnerung } from '../api/types';
import { renderMitProviders } from '../test/utils';
import { meHandler, server } from '../test/server';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../test/fixtures';
import ErinnerungenBlock, { blockAuswahl } from './ErinnerungenBlock';
import { ErinnerungAnlegenProvider } from './ErinnerungAnlegen';

function erinnerung(over: Partial<Erinnerung>): Erinnerung {
  return {
    id: 1,
    einsatz_id: 1,
    titel: 'Lagemeldung',
    beschreibung: null,
    faellig_at: '2026-06-11 10:00:00',
    intervall_minuten: null,
    empfaenger_funktion: null,
    bezug_typ: null,
    bezug_id: null,
    quelle: 'manuell',
    status: 'offen',
    erledigt_at: null,
    erstellt_von_id: 1,
    erstellt_at: '2026-06-11 09:00:00',
    ist_faellig: false,
    quittiert_at: null,
    quittiert_von_id: null,
    vollzug_status: 'offen',
    vollzogen_at: null,
    vollzogen_von_id: null,
    ...over,
  };
}

const JETZT = Date.UTC(2026, 5, 11, 12, 0);
const keinTraeger = () => false;

describe('blockAuswahl', () => {
  it('nimmt alle fälligen und höchstens drei nächste, je nach Fälligkeit', () => {
    const offen = [
      erinnerung({ id: 1, faellig_at: '2026-06-11 11:00:00' }),
      erinnerung({ id: 2, faellig_at: '2026-06-11 09:00:00' }),
      erinnerung({ id: 3, faellig_at: '2026-06-11 16:00:00' }),
      erinnerung({ id: 4, faellig_at: '2026-06-11 13:00:00' }),
      erinnerung({ id: 5, faellig_at: '2026-06-11 15:00:00' }),
      erinnerung({ id: 6, faellig_at: '2026-06-11 14:00:00' }),
    ];
    const { faellig, naechste } = blockAuswahl(offen, JETZT, keinTraeger);
    expect(faellig.map((e) => e.id)).toEqual([2, 1]);
    expect(naechste.map((e) => e.id)).toEqual([4, 6, 5]);
  });

  it('lässt eine automatische Frist aus, die ihr offener Bezug trägt', () => {
    const frist = erinnerung({
      id: 7,
      quelle: 'auto_frist',
      bezug_typ: 'meldung',
      bezug_id: 41,
      ist_faellig: true,
    });
    const manuell = erinnerung({ id: 8, bezug_typ: 'meldung', bezug_id: 41, ist_faellig: true });
    const { faellig } = blockAuswahl([frist, manuell], JETZT, (modul, id) => {
      return modul === 'meldungen' && id === 41;
    });
    expect(faellig.map((e) => e.id)).toEqual([8]);
  });
});

describe('ErinnerungenBlock', () => {
  let abgeschlossen: string[];
  function serverMit(offen: Erinnerung[], over: { freigaben?: object; rolle?: string } = {}) {
    abgeschlossen = [];
    server.use(
      meHandler(benutzerFixture({ id: 3 })),
      http.get('/api/incidents/:id/module-access', () =>
        HttpResponse.json(over.freigaben ?? freigabenFixture()),
      ),
      http.get('/api/incidents/:id', () =>
        HttpResponse.json(
          einsatzFixture({ id: 1, ...(over.rolle ? { meine_rolle: over.rolle as never } : {}) }),
        ),
      ),
      http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
      http.get('/api/incidents/:id/reminders', () => HttpResponse.json(offen)),
      http.get('/api/incidents/:id/reports', () => HttpResponse.json([])),
      http.get('/api/incidents/:id/tasks', () => HttpResponse.json([])),
      http.post('/api/incidents/:id/reminders/:eid/:aktion', ({ params }) => {
        abgeschlossen.push(`${params.eid}:${params.aktion}`);
        return HttpResponse.json(erinnerung({ id: Number(params.eid), status: 'erledigt' }));
      }),
    );
  }
  const zeige = (schliessen = () => {}) =>
    renderMitProviders(
      <ErinnerungAnlegenProvider
        einsatzId={1}
        einsatz={einsatzFixture({ id: 1 })}
        freigaben={freigabenFixture()}
      >
        <ErinnerungenBlock einsatzId={1} offen schliessen={schliessen} />
      </ErinnerungAnlegenProvider>,
    );

  beforeEach(() => serverMit([]));

  it('steht nicht, wenn das Modul Erinnerungen nicht frei ist', async () => {
    serverMit([erinnerung({ ist_faellig: true })], {
      freigaben: freigabenFixture({ erinnerungen: { zugriff: false } }),
    });
    zeige();
    await waitFor(() => expect(screen.queryByText('Lagemeldung')).toBeNull());
    expect(screen.queryByRole('region', { name: 'Erinnerungen' })).toBeNull();
  });

  it('sagt, wenn nichts offen ist, und führt zu allen Erinnerungen', async () => {
    zeige();
    expect(await screen.findByText('Keine offenen Erinnerungen.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Alle Erinnerungen →' })).toHaveAttribute(
      'href',
      '/einsaetze/1/erinnerungen',
    );
  });

  it('zeigt Knöpfe nur an fälligen Zeilen und erledigt mit einem Klick', async () => {
    serverMit([
      erinnerung({ id: 1, titel: 'Lage an ILS', ist_faellig: true }),
      erinnerung({ id: 2, titel: 'Ablösung prüfen', faellig_at: '2099-01-01 10:00:00' }),
    ]);
    zeige();
    const block = await screen.findByRole('region', { name: 'Erinnerungen' });
    const faellig = (await within(block).findByText('Lage an ILS')).closest('li')!;
    const spaeter = within(block).getByText('Ablösung prüfen').closest('li')!;
    expect(within(faellig).getByText('fällig')).toBeInTheDocument();
    expect(within(spaeter).queryByRole('button')).toBeNull();
    await userEvent.click(within(faellig).getByRole('button', { name: 'Erledigt (durchgeführt)' }));
    await waitFor(() => expect(abgeschlossen).toEqual(['1:complete']));
  });

  it('zeigt Lesenden keine Knöpfe', async () => {
    serverMit([erinnerung({ ist_faellig: true })], { rolle: 'beobachter' });
    zeige();
    const zeile = (await screen.findByText('Lagemeldung')).closest('li')!;
    expect(within(zeile).queryByRole('button')).toBeNull();
  });

  it('„Erinnerung anlegen“ schließt die Fläche und öffnet den Dialog', async () => {
    let geschlossen = 0;
    zeige(() => geschlossen++);
    await userEvent.click(await screen.findByRole('button', { name: 'Erinnerung anlegen' }));
    expect(geschlossen).toBe(1);
    expect(await screen.findByText('Neue Erinnerung')).toBeInTheDocument();
  });
});

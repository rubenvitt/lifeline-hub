import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { server } from '../../test/server';
import { freigabenFixture } from '../../test/fixtures';
import { renderMitProviders } from '../../test/utils';
import { einsatzKeys } from '../../api/queryKeys';
import type { ModulFreigaben } from '../../api/types';
import EinsatzAbloesung from './EinsatzAbloesung';
import { rechteFuer } from '../../test/rechte';

/**
 * Sektion „Ablösung“ der Einsatz-Einstellungen (LLH-1122): Vorgabe des Einsatzes. Dazu die
 * Paneele „Schichtlänge je Abschnitt“ (LLH-2418) und „Dienst und Ruhe“ (LLH-1603).
 */

const SPIEGEL = {
  gegenstelle: 'ELW 1',
  beendet: false,
  antraege_ausstehend: 0,
  antraege_abgelehnt: 0,
  bruchstelle: 0,
};

const einsatz = (meine_rolle = 'einsatzleitung', spiegel: unknown = null) => ({
  id: 1,
  bezeichnung: 'Hochwasser Weser',
  status: 'aktiv',
  meine_rolle,
  meine_rechte: rechteFuer(meine_rolle),
  spiegel,
  org_id: 1,
});

const HOCHWASSER = {
  bezeichnung: '12-h-Schicht Hochwasser',
  typ: 'wechselzeiten',
  wechselzeiten: ['06:00', '18:00'],
  mindestdauer_minuten: 240,
  vorwarnung_minuten: 45,
  planungsvorlauf_minuten: 120,
  geaendert_at: '2026-10-16 08:00:00',
};

const MODELLE = [
  {
    id: 3,
    bezeichnung: 'Sanitätsdienst',
    typ: 'rhythmus',
    rhythmus_minuten: 360,
    vorwarnung_minuten: 30,
    planungsvorlauf_minuten: 120,
    ist_vorgabe: true,
    ist_demo: false,
  },
  {
    id: 4,
    bezeichnung: '12-h-Schicht Hochwasser',
    typ: 'wechselzeiten',
    wechselzeiten: ['06:00', '18:00'],
    mindestdauer_minuten: 240,
    vorwarnung_minuten: 30,
    planungsvorlauf_minuten: 120,
    ist_vorgabe: false,
    ist_demo: true,
  },
];

interface Grenzwerte {
  max_dienst_minuten: number;
  min_ruhe_minuten: number;
  max_dienst_eigen: boolean;
  min_ruhe_eigen: boolean;
}

const VORGABEN: Grenzwerte = {
  max_dienst_minuten: 720,
  min_ruhe_minuten: 480,
  max_dienst_eigen: false,
  min_ruhe_eigen: false,
};

interface Aufbau {
  rolle?: string;
  spiegel?: unknown;
  vorgabe?: unknown | null;
  freigaben?: ModulFreigaben;
  putStatus?: number;
  grenzwerte?: Grenzwerte;
  /** Schichtlänge je Abschnitt (LLH-2418); Vorgabe: zwei Abschnitte. */
  abschnitte?: unknown[];
}

const ABSCHNITTE = [
  {
    abschnitt_id: 7,
    abschnitt_name: 'Deichwache Nord',
    rhythmus_minuten: 360,
    laufende_schichten: 2,
  },
  {
    abschnitt_id: 8,
    abschnitt_name: 'Deichwache Süd',
    rhythmus_minuten: null,
    laufende_schichten: 0,
  },
];

function stelleBereit(a: Aufbau = {}) {
  const puts: unknown[] = [];
  const patches: Record<string, number | null>[] = [];
  const laengen: { abschnitt: string; body: unknown }[] = [];
  let lesend = 0;
  let grenzwerte: Grenzwerte = a.grenzwerte ?? VORGABEN;
  let stand: unknown = a.vorgabe === undefined ? HOCHWASSER : a.vorgabe;
  const antwort = () => ({
    ...(stand ? { schichtmodell: stand } : {}),
    vorwarnung_minuten: (stand as { vorwarnung_minuten?: number } | null)?.vorwarnung_minuten ?? 30,
    laufende_schichten: 2,
  });
  server.use(
    http.get('/api/incidents/1', () => HttpResponse.json(einsatz(a.rolle, a.spiegel))),
    http.get('/api/incidents/1/settings', () =>
      HttpResponse.json({ einsatz_id: 1, org_defaults: { org_id: 1 } }),
    ),
    http.get('/api/incidents/1/module-access', () =>
      HttpResponse.json(a.freigaben ?? freigabenFixture()),
    ),
    http.get('/api/shift-models', () => HttpResponse.json(MODELLE)),
    http.get('/api/incidents/1/reliefs/defaults', () =>
      HttpResponse.json(a.abschnitte ?? ABSCHNITTE),
    ),
    http.put('/api/incidents/1/reliefs/defaults/:abschnitt', async ({ request, params }) => {
      laengen.push({ abschnitt: String(params.abschnitt), body: await request.json() });
      return HttpResponse.json(a.abschnitte ?? ABSCHNITTE);
    }),
    // Das Paneel „Dienst und Ruhe“ liest nur `grenzwerte` aus dem Plan (LLH-1603, D2).
    http.get('/api/incidents/1/reliefs/shift-plan', () => HttpResponse.json({ grenzwerte })),
    http.patch('/api/incidents/1/reliefs/shift-plan/limits', async ({ request }) => {
      const body = (await request.json()) as Record<string, number | null>;
      patches.push(body);
      const neu = { ...grenzwerte };
      if ('max_dienst_minuten' in body) {
        neu.max_dienst_eigen = body.max_dienst_minuten !== null;
        neu.max_dienst_minuten = body.max_dienst_minuten ?? 720;
      }
      if ('min_ruhe_minuten' in body) {
        neu.min_ruhe_eigen = body.min_ruhe_minuten !== null;
        neu.min_ruhe_minuten = body.min_ruhe_minuten ?? 480;
      }
      grenzwerte = neu;
      return HttpResponse.json({ grenzwerte });
    }),
    http.get('/api/incidents/1/reliefs/shift-model', () => {
      lesend += 1;
      return HttpResponse.json(antwort());
    }),
    http.put('/api/incidents/1/reliefs/shift-model', async ({ request }) => {
      const body = (await request.json()) as {
        schichtmodell_id?: number;
        schichtmodell?: Record<string, unknown> | null;
      };
      puts.push(body);
      if (a.putStatus) return HttpResponse.json({ error: 'abgelehnt' }, { status: a.putStatus });
      if (body.schichtmodell_id != null) {
        stand = { ...MODELLE.find((m) => m.id === body.schichtmodell_id), geaendert_at: 'x' };
      } else if (body.schichtmodell === null) {
        stand = null;
      } else {
        stand = {
          vorwarnung_minuten: 30,
          planungsvorlauf_minuten: 120,
          ...body.schichtmodell,
          geaendert_at: 'x',
        };
      }
      return HttpResponse.json(antwort());
    }),
  );
  return { puts, patches, laengen, lesend: () => lesend };
}

function rendern() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einstellungen/abloesung" element={<EinsatzAbloesung />} />
    </Routes>,
    { route: '/einsaetze/1/einstellungen/abloesung' },
  );
}

const paneel = () => screen.findByRole('region', { name: 'Schichtmodell des Einsatzes' });

describe('EinsatzAbloesung (LLH-1122)', () => {
  it('zeigt die Vorgabe: Bezeichnung, Regel, Vorwarnung, Planungsvorlauf, laufende Schichten', async () => {
    stelleBereit();
    rendern();
    const p = await paneel();
    await within(p).findByText('Wechsel 0600/1800 · Mindestdauer 4 h');
    const raster = p.querySelector('dl')!;
    expect(raster).toHaveTextContent('12-h-Schicht Hochwasser');
    expect(raster).toHaveTextContent('Wechsel 0600/1800 · Mindestdauer 4 h');
    expect(raster).toHaveTextContent('45 min');
    expect(raster).toHaveTextContent('2 h');
    expect(raster).toHaveTextContent('2');
  });

  it('ohne Vorgabe: „Keine Vorgabe“ mit der wirksamen Vorwarnung, kein Entfernen', async () => {
    stelleBereit({ vorgabe: null });
    rendern();
    const p = await paneel();
    await within(p).findByText('Keine Vorgabe · Vorwarnung 30 min');
    expect(within(p).queryByRole('button', { name: 'Vorgabe entfernen' })).toBeNull();
    expect(within(p).getByRole('button', { name: 'Eigene Werte setzen' })).toBeEnabled();
  });

  it('übernimmt ein Modell der Organisation als Kopie (schichtmodell_id)', async () => {
    const { puts } = stelleBereit({ vorgabe: null });
    rendern();
    const p = await paneel();
    await userEvent.click(
      within(p).getByRole('combobox', { name: 'Schichtmodell der Organisation' }),
    );
    const option = await waitFor(() => {
      const k = document.querySelector<HTMLElement>(
        '.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="Sanitätsdienst · Vorgabe der Organisation"]',
      );
      expect(k).not.toBeNull();
      return k!;
    });
    await userEvent.click(option);
    await userEvent.click(within(p).getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => expect(puts).toEqual([{ schichtmodell_id: 3 }]));
    expect(await within(p).findByText('Schichtlänge 6 h')).toBeInTheDocument();
  });

  it('entfernt die Vorgabe ohne Rückfrage; Rückgängig setzt die alten Werte wieder', async () => {
    const { puts } = stelleBereit();
    rendern();
    const p = await paneel();
    await within(p).findByText('Wechsel 0600/1800 · Mindestdauer 4 h');
    await userEvent.click(within(p).getByRole('button', { name: 'Vorgabe entfernen' }));
    await waitFor(() => expect(puts).toEqual([{ schichtmodell: null }]));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: /Rückgängig/ }));
    await waitFor(() =>
      expect(puts[1]).toEqual({
        schichtmodell: {
          bezeichnung: '12-h-Schicht Hochwasser',
          typ: 'wechselzeiten',
          wechselzeiten: ['06:00', '18:00'],
          mindestdauer_minuten: 240,
          vorwarnung_minuten: 45,
          planungsvorlauf_minuten: 120,
        },
      }),
    );
  });

  it('eigene Werte: der Dialog ist mit der Vorgabe vorbelegt und schickt den ganzen Satz', async () => {
    const { puts } = stelleBereit();
    rendern();
    const p = await paneel();
    await userEvent.click(await within(p).findByRole('button', { name: 'Werte ändern' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: 'Wechselzeiten' })).toHaveValue('0600/1800');
    expect(within(dialog).getByRole('textbox', { name: 'Mindestdauer' })).toHaveValue('4 h');
    // Weicht die Vorwarnung von der Vorgabe ab, steht der Klappteil offen und nennt sie.
    expect(within(dialog).getByRole('textbox', { name: 'Vorwarnung' })).toHaveValue('45 min');
    expect(dialog).toHaveTextContent('Vorwarnung 45 min · Planungsvorlauf 2 h (Vorgabe)');
    const zeiten = within(dialog).getByRole('textbox', { name: 'Wechselzeiten' });
    await userEvent.clear(zeiten);
    await userEvent.type(zeiten, '0700 1900');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(puts).toEqual([
        {
          schichtmodell: {
            bezeichnung: '12-h-Schicht Hochwasser',
            typ: 'wechselzeiten',
            wechselzeiten: ['07:00', '19:00'],
            mindestdauer_minuten: 240,
            vorwarnung_minuten: 45,
          },
        },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('eine Ablehnung steht im Dialog, der Dialog bleibt offen', async () => {
    stelleBereit({ putStatus: 422 });
    rendern();
    const p = await paneel();
    await userEvent.click(await within(p).findByRole('button', { name: 'Werte ändern' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    expect(await within(dialog).findByText('abgelehnt')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('ohne Schreibrecht: Grund sichtbar, keine Wege zum Ändern', async () => {
    stelleBereit({ rolle: 'beobachter' });
    rendern();
    const p = await paneel();
    await within(p).findByText('Wechsel 0600/1800 · Mindestdauer 4 h');
    expect(screen.getByText(/ohne Schreibrecht in Ablösung/)).toBeInTheDocument();
    expect(within(p).queryByRole('button', { name: 'Werte ändern' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Übernehmen' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Vorgabe entfernen' })).toBeNull();
  });

  // LLH-1675: Am Spiegel sperrt die führende Instanz, nicht die Rolle.
  it('am Spiegel nennt der Grund die führende Instanz statt der Rollen', async () => {
    stelleBereit({ spiegel: SPIEGEL });
    rendern();
    const p = await paneel();
    await within(p).findByText('Wechsel 0600/1800 · Mindestdauer 4 h');
    expect(screen.getByText('Spiegel von ELW 1')).toBeInTheDocument();
    expect(screen.queryByText(/ohne Schreibrecht in Ablösung/)).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Werte ändern' })).toBeNull();
  });

  it('ohne Freigabe des Moduls Ablösung: Zustand statt Anfrage', async () => {
    const { lesend } = stelleBereit({
      freigaben: freigabenFixture({ abloesung: { zugriff: false } }),
    });
    rendern();
    expect(await screen.findByText('Modul „Ablösung“ nicht freigegeben')).toBeInTheDocument();
    expect(lesend()).toBe(0);
  });
});

const grenzPaneel = () => screen.findByRole('region', { name: 'Dienst und Ruhe' });

describe('EinsatzAbloesung, Paneel „Dienst und Ruhe“ (LLH-1603)', () => {
  it('kennzeichnet die Vorgaben und bietet ohne eigenen Wert kein Wiederherstellen', async () => {
    stelleBereit();
    rendern();
    const p = await grenzPaneel();
    await within(p).findByText('12 h (Vorgabe)');
    expect(within(p).getByText('8 h (Vorgabe)')).toBeInTheDocument();
    expect(within(p).queryByRole('button', { name: 'Vorgaben wiederherstellen' })).toBeNull();
  });

  it('setzt den Höchstdienst über den Dialog; nur das geänderte Feld geht hinaus', async () => {
    const { patches } = stelleBereit();
    const { client } = rendern();
    // Die Einstufung in Meldebild und Personal liest eigene Keys (LLH-730); sie werden neu geholt.
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const p = await grenzPaneel();
    await within(p).findByText('12 h (Vorgabe)');
    await userEvent.click(within(p).getByRole('button', { name: 'Werte ändern' }));
    const dialog = await screen.findByRole('dialog', { name: 'Dienst und Ruhe' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Höchstdienst' }), '10');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(patches).toEqual([{ max_dienst_minuten: 600 }]));
    expect(await within(p).findByText('10 h')).toBeInTheDocument();
    expect(within(p).getByText('8 h (Vorgabe)')).toBeInTheDocument();
    for (const modul of ['einheiten', 'personal'] as const) {
      expect(invalidiert).toHaveBeenCalledWith({
        queryKey: einsatzKeys.kraefteZeitachseGrenzwerte(1, modul),
      });
    }
  });

  it('stellt die Vorgaben ohne Rückfrage wieder her; Rückgängig setzt die alten Minuten', async () => {
    const { patches } = stelleBereit({
      grenzwerte: { ...VORGABEN, min_ruhe_minuten: 450, min_ruhe_eigen: true },
    });
    rendern();
    const p = await grenzPaneel();
    await within(p).findByText('7 h 30 min');
    await userEvent.click(within(p).getByRole('button', { name: 'Vorgaben wiederherstellen' }));
    await waitFor(() => expect(patches).toEqual([{ min_ruhe_minuten: null }]));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await within(p).findByText('8 h (Vorgabe)')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /Rückgängig/ }));
    await waitFor(() => expect(patches[1]).toEqual({ min_ruhe_minuten: 450 }));
    expect(await within(p).findByText('7 h 30 min')).toBeInTheDocument();
  });

  it('ohne Schreibrecht: Werte sichtbar, keine Wege zum Ändern', async () => {
    stelleBereit({
      rolle: 'beobachter',
      grenzwerte: { ...VORGABEN, max_dienst_minuten: 600, max_dienst_eigen: true },
    });
    rendern();
    const p = await grenzPaneel();
    await within(p).findByText('10 h');
    expect(within(p).queryByRole('button', { name: 'Werte ändern' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Vorgaben wiederherstellen' })).toBeNull();
  });
});

describe('EinsatzAbloesung, Paneel „Schichtlänge je Abschnitt“ (LLH-2418, A4)', () => {
  const laengenPaneel = () => screen.findByRole('region', { name: 'Schichtlänge je Abschnitt' });

  it('nennt je Abschnitt Schichtlänge und laufende Schichten', async () => {
    stelleBereit();
    rendern();
    const p = await laengenPaneel();
    const zeilen = await within(p).findAllByText(/Deichwache/);
    expect(
      zeilen.map((z) => z.closest('[data-lfh="schichtlaenge-abschnitt"]')?.textContent),
    ).toEqual(['Deichwache Nord 6 h · 2 laufend', 'Deichwache Süd keine Vorgabe']);
  });

  it('setzt die Schichtlänge in Minuten, leer entfernt sie; Platzhalter „keine Vorgabe“', async () => {
    const { laengen } = stelleBereit();
    rendern();
    const p = await laengenPaneel();
    const aendern = async () =>
      userEvent.click(
        await within(p).findByRole('button', { name: 'Schichtlänge Deichwache Nord ändern' }),
      );
    await aendern();
    let dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('textbox', { name: 'Schichtlänge' });
    expect(feld).toHaveValue('6 h');
    expect(feld).toHaveAttribute('placeholder', 'keine Vorgabe');
    expect(within(dialog).queryByText(/Leer|behalten/)).toBeNull();
    await userEvent.clear(feld);
    await userEvent.type(feld, '8');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(laengen).toEqual([{ abschnitt: '7', body: { rhythmus_minuten: 480 } }]),
    );

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await aendern();
    dialog = await screen.findByRole('dialog');
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Schichtlänge' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(laengen[laengen.length - 1]).toEqual({
        abschnitt: '7',
        body: { rhythmus_minuten: null },
      }),
    );
  });

  it('ohne Abschnitte: kurzer Zustand', async () => {
    stelleBereit({ abschnitte: [] });
    rendern();
    const p = await laengenPaneel();
    expect(await within(p).findByText('Keine Einsatzabschnitte')).toBeInTheDocument();
  });

  it('ohne Schreibrecht: Werte sichtbar, kein Stift', async () => {
    stelleBereit({ rolle: 'beobachter' });
    rendern();
    const p = await laengenPaneel();
    await within(p).findByText('Deichwache Nord');
    expect(within(p).queryByRole('button', { name: /^Schichtlänge .* ändern$/ })).toBeNull();
  });
});

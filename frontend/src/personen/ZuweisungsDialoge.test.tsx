import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { UhsZuweisenDialog } from './ZuweisungsDialoge';

/**
 * „In UHS aufnehmen“/„Verlegen“ mit Platzwahl, geplanter UHS und „UHS anlegen“ (LLH-2414, Paket G
 * aus LLH-2275; Entscheidungen 05.12.2026: nicht belegbare Plätze gesperrt mit Grund, geplante UHS
 * wählbar und beim Aufnehmen aktiviert, Anlegen per Sprung in die Erfassung).
 */

const uhs = (id: number, bezeichnung: string, status = 'aktiv') => ({
  id,
  einsatz_id: 1,
  bezeichnung,
  typ: 'behandlungsplatz',
  status,
  abschnitt_id: null,
  standort: null,
  notiz: null,
  storniert_at: null,
});

const platz = (id: number, bezeichnung: string, extra: Record<string, unknown> = {}) => ({
  id,
  uhs_id: 5,
  bezeichnung,
  typ: 'bett',
  verfuegbarkeit: 'frei',
  reserviert_fuer_person_id: null,
  storniert_at: null,
  ...extra,
});

const detail = (plaetze: ReturnType<typeof platz>[]) => ({
  ...uhs(5, 'BHP 50'),
  plaetze,
  belegungen: [],
  kraefte: [],
  material: [],
  plan: null,
});

/** Eine zweite Person liegt auf Bett 2 (belegt wie im Grundriss: aktueller Platz in dieser UHS). */
const personen = [{ id: 11, registrier_nr: 2, aktuelle_uhs_id: 5, aktueller_platz_id: 21 }];

function antwort(art: string) {
  return HttpResponse.json(
    {
      id: 1,
      einsatz_id: 1,
      person_id: 10,
      uhs_id: 5,
      platz_id: null,
      art,
      notiz: null,
      zeitpunkt_at: '2026-12-05 10:00:00',
      erfasst_von: 1,
    },
    { status: 201 },
  );
}

interface Gesendet {
  belegung: Record<string, unknown> | null;
  status: Record<string, unknown> | null;
  reihenfolge: string[];
}

function standardServer(
  liste = [uhs(5, 'BHP 50')],
  plaetze = [platz(20, 'Bett 1'), platz(21, 'Bett 2')],
) {
  const gesendet: Gesendet = { belegung: null, status: null, reihenfolge: [] };
  server.use(
    http.get('/api/incidents/1/uhs', () => HttpResponse.json(liste)),
    http.get('/api/incidents/1/uhs/5', () => HttpResponse.json(detail(plaetze))),
    http.get('/api/incidents/1/persons', () => HttpResponse.json(personen)),
    http.post('/api/incidents/1/uhs/5/status', async ({ request }) => {
      gesendet.status = (await request.json()) as Record<string, unknown>;
      gesendet.reihenfolge.push('status');
      return HttpResponse.json({ ...uhs(5, 'BHP 50'), status: 'aktiv' });
    }),
    http.post('/api/incidents/1/persons/10/uhs-occupancy', async ({ request }) => {
      gesendet.belegung = (await request.json()) as Record<string, unknown>;
      gesendet.reihenfolge.push('belegung');
      return antwort(String(gesendet.belegung.art));
    }),
  );
  return gesendet;
}

function zeige(props: Partial<Parameters<typeof UhsZuweisenDialog>[0]> = {}) {
  const onZugewiesen = vi.fn();
  renderMitProviders(
    <UhsZuweisenDialog
      einsatzId={1}
      personId={10}
      offen
      aktuell={null}
      onZugewiesen={onZugewiesen}
      onSchliessen={() => undefined}
      {...props}
    />,
  );
  return { onZugewiesen };
}

async function waehleUhs(name: string) {
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ }));
  await userEvent.click(await screen.findByTitle(name));
  return dialog;
}

describe('UhsZuweisenDialog — Platzwahl (LLH-2414)', () => {
  it('nimmt ohne Platzwahl in den Wartebereich auf (platz_id null)', async () => {
    const gesendet = standardServer();
    zeige();
    const dialog = await waehleUhs('BHP 50');
    const platzFeld = await within(dialog).findByRole('combobox', { name: /Platz/ });
    await waitFor(() =>
      expect(platzFeld.closest('.ant-select')).toHaveTextContent('Wartebereich (ohne Platz)'),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aufnehmen' }));
    await waitFor(() =>
      expect(gesendet.belegung).toMatchObject({ art: 'eintritt', uhs_id: 5, platz_id: null }),
    );
  });

  it('nimmt auf einen freien Platz auf; ein belegter steht gesperrt mit Grund', async () => {
    const gesendet = standardServer();
    zeige();
    const dialog = await waehleUhs('BHP 50');
    await userEvent.click(await within(dialog).findByRole('combobox', { name: /Platz/ }));
    const belegt = await screen.findByTitle('Bett 2 · belegt');
    expect(belegt.closest('.ant-select-item-option')).toHaveClass(
      'ant-select-item-option-disabled',
    );
    await userEvent.click(screen.getByTitle('Bett 1'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aufnehmen' }));
    await waitFor(() =>
      expect(gesendet.belegung).toMatchObject({ art: 'eintritt', uhs_id: 5, platz_id: 20 }),
    );
  });

  it('wählt einen für die Person reservierten Platz vor', async () => {
    standardServer(undefined, [
      platz(20, 'Bett 1'),
      platz(22, 'Trage 1', { verfuegbarkeit: 'reserviert', reserviert_fuer_person_id: 10 }),
    ]);
    zeige();
    const dialog = await waehleUhs('BHP 50');
    const platzFeld = await within(dialog).findByRole('combobox', { name: /Platz/ });
    await waitFor(() =>
      expect(platzFeld.closest('.ant-select')).toHaveTextContent(
        'Trage 1 · für diese Person reserviert',
      ),
    );
  });

  it('„Verlegen“ belegt die aktuelle UHS vor und verlegt auf einen anderen Platz (art=wechsel)', async () => {
    const gesendet = standardServer();
    zeige({ aktuell: { uhsId: 5, platzId: null } });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(
        within(dialog)
          .getByRole('combobox', { name: /Unfallhilfsstelle/ })
          .closest('.ant-select'),
      ).toHaveTextContent('BHP 50'),
    );
    await userEvent.click(await within(dialog).findByRole('combobox', { name: /Platz/ }));
    await userEvent.click(await screen.findByTitle('Bett 1'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verlegen' }));
    await waitFor(() =>
      expect(gesendet.belegung).toMatchObject({ art: 'wechsel', uhs_id: 5, platz_id: 20 }),
    );
  });

  it('lehnt eine Wahl ab, die keine Bewegung wäre, mit Grund am Feld', async () => {
    const gesendet = standardServer();
    zeige({ aktuell: { uhsId: 5, platzId: null } });
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('combobox', { name: /Platz/ });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Verlegen' }));
    expect(await within(dialog).findByText(/ist schon dort/)).toBeInTheDocument();
    expect(gesendet.belegung).toBeNull();
  });
});

describe('UhsZuweisenDialog — geplante UHS (LLH-2414)', () => {
  it('bietet eine geplante UHS mit Marke an und aktiviert sie vor dem Aufnehmen', async () => {
    const gesendet = standardServer([uhs(5, 'BHP 50', 'geplant')]);
    zeige();
    const dialog = await waehleUhs('BHP 50 · geplant');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aktivieren und aufnehmen' }));
    await waitFor(() => expect(gesendet.reihenfolge).toEqual(['status', 'belegung']));
    expect(gesendet.status).toEqual({ status: 'aktiv' });
  });
});

describe('UhsZuweisenDialog — halb geschrieben (Review LLH-2414)', () => {
  it('scheitert die Belegung nach dem Aktivieren: Grund im Dialog, Hinweis, zweiter Versuch ohne Aktivieren', async () => {
    const gesendet = standardServer([uhs(5, 'BHP 50', 'geplant')]);
    let versuche = 0;
    // Der Server kennt die UHS nach dem Aktivieren als aktiv.
    server.use(
      http.get('/api/incidents/1/uhs', () =>
        HttpResponse.json([uhs(5, 'BHP 50', gesendet.status ? 'aktiv' : 'geplant')]),
      ),
      http.post('/api/incidents/1/persons/10/uhs-occupancy', async ({ request }) => {
        gesendet.belegung = (await request.json()) as Record<string, unknown>;
        gesendet.reihenfolge.push('belegung');
        versuche += 1;
        return versuche === 1
          ? HttpResponse.json({ error: 'Platz ist belegt' }, { status: 409 })
          : antwort('eintritt');
      }),
    );
    const { onZugewiesen } = zeige();
    const dialog = await waehleUhs('BHP 50 · geplant');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aktivieren und aufnehmen' }));
    expect(await within(dialog).findByText(/Platz ist belegt/)).toBeInTheDocument();
    expect(await screen.findByText('BHP 50 ist jetzt aktiv')).toBeInTheDocument();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Aufnehmen' }));
    await waitFor(() => expect(onZugewiesen).toHaveBeenCalled());
    expect(gesendet.reihenfolge).toEqual(['status', 'belegung', 'belegung']);
  });

  it('ohne geladene UHS-Liste: Grund statt „keine UHS“, kein „UHS anlegen“', async () => {
    standardServer();
    server.use(
      http.get('/api/incidents/1/uhs', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    zeige({ onUhsAnlegen: vi.fn() });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ }));
    expect(await screen.findByText('UHS nicht geladen')).toBeInTheDocument();
    expect(screen.queryByTitle('UHS anlegen')).toBeNull();
  });

  it('sendet eine Vorwahl nicht, die nicht in der Liste steht', async () => {
    const gesendet = standardServer();
    zeige({ vorwahlUhsId: 9 });
    const dialog = await screen.findByRole('dialog');
    await within(dialog)
      .findByText('BHP 50', {}, { timeout: 50 })
      .catch(() => undefined);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Aufnehmen' }));
    expect(await within(dialog).findByText('Diese UHS nimmt niemanden auf.')).toBeInTheDocument();
    expect(gesendet.belegung).toBeNull();
  });

  it('„UHS anlegen“ ändert die Wahl nicht', async () => {
    standardServer();
    const onUhsAnlegen = vi.fn();
    zeige({ aktuell: { uhsId: 5, platzId: null }, onUhsAnlegen });
    const dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ });
    await waitFor(() => expect(feld.closest('.ant-select')).toHaveTextContent('BHP 50'));
    await userEvent.click(feld);
    await userEvent.type(feld, 'BHP 2');
    await userEvent.click(await screen.findByTitle('„BHP 2“ als UHS anlegen'));
    expect(onUhsAnlegen).toHaveBeenCalledWith('BHP 2');
    await waitFor(() => expect(feld.closest('.ant-select')).toHaveTextContent('BHP 50'));
  });
});

describe('UhsZuweisenDialog — UHS anlegen (LLH-2414)', () => {
  it('bietet den getippten Namen zum Anlegen an und reicht ihn weiter', async () => {
    standardServer();
    const onUhsAnlegen = vi.fn();
    zeige({ onUhsAnlegen });
    const dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ });
    await userEvent.click(feld);
    await userEvent.type(feld, 'BHP 2');
    await userEvent.click(await screen.findByTitle('„BHP 2“ als UHS anlegen'));
    expect(onUhsAnlegen).toHaveBeenCalledWith('BHP 2');
  });

  it('bietet ohne UHS „UHS anlegen“ an, ohne Recht nichts', async () => {
    standardServer([]);
    const onUhsAnlegen = vi.fn();
    zeige({ onUhsAnlegen });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ }));
    await userEvent.click(await screen.findByTitle('UHS anlegen'));
    expect(onUhsAnlegen).toHaveBeenCalledWith('');
  });

  it('ohne Recht zum Anlegen steht kein Eintrag, nur der Hinweis', async () => {
    standardServer([]);
    zeige();
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ }));
    expect(await screen.findByText('keine aktive oder geplante UHS')).toBeInTheDocument();
    expect(screen.queryByTitle('UHS anlegen')).toBeNull();
  });

  // LLH-2506 (Entscheidung 17.12.2026): der Name einer aufgelösten UHS bleibt vergeben. Wer ihn tippt,
  // sieht sie gesperrt mit Grund, statt weder eine Option noch „anlegen“ zu bekommen.
  it('zeigt beim Suchen eine aufgelöste UHS gesperrt mit Grund und bietet ihren Namen nicht an', async () => {
    standardServer([uhs(5, 'BHP 50'), uhs(6, 'BHP 2', 'aufgeloest')]);
    const onUhsAnlegen = vi.fn();
    zeige({ onUhsAnlegen });
    const dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('combobox', { name: /Unfallhilfsstelle/ });
    await userEvent.click(feld);
    expect(await screen.findByTitle('BHP 50')).toBeInTheDocument();
    // Ohne Suche fehlt sie: die Liste bleibt die der aufnehmenden UHS.
    expect(screen.queryByTitle('BHP 2 · aufgelöst')).toBeNull();
    await userEvent.type(feld, 'bhp 2');
    const option = await screen.findByTitle('BHP 2 · aufgelöst');
    expect(option).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByTitle(/als UHS anlegen/)).toBeNull();
    await userEvent.click(option);
    expect(onUhsAnlegen).not.toHaveBeenCalled();
    expect(
      within(dialog)
        .getByRole('combobox', { name: /Unfallhilfsstelle/ })
        .closest('.ant-select'),
    ).not.toHaveTextContent('BHP 2');
  });

  it('öffnet nach dem Rückweg mit der neuen UHS vorgewählt', async () => {
    standardServer([uhs(5, 'BHP 50', 'geplant')]);
    zeige({ vorwahlUhsId: 5 });
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(
        within(dialog)
          .getByRole('combobox', { name: /Unfallhilfsstelle/ })
          .closest('.ant-select'),
      ).toHaveTextContent('BHP 50 · geplant'),
    );
    expect(
      within(dialog).getByRole('button', { name: 'Aktivieren und aufnehmen' }),
    ).toBeInTheDocument();
  });
});

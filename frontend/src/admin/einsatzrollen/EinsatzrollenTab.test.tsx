import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { meHandler, server } from '../../test/server';
import { adminFixture, benutzerFixture } from '../../test/fixtures';
import { renderMitProviders } from '../../test/utils';
import { eigeneRolle, mitgelieferteRollen, rechteKatalog } from '../../test/rechte';
import type { IncidentRole } from '../../api/types';
import EinsatzrollenTab from './EinsatzrollenTab';

function rollenHandler(rollen: IncidentRole[] = [...mitgelieferteRollen(), eigeneRolle()]) {
  server.use(
    http.get('/api/incident-roles', () => HttpResponse.json(rollen)),
    http.get('/api/incident-roles/catalog', () => HttpResponse.json(rechteKatalog())),
  );
}

function zeige(route = '/admin/stammdaten/einsatzrollen') {
  return renderMitProviders(<EinsatzrollenTab />, { datenRouter: true, route });
}

/** Die Rechte der Menge in der Folge des Katalogs, so wie die Seite sie sendet. */
function inFolge(rechte: Iterable<string>): string[] {
  const menge = new Set(rechte);
  return rechteKatalog()
    .groups.flatMap((g) => g.permissions.map((p) => p.key))
    .filter((k) => menge.has(k));
}

/** Lesen in allen Modulen (LLH-2526). */
const ALLES_LESEN = rechteKatalog()
  .groups[0].permissions.filter((p) => p.level === 'read')
  .map((p) => p.key);

/** Das Auswahlziel einer Rolle in der Liste. */
const eintrag = (name: string) =>
  screen.findByRole('button', { name: new RegExp(`^${name}( ·|$)`) });

describe('EinsatzrollenTab', () => {
  it('trägt den Titel „Einsatzrollen“ und listet mitgelieferte und eigene Rollen', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    zeige();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Einsatzrollen' }),
    ).toBeInTheDocument();
    expect(await eintrag('Einsatzleitung')).toHaveAccessibleName('Einsatzleitung · mitgeliefert');
    expect(await eintrag('S2 Lage')).toHaveAccessibleName('S2 Lage');
  });

  it('zeigt eine mitgelieferte Rolle gesperrt, mit „Kopieren“ statt „Löschen“', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    zeige('/admin/stammdaten/einsatzrollen?rolle=einsatzleitung');
    const name = await screen.findByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Einsatzleitung');
    expect(name).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Lagekarte · Schreiben' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Lagekarte · Schreiben' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Kopieren' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Löschen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
  });

  it('klappt eine Kategorie auch in einer gesperrten Rolle zu', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    zeige('/admin/stammdaten/einsatzrollen?rolle=einsatzleitung');
    const kopf = await screen.findByRole('button', { name: 'Lage' });
    expect(kopf).toBeEnabled();
    await userEvent.click(kopf);
    expect(kopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('checkbox', { name: 'Lagekarte · Schreiben' })).toBeNull();
  });

  it('Kopieren legt einen Entwurf mit den Rechten der Vorlage an', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incident-roles', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(eigeneRolle({ id: 9, name: 'Mitarbeit (Kopie)' }), {
          status: 201,
        });
      }),
    );
    zeige('/admin/stammdaten/einsatzrollen?rolle=mitarbeit');
    await userEvent.click(await screen.findByRole('button', { name: 'Kopieren' }));
    // Der Entwurf ist gegenüber der leeren Rolle geändert: das Etikett trägt „(geändert)“.
    expect(await screen.findByRole('textbox', { name: /^Name/ })).toHaveValue('Mitarbeit (Kopie)');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      name: 'Mitarbeit (Kopie)',
      description: null,
      permissions: inFolge([
        ...ALLES_LESEN,
        'module:etb:record',
        'module:dokumente:record',
        'module:chat:record',
        'module:meldungen:record',
      ]),
    });
  });

  it('eine neue Rolle speichern ruft POST mit den gewählten Rechten', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incident-roles', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(eigeneRolle({ id: 9, name: 'S3 Einsatz' }), { status: 201 });
      }),
    );
    zeige();
    await userEvent.click(await screen.findByRole('button', { name: 'Neue Rolle' }));
    await userEvent.type(await screen.findByRole('textbox', { name: 'Name' }), 'S3 Einsatz');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Lagekarte · Schreiben' }));
    // Schreiben setzt Erfassen mit.
    await userEvent.click(screen.getByRole('checkbox', { name: 'ETB · Schreiben' }));
    expect(screen.getByRole('checkbox', { name: 'ETB · Erfassen' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Zur Führung gehören' }));
    expect(screen.getByText(/schreibt in 2 Modulen; gehört zur Führung/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      name: 'S3 Einsatz',
      description: null,
      // Eine neue Rolle liest alle Module (LLH-2526).
      permissions: inFolge([
        ...ALLES_LESEN,
        'module:etb:record',
        'module:etb:write',
        'module:lagekarte:write',
        'incident:leadership',
      ]),
    });
  });

  it('Lesen abwählen nimmt das Modul aus der Rolle, mit Erfassen und Schreiben (LLH-2526)', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incident-roles', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json(eigeneRolle({ id: 9, name: 'Presse' }), { status: 201 });
      }),
    );
    zeige();
    await userEvent.click(await screen.findByRole('button', { name: 'Neue Rolle' }));
    await userEvent.type(await screen.findByRole('textbox', { name: 'Name' }), 'Presse');
    expect(screen.getByRole('checkbox', { name: 'Betroffene · Lesen' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'ETB · Schreiben' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Betroffene · Lesen' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'ETB · Lesen' }));
    expect(screen.getByRole('checkbox', { name: 'ETB · Erfassen' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'ETB · Schreiben' })).not.toBeChecked();
    expect(screen.getByText(/liest 30 von 32 Modulen/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      name: 'Presse',
      description: null,
      permissions: inFolge(
        ALLES_LESEN.filter((k) => k !== 'module:personen:read' && k !== 'module:etb:read'),
      ),
    });
  });

  it('eine Gruppe im Baum setzt alle ihre Rechte, ein Recht ab macht sie halb', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    const gruppe = await screen.findByRole('checkbox', { name: 'Einsatz verwalten' });
    await userEvent.click(gruppe);
    expect(gruppe).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Zugriff verwalten' })).toBeChecked();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Zugriff verwalten' }));
    expect(gruppe).not.toBeChecked();
    expect(gruppe).toHaveAttribute('aria-checked', 'mixed');
  });

  it('ein 400 nennt die unbekannten Rechte', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    server.use(
      http.put('/api/incident-roles/5', () =>
        HttpResponse.json(
          { error: 'Unbekannte Rechte: module:altmodul:write, incident:alt' },
          { status: 400 },
        ),
      ),
    );
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'S2 Lage neu');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    const fehler = await screen.findByText('Unbekannte Rechte');
    const block = fehler.closest('[data-fehler]') as HTMLElement;
    expect(within(block).getByText('module:altmodul:write')).toBeInTheDocument();
    expect(within(block).getByText('incident:alt')).toBeInTheDocument();
  });

  it('meldet neue Rechte seit der letzten Bearbeitung', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler([...mitgelieferteRollen(), eigeneRolle({ catalog_outdated: true })]);
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    expect(await eintrag('S2 Lage')).toHaveAccessibleName('S2 Lage · Neue Rechte');
    expect(await screen.findByText('Neue Rechte seit der letzten Bearbeitung')).toBeInTheDocument();
  });

  it('markiert neue Rechte mit „neu“ und lässt sie leer', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler([
      ...mitgelieferteRollen(),
      eigeneRolle({
        catalog_outdated: true,
        new_permissions: ['module:etb:write', 'incident:members'],
      }),
    ]);
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    expect(await screen.findByText('2 neue Rechte')).toBeInTheDocument();
    const matrix = screen.getByRole('table', { name: 'Rechte in Modulen' });
    const etb = within(matrix).getByRole('rowheader', { name: /^ETB/ });
    expect(within(etb).getByText('neu')).toBeInTheDocument();
    expect(within(matrix).getByRole('checkbox', { name: 'ETB · Schreiben' })).not.toBeChecked();
    const lagekarte = within(matrix).getByRole('rowheader', { name: /^Lagekarte/ });
    expect(within(lagekarte).queryByText('neu')).toBeNull();
    const baum = screen.getByRole('list', { name: 'Rechte im Einsatz' });
    const zugriff = within(baum).getByRole('checkbox', { name: 'Zugriff verwalten' });
    expect(zugriff).not.toBeChecked();
    expect(within(zugriff.closest('li') as HTMLElement).getByText('neu')).toBeInTheDocument();
  });

  it('eine ganz neue Spalte trägt die Marke nur im Kopf', async () => {
    server.use(meHandler(adminFixture()));
    const schreiben = rechteKatalog()
      .groups.flatMap((g) => g.permissions)
      .filter((p) => p.key.endsWith(':write'))
      .map((p) => p.key);
    rollenHandler([
      ...mitgelieferteRollen(),
      eigeneRolle({ permissions: [], catalog_outdated: true, new_permissions: schreiben }),
    ]);
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    const matrix = await screen.findByRole('table', { name: 'Rechte in Modulen' });
    const kopf = within(matrix).getByRole('columnheader', { name: /^Schreiben/ });
    expect(within(kopf).getByText('neu')).toBeInTheDocument();
    expect(within(matrix).getAllByText('neu')).toHaveLength(1);
  });

  it('„Lesen“ als neue Stufe markiert nur den Spaltenkopf (LLH-2526)', async () => {
    server.use(meHandler(adminFixture()));
    const lesen = rechteKatalog()
      .groups.flatMap((g) => g.permissions)
      .filter((p) => p.key.endsWith(':read'))
      .map((p) => p.key);
    rollenHandler([
      ...mitgelieferteRollen(),
      eigeneRolle({ permissions: lesen, catalog_outdated: true, new_permissions: lesen }),
    ]);
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    const matrix = await screen.findByRole('table', { name: 'Rechte in Modulen' });
    const kopf = within(matrix).getByRole('columnheader', { name: /^Lesen/ });
    expect(within(kopf).getByText('neu')).toBeInTheDocument();
    expect(within(matrix).getAllByText('neu')).toHaveLength(1);
  });

  it('„Bestätigen“ hebt nur den Stand und lässt das Formular stehen', async () => {
    server.use(meHandler(adminFixture()));
    let rolle = eigeneRolle({ catalog_outdated: true, new_permissions: ['module:etb:write'] });
    rollenHandler();
    let bestaetigt = false;
    server.use(
      http.get('/api/incident-roles', () => HttpResponse.json([...mitgelieferteRollen(), rolle])),
      http.post('/api/incident-roles/5/acknowledge', () => {
        bestaetigt = true;
        rolle = { ...rolle, catalog_outdated: false, new_permissions: [] };
        return HttpResponse.json(rolle);
      }),
    );
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    const name = await screen.findByRole('textbox', { name: 'Name' });
    await userEvent.clear(name);
    await userEvent.type(name, 'S2 Lage neu');
    await userEvent.click(screen.getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(bestaetigt).toBe(true));
    await waitFor(() =>
      expect(screen.queryByText('Neue Rechte seit der letzten Bearbeitung')).toBeNull(),
    );
    expect(screen.queryByText('neu')).toBeNull();
    expect(name).toBeInTheDocument();
    expect(name).toHaveValue('S2 Lage neu');
  });

  it('Löschen fragt nach und ruft DELETE', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    let geloescht = false;
    server.use(
      http.delete('/api/incident-roles/5', () => {
        geloescht = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    await userEvent.click(await screen.findByRole('button', { name: 'Löschen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rolle „S2 Lage“ löschen?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rolle löschen' }));
    await waitFor(() => expect(geloescht).toBe(true));
  });

  it('eine vergebene Rolle nennt beim Löschen die Einsätze mit Link auf „Zugriff“', async () => {
    server.use(meHandler(adminFixture()));
    rollenHandler();
    server.use(
      http.delete('/api/incident-roles/5', () =>
        HttpResponse.json(
          {
            error: 'Die Rolle ist in laufenden Einsätzen vergeben',
            grund: 'rolle_vergeben',
            incidents: [{ id: 42, name: 'ÜBUNG – Starkregen Musterstadt' }],
          },
          { status: 409 },
        ),
      ),
    );
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    await userEvent.click(await screen.findByRole('button', { name: 'Löschen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rolle „S2 Lage“ löschen?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Rolle löschen' }));
    const liste = await within(dialog).findByRole('list', { name: 'Einsätze mit dieser Rolle' });
    const link = within(liste).getByRole('link', { name: 'ÜBUNG – Starkregen Musterstadt' });
    expect(link.getAttribute('href')).toMatch(/\/42\/.*zugriff/);
  });

  it('ohne System-Admin nur lesen, mit Grund', async () => {
    server.use(meHandler(benutzerFixture({ org_rolle: 'fuehrungskraft' })));
    rollenHandler();
    zeige('/admin/stammdaten/einsatzrollen?rolle=5');
    expect(await screen.findByRole('textbox', { name: 'Name' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Neue Rolle' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Löschen' })).toBeNull();
    expect(screen.getAllByText(/nur System-Admin/).length).toBeGreaterThan(0);
  });
});

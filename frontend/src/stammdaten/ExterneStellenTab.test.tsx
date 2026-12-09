import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders, sortTarget, setzeOnline } from '../test/utils';
import { herkunftHandler } from '../test/stammdatenHerkunft';
import { adminFixture } from '../test/fixtures';
import {
  eintraegeVon,
  erwarteBrowsermenue,
  knopfreiheVon,
  oeffneKontextmenue,
} from '../test/kontextmenue';
import type { ExterneStelle } from '../api/types';
import { STAMMDATEN_RECHTE_TEXT } from './rechteText';
import ExterneStellenTab from './ExterneStellenTab';
import { ort, Ortsfuehler } from '../test/ortsfuehler';
import { setzeViewportBreite } from '../test/viewport';

/** LFH-1194, design.md D10: Verwaltung des Katalogs „Externe Stellen“. */

const admin = adminFixture();
const nichtAdmin = adminFixture({ system_rolle: 'keiner' });

/** In der Reihenfolge des Backends (Art, zuständige vorn, Name). */
const KATALOG: ExterneStelle[] = [
  { id: 1, bezeichnung: 'ILS Musterkreis', art: 'leitstelle', aktiv: true, zustaendig: true },
  { id: 2, bezeichnung: 'Polizei Musterstadt', art: 'polizei', aktiv: true, zustaendig: false },
  {
    id: 3,
    bezeichnung: 'Ordnungsamt',
    art: 'behoerde',
    rufnummer: '0800 123',
    aktiv: false,
    zustaendig: false,
  },
];

const bezeichnungen = (c: HTMLElement) =>
  [...c.querySelectorAll('tr.ant-table-row td:first-child')].map((z) => z.textContent);

function render(
  benutzer: typeof admin,
  liste: ExterneStelle[] = KATALOG,
  route = '/admin/stammdaten/externe-stellen',
) {
  let abgerufen = '';
  server.use(
    meHandler(benutzer),
    http.get('/api/external-agencies', ({ request }) => {
      abgerufen = new URL(request.url).search;
      return HttpResponse.json(liste);
    }),
  );
  return {
    ...renderMitProviders(
      <>
        <Ortsfuehler />
        <ExterneStellenTab />
      </>,
      { route },
    ),
    abgerufen: () => abgerufen,
  };
}

describe('ExterneStellenTab', () => {
  it('lädt auch die inaktiven und zeigt Art, Rufnummer und die Marke „zuständig“ als Wort', async () => {
    const { container, abgerufen } = render(admin);
    await screen.findByText('Polizei Musterstadt');
    expect(abgerufen()).toBe('?nur_aktive=false');
    expect(bezeichnungen(container)).toEqual([
      'ILS Musterkreis zuständig',
      'Polizei Musterstadt',
      'Ordnungsamt',
    ]);
    expect(screen.getByText('Behörde')).toBeInTheDocument();
    expect(screen.getByText('0800 123')).toBeInTheDocument();
    expect(screen.getByText('Inaktiv')).toBeInTheDocument();
  });

  it('nennt an der Stelle, wie viele Adressen je Kanal sie hat', async () => {
    const adresse = (id: number, stelle: number, a: string, art = 'email') => ({
      channel: { id, externe_stelle_id: stelle, channel: art, address: a },
      agency_id: stelle,
      agency_name: 'x',
    });
    const alle = [
      adresse(1, 1, 'a@example.org'),
      adresse(2, 1, 'b@example.org'),
      adresse(3, 2, 'c@example.org'),
      adresse(4, 2, '+49511123456', 'fax'),
      adresse(5, 1, '#lage:example.org', 'matrix'),
    ];
    server.use(http.get('/api/external-agencies/channels', () => HttpResponse.json(alle)));
    const { container } = render(admin);
    await screen.findByText('Polizei Musterstadt');
    await waitFor(() =>
      expect(bezeichnungen(container)).toEqual([
        'ILS Musterkreis zuständig 2 Mail, 1 Matrix',
        'Polizei Musterstadt 1 Mail, 1 Fax',
        'Ordnungsamt',
      ]),
    );
  });

  it('zaehlt_fax_und_threema_als_eigene_posten', async () => {
    const adresse = (id: number, stelle: number, a: string, art: string) => ({
      channel: { id, externe_stelle_id: stelle, channel: art, address: a },
      agency_id: stelle,
      agency_name: 'x',
    });
    server.use(
      http.get('/api/external-agencies/channels', () =>
        HttpResponse.json([
          adresse(1, 1, 'a@example.org', 'email'),
          adresse(2, 1, '0800 1', 'fax'),
          adresse(3, 1, 'abc', 'threema'),
        ]),
      ),
    );
    const { container } = render(admin);
    await screen.findByText('Polizei Musterstadt');
    await waitFor(() =>
      expect(bezeichnungen(container)[0]).toBe(
        'ILS Musterkreis zuständig 1 Mail, 1 Fax, 1 Threema',
      ),
    );
  });

  it('filtert nach Art', async () => {
    const { container } = render(admin);
    await screen.findByText('Polizei Musterstadt');
    const kopf = screen.getByRole('columnheader', { name: /^Art/ });
    await userEvent.click(kopf.querySelector('.ant-table-filter-trigger') as HTMLElement);
    const korb = document.querySelector('.ant-table-filter-dropdown') as HTMLElement;
    await userEvent.click(within(korb).getByText(/^Polizei \(\d+\)$/));
    await userEvent.click(within(korb).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(bezeichnungen(container)).toEqual(['Polizei Musterstadt']));
  });

  it('filtert nach aktiv/inaktiv', async () => {
    const { container } = render(admin);
    await screen.findByText('Polizei Musterstadt');
    const kopf = screen.getByRole('columnheader', { name: /^Aktiv/ });
    await userEvent.click(kopf.querySelector('.ant-table-filter-trigger') as HTMLElement);
    const korb = document.querySelector('.ant-table-filter-dropdown') as HTMLElement;
    await userEvent.click(within(korb).getByText(/^Inaktiv \(\d+\)$/));
    await userEvent.click(within(korb).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(bezeichnungen(container)).toEqual(['Ordnungsamt']));
  });

  it('deaktiviert nach Rückfrage und aktiviert wieder', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/external-agencies/:id', async ({ request, params }) => {
        bodies.push({ id: Number(params.id), ...((await request.json()) as object) });
        return HttpResponse.json(KATALOG[0]);
      }),
    );
    render(admin);
    await screen.findByText('Polizei Musterstadt');

    const zeile = screen.getByText('Polizei Musterstadt').closest('tr') as HTMLElement;
    await userEvent.click(within(zeile).getByRole('button', { name: 'Deaktivieren' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Stelle deaktivieren' }));
    await waitFor(() => expect(bodies).toEqual([{ id: 2, aktiv: false }]));

    const inaktiv = screen.getByText('Ordnungsamt').closest('tr') as HTMLElement;
    await userEvent.click(within(inaktiv).getByRole('button', { name: 'Aktivieren' }));
    await waitFor(() =>
      expect(bodies).toEqual([
        { id: 2, aktiv: false },
        { id: 3, aktiv: true },
      ]),
    );
  });

  it('die Rückfrage an der zuständigen Leitstelle nennt den Wegfall der Markierung', async () => {
    render(admin);
    await screen.findByText('Polizei Musterstadt');
    const zeile = screen.getByText('ILS Musterkreis').closest('tr') as HTMLElement;
    await userEvent.click(within(zeile).getByRole('button', { name: 'Deaktivieren' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('die Markierung entfällt');
  });

  it('ohne Admin-Recht: Anlegen gesperrt mit Grund, keine Zeilenaktionen', async () => {
    render(nichtAdmin);
    await screen.findByText('Polizei Musterstadt');
    expect(screen.getByRole('button', { name: 'Externe Stelle anlegen' })).toBeDisabled();
    expect(screen.getByText(STAMMDATEN_RECHTE_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).not.toBeInTheDocument();
  });
});

/**
 * Sortieren im Spaltenkopf (LLH-1096): Art in der Folge des Katalogs, Rufnummer und Funkrufname
 * sortieren; der Stand steht in der Adresse und kommt aus ihr zurück.
 */
describe('ExterneStellenTab · Krankenhaus (LLH-2551)', () => {
  it('zeigt die Fachrichtungen als Marken und den Ort, filtert nach Fachrichtung', async () => {
    const nutzer = userEvent.setup();
    const liste: ExterneStelle[] = [
      ...KATALOG,
      {
        id: 4,
        bezeichnung: 'Klinikum Nord',
        art: 'krankenhaus',
        aktiv: true,
        zustaendig: false,
        fachrichtungen: ['unfallchirurgie', 'kinder'],
        ort: 'Nordstadt',
      },
      {
        id: 5,
        bezeichnung: 'St. Marien',
        art: 'krankenhaus',
        aktiv: true,
        zustaendig: false,
        fachrichtungen: ['geburtshilfe'],
      },
    ];
    const { container } = render(admin, liste);
    await screen.findByText('Klinikum Nord');
    const zeile = screen.getByText('Klinikum Nord').closest('tr') as HTMLElement;
    expect(within(zeile).getByText('Krankenhaus')).toBeInTheDocument();
    expect(within(zeile).getByText('Unfallchirurgie')).toHaveAttribute('data-marke');
    expect(within(zeile).getByText('Kinder')).toHaveAttribute('data-marke');
    expect(within(zeile).getByText('Nordstadt')).toBeInTheDocument();

    const kopf = screen.getByRole('columnheader', { name: /^Fachrichtungen/ });
    await nutzer.click(kopf.querySelector('.ant-table-filter-trigger') as HTMLElement);
    const korb = document.querySelector('.ant-table-filter-dropdown') as HTMLElement;
    await nutzer.click(within(korb).getByText(/^Geburtshilfe/));
    await nutzer.click(within(korb).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(bezeichnungen(container)).toEqual(['St. Marien']));
  });
});

describe('ExterneStellenTab · Sortieren (LLH-1096)', () => {
  it('Art und Rufnummer sortieren, die Adresse trägt die Sortierung', async () => {
    setzeViewportBreite(1600);
    const { container } = render(nichtAdmin);
    await screen.findByText('Polizei Musterstadt');
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Rufnummer/ })));
    await waitFor(() => expect(bezeichnungen(container)[0]).toBe('Ordnungsamt'));
    await waitFor(() =>
      expect(ort.aktuell).toBe('/admin/stammdaten/externe-stellen?sort=rufnummer%3Aauf'),
    );
  });

  it('eine Adresse mit Sortierung zeigt die sortierte Liste', async () => {
    setzeViewportBreite(1600);
    const { container } = render(
      nichtAdmin,
      KATALOG,
      '/admin/stammdaten/externe-stellen?sort=art%3Aab',
    );
    await screen.findByText('Polizei Musterstadt');
    // Folge des Katalogs (Leitstelle, Polizei, Behörde) absteigend.
    expect(bezeichnungen(container)).toEqual([
      'Ordnungsamt',
      'Polizei Musterstadt',
      'ILS Musterkreis zuständig',
    ]);
  });
});

describe('ExterneStellenTab · Kontextmenü (LLH-1599)', () => {
  it('am breiten Schirm zeigt das Kontextmenü die Knöpfe der Zeile, die Wahl wirkt wie der Knopf', async () => {
    setzeViewportBreite(1280);
    let geschaltet: unknown = null;
    server.use(
      http.patch('/api/external-agencies/:id', async ({ request, params }) => {
        geschaltet = { id: params.id, ...((await request.json()) as object) };
        return HttpResponse.json(KATALOG[2]);
      }),
    );
    render(admin);
    for (const name of ['Polizei Musterstadt', 'Ordnungsamt']) {
      const zeile = (await screen.findByText(name)).closest('tr')!;
      const menue = await oeffneKontextmenue(zeile.querySelector('td')!);
      expect(menue).toHaveAttribute('aria-label', `Aktionen zu ${name}`);
      expect(eintraegeVon(menue)).toEqual(knopfreiheVon(zeile));
      fireEvent.keyDown(menue, { key: 'Escape' });
      await waitFor(() =>
        expect(document.querySelector('[data-lfh="datensatz-kontextmenue-anker"]')).toBeNull(),
      );
    }
    const ordnungsamt = (await screen.findByText('Ordnungsamt')).closest('tr')!;
    expect(knopfreiheVon(ordnungsamt)).toEqual(['Bearbeiten', 'Aktivieren']);
    const menue = await oeffneKontextmenue(ordnungsamt.querySelector('td')!);
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Aktivieren' }));
    await waitFor(() => expect(geschaltet).toEqual({ id: '3', aktiv: true }));
  });

  it('ohne Verwaltungsrecht bleibt das Browsermenü', async () => {
    setzeViewportBreite(1280);
    render(nichtAdmin);
    const zeile = (await screen.findByText('Ordnungsamt')).closest('tr')!;
    erwarteBrowsermenue(zeile.querySelector('td')!);
  });
});

describe('ExterneStellenTab mit Stammdaten vom Hub (kjezbk06 D6)', () => {
  it('sperrt die Stelle vom Hub und lässt die eigene bearbeitbar', async () => {
    server.use(herkunftHandler({ externe_stelle: ['1'] }));
    render(admin);
    const hubZeile = (await screen.findByText('ILS Musterkreis')).closest('tr')!;
    await waitFor(() => expect(within(hubZeile).getByText('vom Hub')).toBeInTheDocument());
    expect(within(hubZeile).getByText('Wird am Hub gepflegt')).toBeInTheDocument();
    // Gesperrt heißt auch: kein eigenes Kontextmenü (LLH-1599 × kjezbk06).
    erwarteBrowsermenue(hubZeile.querySelector('td')!);
    expect(within(hubZeile).queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(within(hubZeile).queryByRole('button', { name: 'Deaktivieren' })).toBeNull();

    const lokal = screen.getByText('Polizei Musterstadt').closest('tr')!;
    expect(within(lokal).getByText('nur hier')).toBeInTheDocument();
    expect(within(lokal).getByRole('button', { name: 'Bearbeiten' })).toBeEnabled();
    expect(within(lokal).getByRole('button', { name: 'Deaktivieren' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Externe Stelle anlegen' })).toBeEnabled();
  });

  it('bietet keine eigene zuständige Leitstelle an, solange sie vom Hub kommt', async () => {
    server.use(herkunftHandler({ externe_stelle: ['1'] }));
    const nutzer = userEvent.setup();
    render(admin);
    await waitFor(() => expect(screen.getByText('vom Hub')).toBeInTheDocument());
    await nutzer.click(screen.getByRole('button', { name: 'Externe Stelle anlegen' }));
    const dialog = await screen.findByRole('dialog');
    await nutzer.click(within(dialog).getByLabelText('Art'));
    await nutzer.click(await screen.findByTitle('Leitstelle'));
    expect(await within(dialog).findByLabelText('Zuständige Leitstelle')).toBeDisabled();
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt Leertext', async () => {
    setzeOnline(false);
    render(admin);
    expect(
      await screen.findByText('Externe Stellen konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Noch keine externen Stellen')).toBeNull();
  });
});

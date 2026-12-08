import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { meHandler, server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { benutzerFixture } from '../../test/fixtures';
import { FakeEventSource } from '../../test/eventSource';
import { waehle } from '../../test/auswahlListe';
import DokumentePage, { OHNE_HTTPS, OHNE_HTTPS_KURZ } from '../../pages/DokumentePage';
import { rechteFuer } from '../../test/rechte';
import { eingangHerkunft, titelAusDateiname } from './herkunft';

beforeEach(() => vi.stubGlobal('EventSource', FakeEventSource));
afterEach(() => vi.unstubAllGlobals());

const einsatz = (meine_rolle: string) => ({
  id: 1,
  bezeichnung: 'ÜBUNG – Starkregen Musterstadt',
  status: 'aktiv',
  meine_rolle,
  meine_rechte: rechteFuer(meine_rolle),
  org_id: 5,
});

function eingang(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    origin: 'external',
    filed_by_id: 2,
    filed_by_name: 'Einsatzleitung',
    sender_name: 'Max Polizist',
    sender_unit: 'PI Musterstadt',
    note: 'Wasserstand Unterführung Nord',
    file_name: 'IMG_4021.jpg',
    mime: 'image/jpeg',
    size: 2048,
    received_at: '2026-12-08 13:32:00',
    status: 'open',
    resolved_at: null,
    resolved_by_name: null,
    document_id: null,
    ...overrides,
  };
}

let uebernahmen: unknown[] = [];
let verworfen: string[] = [];

function rendere(rolle: string, items: object[], qrReady = false) {
  uebernahmen = [];
  verworfen = [];
  server.use(
    meHandler(benutzerFixture({ org_rolle: 'fuehrungskraft' })),
    http.get('/api/incidents/1', () => HttpResponse.json(einsatz(rolle))),
    http.get('/api/incidents/1/document-inbox', () =>
      HttpResponse.json({ items, qr_ready: qrReady }),
    ),
    http.post('/api/incidents/1/document-inbox/:eid/accept', async ({ request }) => {
      uebernahmen.push(await request.json());
      return HttpResponse.json({ id: 99 }, { status: 201 });
    }),
    http.post('/api/incidents/1/document-inbox/:eid/discard', ({ params }) => {
      verworfen.push(String(params.eid));
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/api/incidents/1/sectors', () => HttpResponse.json([])),
    http.get('/api/incidents/1/units', () => HttpResponse.json([])),
    http.get('/api/incidents/1/etb', () => HttpResponse.json([])),
  );
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/dokumente" element={<DokumentePage />} />
    </Routes>,
    { route: '/einsaetze/1/dokumente' },
  );
}

describe('Herkunft eines Eingangs', () => {
  it('nennt Externe mit Präfix, Name und Stelle', () => {
    expect(eingangHerkunft(eingang() as never)).toBe('Extern: Max Polizist, PI Musterstadt');
    expect(
      eingangHerkunft(eingang({ origin: 'staff', filed_by_name: 'Anna Muster' }) as never),
    ).toBe('Anna Muster');
  });

  it('schlägt den Dateinamen ohne Endung als Titel vor', () => {
    expect(titelAusDateiname('Abschnittsplan_EA2.pdf')).toBe('Abschnittsplan_EA2');
    expect(titelAusDateiname(null)).toBe('');
  });
});

describe('Dokumenten-Eingang auf der Dokumente-Seite', () => {
  it('Führung: „Eingang (n)“ nur mit offenen Eingängen, „Übernehmen“ schickt accept', async () => {
    rendere('einsatzleitung', [
      eingang(),
      eingang({ id: 8, status: 'accepted', file_name: 'alt.jpg' }),
    ]);
    const flaeche = await screen.findByText('Eingang (1)');
    expect(screen.getByText('Extern: Max Polizist, PI Musterstadt')).toBeTruthy();
    expect(screen.queryByText('alt.jpg')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    const dialog = await waitFor(() => {
      const d = screen
        .getAllByRole('dialog')
        .find((x) => within(x).queryByText('Dokument ablegen'));
      expect(d).toBeTruthy();
      return d!;
    });
    expect(within(dialog).getByText(/Aus dem Eingang · Extern: Max Polizist/)).toBeTruthy();
    expect(within(dialog).getByLabelText('Titel')).toHaveProperty('value', 'IMG_4021');
    await waehle('Kategorie', 'Foto');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ablegen' }));
    await waitFor(() => expect(uebernahmen).toEqual([{ title: 'IMG_4021', category: 'foto' }]));
    expect(flaeche).toBeTruthy();
  });

  it('Führung: „Verwerfen“ fragt nach und schickt discard', async () => {
    rendere('fuehrungspersonal', [eingang()]);
    await screen.findByText('Eingang (1)');
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen' }));
    const rueckfrage = await screen.findByText('Eingang verwerfen?');
    const pop = rueckfrage.closest<HTMLElement>('.ant-popover')!;
    await userEvent.click(within(pop).getByRole('button', { name: 'Verwerfen' }));
    await waitFor(() => expect(verworfen).toEqual(['7']));
  });

  it('Führung: „QR-Code für Externe“ ist ohne HTTPS gesperrt und nennt den Grund', async () => {
    rendere('einsatzleitung', []);
    const knopf = await screen.findByRole('button', { name: 'QR-Code für Externe' });
    await waitFor(() => expect(knopf.getAttribute('title')).toBe(OHNE_HTTPS));
    // Der Grund steht auch sichtbar daneben, nicht nur im Tooltip.
    expect(screen.getByText(OHNE_HTTPS_KURZ)).toBeTruthy();
    expect((knopf as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/^Eingang \(/)).toBeNull();
  });

  it('Mitarbeit: „In den Eingang legen“ statt „Dokument ablegen“, dazu „Meine Eingänge“', async () => {
    rendere('mitarbeit', [
      eingang({ origin: 'staff', filed_by_name: 'Anna Muster', status: 'discarded' }),
    ]);
    expect(await screen.findByRole('button', { name: 'In den Eingang legen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Dokument ablegen' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'QR-Code für Externe' })).toBeNull();
    expect(await screen.findByText('Meine Eingänge')).toBeTruthy();
    expect(screen.getByText('verworfen')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Übernehmen' })).toBeNull();
  });

  it('Beobachter fragt den Eingang nicht ab', async () => {
    let abgefragt = false;
    rendere('beobachter', []);
    server.use(
      http.get('/api/incidents/1/document-inbox', () => {
        abgefragt = true;
        return new HttpResponse(null, { status: 403 });
      }),
    );
    await screen.findByRole('button', { name: 'Dokument ablegen' });
    expect(abgefragt).toBe(false);
  });
});

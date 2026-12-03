import { describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import EinheitSeitenblick from './EinheitSeitenblick';
import { testZeile } from './testZeile';

// Helfer-App im Seitenblick (LLH-2393, Board „Kraefte“): Person mit aktivem Helfer trägt das Zeichen
// und die Telefonnummer, nur für die Einsatzleitung (der Endpunkt ist Leitungssache).

const kim = testZeile({ key: 'ep-7', art: 'person', mittelId: 7, bezeichnung: 'Kim Beispiel' });
const robin = testZeile({ key: 'ep-8', art: 'person', mittelId: 8, bezeichnung: 'Robin Test' });
const alex = testZeile({ key: 'ep-9', art: 'person', mittelId: 9, bezeichnung: 'Alex Muster' });
const sam = testZeile({ key: 'ep-10', art: 'person', mittelId: 10, bezeichnung: 'Sam Probe' });
const einheit = testZeile({
  key: 'eh-1',
  art: 'einheit',
  einheitId: 1,
  bezeichnung: 'Sanitätsgruppe UHS',
  children: [testZeile({ key: 'ofz-1', art: 'ohne-fahrzeug', children: [kim, robin, alex, sam] })],
});

const basis = {
  einsatzId: 1,
  rueckmeldung: null,
  imEinsatz: null,
  hinweise: [],
  auftraege: 'daten' as const,
  personalBekannt: true,
  markiert: null,
  jetzt: dayjs(),
  handStatus: null,
  handFehler: null,
  fahrzeugStatus: null,
  fahrzeugFehler: () => null,
  sprungGesperrt: () => false,
  onEinheit: () => undefined,
  onSchliessen: () => undefined,
  zeile: einheit,
  helferLesbar: true,
};

const helfer = (id: number, personId: number, state: string, phone?: string) => ({
  id,
  state,
  display_name: `Gerät ${id}`,
  person: { id: personId, name: 'egal' },
  phone,
  created_at: '2026-12-03 10:00:00',
  expires_at: '2026-12-03 20:00:00',
  is_tracker: false,
  paused: false,
  person_requested: false,
  wants_tracking: false,
});

const uebersicht = (helpers: unknown[]) => ({
  enrollment_open: false,
  helpers,
  person_tracking_allowed: true,
});

async function zeigeBlick() {
  renderMitProviders(<EinheitSeitenblick {...basis} />);
  return screen.findByRole('dialog');
}

describe('EinheitSeitenblick – Helfer-App', () => {
  it('aktiver Helfer: Zeichen am Namen, Telefon als tel:-Link in Mono, „kein Telefon“ ohne Nummer', async () => {
    server.use(
      http.get('/api/incidents/1/helpers', () =>
        HttpResponse.json(
          uebersicht([
            helfer(1, 7, 'aktiv', '0151 000/000-00'),
            helfer(2, 8, 'aktiv'),
            helfer(3, 10, 'unbestaetigt', '0151 111 111'),
          ]),
        ),
      ),
    );
    const blick = await zeigeBlick();
    const link = await within(blick).findByRole('link', { name: '0151 000/000-00' });
    expect(link).toHaveAttribute('href', 'tel:015100000000');
    expect(link.style.fontFamily).toContain('JetBrains Mono');

    const zeile = (name: string) =>
      within(blick).getByText(name).closest('[data-lfh="seitenblick-mittel"]') as HTMLElement;
    expect(
      within(zeile('Kim Beispiel')).getByRole('img', { name: 'Helfer-App' }),
    ).toBeInTheDocument();
    expect(
      within(zeile('Robin Test')).getByRole('img', { name: 'Helfer-App' }),
    ).toBeInTheDocument();
    expect(within(zeile('Robin Test')).getByText('kein Telefon')).toBeInTheDocument();
    // ohne Helfer und mit nicht aktivem Helfer: unverändert
    for (const name of ['Alex Muster', 'Sam Probe']) {
      expect(within(zeile(name)).queryByRole('img', { name: 'Helfer-App' })).toBeNull();
      expect(zeile(name).querySelector('a[href^="tel:"]')).toBeNull();
      expect(within(zeile(name)).queryByText('kein Telefon')).toBeNull();
    }
  });

  it('403 der Helferabfrage: nichts, keine Meldung, kein Konsolenfehler', async () => {
    const fehler = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let abgefragt = false;
    server.use(
      http.get('/api/incidents/1/helpers', () => {
        abgefragt = true;
        return HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 });
      }),
    );
    const blick = await zeigeBlick();
    await waitFor(() => expect(abgefragt).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(within(blick).queryByRole('img', { name: 'Helfer-App' })).toBeNull();
    expect(within(blick).queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/Berechtigung/)).toBeNull();
    // Die act()-Hinweise des AuthProviders sind nicht das Thema; ein Fehler der Abfrage wäre es.
    const text = fehler.mock.calls.map((a) => a.map(String).join(' ')).join('\n');
    expect(text).not.toMatch(/403|Berechtigung|ApiError|helpers/);
    fehler.mockRestore();
  });

  it('ohne Leitungsrecht: die Helfer werden gar nicht erst abgefragt', async () => {
    let abgefragt = false;
    server.use(
      http.get('/api/incidents/1/helpers', () => {
        abgefragt = true;
        return HttpResponse.json(uebersicht([helfer(1, 7, 'aktiv', '0151 1')]));
      }),
    );
    renderMitProviders(<EinheitSeitenblick {...basis} helferLesbar={false} />);
    await screen.findByRole('dialog');
    await new Promise((r) => setTimeout(r, 50));
    expect(abgefragt).toBe(false);
    expect(screen.queryByRole('img', { name: 'Helfer-App' })).toBeNull();
  });

  it('geschlossener Seitenblick fragt nicht ab', async () => {
    let abgefragt = false;
    server.use(
      http.get('/api/incidents/1/helpers', () => {
        abgefragt = true;
        return HttpResponse.json(uebersicht([]));
      }),
    );
    renderMitProviders(<EinheitSeitenblick {...basis} zeile={null} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(abgefragt).toBe(false);
  });
});

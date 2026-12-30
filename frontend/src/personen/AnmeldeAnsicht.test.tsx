import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from '../api/types';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import AnmeldeAnsicht from './AnmeldeAnsicht';

/**
 * Ansicht „Anmeldung“ (LLH-2552): wer wartet, in welcher Folge, und dass „Ziel eintragen“ den
 * vollen Transportstand sendet. Folge und Body im Einzelnen prüft `anmeldeliste.test.ts`.
 */

function person(teil: Partial<Person> & { id: number; registrier_nr: number }): Person {
  return {
    einsatz_id: 1,
    status: 'betroffen',
    name: null,
    vorname: null,
    geschlecht: null,
    geburtsdatum: null,
    alter_geschaetzt: null,
    storniert_at: null,
    versorgung: 'offen',
    aktuelle_verbleib_art: null,
    aktuelle_uhs_id: null,
    aktuelle_sichtung_at: null,
    transport_prioritaet: null,
    transport_art: null,
    transport_fachrichtung: null,
    transport_pzc_indikation: null,
    transport_pzc_dringlichkeit: null,
    transport_pzc_liste: null,
    transport_pzc_dringlichkeit_aus_sk: null,
    transport_zielklinik: null,
    rettungsmittel: null,
    ...teil,
  } as Person;
}

const WARTET_NORMAL = person({
  id: 1,
  registrier_nr: 1,
  geschlecht: 'weiblich',
  transport_prioritaet: 'normal',
  transport_zielklinik: 'Klinikum Nord',
});
const WARTET_STEMI = person({
  id: 2,
  registrier_nr: 2,
  geschlecht: 'maennlich',
  alter_geschaetzt: 67,
  transport_prioritaet: 'dringlich',
  transport_art: 'liegend',
  transport_fachrichtung: 'innere',
  transport_pzc_indikation: '332',
  transport_pzc_dringlichkeit: 1,
  transport_pzc_liste: 'ost-1.1',
  transport_pzc_dringlichkeit_aus_sk: true,
  rettungsmittel: {
    art: 'RTW',
    rufnamen: ['RTW 1'],
    leitstelle_einsatznummer: '4711',
    status: 'zugesagt',
  } as Person['rettungsmittel'],
});
const MIT_VERBLEIB = person({
  id: 3,
  registrier_nr: 3,
  transport_prioritaet: 'sofort',
  aktuelle_verbleib_art: 'transport',
});
const OHNE_TRANSPORT = person({ id: 4, registrier_nr: 4 });

let gesendet: { personId: string; body: Record<string, unknown> }[];

beforeEach(() => {
  gesendet = [];
  server.use(
    http.get('/api/incidents/1/persons/hospitals', () =>
      HttpResponse.json([
        { id: 1, name: 'Klinikum Nord', specialties: ['innere'] },
        { id: 2, name: 'St. Marien', specialties: [] },
      ]),
    ),
    http.post('/api/incidents/1/persons/:personId/transport', async ({ params, request }) => {
      gesendet.push({
        personId: String(params.personId),
        body: (await request.json()) as Record<string, unknown>,
      });
      return HttpResponse.json({ id: 9 }, { status: 201 });
    }),
  );
});

function zeige(darfSchreiben = true) {
  const onPersonKlick = vi.fn();
  renderMitProviders(
    <AnmeldeAnsicht
      einsatzId={1}
      personen={[OHNE_TRANSPORT, MIT_VERBLEIB, WARTET_NORMAL, WARTET_STEMI]}
      darfSchreiben={darfSchreiben}
      ladend={false}
      onPersonKlick={onPersonKlick}
    />,
  );
  return { onPersonKlick };
}

const zeilenVon = () =>
  Array.from(document.querySelectorAll<HTMLElement>('tbody tr[data-row-key]'));

describe('AnmeldeAnsicht (LLH-2552)', () => {
  it('zeigt nur die Wartenden, die dringlichste zuerst, mit Klartext und Rettungsmittel', async () => {
    zeige();
    await waitFor(() => expect(zeilenVon()).toHaveLength(2));
    const [erste, zweite] = zeilenVon();
    expect(erste.getAttribute('data-row-key')).toBe('2');
    expect(zweite.getAttribute('data-row-key')).toBe('1');
    await waitFor(() =>
      expect(erste.querySelector('[data-lfh="anmeldung-klartext"]')?.textContent).toBe(
        'STEMI / „OMI“',
      ),
    );
    expect(within(erste).getByText('RTW 1 · Einsatznr. 4711')).toBeInTheDocument();
    expect(zweite.querySelector('[data-lfh="anmeldung-klartext"]')?.textContent).toBe('PZC fehlt');
    expect(zweite.querySelector('[data-lfh="anmeldung-zielklinik"]')?.textContent).toBe(
      'Klinikum Nord',
    );
    expect(within(erste).getByRole('button', { name: 'Ziel eintragen für R-002' })).toBeVisible();
    expect(within(zweite).getByRole('button', { name: 'Ziel ändern für R-001' })).toBeVisible();
  });

  it('ohne Schreibrecht bleibt die Zielklinik Anzeige', async () => {
    zeige(false);
    await waitFor(() => expect(zeilenVon()).toHaveLength(2));
    expect(screen.queryByRole('button', { name: /Ziel (eintragen|ändern)/ })).toBeNull();
  });

  it('„Ziel eintragen“ sendet den vollen Stand mit Marke „aus Sichtung“ und öffnet keine Zeile', async () => {
    const user = userEvent.setup();
    const { onPersonKlick } = zeige();
    await user.click(await screen.findByRole('button', { name: 'Ziel eintragen für R-002' }));
    expect(onPersonKlick).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Ziel eintragen — R-002')).toBeInTheDocument();
    await user.type(within(dialog).getByRole('combobox', { name: 'Zielklinik' }), ' Uniklinik ');
    await user.click(within(dialog).getByRole('button', { name: 'Eintragen' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      personId: '2',
      body: {
        prioritaet: 'dringlich',
        art: 'liegend',
        fachrichtung: 'innere',
        pzc_indikation: '332',
        pzc_dringlichkeit: 1,
        pzc_liste: 'ost-1.1',
        pzc_dringlichkeit_aus_sk: true,
        zielklinik: 'Uniklinik',
        client_id: expect.any(String),
        // Der Stand beim Öffnen (LLH-2744).
        erwartet: {
          prioritaet: 'dringlich',
          art: 'liegend',
          fachrichtung: 'innere',
          pzc_indikation: '332',
          pzc_liste: 'ost-1.1',
          pzc_dringlichkeit: 1,
          pzc_dringlichkeit_aus_sk: true,
          zielklinik: null,
        },
      },
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('„Ziel ändern“ übernimmt die Zielklinik; geleert hebt es die Zuweisung auf', async () => {
    const user = userEvent.setup();
    zeige();
    await user.click(await screen.findByRole('button', { name: 'Ziel ändern für R-001' }));
    const dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('combobox', { name: 'Zielklinik' });
    expect(feld).toHaveValue('Klinikum Nord');
    await user.clear(feld);
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({
      personId: '1',
      body: {
        prioritaet: 'normal',
        art: null,
        fachrichtung: null,
        client_id: expect.any(String),
        erwartet: expect.objectContaining({ prioritaet: 'normal', zielklinik: expect.any(String) }),
      },
    });
  });

  it('fragt bei einer fremd geänderten Zielklinik nach und behält die übrigen Angaben (LLH-2744)', async () => {
    const user = userEvent.setup();
    // Am Server inzwischen: andere Zielklinik (Streit) und Priorität „sofort“ aus der Akte.
    const frisch = {
      ...WARTET_NORMAL,
      transport_prioritaet: 'sofort',
      transport_zielklinik: 'St. Marien',
    };
    server.use(
      http.post('/api/incidents/1/persons/:personId/transport', async ({ params, request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        gesendet.push({ personId: String(params.personId), body });
        if (gesendet.length === 1) {
          return HttpResponse.json(
            { error: 'Der Datensatz wurde zwischenzeitlich geändert.', grund: 'veraltet' },
            { status: 409 },
          );
        }
        return HttpResponse.json({ id: 9 }, { status: 201 });
      }),
      http.get('/api/incidents/1/persons/1', () => HttpResponse.json(frisch)),
    );
    zeige();
    await user.click(await screen.findByRole('button', { name: 'Ziel ändern für R-001' }));
    const dialog = await screen.findByRole('dialog');
    const feld = within(dialog).getByRole('combobox', { name: 'Zielklinik' });
    await user.clear(feld);
    await user.type(feld, 'Uniklinik');
    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));

    // Die Rückfrage ist ein eigenes Fenster; das Formular wiederholt den Grund nicht als Fehler.
    const fenster = await waitFor(() => {
      const f = document.querySelector<HTMLElement>('.ant-modal-confirm');
      expect(f).not.toBeNull();
      return f!;
    });
    expect(fenster).toHaveTextContent('Zwischenzeitlich geändert');
    expect(fenster).toHaveTextContent(/Transport inzwischen: „Zielklinik St\. Marien“/);
    expect(within(dialog).queryByText('Zielklinik nicht gespeichert')).toBeNull();
    await user.click(within(fenster).getByRole('button', { name: 'Meine Änderung übernehmen' }));

    await waitFor(() => expect(gesendet).toHaveLength(2));
    expect(gesendet[1].body).toMatchObject({
      prioritaet: 'sofort',
      zielklinik: 'Uniklinik',
      erwartet: { prioritaet: 'sofort', zielklinik: 'St. Marien' },
    });
    await waitFor(() => expect(screen.queryByText('Ziel ändern — R-001')).toBeNull());
  });

  it('trägt auf dem Telefon als Karte', async () => {
    setzeViewportBreite(390);
    zeige();
    expect(await screen.findByRole('button', { name: 'Ziel eintragen für R-002' })).toBeVisible();
    expect(document.querySelectorAll('tbody tr[data-row-key]')).toHaveLength(0);
    expect(screen.getAllByText(/R-00[12]/).length).toBeGreaterThanOrEqual(2);
  });
});

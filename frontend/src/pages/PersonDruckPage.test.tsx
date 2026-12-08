import { http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import { EINSATZ_KEYS } from '../api/queryKeys';
import type { PersonDetail } from '../api/types';
import { erwarteNichtGefunden, NICHT_GEFUNDEN_BODY } from '../test/nichtGefunden';
import PersonDruckPage from './PersonDruckPage';
import { rechteFuer } from '../test/rechte';

/**
 * Druckansicht einer Person (LLH-1120, Spec `druck-dokumente`, „Druckansicht einer Person“):
 * einmal laden, „Neu laden“, Druck nur mit Person, unbekannte Person als solche, schwarz-weiß.
 */

const EINSATZ = {
  id: 5,
  bezeichnung: 'Hochwasser Nord',
  einsatznummer_intern: 'E-2026-0005',
  status: 'aktiv',
  meine_rolle: 'beobachter',
  meine_rechte: rechteFuer('beobachter'),
};

function person(teil: Partial<PersonDetail> = {}): PersonDetail {
  return {
    id: 10,
    einsatz_id: 5,
    registrier_nr: 12,
    status: 'betroffen',
    name: 'Mustermann',
    vorname: 'Max',
    geschlecht: 'maennlich',
    geburtsdatum: null,
    alter_geschaetzt: 45,
    herkunft_adresse: null,
    antreff_ort: 'Brücke',
    melder_kontakt: null,
    notiz: null,
    zustand: 'Verdacht auf Hüftfraktur',
    erfasst_at: '2026-10-18 08:00:00',
    erfasst_von: 1,
    geaendert_at: '2026-10-18 08:00:00',
    geaendert_von: 1,
    storniert_at: null,
    aktuelle_sichtung: 'sk2',
    aktuelle_sichtung_at: '2026-10-18 09:18:00',
    aktueller_verbleib: null,
    aktuelle_uhs_id: null,
    aktueller_platz_id: null,
    pat_nummer: 'A-4711',
    kontamination: true,
    transport_prioritaet: 'dringlich',
    transport_art: 'liegend',
    transport_fachrichtung: 'unfallchirurgie',
    transport_at: '2026-10-18 09:50:00',
    sichtungen: [],
    notizen: [],
    verbleib: [],
    abgleiche: [],
    transporte: [],
    massnahmen: [
      {
        id: 1,
        einsatz_id: 5,
        person_id: 10,
        art: 'blutstillung',
        zeitpunkt_at: '2026-10-18 09:30:00',
        erfasst_at: '2026-10-18 09:30:00',
        erfasst_von: 1,
      },
    ],
    verletzungen: [1, 2, 3].map((id) => ({
      id,
      einsatz_id: 5,
      person_id: 10,
      ansicht: 'vorn' as const,
      region: (['kopf', 'thorax', 'unterarm_l'] as const)[id - 1],
      art: 'wunde_blutung' as const,
      zeitpunkt_at: '2026-10-18 09:40:00',
      erfasst_at: '2026-10-18 09:40:00',
      erfasst_von: 1,
    })),
    ...teil,
  } as PersonDetail;
}

function renderPage(
  antwort: () => Response | Promise<Response>,
  client = neuerQueryClient(),
  route = '/einsaetze/5/personen/10/druck',
) {
  const abrufe = { druck: 0, detail: 0 };
  server.use(
    http.get('/api/incidents/5', () => HttpResponse.json(EINSATZ)),
    http.get('/api/incidents/5/persons/10', () => {
      abrufe.detail += 1;
      return HttpResponse.json(person());
    }),
    http.get('/api/incidents/5/persons/10/print', () => {
      abrufe.druck += 1;
      return antwort();
    }),
  );
  renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/personen/:personId/druck" element={<PersonDruckPage />} />
      <Route path="/einsaetze/:id/personen/:personId" element={<div>Detail</div>} />
      <Route path="/einsaetze/:id/personen" element={<div>Personenliste</div>} />
    </Routes>,
    { route, client },
  );
  return abrufe;
}

const druckKnopf = () => screen.getByRole('button', { name: 'Drucken / als PDF' });
async function fertig() {
  await waitFor(() => expect(druckKnopf()).toBeEnabled());
}
const wurzel = () => document.querySelector<HTMLElement>('[data-lfh="druckwurzel"]')!;

describe('PersonDruckPage', () => {
  it('lädt über den Druck-Endpunkt der Person, nie über das Detail, und genau einmal', async () => {
    const abrufe = renderPage(() => HttpResponse.json(person()));
    await fertig();
    expect(abrufe).toEqual({ druck: 1, detail: 0 });
    expect(document.querySelectorAll('[data-lfh="druckwurzel"]')).toHaveLength(1);
  });

  it('trägt Personendaten, Sichtung, Zustand, Transport, PAT, Kontamination und Maßnahmen', async () => {
    renderPage(() => HttpResponse.json(person()));
    await fertig();
    const blatt = within(wurzel());
    expect(wurzel().querySelector('[data-lfh="druckkopf"]')).toHaveTextContent('R-012');
    for (const [etikett, wert] of [
      ['Name', 'Mustermann'],
      // Das Wort der Oberfläche, nie der Wire-Wert „maennlich“.
      ['Geschlecht', /^männlich$/],
      ['Sichtung', /^SK II · schwer · \d{6}/],
      ['Zustand / Verdacht', 'Verdacht auf Hüftfraktur'],
      ['Transport', /^dringlich · liegend · Unfallchirurgie/],
      ['PAT-Nummer', 'A-4711'],
      ['Kontamination', 'kontaminiert'],
      ['Blutstillung', /^\d{6}/],
    ] as const) {
      const dt = blatt.getByText(etikett, { selector: 'dt' });
      expect(dt.nextElementSibling?.textContent ?? '').toMatch(wert);
    }
  });

  it('druckt eine Person ohne Status mit „unbekannt“, statt abzustürzen (LLH-1957)', async () => {
    // `undefined` fällt beim Serialisieren weg: das Feld fehlt in der Antwort.
    renderPage(() => HttpResponse.json({ ...person(), status: undefined }));
    await fertig();
    const dt = within(wurzel()).getByText('Status', { selector: 'dt' });
    expect(dt.nextElementSibling).toHaveTextContent('unbekannt');
  });

  it('druckt eine unbekannte Sichtung als „ungesichtet“, statt abzustürzen (LLH-1998)', async () => {
    renderPage(() => HttpResponse.json({ ...person(), aktuelle_sichtung: 'xyz' }));
    await fertig();
    const dt = within(wurzel()).getByText('Sichtung', { selector: 'dt' });
    expect(dt.nextElementSibling).toHaveTextContent('ungesichtet');
  });

  it('druckt den Verbleib mit den Angaben aus LLH-1568 (Spec `verbleib-angaben`)', async () => {
    const verbleib = (teil: Record<string, unknown>) => ({
      einsatz_id: 5,
      person_id: 10,
      erfasst_von: 1,
      ...teil,
    });
    renderPage(() =>
      HttpResponse.json(
        person({
          verbleib: [
            verbleib({
              id: 2,
              art: 'entlassung',
              entlassen_an: 'polizei',
              gegen_rat: 'transport',
              unterschrift: 'verweigert',
              zeitpunkt_at: '2026-10-18 10:30:00',
            }),
            verbleib({ id: 1, art: 'vor_ort', zeitpunkt_at: '2026-10-18 10:00:00' }),
          ],
        } as Partial<PersonDetail>),
      ),
    );
    await fertig();
    const dt = within(wurzel()).getByText('Verbleib', { selector: 'dt' });
    // Minute 30 ist der jüngste Verbleib (10:30), der ältere stünde auf 00; die Minuten hängen
    // nicht von der Anzeigezeitzone ab.
    expect(dt.nextElementSibling?.textContent ?? '').toMatch(
      /^entlassen an Polizei · gegen Rat: Transport abgelehnt, Unterschrift verweigert · \d{4}30(?!\d)/,
    );
  });

  it('ohne Verbleib steht „kein Verbleib“', async () => {
    renderPage(() => HttpResponse.json(person()));
    await fertig();
    const dt = within(wurzel()).getByText('Verbleib', { selector: 'dt' });
    expect(dt.nextElementSibling).toHaveTextContent(/^kein Verbleib$/);
  });

  it('druckt das Geburtsdatum als TT.MM.JJJJ (LLH-1103)', async () => {
    renderPage(() => HttpResponse.json({ ...person(), geburtsdatum: '1980-07-14' }));
    await fertig();
    const dt = within(wurzel()).getByText('Geburtsdatum', { selector: 'dt' });
    expect(dt.nextElementSibling).toHaveTextContent(/^14\.07\.1980$/);
  });

  it('zeigt das Körperschema schwarz-weiß: Figur ohne Fläche, Sternchen 1 bis 3 wie die Liste', async () => {
    renderPage(() => HttpResponse.json(person()));
    await fertig();
    const schema = within(wurzel()).getByRole('region', { name: 'Körperschema' });
    const figuren = schema.querySelectorAll('[data-lfh="koerperfigur"]');
    expect(figuren).toHaveLength(2);
    for (const f of figuren) {
      const umriss = f.querySelector('path');
      expect(umriss?.getAttribute('fill')).toBe('none');
      expect(umriss?.getAttribute('stroke')).toBe('currentColor');
    }
    expect(
      [...schema.querySelectorAll('[data-lfh="stern"]')].map((s) => s.getAttribute('data-nummer')),
    ).toEqual(['1', '2', '3']);
    expect(
      within(schema)
        .getAllByRole('listitem')
        .map((li) => li.textContent?.split(' ')[0]),
    ).toEqual(['1', '2', '3']);
    expect(within(schema).queryAllByRole('button')).toHaveLength(0);
  });

  it('ist ein Schnappschuss: ein Abgleich des Details ändert das Blatt nicht, „Neu laden“ schon', async () => {
    const client = neuerQueryClient();
    let stand = person();
    const abrufe = renderPage(() => HttpResponse.json(stand), client);
    await fertig();
    stand = person({ zustand: 'stabil' });
    await act(() => client.invalidateQueries({ queryKey: [EINSATZ_KEYS.person] }));
    await new Promise((r) => setTimeout(r, 50));
    expect(abrufe.druck).toBe(1);
    expect(screen.getByText('Verdacht auf Hüftfraktur')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Neu laden' }));
    await waitFor(() => expect(screen.getByText('stabil')).toBeInTheDocument());
    expect(abrufe.druck).toBe(2);
  });

  it('unbekannte Person (404): „gibt es nicht (mehr)“ statt der Druckansicht, Rückweg zur Liste', async () => {
    renderPage(() => HttpResponse.json(NICHT_GEFUNDEN_BODY, { status: 404 }));
    expect(screen.queryByRole('button', { name: 'Drucken / als PDF' })).toBeNull();
    await erwarteNichtGefunden({
      titel: 'Diese Person gibt es nicht (mehr)',
      knopf: 'Zu den Betroffenen',
      liste: 'Personenliste',
    });
  });

  it('ungültige Kennung in der Adresse: dasselbe Muster, keine stille Weiterleitung', async () => {
    const abrufe = renderPage(
      () => HttpResponse.json(person()),
      undefined,
      '/einsaetze/5/personen/abc/druck',
    );
    await erwarteNichtGefunden({
      titel: 'Diese Person gibt es nicht (mehr)',
      knopf: 'Zu den Betroffenen',
    });
    expect(screen.queryByText('Personenliste')).toBeNull();
    expect(abrufe.druck).toBe(0);
  });

  it('anderer Fehler (500): Fehlerbanner mit „Erneut abrufen“, kein Druck', async () => {
    let fehler = true;
    renderPage(() =>
      fehler
        ? HttpResponse.json({ error: 'kaputt' }, { status: 500 })
        : HttpResponse.json(person()),
    );
    expect(await screen.findByText('Die Person konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('kaputt');
    fehler = false;
    fireEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
    await waitFor(() => expect(document.querySelector('[data-lfh="druckwurzel"]')).not.toBeNull());
  });
});

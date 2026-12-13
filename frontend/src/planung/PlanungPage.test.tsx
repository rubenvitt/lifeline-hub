import { ConfigProvider } from 'antd';
import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Planung, PlanungPosten, PlanungUebernahmeVorschau } from '../api/types';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { adminFixture } from '../test/fixtures';
import { waehle } from '../test/auswahlListe';
import { waehleMenueEintrag } from '../test/menue';
import { setzeViewportBreite } from '../test/viewport';
import { tippeZeit } from '../test/zeitEingabe';
import * as dateiSpeichern from '../components/dateiSpeichern';
import { planungPfad } from '../routing/deeplinks';
import { dichten } from '../theme/tokens';
import PlanungPage from './PlanungPage';

/** Planungsseite der Vorplanung (LLH-1586, Spec `vorplanung`). */

const posten = (
  p: Partial<PlanungPosten> & { id: number; bezeichnung: string },
): PlanungPosten => ({
  art: 'einheit',
  sortier: p.id * 10,
  nicht_verfuegbar: false,
  ...p,
});

function planung(ueber: Partial<Planung> = {}): Planung {
  return {
    kopf: {
      id: 5,
      version: 3,
      bezeichnung: 'Stadtfest',
      einsatzart: 'sanitaetsdienst',
      ort: 'Marktplatz',
      von: '2027-06-12 06:00:00',
      bis: '2027-06-12 20:00:00',
      grenzwerte: {
        max_dienst_minuten: 720,
        max_dienst_eigen: false,
        min_ruhe_minuten: 480,
        min_ruhe_eigen: false,
      },
      loeschung_at: '2027-09-10 20:00:00',
      angelegt_at: '2027-05-01 10:00:00',
    },
    posten: [
      posten({ id: 1, bezeichnung: 'RTW 1', schichtlaenge_minuten: 240, soll_anzahl: 2 }),
      posten({ id: 2, bezeichnung: 'UHS Bühne', art: 'uhs', uhs_typ: 'behandlungsplatz' }),
    ],
    bloecke: [
      {
        id: 11,
        posten_id: 2,
        von: '2027-06-12 08:00:00',
        bis: '2027-06-12 12:00:00',
        befunde: [],
        offene_anforderungen: [],
        offene_plaetze: 1,
        personen: [
          {
            art: 'helfer',
            helfer_id: 9,
            name: 'Bea Helfer',
            befunde: [],
            im_einsatz: false,
            qualifikationen: [],
          },
        ],
        personen_anzahl: 1,
        soll_anzahl: 2,
        version: 1,
      },
    ],
    helfer: [{ id: 9, name: 'Bea Helfer', organisation: 'DLRG', qualifikationen: [] }],
    programmpunkte: [{ id: 31, bezeichnung: 'Feuerwerk', zeitpunkt_at: '2027-06-12 20:30:00' }],
    kennzahlen: { soll: 2, ist: 1, offen: 1, konflikte: 0 },
    ...ueber,
  };
}

function Adresse() {
  const l = useLocation();
  return <div data-testid="adresse">{`${l.pathname}${l.search}`}</div>;
}

function setup(p: Planung = planung(), route = planungPfad(5), steuerhoehe?: number) {
  server.use(
    meHandler(adminFixture()),
    http.get('/api/plans/5', () => HttpResponse.json(p)),
    http.get('/api/personnel', () => HttpResponse.json([])),
    http.get('/api/qualifications', () => HttpResponse.json([])),
  );
  const seite = (
    <>
      <Adresse />
      <Routes>
        <Route path="/planungen" element={<div>Liste der Planungen</div>} />
        <Route path="/planungen/:planungId" element={<PlanungPage />} />
      </Routes>
    </>
  );
  return renderMitProviders(
    steuerhoehe == null ? (
      seite
    ) : (
      <ConfigProvider theme={{ token: { controlHeight: steuerhoehe } }}>{seite}</ConfigProvider>
    ),
    { route, datenRouter: true },
  );
}

afterEach(() => vi.restoreAllMocks());

describe('PlanungPage (LLH-1586)', () => {
  it('zeigt Kopf, Kennzahlen und die Reiter; der Reiter steht in der Adresse', async () => {
    setup();
    expect(await screen.findByRole('heading', { level: 1, name: 'Stadtfest' })).toBeInTheDocument();
    expect(screen.getByText('Soll 2 · Ist 1 · Offen 1 · Konflikte 0')).toBeInTheDocument();
    expect(screen.getByText('Marktplatz')).toBeInTheDocument();
    expect(screen.getByText('12 h (Vorgabe)')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('tab', { name: 'Posten · 2' }));
    expect(screen.getByTestId('adresse')).toHaveTextContent('/planungen/5?reiter=posten');
    expect(await screen.findByText('UHS · Behandlungsplatz')).toBeInTheDocument();
  });

  it('Kopf bearbeiten schickt die Version und nur das Geänderte, danach gilt der neueste Stand', async () => {
    let body: unknown;
    let stand = planung();
    setup();
    server.use(
      http.get('/api/plans/5', () => HttpResponse.json(stand)),
      http.patch('/api/plans/5', async ({ request }) => {
        body = await request.json();
        const antwort = planung({ kopf: { ...planung().kopf, version: 4, ort: 'Rathaus' } });
        // Gleich danach ändert jemand anderes die Bezeichnung: die Antwort ist schon überholt.
        stand = planung({ kopf: { ...antwort.kopf, version: 5, bezeichnung: 'Stadtfest Süd' } });
        return HttpResponse.json(antwort);
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Planung bearbeiten' }));
    const ort = screen.getByLabelText('Ort');
    await userEvent.clear(ort);
    await userEvent.type(ort, 'Rathaus');
    await userEvent.type(screen.getByLabelText('Höchstens im Dienst'), '10 h');
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(body).toEqual({ version: 3, ort: 'Rathaus', max_dienst_minuten: 600 }),
    );
    expect(await screen.findByText('Rathaus')).toBeInTheDocument();
    expect((await screen.findAllByText('Stadtfest Süd')).length).toBeGreaterThan(0);
  });

  describe('Kopf einer langen Planung (LLH-2425)', () => {
    const lang = () =>
      planung({ kopf: { ...planung().kopf, bis: '2027-06-30 06:00:00' }, bloecke: [] });
    function mitPatch() {
      const bodies: unknown[] = [];
      setup(lang());
      server.use(
        http.patch('/api/plans/5', async ({ request }) => {
          bodies.push(await request.json());
          return HttpResponse.json(lang());
        }),
      );
      return bodies;
    }

    it('der Zeitraum über eine Monatsgrenze nennt Monat und Jahr', async () => {
      setup(planung({ kopf: { ...planung().kopf, bis: '2027-07-12 06:00:00' }, bloecke: [] }));
      await screen.findByRole('heading', { level: 1, name: 'Stadtfest' });
      // Ohne Monat stünde hier „120800–120800“, wie bei einer Planung von null Minuten.
      expect(screen.getByText(/^12\d{4}jun27–12\d{4}jul27$/)).toBeVisible();
    });

    it('18 Tage, nur die Bezeichnung geändert: ein Druck speichert, keine Rückfrage', async () => {
      const bodies = mitPatch();
      await userEvent.click(await screen.findByRole('button', { name: 'Planung bearbeiten' }));
      await userEvent.type(screen.getByLabelText('Bezeichnung'), ' Nord');
      expect(document.querySelector('[data-ungewoehnlich]')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
      await waitFor(() => expect(bodies).toEqual([{ version: 3, bezeichnung: 'Stadtfest Nord' }]));
    });

    it('Zeitraum auf 20 Tage geändert: der erste Druck fragt, „Trotzdem speichern“ sendet', async () => {
      const bodies = mitPatch();
      await userEvent.click(await screen.findByRole('button', { name: 'Planung bearbeiten' }));
      const ende = screen.getByPlaceholderText('Ende');
      await userEvent.clear(ende);
      await userEvent.type(ende, '02.07.27 08:00');
      await userEvent.tab();
      await waitFor(() =>
        expect(document.querySelector('[data-ungewoehnlich]')).toHaveTextContent(
          'umfasst 20 Tage, üblich sind höchstens 14',
        ),
      );
      await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
      const trotzdem = await screen.findByRole('button', { name: 'Trotzdem speichern' });
      expect(bodies).toEqual([]);
      await userEvent.click(trotzdem);
      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0]).toEqual(
        expect.objectContaining({ version: 3, bis: '2027-07-02 06:00:00' }),
      );
    });
  });

  it('Posten nach unten schickt die ganze Reihenfolge', async () => {
    let body: unknown;
    setup(planung(), planungPfad(5, 'posten'));
    server.use(
      http.put('/api/plans/5/posts/order', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(planung());
      }),
    );
    await screen.findByText('RTW 1');
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu RTW 1' }),
      'Nach unten',
    );
    await waitFor(() => expect(body).toEqual({ posten_ids: [2, 1] }));
  });

  it('Posten mit eingeteilten Personen löschen nennt die Blöcke und löscht sie mit', async () => {
    let url = '';
    setup(planung(), planungPfad(5, 'posten'));
    server.use(
      http.delete('/api/plans/5/posts/2', ({ request }) => {
        url = request.url;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await screen.findByText('UHS Bühne');
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu UHS Bühne' }),
      'Löschen',
    );
    const dialog = await screen.findByRole('dialog', { name: 'UHS Bühne löschen?' });
    expect(within(dialog).getByText('Sein Block wird mitgelöscht.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Posten löschen' }));
    await waitFor(() => expect(url).toContain('mit_bloecken=true'));
  });

  it('Posten aus einer Einheitenvorlage übernimmt den Namen und schickt die Vorlage', async () => {
    let body: unknown;
    setup(planung(), planungPfad(5, 'posten'));
    server.use(
      http.get('/api/unit-templates', () =>
        HttpResponse.json([
          {
            id: 40,
            name: 'SEG Nord',
            soll: { fuehrer: 1, unterfuehrer: 1, mannschaft: 4 },
            fahrzeuge: [],
          },
        ]),
      ),
      http.post('/api/plans/5/posts', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(planung(), { status: 201 });
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Posten anlegen' }));
    await waehle('Herkunft', 'Einheitenvorlage');
    await waehle('Einheitenvorlage', 'SEG Nord');
    expect(screen.getByLabelText('Bezeichnung')).toHaveValue('SEG Nord');
    expect(screen.getByPlaceholderText('6 (Vorgabe)')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Schichtlänge'), '6 h');
    const dialog = screen.getByRole('dialog', { name: 'Posten anlegen' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(body).toEqual({
        bezeichnung: 'SEG Nord',
        art: 'einheit',
        einheit_vorlage_id: 40,
        schichtlaenge_minuten: 360,
      }),
    );
  });

  it('Helfer anlegen schickt Name und Organisation', async () => {
    let body: unknown;
    setup(planung(), planungPfad(5, 'helfer'));
    server.use(
      http.post('/api/plans/5/helpers', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ id: 10, name: 'Carl', qualifikationen: [] }, { status: 201 });
      }),
    );
    expect(await screen.findByText('DLRG')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Helfer anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Helfer anlegen' });
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Carl');
    await userEvent.type(within(dialog).getByLabelText('Organisation'), 'THW');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(body).toEqual({ name: 'Carl', organisation: 'THW' }));
  });

  it('Ablauf: Programmpunkt anlegen schickt Bezeichnung und Zeitpunkt an die Planung (LLH-1583)', async () => {
    let body: unknown;
    setup(planung(), planungPfad(5, 'ablauf'));
    server.use(
      http.post('/api/plans/5/agenda-items', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          { id: 32, bezeichnung: 'Einlass', zeitpunkt_at: '2027-06-12 16:00:00' },
          { status: 201 },
        );
      }),
    );
    expect(await screen.findByText('Feuerwerk')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Ablauf · 1' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Programmpunkt' }));
    const dialog = await screen.findByRole('dialog', { name: 'Programmpunkt anlegen' });
    await user.type(within(dialog).getByLabelText('Bezeichnung'), ' Einlass ');
    // ISO-Eingabe in der Zone der Ansicht; Enter übernimmt die Zeit und sendet.
    await tippeZeit(user, within(dialog).getByLabelText('Zeitpunkt'), '2027-06-12 18:00');
    await waitFor(() =>
      expect(body).toEqual({ bezeichnung: 'Einlass', zeitpunkt_at: '2027-06-12 16:00:00' }),
    );
  });

  it('Ablauf: Programmpunkt löschen fragt einmal nach (LLH-1583)', async () => {
    let geloescht = false;
    setup(planung(), planungPfad(5, 'ablauf'));
    server.use(
      http.delete('/api/plans/5/agenda-items/31', () => {
        geloescht = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Feuerwerk löschen' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Löschen' }));
    await waitFor(() => expect(geloescht).toBe(true));
  });

  it('Helfer in Serie: die Organisation bleibt auf Wunsch stehen', async () => {
    const bodies: unknown[] = [];
    setup(planung(), planungPfad(5, 'helfer'));
    server.use(
      http.post('/api/plans/5/helpers', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ id: 10, name: 'Carl', qualifikationen: [] }, { status: 201 });
      }),
    );
    expect(await screen.findByText('DLRG')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Helfer anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Helfer anlegen' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Werte behalten' }));
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Carl');
    await userEvent.type(within(dialog).getByLabelText('Organisation'), 'THW');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() => expect(within(dialog).getByLabelText('Name')).toHaveValue(''));
    expect(within(dialog).getByLabelText('Organisation')).toHaveValue('THW');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Dora');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Speichern und nächste' }));
    await waitFor(() =>
      expect(bodies).toEqual([
        { name: 'Carl', organisation: 'THW' },
        { name: 'Dora', organisation: 'THW' },
      ]),
    );
  });

  it('Schichten erzeugen ohne Länge nennt die Schichtlänge des Postens und schickt posten_id', async () => {
    let body: unknown;
    setup();
    server.use(
      http.post('/api/plans/5/generate', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(planung());
      }),
    );
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: /^Mehr zum/ }),
      'Blöcke erzeugen',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Blöcke erzeugen' });
    await waehle('Posten', 'RTW 1');
    expect(within(dialog).getByPlaceholderText('4 h (Vorgabe)')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByPlaceholderText('Beginn'), '12.06.27 08:00');
    await userEvent.type(within(dialog).getByPlaceholderText('Ende'), '12.06.27 16:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    await waitFor(() =>
      expect(body).toEqual({
        posten_id: 1,
        von: '2027-06-12 06:00:00',
        bis: '2027-06-12 14:00:00',
      }),
    );
  });

  it('Schichten erzeugen: der Längenfehler fällt weg, sobald der Posten eine Länge vorgibt', async () => {
    setup();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: /^Mehr zum/ }),
      'Blöcke erzeugen',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Blöcke erzeugen' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Blöcke erzeugen' }));
    expect(await within(dialog).findByText('Länge fehlt')).toBeInTheDocument();
    await waehle('Posten', 'RTW 1');
    await waitFor(() => expect(within(dialog).queryByText('Länge fehlt')).toBeNull());
  });

  it('Handy: Liste mit allen Blöcken je Posten', async () => {
    setzeViewportBreite(390);
    setup();
    const liste = await screen.findByRole('region', { name: 'Schichtplan je Posten' });
    const bloecke = within(liste).getAllByRole('button');
    expect(bloecke).toHaveLength(1);
    expect(bloecke[0]).toHaveAccessibleName(/UHS Bühne .*Bea Helfer, 1 offen/);
  });

  it('Handy: „Druckansicht“ steht im Menü der Planung, kein zweiter Auslöser (LLH-1836)', async () => {
    setzeViewportBreite(390);
    setup();
    const ausloeser = await screen.findByRole('button', { name: 'Aktionen zu Stadtfest' });
    expect(screen.queryByRole('link', { name: 'Druckansicht' })).toBeNull();
    await waehleMenueEintrag(ausloeser, 'Druckansicht');
    await waitFor(() =>
      expect(screen.getByTestId('adresse')).toHaveTextContent('/planungen/5/druck'),
    );
  });

  it('Stufe 48 ab md: „Druckansicht“ steht im Menü der Planung, kein zweiter Auslöser (LLH-1786, LLH-1836)', async () => {
    setup(planung(), planungPfad(5), dichten.komfortabel.zeilenhoehe);
    const ausloeser = await screen.findByRole('button', { name: 'Aktionen zu Stadtfest' });
    expect(screen.getAllByRole('button', { name: 'Aktionen zu Stadtfest' })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Druckansicht' })).toBeNull();
    await waehleMenueEintrag(ausloeser, 'Druckansicht');
    await waitFor(() =>
      expect(screen.getByTestId('adresse')).toHaveTextContent('/planungen/5/druck'),
    );
  });

  it('Planung löschen fragt einmal nach und führt zur Liste', async () => {
    setup();
    server.use(http.delete('/api/plans/5', () => new HttpResponse(null, { status: 204 })));
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Stadtfest' }),
      'Planung löschen',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Stadtfest löschen?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Planung löschen' }));
    expect(await screen.findByText('Liste der Planungen')).toBeInTheDocument();
  });

  it('eine fremde oder gelöschte Planung (404) sagt, dass es sie nicht gibt', async () => {
    setup();
    server.use(
      http.get('/api/plans/5', () =>
        HttpResponse.json({ fehler: 'nicht gefunden' }, { status: 404 }),
      ),
    );
    expect(await screen.findByText('Diese Planung gibt es nicht')).toBeInTheDocument();
  });
  it('„Druckansicht“ im Seitenkopf führt zur Druckansicht, „Excel“ speichert die Mappe der Planung (LLH-1593, LLH-1836)', async () => {
    const speichern = vi.spyOn(dateiSpeichern, 'speichereDatei').mockImplementation(() => {});
    setup();
    server.use(http.get('/api/plans/5/export', () => new HttpResponse('PK-planung')));
    const drucken = await screen.findByRole('link', { name: 'Druckansicht' });
    expect(drucken).toHaveAttribute('href', '/planungen/5/druck');
    // Im Kopf neben „In Einsatz übernehmen“, nicht in der Werkzeugzeile des Rasters.
    expect(
      screen.getByRole('button', { name: 'In Einsatz übernehmen' }).parentElement,
    ).toContainElement(drucken);
    const excel = screen.getByRole('button', { name: 'Excel' });
    expect(excel).toBeEnabled();
    await userEvent.click(excel);
    await waitFor(() => expect(speichern).toHaveBeenCalledTimes(1));
    const [datei, name] = speichern.mock.calls[0];
    expect(await (datei as Blob).text()).toBe('PK-planung');
    expect(name).toMatch(/^schichtplan-stadtfest-\d{4}-\d{2}-\d{2}\.xlsx$/);
  });

  describe('In Einsatz übernehmen (LLH-1587)', () => {
    const vorschau = (
      ueber: Partial<PlanungUebernahmeVorschau> = {},
    ): PlanungUebernahmeVorschau => ({
      posten: [
        {
          schluessel: 'posten-1',
          art: 'einheit',
          name: 'RTW 1',
          abschnitt_neu: false,
          ziel: { art: 'neu' },
          treffer: 'neu',
          kandidaten: [],
          zeilen: [],
          bloecke: 1,
        },
      ],
      personen: [],
      bloecke: [],
      meldungen: [],
      zaehlung: {
        einheiten_neu: 1,
        uhs_neu: 0,
        bloecke_neu: 1,
        bloecke_ergaenzt: 0,
        bloecke_unveraendert: 0,
        helfer_neu: 0,
        einteilungen_neu: 0,
        grenzwerte_neu: 0,
        programmpunkte_neu: 0,
        programmpunkte_vorhanden: 0,
        abschnitte_neu: 0,
        zonen_neu: 0,
        zeichen_neu: 0,
        aenderungen: 2,
      },
      abschnitte_neu: [],
      auswahl: { einheiten: [], uhs: [], vorlagen: [], abschnitte: [] },
      uebernehmbar: true,
      stand: 3,
      ...ueber,
    });
    const uebernommen = planung({
      kopf: {
        ...planung().kopf,
        version: 4,
        uebernahme: {
          at: '2027-06-12 05:30:00',
          einsatz_id: 42,
          einsatznummer: 'E-2027-0042',
        },
      },
    });

    it('fragt die Vorschau für einen neuen Einsatz ab und übernimmt mit Ziel und Wahl', async () => {
      const anfragen: unknown[] = [];
      let uebernahmeBody: unknown;
      setup();
      server.use(
        http.get('/api/incident-templates', () => HttpResponse.json([])),
        http.get('/api/incidents', () => HttpResponse.json([])),
        http.post('/api/plans/5/transfer/preview', async ({ request }) => {
          anfragen.push(await request.json());
          return HttpResponse.json(vorschau());
        }),
        http.post('/api/plans/5/transfer', async ({ request }) => {
          uebernahmeBody = await request.json();
          return HttpResponse.json({
            einsatz_id: 42,
            zaehlung: vorschau().zaehlung,
            planung: uebernommen,
          });
        }),
      );
      expect(await screen.findByRole('button', { name: 'Planung bearbeiten' })).toBeInTheDocument();
      await userEvent.click(await screen.findByRole('button', { name: 'In Einsatz übernehmen' }));
      const dialog = await screen.findByRole('dialog', { name: 'In Einsatz übernehmen' });
      expect(await within(dialog).findByText('1 Einheit neu')).toBeInTheDocument();
      expect(anfragen[0]).toEqual({
        ziel: { art: 'neu' },
        entscheidungen: { posten: {}, personen: {} },
      });
      expect(
        within(dialog).getByText('„Stadtfest“ · Sanitätsdienst · Marktplatz', {
          selector: '[data-lfh="uebernahme-neu-hinweis"]',
        }),
      ).toBeInTheDocument();
      // Einen laufenden Einsatz gibt es als Ziel nicht (LLH-2299).
      expect(within(dialog).queryByRole('radio', { name: 'Laufender Einsatz' })).toBeNull();
      expect(within(dialog).queryByRole('combobox', { name: 'Laufender Einsatz' })).toBeNull();
      expect(within(dialog).getByRole('combobox', { name: 'Einsatz-Vorlage' })).toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
      expect(
        await within(dialog).findByText('Einsatz angelegt, Plan übernommen · E-2027-0042'),
      ).toBeInTheDocument();
      expect(uebernahmeBody).toEqual({
        ziel: { art: 'neu' },
        entscheidungen: { posten: {}, personen: {} },
        stand: 3,
      });
      expect(
        within(dialog).getByRole('button', { name: 'Zum Schichtplan des Einsatzes' }),
      ).toBeInTheDocument();
    });

    it('hat sich die Planung seit der Vorschau geändert (409), holt der Dialog sie neu und übernimmt mit dem neuen Stand (LLH-1610)', async () => {
      const anfragen: unknown[] = [];
      const uebernahmen: unknown[] = [];
      setup();
      server.use(
        http.get('/api/incident-templates', () => HttpResponse.json([])),
        http.get('/api/incidents', () => HttpResponse.json([])),
        http.post('/api/plans/5/transfer/preview', async ({ request }) => {
          anfragen.push(await request.json());
          // Die zweite Vorschau sieht den geänderten Stand: ein Block mehr.
          return HttpResponse.json(
            anfragen.length === 1
              ? vorschau()
              : vorschau({
                  stand: 4,
                  zaehlung: { ...vorschau().zaehlung, bloecke_neu: 2, aenderungen: 3 },
                }),
          );
        }),
        http.post('/api/plans/5/transfer', async ({ request }) => {
          uebernahmen.push(await request.json());
          if (uebernahmen.length === 1) {
            return HttpResponse.json(
              { error: 'Die Planung wurde seit der Vorschau geändert' },
              { status: 409 },
            );
          }
          return HttpResponse.json({
            einsatz_id: 42,
            zaehlung: vorschau().zaehlung,
            planung: uebernommen,
          });
        }),
      );
      await userEvent.click(await screen.findByRole('button', { name: 'In Einsatz übernehmen' }));
      const dialog = await screen.findByRole('dialog', { name: 'In Einsatz übernehmen' });
      expect(await within(dialog).findByText('1 Schicht neu')).toBeInTheDocument();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));

      expect(
        await within(dialog).findByText('Planung geändert, Vorschau neu geladen'),
      ).toBeInTheDocument();
      expect(await within(dialog).findByText('2 Schichten neu')).toBeInTheDocument();
      expect(anfragen).toHaveLength(2);
      expect(anfragen[1]).toEqual(anfragen[0]);
      expect(within(dialog).queryByText('Nicht übernommen')).not.toBeInTheDocument();
      expect(uebernahmen[0]).toMatchObject({ stand: 3 });

      await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
      expect(
        await within(dialog).findByText('Einsatz angelegt, Plan übernommen · E-2027-0042'),
      ).toBeInTheDocument();
      expect(uebernahmen[1]).toEqual({
        ziel: { art: 'neu' },
        entscheidungen: { posten: {}, personen: {} },
        stand: 4,
      });
    });

    it('ein anderer 409 (Planung schon übernommen) behält seinen Text statt „Planung geändert“ (LLH-1610)', async () => {
      let vorschauen = 0;
      setup();
      server.use(
        http.get('/api/incident-templates', () => HttpResponse.json([])),
        http.get('/api/incidents', () => HttpResponse.json([])),
        http.post('/api/plans/5/transfer/preview', () => {
          vorschauen += 1;
          return vorschauen === 1
            ? HttpResponse.json(vorschau())
            : HttpResponse.json({ error: 'Die Planung ist schon übernommen' }, { status: 409 });
        }),
        http.post('/api/plans/5/transfer', () =>
          HttpResponse.json({ error: 'Die Planung ist schon übernommen' }, { status: 409 }),
        ),
      );
      await userEvent.click(await screen.findByRole('button', { name: 'In Einsatz übernehmen' }));
      const dialog = await screen.findByRole('dialog', { name: 'In Einsatz übernehmen' });
      await within(dialog).findByText('1 Schicht neu');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Übernehmen' }));
      expect(await within(dialog).findByText('Nicht übernommen')).toBeInTheDocument();
      await waitFor(() => expect(vorschauen).toBe(2));
      expect(await within(dialog).findByText('Keine Vorschau')).toBeInTheDocument();
      expect(within(dialog).getByText('Nicht übernommen')).toBeInTheDocument();
      expect(
        within(dialog).queryByText('Planung geändert, Vorschau neu geladen'),
      ).not.toBeInTheDocument();
    });

    it('Fehler in der Vorschau sperren das Übernehmen', async () => {
      setup();
      server.use(
        http.get('/api/incident-templates', () => HttpResponse.json([])),
        http.get('/api/incidents', () => HttpResponse.json([])),
        http.post('/api/plans/5/transfer/preview', () =>
          HttpResponse.json(
            vorschau({
              uebernehmbar: false,
              meldungen: [{ stufe: 'fehler', text: 'Person #3 nicht im Dienst' }],
            }),
          ),
        ),
      );
      await userEvent.click(await screen.findByRole('button', { name: 'In Einsatz übernehmen' }));
      const dialog = await screen.findByRole('dialog', { name: 'In Einsatz übernehmen' });
      expect(await within(dialog).findByText('Person #3 nicht im Dienst')).toBeInTheDocument();
      expect(within(dialog).getByText('Fehler in der Planung')).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Übernehmen' })).toBeDisabled();
    });

    it('eine übernommene Planung nennt ihren Einsatz und ist nur noch lesbar', async () => {
      setup(uebernommen);
      const hinweis = await screen.findByText(/in Einsatz/, { selector: '.ant-alert-title' });
      expect(within(hinweis).getByRole('link', { name: 'E-2027-0042' })).toHaveAttribute(
        'href',
        '/einsaetze/42',
      );
      expect(screen.queryByRole('button', { name: 'In Einsatz übernehmen' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Planung bearbeiten' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Block anlegen' })).toBeNull();
      await userEvent.click(screen.getByRole('tab', { name: 'Posten · 2' }));
      expect(await screen.findByText('UHS · Behandlungsplatz')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Posten anlegen' })).toBeNull();
      expect(screen.queryByRole('button', { name: /Aktionen zu RTW 1/ })).toBeNull();
      expect(
        screen.getByRole('button', { name: 'Aktionen zu Stadtfest' }),
        'Löschen bleibt',
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('tab', { name: 'Ablauf · 1' }));
      expect(await screen.findByText('Feuerwerk')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Programmpunkt' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Feuerwerk löschen' })).toBeNull();
    });
  });
});

describe('Als Kopie anlegen (LLH-2299)', () => {
  const liste = (namen: string[]) =>
    http.get('/api/plans', () =>
      HttpResponse.json(
        namen.map((bezeichnung, i) => ({
          id: 100 + i,
          bezeichnung,
          einsatzart: 'sanitaetsdienst',
          von: '2027-06-12 06:00:00',
          bis: '2027-06-12 20:00:00',
          loeschung_at: '2027-09-10 20:00:00',
          posten_anzahl: 0,
          bloecke_anzahl: 0,
        })),
      ),
    );

  it('schlägt einen freien Namen vor, schickt den ersten Tag und öffnet die Kopie', async () => {
    let body: unknown;
    const kopie = planung({
      kopf: { ...planung().kopf, id: 6, bezeichnung: 'Stadtfest (Kopie 2)' },
    });
    setup();
    server.use(
      liste(['Stadtfest', 'stadtfest (kopie)']),
      http.post('/api/plans/5/copy', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(kopie, { status: 201 });
      }),
      http.get('/api/plans/6', () => HttpResponse.json(kopie)),
    );
    const user = userEvent.setup();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Stadtfest' }),
      'Als Kopie anlegen',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Stadtfest als Kopie anlegen' });
    const name = within(dialog).getByLabelText('Bezeichnung');
    await waitFor(() => expect(name).toHaveValue('Stadtfest (Kopie 2)'));
    const tag = within(dialog).getByRole('textbox', { name: 'Erster Tag' });
    expect(tag).toHaveValue('12jun27');
    await tippeZeit(user, tag, '2028-06-10');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(screen.getByTestId('adresse')).toHaveTextContent('/planungen/6'));
    expect(body).toEqual({ bezeichnung: 'Stadtfest (Kopie 2)', erster_tag: '2028-06-10' });
  });

  it('steht auch im Menü einer übernommenen Planung', async () => {
    setup(
      planung({
        kopf: {
          ...planung().kopf,
          uebernahme: { at: '2027-06-12 05:30:00', einsatz_id: 42, einsatznummer: 'E-2027-0042' },
        },
      }),
    );
    server.use(liste([]));
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Stadtfest' }),
      'Als Kopie anlegen',
    );
    const dialog = await screen.findByRole('dialog', { name: 'Stadtfest als Kopie anlegen' });
    expect(within(dialog).getByLabelText('Bezeichnung')).toHaveValue('Stadtfest (Kopie)');
  });
});

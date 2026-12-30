import { aktionsKnoepfe, ganzerText } from '../test/kuerzel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Fragment } from 'react';
import { HandyRahmen } from '../test/HandyRahmen';
import { delay, http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes, useLocation } from 'react-router';
import { AdresseSteht } from '../test/adresseSteht';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import { waehleMenueEintrag } from '../test/menue';
import { waehle } from '../test/auswahlListe';
import EinsatzabschnittePage from './EinsatzabschnittePage';
import { einsatzKeys } from '../api/queryKeys';
import { formatiereDatenstand } from '../components/Datenstand';
import { einsatzFixture, freigabenFixture } from '../test/fixtures';
import { bestaetigeVerwerfen } from '../test/verwerfen';
import { rechteFuer } from '../test/rechte';

const tmoSprechgruppe = {
  id: 7,
  einsatz_id: 1,
  einsatz_lokal: false,
  bezeichnung: '412_F_DRK',
  betriebsart: 'TMO' as const,
  hinweis: null,
  aktiv: true,
  sortier: 0,
};
const dmoSprechgruppe = {
  id: 8,
  einsatz_id: 1,
  einsatz_lokal: false,
  bezeichnung: 'DMO 31',
  betriebsart: 'DMO' as const,
  hinweis: null,
  aktiv: true,
  sortier: 1,
};

/** Abschnitt mit gefüllten Funk-Feldern für Vorbelegungs-/Anzeige-Tests. */
const funkAbschnitt = {
  id: 5,
  einsatz_id: 1,
  ueber_abschnitt_id: null,
  name: 'Nord',
  leiter_id: null,
  leiter_name: null,
  bemerkung: null,
  flaeche_geojson: null,
  tz_fachaufgabe: null,
  tz_organisation: null,
  sprechgruppe_tmo: '412_F_DRK',
  sprechgruppe_dmo: null,
  rufname: 'Rotkreuz Nord 1/10-1',
  verbindungen: [{ id: 1, mittel: 'mobil', wert: '0151 23456', hinweis: null }],
  sortier: 0,
  sprechgruppen: [tmoSprechgruppe],
};

/** Ein Abschnitt in der Gliederung — der Name steht auch im Detail (Zeile „Name“, LFH-1208). */
async function findInTree(name: string) {
  return within(await screen.findByRole('tree')).findByText(name);
}

/**
 * Ist die Erfassung zu? jsdom kennt kein `transitionend`: antd beginnt das Ausblenden
 * (`ant-zoom-leave`), beendet es aber nie (Muster `stammdaten/verwaltungstabellen.test.tsx`).
 */
function isModalClosed(): boolean {
  return [...document.querySelectorAll('.ant-modal')].every((m) =>
    m.classList.contains('ant-zoom-leave'),
  );
}

/**
 * Mitschnitt der PATCH-Körper eines Abschnitts. Der Server ist zustandsbehaftet: `basis` ist
 * dasselbe Objekt, das der GET der Liste liefert, und wird geändert — sonst holte der Neuabruf
 * nach dem Speichern den alten Stand zurück.
 */
function recordPatches(basis: Record<string, unknown>, aid = 5) {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.patch(`/api/incidents/1/sectors/${aid}`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      // Der Altwert (Feld-CAS, LLH-1945) ist kein Feld des Abschnitts.
      const felder = { ...body };
      delete felder.erwartet;
      return HttpResponse.json(Object.assign(basis, felder));
    }),
  );
  return bodies;
}

/**
 * „Weitere Aktionen zu Abschnitt …“ öffnen und einen Eintrag wählen (LFH-1212). Über
 * `waehleMenueEintrag`, damit der späte `autoFocus` des Menüs den Fokus nicht aus dem danach
 * geöffneten Dialog zieht (LLH-1390, LLH-1537).
 */
async function weitereAktion(abschnitt: string, eintrag: string) {
  await waehleMenueEintrag(
    await screen.findByRole('button', { name: `Weitere Aktionen zu Abschnitt ${abschnitt}` }),
    eintrag,
  );
}

function renderPage() {
  return renderMitProviders(
    <Routes>
      <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
    </Routes>,
    { route: '/einsaetze/1/einsatzabschnitte' },
  );
}

const einsatz = einsatzFixture({ bezeichnung: 'Lage' });

function handlers(
  rolle = 'einsatzleitung',
  status = 'aktiv',
  abschnitte: unknown[] = [
    {
      id: 5,
      einsatz_id: 1,
      ueber_abschnitt_id: null,
      name: 'Nord',
      leiter_id: 3,
      leiter_name: 'Leiter Nord',
      bemerkung: null,
      sortier: 0,
    },
  ],
  sprechgruppen: unknown[] = [tmoSprechgruppe, dmoSprechgruppe],
) {
  return [
    http.get('/api/incidents/1', () =>
      HttpResponse.json({
        ...einsatz,
        meine_rolle: rolle,
        meine_rechte: rechteFuer(rolle),
        status,
      }),
    ),
    http.get('/api/incidents/1/sectors', () => HttpResponse.json(abschnitte)),
    http.get('/api/incidents/1/units', () => HttpResponse.json([])),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json([])),
    http.get('/api/incidents/1/talk-groups', () => HttpResponse.json(sprechgruppen)),
    // Block „Aufträge“ am Abschnitt-Detail (LLH-2411).
    http.get('/api/incidents/1/tasks', () => HttpResponse.json([])),
  ];
}

describe('EinsatzabschnittePage', () => {
  it('zeigt den Abschnitts-Baum mit Leiter', async () => {
    server.use(...handlers());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
      </Routes>,
      { route: '/einsaetze/1/einsatzabschnitte' },
    );
    expect(await findInTree('Nord')).toBeInTheDocument();
    // Im Baumknoten; das vorgewählte Detail nennt den Leiter ein zweites Mal.
    expect(within(screen.getByRole('tree')).getByText(/Leiter Nord/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Datenstand \d{4}$/)).toBeInTheDocument();
  });

  it('weist Abschnitt, zugeordnete Einheiten und Personal mit dem ältesten Stand aus', async () => {
    server.use(...handlers());
    const client = neuerQueryClient();
    const abschnittStand = new Date('2026-01-01T10:12:00Z').getTime();
    const einheitenStand = new Date('2026-01-01T09:05:00Z').getTime();
    const personalStand = new Date('2026-01-01T08:03:00Z').getTime();
    for (const key of [
      einsatzKeys.abschnitte(1),
      einsatzKeys.einheiten(1),
      einsatzKeys.personal(1),
    ])
      client.setQueryDefaults(key, { staleTime: Infinity });
    client.setQueryData(einsatzKeys.abschnitte(1), [funkAbschnitt], { updatedAt: abschnittStand });
    client.setQueryData(
      einsatzKeys.einheiten(1),
      [
        {
          id: 10,
          abschnitt_id: 5,
          name: '1. Zug',
          typ_label: 'Zug',
          ist_kumuliert: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
        },
      ],
      { updatedAt: einheitenStand },
    );
    client.setQueryData(einsatzKeys.personal(1), [], { updatedAt: personalStand });

    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
      </Routes>,
      { route: '/einsaetze/1/einsatzabschnitte?abschnitt=5', client },
    );

    expect(await screen.findByText('1. Zug')).toBeInTheDocument();
    expect(
      screen.getByLabelText(`Datenstand ${formatiereDatenstand(personalStand)}`),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText(`Datenstand ${formatiereDatenstand(abschnittStand)}`),
    ).not.toBeInTheDocument();
  });

  /**
   * Zwei Zeilen, zwei Bedeutungen: „Stärke (F/UF/M//Σ)" zählt nur die direkt zugeordneten
   * Einheiten, die zweite Zeile summiert über die Unterabschnitte. Süd hängt unter Nord und trägt
   * 0/1/1.
   */
  it('zeigt die eigene Stärke und die inkl. Unterabschnitte getrennt beschriftet', async () => {
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [
        {
          id: 5,
          einsatz_id: 1,
          ueber_abschnitt_id: null,
          name: 'Nord',
          leiter_id: null,
          leiter_name: null,
          bemerkung: null,
          sortier: 0,
        },
        {
          id: 6,
          einsatz_id: 1,
          ueber_abschnitt_id: 5,
          name: 'Süd',
          leiter_id: null,
          leiter_name: null,
          bemerkung: null,
          sortier: 1,
        },
      ]),
    );
    server.use(
      http.get('/api/incidents/1/units', () =>
        HttpResponse.json([
          {
            id: 1,
            einsatz_id: 1,
            name: 'Zug Nord',
            abschnitt_id: 5,
            ist: { fuehrer: 1, unterfuehrer: 2, mannschaft: 3 },
            ist_kumuliert: { fuehrer: 1, unterfuehrer: 2, mannschaft: 3 },
            sortier: 0,
            sprechgruppen: [],
            verbindungen: [],
            fahrzeug_mitglieder: [],
            personal_mitglieder: [],
            material_mitglieder: [],
          },
          {
            id: 2,
            einsatz_id: 1,
            name: 'Trupp Süd',
            abschnitt_id: 6,
            ist: { fuehrer: 0, unterfuehrer: 1, mannschaft: 1 },
            ist_kumuliert: { fuehrer: 0, unterfuehrer: 1, mannschaft: 1 },
            sortier: 1,
            sprechgruppen: [],
            verbindungen: [],
            fahrzeug_mitglieder: [],
            personal_mitglieder: [],
            material_mitglieder: [],
          },
        ]),
      ),
    );
    renderPage();
    await userEvent.click(await findInTree('Nord'));

    // Datenraster statt `Descriptions`: die Zeile ist das Datenfeld.
    const eigene = screen
      .getByText(ganzerText('Stärke (F/UF/M//Σ)'))
      .closest<HTMLElement>('[data-lfh="datenfeld"]')!;
    const inkl = screen
      .getByText(ganzerText('Stärke einschließlich Unterabschnitte (F/UF/M//Σ)'))
      .closest<HTMLElement>('[data-lfh="datenfeld"]')!;
    expect(eigene).not.toBe(inkl);
    expect(within(eigene).getByText('1/2/3//6')).toBeInTheDocument();
    expect(within(inkl).getByText('1/3/4//8')).toBeInTheDocument();
  });

  /**
   * Ein Abschnitt zählt, wer in ihm steht (LLH-1744): Die Sanitätsgruppe ist dem Zug in Nord
   * unterstellt, steht aber selbst in „UHS Turnhalle“. Knoten, Stärke und Liste zählen sie dort,
   * mit ihrer eigenen Stärke — nicht „0/0/0//0 · 1 Einheit direkt“.
   */
  it('zählt eine abgestellte Untereinheit bei ihrem eigenen Abschnitt', async () => {
    const einheit = (
      id: number,
      name: string,
      abschnitt: number,
      ueber: number | null,
      ist: number[],
      kum: number[],
    ) => ({
      id,
      einsatz_id: 1,
      name,
      abschnitt_id: abschnitt,
      ueber_einheit_id: ueber,
      ist: { fuehrer: ist[0], unterfuehrer: ist[1], mannschaft: ist[2] },
      ist_kumuliert: { fuehrer: kum[0], unterfuehrer: kum[1], mannschaft: kum[2] },
      sortier: id,
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_mitglieder: [],
      personal_mitglieder: [],
      material_mitglieder: [],
    });
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [
        {
          id: 5,
          einsatz_id: 1,
          ueber_abschnitt_id: null,
          name: 'Nord',
          leiter_id: null,
          leiter_name: null,
          bemerkung: null,
          sortier: 0,
        },
        {
          id: 6,
          einsatz_id: 1,
          ueber_abschnitt_id: 5,
          name: 'UHS Turnhalle',
          leiter_id: null,
          leiter_name: null,
          bemerkung: null,
          sortier: 1,
        },
      ]),
    );
    server.use(
      http.get('/api/incidents/1/units', () =>
        HttpResponse.json([
          einheit(1, 'Sanitätszug', 5, null, [1, 0, 2], [1, 1, 3]),
          einheit(2, 'Sanitätsgruppe UHS', 6, 1, [0, 1, 1], [0, 1, 1]),
        ]),
      ),
    );
    renderPage();
    const knoten = await findInTree('UHS Turnhalle');
    const zeile = knoten.closest<HTMLElement>('.ant-tree-treenode')!;
    expect(within(zeile).getByText('0/1/1//2')).toBeInTheDocument();
    // Zahl in Mono, Wörter in der Textschrift (ADR-0094): der Satz steht über zwei Knoten.
    expect(zeile).toHaveTextContent('1 Einheit direkt');

    await userEvent.click(knoten);
    const eigene = screen
      .getByText(ganzerText('Stärke (F/UF/M//Σ)'))
      .closest<HTMLElement>('[data-lfh="datenfeld"]')!;
    expect(within(eigene).getByText('0/1/1//2')).toBeInTheDocument();
    expect(screen.getByText('Sanitätsgruppe UHS')).toBeInTheDocument();
    expect(screen.queryByText('Sanitätszug')).not.toBeInTheDocument();
  });

  /**
   * „Zugeordnete Einheiten“ zeigt jede Einheit mit ihrer EIGENEN Stärke, auch eine mit geerbtem
   * Abschnitt („über …“); zusammen ergeben sie die „Stärke“ (LLH-1744). Der Zug kumuliert 1/1/3,
   * zeigt hier aber nur seine eigenen 1/0/2.
   */
  it('listet geerbte Einheiten mit „über …“ und jede mit eigener Stärke', async () => {
    const einheit = (
      id: number,
      name: string,
      abschnitt: number | null,
      ueber: number | null,
      ist: number[],
      kum: number[],
    ) => ({
      id,
      einsatz_id: 1,
      name,
      abschnitt_id: abschnitt,
      ueber_einheit_id: ueber,
      ist: { fuehrer: ist[0], unterfuehrer: ist[1], mannschaft: ist[2] },
      ist_kumuliert: { fuehrer: kum[0], unterfuehrer: kum[1], mannschaft: kum[2] },
      sortier: id,
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_mitglieder: [],
      personal_mitglieder: [],
      material_mitglieder: [],
    });
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [
        {
          id: 5,
          einsatz_id: 1,
          ueber_abschnitt_id: null,
          name: 'Nord',
          leiter_id: null,
          leiter_name: null,
          bemerkung: null,
          sortier: 0,
        },
      ]),
    );
    server.use(
      http.get('/api/incidents/1/units', () =>
        HttpResponse.json([
          einheit(1, 'Zug Nord', 5, null, [1, 0, 2], [1, 1, 3]),
          einheit(2, 'Gruppe Nord', null, 1, [0, 1, 1], [0, 1, 1]),
        ]),
      ),
    );
    renderPage();
    await userEvent.click(await findInTree('Nord'));
    const eigene = screen
      .getByText(ganzerText('Stärke (F/UF/M//Σ)'))
      .closest<HTMLElement>('[data-lfh="datenfeld"]')!;
    expect(within(eigene).getByText('1/1/3//5')).toBeInTheDocument();
    const zugZeile = screen.getByText('Zug Nord').closest<HTMLElement>('li')!;
    expect(zugZeile).toHaveTextContent('eigene 1/0/2//3');
    const gruppeZeile = screen.getByText('Gruppe Nord').closest<HTMLElement>('li')!;
    expect(gruppeZeile).toHaveTextContent('eigene 0/1/1//2');
    expect(within(gruppeZeile).getByText('über Zug Nord')).toBeInTheDocument();
    // Der Name führt auf die Einheit-Ansicht (LLH-2275).
    expect(within(zugZeile).getByRole('link', { name: 'Zug Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einheiten/1',
    );
  });

  it('selektiert per ?abschnitt=<id> den Abschnitt (LFH-25 Inspector-Deeplink)', async () => {
    server.use(...handlers());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
      </Routes>,
      { route: '/einsaetze/1/einsatzabschnitte?abschnitt=5' },
    );
    expect(await screen.findByText('Abschnitt: Nord')).toBeInTheDocument();
  });

  describe('Ausweg „ohne Leiter“ (LLH-2431, „Ein Hinweis trägt seinen Ausweg“)', () => {
    /** Zwei Abschnitte ohne Leiter; vorgewählt steht der erste (Nord). */
    const ohneLeiter = [
      funkAbschnitt,
      { ...funkAbschnitt, id: 6, name: 'Süd', sortier: 1, rufname: null },
    ];
    const personal = http.get('/api/incidents/1/personnel', () =>
      HttpResponse.json([{ id: 3, name: 'Carla Christ' }]),
    );

    it('„Leiter eintragen“ am Knoten wählt den Abschnitt und öffnet das Feld', async () => {
      server.use(personal, ...handlers('einsatzleitung', 'aktiv', ohneLeiter));
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Leiter eintragen für Abschnitt Süd' }),
      );
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      const feld = await within(detail).findByRole('combobox', { name: 'Abschnittsleiter' });
      await waitFor(() => expect(feld).toHaveFocus());
    });

    it('der Auftrag gilt einmal: wer den Abschnitt später wieder wählt, findet das Feld zu', async () => {
      server.use(personal, ...handlers('einsatzleitung', 'aktiv', ohneLeiter));
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Leiter eintragen für Abschnitt Süd' }),
      );
      const sued = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      await within(sued).findByRole('combobox', { name: 'Abschnittsleiter' });
      await userEvent.click(await findInTree('Nord'));
      await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      await userEvent.click(await findInTree('Süd'));
      const wieder = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      expect(within(wieder).queryByRole('combobox', { name: 'Abschnittsleiter' })).toBeNull();
    });

    // Ein Auftrag je Klick: bliebe der erste liegen, weil das Feld schon offen war, täte derselbe
    // Knopf nach „Abbrechen“ nichts mehr.
    it('derselbe Knopf öffnet das Feld nach „Abbrechen“ wieder, auch nach einem Klick bei offenem Entwurf', async () => {
      server.use(personal, ...handlers('einsatzleitung', 'aktiv', ohneLeiter));
      renderPage();
      const knopf = await screen.findByRole('button', {
        name: 'Leiter eintragen für Abschnitt Süd',
      });
      await userEvent.click(knopf);
      const sued = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      // Mit geändertem Entwurf bleibt das Feld beim Klick daneben offen.
      await userEvent.click(
        await within(sued).findByRole('combobox', { name: 'Abschnittsleiter' }),
      );
      await userEvent.click(await screen.findByRole('option', { name: 'Carla Christ' }));
      await userEvent.click(knopf);
      expect(within(sued).getByRole('combobox', { name: 'Abschnittsleiter' })).toBeInTheDocument();
      await userEvent.click(
        within(sued).getByRole('button', { name: 'Bearbeitung von Abschnittsleiter abbrechen' }),
      );
      expect(within(sued).queryByRole('combobox', { name: 'Abschnittsleiter' })).toBeNull();
      await userEvent.click(knopf);
      expect(
        await within(sued).findByRole('combobox', { name: 'Abschnittsleiter' }),
      ).toBeInTheDocument();
    });

    // Bliebe der Auftrag nach dem Öffnen liegen, ginge das Feld beim nächsten Einhängen des
    // Details von selbst wieder auf.
    it('nach „Abbrechen“ bleibt das Feld zu, auch wenn das Detail neu eingehängt wird', async () => {
      server.use(personal, ...handlers('einsatzleitung', 'aktiv', ohneLeiter));
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Leiter eintragen für Abschnitt Süd' }),
      );
      const sued = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      await within(sued).findByRole('combobox', { name: 'Abschnittsleiter' });
      await userEvent.click(
        within(sued).getByRole('button', { name: 'Bearbeitung von Abschnittsleiter abbrechen' }),
      );
      await userEvent.click(screen.getByRole('radio', { name: 'Organigramm' }));
      await waitFor(() =>
        expect(screen.queryByRole('region', { name: 'Abschnitt: Süd' })).toBeNull(),
      );
      await userEvent.click(screen.getByRole('radio', { name: 'Gliederung' }));
      const wieder = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      expect(within(wieder).queryByRole('combobox', { name: 'Abschnittsleiter' })).toBeNull();
    });

    it('?abschnitt=<id>&leiter=1 öffnet das Feld und räumt beide Parameter', async () => {
      server.use(personal, ...handlers('einsatzleitung', 'aktiv', ohneLeiter));
      let adresse = '';
      function Adresse() {
        adresse = useLocation().search;
        return null;
      }
      renderMitProviders(
        <Routes>
          <Route
            path="/einsaetze/:id/einsatzabschnitte"
            element={
              <>
                <Adresse />
                <EinsatzabschnittePage />
              </>
            }
          />
        </Routes>,
        { route: '/einsaetze/1/einsatzabschnitte?abschnitt=6&leiter=1&ansicht=organigramm' },
      );
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      expect(
        await within(detail).findByRole('combobox', { name: 'Abschnittsleiter' }),
      ).toBeInTheDocument();
      await waitFor(() => expect(adresse).toBe(''));
    });

    it('nur Ansicht: das Etikett bleibt, der Knopf entfällt, der Deeplink öffnet nichts', async () => {
      server.use(personal, ...handlers('beobachter', 'aktiv', ohneLeiter));
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
        </Routes>,
        { route: '/einsaetze/1/einsatzabschnitte?abschnitt=6&leiter=1' },
      );
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      expect(within(screen.getByRole('tree')).getAllByText('ohne Leiter')).toHaveLength(2);
      expect(screen.queryByRole('button', { name: /Leiter eintragen/ })).toBeNull();
      expect(within(detail).queryByRole('combobox', { name: 'Abschnittsleiter' })).toBeNull();
    });

    it('ohne Freigabe Personal: das Feld steht gesperrt mit Grund (M16)', async () => {
      server.use(
        personal,
        ...handlers('einsatzleitung', 'aktiv', ohneLeiter),
        http.get('/api/incidents/1/module-access', () =>
          HttpResponse.json(freigabenFixture({ personal: { zugriff: false } })),
        ),
      );
      renderPage();
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      expect(await within(detail).findByText('Modul Personal gesperrt')).toBeInTheDocument();
      expect(
        within(detail).getByRole('button', { name: /Abschnittsleiter eintragen/ }),
      ).toBeDisabled();
    });
  });

  // Spec `seiten-zustaende`, „Deeplink auf ein Objekt, das es nicht gibt“ (LLH-1827).
  it('?abschnitt=<id> eines unbekannten Abschnitts zeigt den Hinweis', async () => {
    server.use(...handlers());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
      </Routes>,
      { route: '/einsaetze/1/einsatzabschnitte?abschnitt=99999' },
    );
    expect(await screen.findByText('Abschnitt #99999 gibt es nicht (mehr)')).toBeInTheDocument();
  });

  /**
   * Schnellaktion der Sprungpalette (LFH-506): `?neu=1` öffnet die Erfassung „Abschnitt anlegen“
   * (LFH-1208), wie der Knopf. Als Paar: ohne den Parameter bleibt sie zu.
   */
  describe('Schnellerfassung per ?neu=1', () => {
    /** Macht den Query-String sichtbar — der Beleg, dass `?neu=1` verbraucht wurde. */
    function SuchAnzeige() {
      return <span data-testid="suche">{useLocation().search}</span>;
    }
    function rendereMit(route: string) {
      return renderMitProviders(
        <>
          <Routes>
            <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
          </Routes>
          <SuchAnzeige />
        </>,
        { route },
      );
    }

    it('?neu=1 öffnet die Erfassung eines neuen Abschnitts und räumt den Parameter', async () => {
      server.use(...handlers());
      rendereMit('/einsaetze/1/einsatzabschnitte?neu=1');
      const dialog = await screen.findByRole('dialog', { name: 'Abschnitt anlegen' });
      expect(within(dialog).getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    });

    it('ohne ?neu=1 bleibt die Erfassung zu', async () => {
      server.use(...handlers());
      rendereMit('/einsaetze/1/einsatzabschnitte');
      await findInTree('Nord');
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('?neu=1 öffnet die Erfassung NICHT für Beobachter', async () => {
      server.use(...handlers('beobachter', 'aktiv'));
      rendereMit('/einsaetze/1/einsatzabschnitte?neu=1');
      // Synchronisationspunkt ist das Räumen des Parameters — erst danach hat der Effekt
      // entschieden.
      await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
      await findInTree('Nord');
      await act(async () => {
        await new Promise((r) => setTimeout(r, 50));
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    /**
     * Einmal je Verlaufseintrag (LLH-1530): Bis der Router die Räumung committet, steht `?neu=1`
     * noch in der Adresse der Seite (`AdresseSteht`). Kommt das Schreibrecht nach dem Schließen
     * neu an (Einsatz lädt neu), öffnet die Erfassung nicht noch einmal.
     */
    it('ein hängender Router-Commit öffnet die geschlossene Erfassung nach neuem Recht nicht wieder (LLH-1530)', async () => {
      let rolle = 'einsatzleitung';
      server.use(
        http.get('/api/incidents/1', () =>
          HttpResponse.json({
            ...einsatz,
            meine_rolle: rolle,
            meine_rechte: rechteFuer(rolle),
            status: 'aktiv',
          }),
        ),
        ...handlers(),
      );
      const { client } = renderMitProviders(
        <AdresseSteht>
          <Routes>
            <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
          </Routes>
        </AdresseSteht>,
        { route: '/einsaetze/1/einsatzabschnitte?neu=1' },
      );
      const dialog = await screen.findByRole('dialog', { name: 'Abschnitt anlegen' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() => expect(isModalClosed()).toBe(true));

      for (const naechste of ['beobachter', 'einsatzleitung']) {
        rolle = naechste;
        await act(async () => {
          await client.invalidateQueries({ queryKey: einsatzKeys.einsatz(1) });
        });
        await waitFor(() => expect(client.isFetching()).toBe(0));
      }
      expect(await screen.findByRole('button', { name: 'Abschnitt anlegen' })).toBeInTheDocument();
      expect(isModalClosed()).toBe(true);
    });

    it('ein neuer Link ?neu=1 öffnet die Erfassung wieder (LLH-1530)', async () => {
      server.use(...handlers());
      renderMitProviders(
        <>
          <Routes>
            <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
          </Routes>
          <SuchAnzeige />
          <Link to="/einsaetze/1/einsatzabschnitte?neu=1">neuer-link</Link>
        </>,
        { route: '/einsaetze/1/einsatzabschnitte?neu=1' },
      );
      const dialog = await screen.findByRole('dialog', { name: 'Abschnitt anlegen' });
      await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
      await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
      await waitFor(() => expect(isModalClosed()).toBe(true));

      await userEvent.click(screen.getByRole('link', { name: 'neuer-link' }));
      await waitFor(() => expect(isModalClosed()).toBe(false));
      expect(screen.getByRole('dialog', { name: 'Abschnitt anlegen' })).toBeInTheDocument();
      await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    });
  });

  it('zeigt „Abschnitt anlegen" bei Schreibrecht', async () => {
    server.use(...handlers());
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
      </Routes>,
      { route: '/einsaetze/1/einsatzabschnitte' },
    );
    expect(await screen.findByRole('button', { name: 'Abschnitt anlegen' })).toBeInTheDocument();
  });

  it('versteckt Aktionen für Beobachter', async () => {
    server.use(...handlers('beobachter', 'aktiv'));
    renderMitProviders(
      <Routes>
        <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
      </Routes>,
      { route: '/einsaetze/1/einsatzabschnitte' },
    );
    await findInTree('Nord');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Abschnitt anlegen' })).not.toBeInTheDocument(),
    );
    // Der Grund steht als Zeile „Nur Ansicht · Grund“ (M16, LFH-1078).
    const hinweis = document.querySelector('[data-lfh="rechte-hinweis"]');
    expect(hinweis?.textContent).toBe('Nur Ansicht ohne Schreibrecht in Einsatzabschnitte');
  });

  it('abgeschlossener Einsatz: „Nur Ansicht · Einsatz abgeschlossen“ statt Satz', async () => {
    server.use(...handlers('einsatzleitung', 'abgeschlossen'));
    renderPage();
    await findInTree('Nord');
    const hinweis = document.querySelector('[data-lfh="rechte-hinweis"]');
    expect(hinweis?.textContent).toBe('Nur Ansicht Einsatz abgeschlossen');
    expect(screen.queryByText(/nur Ansicht\./)).not.toBeInTheDocument();
  });

  it('mit Schreibrecht kein Rechtehinweis', async () => {
    server.use(...handlers());
    renderPage();
    await findInTree('Nord');
    expect(document.querySelector('[data-lfh="rechte-hinweis"]')).toBeNull();
  });

  it('kein Knopf „Bearbeiten“ und kein Langformular: jede Angabe steht an ihrem Wert (LFH-1208)', async () => {
    server.use(...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]));
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    expect(within(detail).queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(within(detail).queryByRole('textbox')).toBeNull();
    // LLH-1134: Funk (Rufname) und Telefon stehen getrennt.
    expect(
      within(detail).getByRole('button', { name: 'Rufname bearbeiten' }),
    ).toHaveAccessibleDescription('Rotkreuz Nord 1/10-1');
    expect(
      within(detail).getByRole('button', { name: 'Telefon und weitere Verbindungen bearbeiten' }),
    ).toHaveAccessibleDescription(/0151 23456/);
    expect(within(detail).getByRole('radiogroup', { name: 'Lagezustand' })).toBeInTheDocument();
  });

  it('Sprechgruppen: die Zeile öffnet den Picker mit der zugeordneten Sprechgruppe', async () => {
    server.use(...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]));
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    await userEvent.click(within(detail).getByRole('button', { name: 'Sprechgruppen bearbeiten' }));
    expect(within(detail).getByRole('combobox', { name: 'Sprechgruppen' })).toBeInTheDocument();
    // Die zugeordnete Sprechgruppe erscheint als ausgewähltes Tag im Multi-Select.
    expect(await within(detail).findByTitle('412_F_DRK')).toBeInTheDocument();
    // Alte Freitext-Inputs gibt es nicht.
    expect(screen.queryByLabelText('Sprechgruppe TMO')).not.toBeInTheDocument();
  });

  it('Rufname: genau dieses Feld geht hinaus', async () => {
    const nord = { ...funkAbschnitt };
    server.use(...handlers('einsatzleitung', 'aktiv', [nord]));
    const bodies = recordPatches(nord);
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    await userEvent.click(within(detail).getByRole('button', { name: 'Rufname bearbeiten' }));
    const feld = within(detail).getByRole('textbox', { name: 'Rufname' });
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Rotkreuz Nord 2');
    await userEvent.click(within(detail).getByRole('button', { name: 'Rufname speichern' }));
    await waitFor(() =>
      expect(bodies).toEqual([
        { rufname: 'Rotkreuz Nord 2', erwartet: { rufname: 'Rotkreuz Nord 1/10-1' } },
      ]),
    );
    expect(
      await within(detail).findByRole('button', { name: 'Rufname bearbeiten' }),
    ).toHaveAccessibleDescription('Rotkreuz Nord 2');
  });

  it('Abschnittsleiter ablösen: genau `leiter_id` geht hinaus (LFH-1208)', async () => {
    // Der erste passende Handler gewinnt: das Personal steht vor der Grundausstattung.
    server.use(
      http.get('/api/incidents/1/personnel', () =>
        HttpResponse.json([
          { id: 3, name: 'Carla Christ' },
          { id: 4, name: 'Dora Dreher' },
        ]),
      ),
      ...handlers('einsatzleitung', 'aktiv', [{ ...funkAbschnitt, leiter_id: 3 }]),
    );
    const bodies = recordPatches({ ...funkAbschnitt });
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    await userEvent.click(
      await within(detail).findByRole('button', {
        name: /Abschnittsleiter (bearbeiten|eintragen)/,
      }),
    );
    await userEvent.click(within(detail).getByRole('combobox', { name: 'Abschnittsleiter' }));
    await userEvent.click(await screen.findByText('Dora Dreher'));
    await userEvent.click(
      within(detail).getByRole('button', { name: 'Abschnittsleiter speichern' }),
    );
    await waitFor(() => expect(bodies).toEqual([{ leiter_id: 4, erwartet: { leiter_id: 3 } }]));
  });

  it('Gegenprobe: eine Zeile aus altem Stand überschreibt die Änderung eines anderen Arbeitsplatzes nicht', async () => {
    const nord = { ...funkAbschnitt, lagezustand: 'planmaessig' };
    server.use(...handlers('einsatzleitung', 'aktiv', [nord]));
    const bodies = recordPatches(nord);
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    // Der gezeigte Stand ist ab jetzt alt: ein anderer Arbeitsplatz setzt „kritisch“.
    nord.lagezustand = 'kritisch';
    await userEvent.click(within(detail).getByRole('button', { name: 'Bemerkung eintragen' }));
    await userEvent.type(
      within(detail).getByRole('textbox', { name: 'Bemerkung' }),
      'Zufahrt Nord',
    );
    await userEvent.click(within(detail).getByRole('button', { name: 'Bemerkung speichern' }));
    // Eine andere Angabe (Lagezustand) dazwischen: der Altwert nennt nur die Bemerkung.
    await waitFor(() =>
      expect(bodies).toEqual([{ bemerkung: 'Zufahrt Nord', erwartet: { bemerkung: null } }]),
    );
    // Nach dem Speichern zeigt das Detail den Stand des Servers, „kritisch“ bleibt.
    const leiste = within(detail).getByRole('radiogroup', { name: 'Lagezustand' });
    await waitFor(() =>
      expect(within(leiste).getByRole('radio', { name: 'kritisch' })).toHaveAttribute(
        'aria-checked',
        'true',
      ),
    );
  });

  // Feld-CAS (LLH-1945, Spec `formularseiten`, „Einzelangabe prüft auf zwischenzeitliche
  // Änderung“): hat ein anderer die Angabe inzwischen geändert, fragt die Seite; „Meine Änderung
  // übernehmen“ schreibt ohne Altwert, „Verwerfen und neu laden“ schreibt nichts.
  it('Name aus altem Stand: Rückfrage „Zwischenzeitlich geändert“, übernehmen ohne Altwert', async () => {
    const nord = { ...funkAbschnitt };
    const bodies: Record<string, unknown>[] = [];
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [nord]),
      http.patch('/api/incidents/1/sectors/5', async ({ request }) => {
        const body = (await request.json()) as { name: string; erwartet?: { name: string } };
        bodies.push(body);
        if (body.erwartet && body.erwartet.name !== nord.name) {
          return HttpResponse.json(
            { error: 'zwischenzeitlich geändert', grund: 'veraltet' },
            { status: 409 },
          );
        }
        nord.name = body.name;
        return HttpResponse.json(nord);
      }),
    );
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    await userEvent.click(within(detail).getByRole('button', { name: 'Name bearbeiten' }));
    nord.name = 'Nord-West';
    const feld = within(detail).getByRole('textbox', { name: 'Name' });
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Nord-Ost{Enter}');
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Zwischenzeitlich geändert');
    expect(dialog).toHaveTextContent(/Name inzwischen: „Nord-West“/);
    expect(bodies[0]).toEqual({ name: 'Nord-Ost', erwartet: { name: 'Nord' } });
    await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({ name: 'Nord-Ost' });
  });

  it('Verbindungen aus altem Stand: „Verwerfen und neu laden“ schreibt nichts', async () => {
    const nord = { ...funkAbschnitt };
    const bodies: unknown[] = [];
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [nord]),
      http.patch('/api/incidents/1/sectors/5', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(
          { error: 'zwischenzeitlich geändert', grund: 'veraltet' },
          { status: 409 },
        );
      }),
    );
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    await userEvent.click(
      within(detail).getByRole('button', { name: 'Telefon und weitere Verbindungen bearbeiten' }),
    );
    nord.verbindungen = [{ id: 2, mittel: 'mobil', wert: '0170 999', hinweis: null }];
    await userEvent.type(within(detail).getByRole('textbox', { name: 'Hinweis 1' }), 'Lage');
    await userEvent.click(
      within(detail).getByRole('button', { name: 'Telefon und weitere Verbindungen speichern' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(/Telefon und weitere Verbindungen inzwischen: „0170 999“/);
    expect(bodies[0]).toEqual({
      verbindungen: [{ mittel: 'mobil', wert: '0151 23456', hinweis: 'Lage' }],
      erwartet: { verbindungen: [{ mittel: 'mobil', wert: '0151 23456' }] },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    // Der frische Stand steht, kein zweiter PATCH.
    expect(await within(detail).findByRole('link', { name: '0170 999' })).toBeInTheDocument();
    expect(bodies).toHaveLength(1);
  });

  it('Lagezustand mit einem Klick: genau `lagezustand` geht hinaus (LFH-1208)', async () => {
    const nord = { ...funkAbschnitt, lagezustand: 'angespannt' };
    server.use(...handlers('einsatzleitung', 'aktiv', [nord]));
    const bodies = recordPatches(nord);
    const { client } = renderPage();
    const invalidieren = vi.spyOn(client, 'invalidateQueries');
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    const leiste = within(detail).getByRole('radiogroup', { name: 'Lagezustand' });
    await userEvent.click(within(leiste).getByRole('radio', { name: 'kritisch' }));
    await waitFor(() => expect(bodies).toEqual([{ lagezustand: 'kritisch' }]));
    // Der Wechsel schreibt serverseitig ins ETB; die Seite holt das Tagebuch neu.
    await waitFor(() =>
      expect(
        invalidieren.mock.calls.some(
          ([arg]) => JSON.stringify(arg?.queryKey) === JSON.stringify(einsatzKeys.etb(1)),
        ),
      ).toBe(true),
    );
    expect(within(leiste).getByRole('radio', { name: 'kritisch' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('zeigt Kürzel, Lagezustand und festen Auftrag, aber keinen Fortschritt (LFH-608, LFH-1208)', async () => {
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [
        {
          ...funkAbschnitt,
          kurzbezeichnung: 'EA-N',
          lagezustand: 'angespannt',
          abschnittsauftrag: 'Deichsicherung km 3,8 – 5,4',
        },
      ]),
    );
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    expect(within(detail).getByText('EA-N')).toBeInTheDocument();
    expect(
      within(within(detail).getByRole('radiogroup', { name: 'Lagezustand' })).getByRole('radio', {
        name: 'angespannt',
      }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(within(detail).getByText('Deichsicherung km 3,8 – 5,4')).toBeInTheDocument();
    // Einen Fortschritt trägt der Abschnitt nicht (LFH-1208, LLH-1170).
    expect(screen.queryByText('Fortschritt')).toBeNull();
  });

  it('nennt eine fehlende Beurteilung ausdrücklich, statt eine Stufe zu zeigen (LFH-608)', async () => {
    server.use(...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]));
    renderPage();
    const leiste = await screen.findByRole('radiogroup', { name: 'Lagezustand' });
    expect(within(leiste).getByRole('radio', { name: 'nicht beurteilt' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  });

  it('die Rückfrage vor dem Auflösen nennt die Handlung im roten Knopf (LFH-1090)', async () => {
    server.use(...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]));
    renderPage();
    await userEvent.click(await findInTree('Nord'));
    // Seit LFH-1212 steht „Auflösen“ im Menü „Weitere Aktionen“, die Rückfrage als Dialog.
    await weitereAktion('Nord', 'Auflösen');
    const rueckfrage = await screen.findByRole('dialog', { name: 'Abschnitt „Nord“ auflösen?' });
    expect(within(rueckfrage).getByRole('button', { name: 'Abschnitt auflösen' })).toHaveClass(
      'ant-btn-dangerous',
    );
    expect(within(rueckfrage).queryByRole('button', { name: 'OK' })).toBeNull();
  });

  it('Nur-Lese-Nutzer sehen weder Stift noch Stufenwahl noch Auflösen', async () => {
    server.use(...handlers('beobachter', 'aktiv', [funkAbschnitt]));
    renderPage();
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    expect(within(detail).getByText('Rotkreuz Nord 1/10-1')).toBeInTheDocument();
    expect(
      within(detail).queryByRole('button', { name: /bearbeiten|eintragen|Auflösen/ }),
    ).toBeNull();
    expect(within(detail).queryByRole('radiogroup')).toBeNull();
    expect(within(detail).getByText('nicht beurteilt')).toBeInTheDocument();
  });

  /**
   * Partnerpaar: die negative Hälfte allein belegte nichts; erst die positive Hälfte mit demselben
   * Literal macht daraus eine Aussage über die Zustandsweiche.
   *
   * Der 500er-Handler steht vor `handlers()`: `server.use` stellt Laufzeit-Handler nach vorn und
   * der erste Treffer gewinnt.
   */
  it('zeigt bei gescheitertem Abschnitts-Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      http.get('/api/incidents/1/sectors', () => new HttpResponse(null, { status: 500 })),
      ...handlers(),
    );
    renderPage();
    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Abschnitte')).not.toBeInTheDocument();
  });

  it('zeigt bei leerer Gliederung den Leertext und KEINEN Fehler', async () => {
    server.use(...handlers('einsatzleitung', 'aktiv', []));
    renderPage();
    expect(await screen.findByText('Noch keine Abschnitte')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
    // Der Knopf zeigt den Weg, kein Satz (LFH-1078).
    expect(screen.queryByText(/Gliedere die Lage/)).not.toBeInTheDocument();
  });

  /**
   * Veralteter Stand = `isError` mit Zeilen im Zwischenspeicher — nicht `isFetching`, nicht
   * `isStale`. Der Ablauf ist der echte: erst ein geglückter Abruf, dann eine gescheiterte
   * Aktualisierung. Der Baum darf nicht verschwinden, sonst verlöre die Einsatzkraft Gliederung und
   * Auswahl.
   */
  it('meldet den veralteten Stand, wenn die Aktualisierung mit Abschnitten im Cache scheitert', async () => {
    server.use(...handlers());
    const { client } = renderPage();
    await findInTree('Nord');

    server.use(http.get('/api/incidents/1/sectors', () => new HttpResponse(null, { status: 500 })));
    await client.refetchQueries({ queryKey: einsatzKeys.abschnitte(1) });

    const hinweis = await screen.findByText('Stand womöglich veraltet');
    // In der festen Standzeile statt als Balken über dem Baum (LLH-1927): sein Erscheinen schiebt
    // den Baum unter dem Zeiger nicht, und „Live“ steht nicht mehr da.
    const stand = document.querySelector('[data-lfh="gliederung-stand"]') as HTMLElement;
    expect(stand.contains(hinweis)).toBe(true);
    expect(stand).not.toHaveTextContent('Live');
    expect(hinweis).toHaveAttribute(
      'title',
      'Aktualisierung fehlgeschlagen · Stand womöglich veraltet',
    );
    expect(document.querySelector('.ant-alert')).toBeNull();
    // Der Baum aus dem Zwischenspeicher bleibt stehen — der Fehler verdrängt ihn nicht.
    expect(within(screen.getByRole('tree')).getByText('Nord')).toBeInTheDocument();
    expect(screen.queryByText('Abschnitte konnten nicht geladen werden')).not.toBeInTheDocument();

    // Glückt der neue Abruf, geht der Hinweis; der Fokus bleibt auf der Standzeile.
    server.use(...handlers());
    await userEvent.click(within(stand).getByRole('button', { name: 'Erneut abrufen' }));
    await waitFor(() => expect(screen.queryByText('Stand womöglich veraltet')).toBeNull());
    expect(stand).toHaveFocus();
    expect(stand).toHaveTextContent('Live');
  });

  /**
   * Die Startfläche der Gliederung (LLH-2640) trägt genau einen Weg; ihr Wortlaut ist nicht der des
   * Kopfknopfs, beide öffnen dieselbe Erfassung.
   */
  it('bietet im leeren Baum genau eine Primäraktion, und die öffnet die Erfassung', async () => {
    server.use(...handlers('einsatzleitung', 'aktiv', []));
    renderPage();
    const karte = (await screen.findByText('Noch keine Abschnitte')).closest('[data-lfh="paneel"]');
    expect(karte, 'der Leerzustand muss in der Gliederungs-Karte stehen').not.toBeNull();
    const knoepfe = aktionsKnoepfe(karte as HTMLElement);
    expect(knoepfe).toHaveLength(1);
    // Solange die Startfläche steht, keine Null im Kopf.
    expect(
      screen.queryByText('0 Abschnitte', { ignore: '[data-lfh="meta-platzhalter"]' }),
    ).toBeNull();

    await userEvent.click(
      within(karte as HTMLElement).getByRole('button', { name: 'Ersten Abschnitt anlegen' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Abschnitt anlegen' })).toBeInTheDocument();
  });

  it('ohne Schreibrecht ist der Weg der Startfläche gesperrt und nennt den Grund (LLH-2640)', async () => {
    server.use(...handlers('einsatzleitung', 'abgeschlossen', []));
    renderPage();
    const kachel = await screen.findByRole('button', { name: 'Ersten Abschnitt anlegen' });
    expect(kachel).toBeDisabled();
    const grund = document.getElementById(kachel.getAttribute('aria-describedby')!);
    expect(grund).toHaveTextContent('Einsatz abgeschlossen');
  });

  it('mit Abschnitten keine Startfläche (LLH-2640)', async () => {
    server.use(...handlers());
    renderPage();
    expect(await screen.findByText(/\d+ Abschnitte/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ersten Abschnitt anlegen' })).toBeNull();
  });

  /**
   * Der Datensatz entsteht erst beim Absenden; Abbrechen hinterlässt nichts, auch keine
   * Invalidierung des Tagebuchs und keinen Eintrag in der Gliederung.
   */
  it('legt beim Öffnen und Abbrechen der Erfassung nichts an — 0 POST, 0 ETB-Invalidierung', async () => {
    let posts = 0;
    server.use(
      ...handlers(),
      http.post('/api/incidents/1/sectors', () => {
        posts += 1;
        return HttpResponse.json({});
      }),
    );
    const { client } = renderPage();
    const invalidieren = vi.spyOn(client, 'invalidateQueries');
    await userEvent.click(await screen.findByRole('button', { name: 'Abschnitt anlegen' }));

    const dialog = await screen.findByRole('dialog', { name: 'Abschnitt anlegen' });
    await waitFor(() =>
      expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveFocus(),
    );
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Verworfen');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();

    await waitFor(() => expect(isModalClosed()).toBe(true));
    expect(posts).toBe(0);
    expect(within(screen.getByRole('tree')).queryByText('Verworfen')).toBeNull();
    expect(
      invalidieren.mock.calls.some(
        ([arg]) => JSON.stringify(arg?.queryKey) === JSON.stringify(einsatzKeys.etb(1)),
      ),
    ).toBe(false);
  });

  it('legt den Abschnitt per Enter an und wählt ihn danach im Detail (LFH-1208)', async () => {
    const bodies: unknown[] = [];
    const ost = {
      id: 9,
      einsatz_id: 1,
      ueber_abschnitt_id: null,
      name: 'Ost',
      leiter_id: null,
      leiter_name: null,
      bemerkung: null,
      sortier: 1,
      sprechgruppen: [],
    };
    // Zustandsbehaftet: der Neuabruf nach dem Anlegen liefert „Ost“ mit.
    const liste: unknown[] = [{ ...funkAbschnitt }];
    server.use(
      ...handlers('einsatzleitung', 'aktiv', liste),
      http.post('/api/incidents/1/sectors', async ({ request }) => {
        bodies.push(await request.json());
        liste.push(ost);
        return HttpResponse.json(ost);
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Abschnitt anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Abschnitt anlegen' });
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Ost{Enter}');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ name: 'Ost', kurzbezeichnung: null, ueber_abschnitt_id: null });
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Ost' });
    // Dort wird er ergänzt.
    expect(within(detail).getByRole('radiogroup', { name: 'Lagezustand' })).toBeInTheDocument();
    await waitFor(() => expect(isModalClosed()).toBe(true));
  });

  /**
   * Ohne Wahl steht der erste Abschnitt im Detail, statt einer Aufforderung „Wähle einen
   * Abschnitt im Baum“ (LFH-1078): die Menge ist gefüllt, es fehlt nur die Wahl.
   */
  it('wählt ohne Auswahl den ersten Abschnitt vor', async () => {
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [
        { ...funkAbschnitt, id: 5, name: 'Nord' },
        { ...funkAbschnitt, id: 6, name: 'Süd', sortier: 1 },
      ]),
    );
    renderPage();
    expect(await screen.findByText('Abschnitt: Nord')).toBeInTheDocument();
    expect(screen.queryByText(/Wähle einen Abschnitt/)).not.toBeInTheDocument();
    // Eine andere Wahl gilt; die Vorwahl ist nur der Anfang.
    await userEvent.click(within(screen.getByRole('tree')).getByText('Süd'));
    expect(await screen.findByText('Abschnitt: Süd')).toBeInTheDocument();
  });

  describe('Einheiten im Abschnitt hinzufügen und lösen (LLH-2410)', () => {
    const sued = { ...funkAbschnitt, id: 6, name: 'Süd', sortier: 1, sprechgruppen: [] };
    const einheitBasis = {
      einsatz_id: 1,
      ueber_einheit_id: null,
      typ_label: null,
      ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 2 },
      ist_kumuliert: { fuehrer: 0, unterfuehrer: 0, mannschaft: 2 },
      sprechgruppen: [],
      verbindungen: [],
      fahrzeug_mitglieder: [],
      personal_mitglieder: [],
      material_mitglieder: [],
    };

    /** Zustandsbehaftet: der Neuabruf nach dem Speichern liefert den geschriebenen Stand. */
    function mitEinheiten(
      einheiten: { id: number; name: string; abschnitt_id: number | null }[],
      ablehnen = false,
    ) {
      const stand = einheiten.map((e) => ({ ...einheitBasis, ...e }));
      const patches: { id: number; body: unknown }[] = [];
      server.use(
        http.get('/api/incidents/1/units', () => HttpResponse.json(stand)),
        ...handlers('einsatzleitung', 'aktiv', [funkAbschnitt, sued]),
        http.patch('/api/incidents/1/units/:eid', async ({ request, params }) => {
          const body = (await request.json()) as { abschnitt_id: number | null };
          patches.push({ id: Number(params.eid), body });
          if (ablehnen) {
            return HttpResponse.json({ error: 'Einheit ist aufgelöst' }, { status: 422 });
          }
          const e = stand.find((x) => x.id === Number(params.eid))!;
          e.abschnitt_id = body.abschnitt_id;
          return HttpResponse.json(e);
        }),
      );
      return patches;
    }

    it('„Einheit hinzufügen“ hängt eine Einheit aus einem anderen Abschnitt um', async () => {
      const patches = mitEinheiten([{ id: 20, name: 'Staffel', abschnitt_id: 6 }]);
      renderPage();
      expect(await screen.findByText('Abschnitt: Nord')).toBeInTheDocument();
      await waehle('Einheit hinzufügen', 'Staffel');
      await waitFor(() =>
        expect(patches).toEqual([
          { id: 20, body: { abschnitt_id: 5, erwartet: { abschnitt_id: 6 } } },
        ]),
      );
      expect(await screen.findByText('„Staffel“ zu „Nord“ zugeordnet')).toBeInTheDocument();
      const detail = screen.getByRole('region', { name: 'Abschnitt: Nord' });
      expect(within(detail).getByRole('link', { name: 'Staffel' })).toBeInTheDocument();
    });

    it('„Aus Abschnitt lösen“ hält die Zeile; „Rückgängig“ darin ordnet wieder zu', async () => {
      const patches = mitEinheiten([{ id: 10, name: '1. Zug', abschnitt_id: 5 }]);
      renderPage();
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      await waehleMenueEintrag(
        await within(detail).findByRole('button', { name: 'Aktionen zu 1. Zug' }),
        'Aus Abschnitt lösen',
      );
      await waitFor(() =>
        expect(patches).toEqual([
          { id: 10, body: { abschnitt_id: null, erwartet: { abschnitt_id: 5 } } },
        ]),
      );
      expect(await screen.findByText('„1. Zug“ aus „Nord“ gelöst')).toBeInTheDocument();
      expect(await within(detail).findByRole('button', { name: '1. Zug gelöst' })).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await userEvent.click(
        within(detail).getByRole('button', { name: 'Rückgängig: 1. Zug zurück in Nord' }),
      );
      await waitFor(() =>
        expect(patches[1]).toEqual({
          id: 10,
          body: { abschnitt_id: 5, erwartet: { abschnitt_id: null } },
        }),
      );
      expect(
        await within(detail).findByRole('button', { name: 'Aktionen zu 1. Zug' }),
      ).toBeInTheDocument();
    });

    it('eine Ablehnung steht unter der Liste, kein Toast', async () => {
      mitEinheiten([{ id: 10, name: '1. Zug', abschnitt_id: 5 }], true);
      renderPage();
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      await waehleMenueEintrag(
        await within(detail).findByRole('button', { name: 'Aktionen zu 1. Zug' }),
        'Aus Abschnitt lösen',
      );
      expect(await within(detail).findByText('Nicht gelöst')).toBeInTheDocument();
      expect(within(detail).getByText('Einheit ist aufgelöst')).toBeInTheDocument();
    });

    it('ohne Freigabe Einheiten weder Auswahl noch ⋮', async () => {
      mitEinheiten([{ id: 10, name: '1. Zug', abschnitt_id: 5 }]);
      server.use(
        http.get('/api/incidents/1/module-access', () =>
          HttpResponse.json(freigabenFixture({ einheiten: { zugriff: false } })),
        ),
      );
      renderPage();
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      await within(detail).findByText('1. Zug');
      await waitFor(() =>
        expect(within(detail).queryByRole('combobox', { name: 'Einheit hinzufügen' })).toBeNull(),
      );
      expect(within(detail).queryByRole('button', { name: 'Aktionen zu 1. Zug' })).toBeNull();
    });
  });

  describe('Sprung auf die Lagekarte (LLH-1349)', () => {
    it('„Auf Karte zeigen ›“ im Kopf des Abschnitts öffnet die Karte im Fokus auf ihn', async () => {
      server.use(
        ...handlers('einsatzleitung', 'aktiv', [
          { ...funkAbschnitt, id: 5, name: 'Nord' },
          { ...funkAbschnitt, id: 6, name: 'Süd', sortier: 1 },
        ]),
      );
      renderPage();
      const nord = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      const sprung = await within(nord).findByRole('link', { name: 'Auf Karte zeigen' });
      expect(sprung).toHaveAttribute('href', '/einsaetze/1/lagekarte?abschnitt=5');
      expect(sprung).toHaveTextContent('Auf Karte zeigen ›');
      // Das Ziel folgt dem gewählten Abschnitt.
      await userEvent.click(await findInTree('Süd'));
      const sued = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
      expect(within(sued).getByRole('link', { name: 'Auf Karte zeigen' })).toHaveAttribute(
        'href',
        '/einsaetze/1/lagekarte?abschnitt=6',
      );
    });

    it('steht auch ohne Schreibrecht: der Fokus ändert nichts', async () => {
      server.use(...handlers('beobachter', 'aktiv', [funkAbschnitt]));
      renderPage();
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      expect(await within(detail).findByRole('link', { name: 'Auf Karte zeigen' })).toHaveAttribute(
        'href',
        '/einsaetze/1/lagekarte?abschnitt=5',
      );
      expect(screen.queryByRole('button', { name: /Weitere Aktionen/ })).not.toBeInTheDocument();
    });

    it('ohne Freigabe der Lagekarte gesperrt mit Grund, kein Link', async () => {
      server.use(
        ...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]),
        http.get('/api/incidents/1/module-access', () =>
          HttpResponse.json(freigabenFixture({ lagekarte: { zugriff: false } })),
        ),
      );
      renderPage();
      const detail = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      const gesperrt = await within(detail).findByRole('button', {
        name: 'Auf Karte zeigen (Keine Berechtigung)',
      });
      expect(gesperrt).toBeDisabled();
      expect(within(detail).queryByRole('link', { name: /Auf Karte zeigen/ })).toBeNull();
    });
  });

  it('die Kurzbezeichnung ist je Einsatz eindeutig, ohne Groß-/Kleinschreibung', async () => {
    let gesendet = false;
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [
        { ...funkAbschnitt, id: 5, name: 'Nord', kurzbezeichnung: 'EA-N' },
        { ...funkAbschnitt, id: 6, name: 'Süd', sortier: 1, kurzbezeichnung: 'EA-S' },
      ]),
      http.patch('/api/incidents/1/sectors/6', () => {
        gesendet = true;
        return HttpResponse.json({});
      }),
    );
    renderPage();
    await userEvent.click(await findInTree('Süd'));
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
    await userEvent.click(
      within(detail).getByRole('button', { name: 'Kurzbezeichnung bearbeiten' }),
    );
    const feld = within(detail).getByRole('textbox', { name: 'Kurzbezeichnung' });
    expect(feld).toHaveAttribute('placeholder', 'z. B. EA-N');
    await userEvent.clear(feld);
    await userEvent.type(feld, 'ea-n{Enter}');
    expect(await within(detail).findByText('Schon vergeben (Nord)')).toBeInTheDocument();
    expect(gesendet).toBe(false);
  });

  it('Kurzbezeichnung: faltet wie SQLite NOCASE nur A–Z', async () => {
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [
        { ...funkAbschnitt, id: 5, name: 'Nord', kurzbezeichnung: 'EA-SÜD' },
        { ...funkAbschnitt, id: 6, name: 'Süd', sortier: 1, kurzbezeichnung: 'EA-S' },
      ]),
    );
    const bodies = recordPatches({ ...funkAbschnitt, id: 6, name: 'Süd' }, 6);
    renderPage();
    await userEvent.click(await findInTree('Süd'));
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
    await userEvent.click(
      within(detail).getByRole('button', { name: 'Kurzbezeichnung bearbeiten' }),
    );
    const feld = within(detail).getByRole('textbox', { name: 'Kurzbezeichnung' });
    await userEvent.clear(feld);
    await userEvent.type(feld, 'EA-Süd{Enter}');
    await waitFor(() =>
      expect(bodies).toEqual([
        { kurzbezeichnung: 'EA-Süd', erwartet: { kurzbezeichnung: 'EA-S' } },
      ]),
    );
    expect(screen.queryByText(/Schon vergeben/)).not.toBeInTheDocument();
  });

  it('verschwindet der Abschnitt mit offener Zeile, speichert sie in keinen anderen', async () => {
    const liste = [
      { ...funkAbschnitt, id: 5, name: 'Nord' },
      { ...funkAbschnitt, id: 6, name: 'Süd', sortier: 1 },
    ];
    server.use(
      http.get('/api/incidents/1/sectors', () => HttpResponse.json(liste)),
      ...handlers('einsatzleitung', 'aktiv', []),
    );
    const { client } = renderPage();
    await userEvent.click(await findInTree('Süd'));
    const detail = await screen.findByRole('region', { name: 'Abschnitt: Süd' });
    await userEvent.click(
      within(detail).getByRole('button', { name: 'Kurzbezeichnung eintragen' }),
    );
    expect(screen.getByRole('textbox', { name: 'Kurzbezeichnung' })).toBeInTheDocument();
    // Ein anderer Arbeitsplatz löst „Süd“ auf.
    liste.splice(1, 1);
    await client.invalidateQueries();
    await waitFor(() =>
      expect(within(screen.getByRole('tree')).queryByText('Süd')).not.toBeInTheDocument(),
    );
    expect(screen.queryByRole('textbox', { name: 'Kurzbezeichnung' })).not.toBeInTheDocument();
    expect(screen.queryByText('Abschnitt: Nord')).not.toBeInTheDocument();
  });

  // Unter `md` stapeln Gliederung und Detail. Behauptet wird die Flex-Richtung, nicht eine
  // Pixelbreite — jsdom rechnet kein Layout. Beide Fälle zusammen: nur „column bei 600" wäre auch
  // bei fest verdrahtetem `column` erfüllt.
  it('stellt Gliederung und Detail ab md nebeneinander', async () => {
    server.use(...handlers());
    setzeViewportBreite(1024);
    renderPage();

    const rahmen = await screen.findByTestId('abschnitte-rahmen');
    expect(rahmen.style.flexDirection).toBe('row');
  });

  it('stapelt unter md und nimmt der Gliederung die feste Breite', async () => {
    server.use(...handlers());
    setzeViewportBreite(600); // < md (768)
    renderPage();

    const rahmen = await screen.findByTestId('abschnitte-rahmen');
    expect(rahmen.style.flexDirection).toBe('column');
    // Die 360-px-Karte ist der halbe Schirm bei 768 und mehr als der ganze bei 390.
    const gliederung = await screen.findByTestId('abschnitte-gliederung');
    expect(gliederung.style.flex).not.toContain('360px');
  });
});

/**
 * Ansicht „Organigramm“ (LFH-626): zweite Ansicht derselben Seite, kein Modul. Umschalter im Kopf
 * auch ohne Schreibrecht, Sichtvorgabe `?ansicht=` apply-then-clean (Muster FMS-Tableau).
 */
describe('EinsatzabschnittePage — ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  for (const [ansicht, route] of [
    ['Gliederung', '/einsaetze/1/einsatzabschnitte'],
    ['Organigramm', '/einsaetze/1/einsatzabschnitte?ansicht=organigramm'],
  ] as const) {
    it(`${ansicht}: Kaltstart ohne Netz zeigt den Ladefehler statt „Noch keine Abschnitte“`, async () => {
      setzeOnline(false);
      server.use(...handlers('einsatzleitung', 'aktiv', []));
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, die Abschnitte nicht.
      const client = neuerQueryClient();
      client.setQueryData(einsatzKeys.einsatz(1), einsatz);
      client.setQueryData(einsatzKeys.modulFreigaben(1), freigabenFixture());
      renderMitProviders(
        <Routes>
          <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
        </Routes>,
        { route, client },
      );
      expect(
        await screen.findByText('Abschnitte konnten nicht geladen werden'),
      ).toBeInTheDocument();
      expect(screen.queryByText('Noch keine Abschnitte')).toBeNull();
    });
  }
});

describe('EinsatzabschnittePage — Ansicht Organigramm (LFH-626)', () => {
  function SuchAnzeige() {
    return <span data-testid="suche">{useLocation().search}</span>;
  }
  function rendereMit(route: string) {
    return renderMitProviders(
      <>
        <Routes>
          <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
        </Routes>
        <SuchAnzeige />
      </>,
      { route },
    );
  }
  // Die Modul-Freigaben (Stab, Lageberichte) liefert der MSW-Default: alles frei.
  const organigrammHandler = [
    http.get('/api/incidents/1/stab', () => HttpResponse.json({ besetzung: [] })),
  ];

  it('schaltet auch ohne Schreibrecht auf das Organigramm um', async () => {
    server.use(...handlers('beobachter', 'aktiv'), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte');
    const ansicht = await screen.findByRole('radiogroup', { name: 'Ansicht' });
    expect(within(ansicht).getByRole('radio', { name: 'Gliederung' })).toBeChecked();
    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Organigramm' }));
    const organigramm = await screen.findByRole('region', { name: 'Organigramm' });
    expect(within(organigramm).getByRole('link', { name: 'Nord' })).toBeInTheDocument();
    // Baum und Detail sind weg.
    expect(screen.queryByText('Abschnitt: Nord')).not.toBeInTheDocument();
    expect(screen.queryByTestId('abschnitte-gliederung')).not.toBeInTheDocument();
  });

  it('druckt nur das Organigramm, aus dem Seitenkopf (LLH-1836)', async () => {
    server.use(...handlers('beobachter', 'aktiv'), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte');
    const ansicht = await screen.findByRole('radiogroup', { name: 'Ansicht' });
    const kopf = () => document.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    expect(within(kopf()).queryByRole('button', { name: 'Drucken / als PDF' })).toBeNull();
    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Organigramm' }));
    await screen.findByRole('region', { name: 'Organigramm' });
    expect(within(kopf()).getByRole('button', { name: 'Drucken / als PDF' })).toBeInTheDocument();
  });

  it('meldet einen veralteten Stand in der Standzeile des Organigramms, nicht darüber (LLH-1927)', async () => {
    server.use(...handlers(), ...organigrammHandler);
    const { client } = rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    const organigramm = await screen.findByRole('region', { name: 'Organigramm' });
    await within(organigramm).findByRole('link', { name: 'Nord' });
    server.use(http.get('/api/incidents/1/sectors', () => new HttpResponse(null, { status: 500 })));
    await client.refetchQueries({ queryKey: einsatzKeys.abschnitte(1) });
    const hinweis = await screen.findByText('Stand womöglich veraltet');
    const stand = organigramm.querySelector('[data-lfh="org-stand"]') as HTMLElement;
    expect(stand.contains(hinweis)).toBe(true);
    expect(document.querySelector('.ant-alert')).toBeNull();
    expect(within(organigramm).getByRole('link', { name: 'Nord' })).toBeInTheDocument();
  });

  it('?ansicht=organigramm öffnet das Organigramm und bleibt in der Adresse (LLH-1826)', async () => {
    server.use(...handlers(), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    expect(await screen.findByRole('region', { name: 'Organigramm' })).toBeInTheDocument();
    expect(screen.getByTestId('suche').textContent).toBe('?ansicht=organigramm');
    expect(
      within(screen.getByRole('radiogroup', { name: 'Ansicht' })).getByRole('radio', {
        name: 'Organigramm',
      }),
    ).toBeChecked();
  });

  it('ein unbrauchbarer Wert gilt als Gliederung', async () => {
    server.use(...handlers(), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=quatsch');
    expect(await screen.findByTestId('abschnitte-gliederung')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Organigramm' })).not.toBeInTheDocument();
  });

  it('die Wahl des Organigramms steht in der Adresse, die Gliederung nicht (LLH-1826)', async () => {
    server.use(...handlers(), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte');
    const ansicht = await screen.findByRole('radiogroup', { name: 'Ansicht' });
    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Organigramm' }));
    await waitFor(() =>
      expect(screen.getByTestId('suche').textContent).toBe('?ansicht=organigramm'),
    );
    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Gliederung' }));
    await waitFor(() => expect(screen.getByTestId('suche').textContent).toBe(''));
  });

  it('der Name eines Abschnitts führt in die Gliederung mit diesem Abschnitt gewählt', async () => {
    server.use(...handlers(), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    const organigramm = await screen.findByRole('region', { name: 'Organigramm' });
    await userEvent.click(within(organigramm).getByRole('link', { name: 'Nord' }));
    expect(await screen.findByText('Abschnitt: Nord')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Organigramm' })).not.toBeInTheDocument();
  });

  it('„Abschnitt anlegen“ im Organigramm öffnet die Erfassung und führt in die Gliederung', async () => {
    server.use(...handlers(), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    await screen.findByRole('region', { name: 'Organigramm' });
    await userEvent.click(screen.getByRole('button', { name: 'Abschnitt anlegen' }));
    expect(await screen.findByRole('dialog', { name: 'Abschnitt anlegen' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Organigramm' })).not.toBeInTheDocument();
  });

  it('?neu=1 gewinnt gegen ?ansicht=organigramm: die Erfassung öffnet über der Gliederung', async () => {
    server.use(...handlers(), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte?neu=1&ansicht=organigramm');
    expect(await screen.findByRole('dialog', { name: 'Abschnitt anlegen' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('suche')).toHaveTextContent(/^$/));
    expect(screen.queryByRole('region', { name: 'Organigramm' })).not.toBeInTheDocument();
  });

  it('ohne Abschnitte behauptet es keine leere Lage, solange die Einheiten fehlen', async () => {
    server.use(
      http.get('/api/incidents/1/units', () => new HttpResponse(null, { status: 500 })),
      ...handlers('einsatzleitung', 'aktiv', []),
      ...organigrammHandler,
    );
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    expect(await screen.findByText('Einheiten: nicht geladen')).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Abschnitte')).not.toBeInTheDocument();
  });

  it('leeres Organigramm: Startfläche statt Erklärsatz (LFH-1078, LLH-2640)', async () => {
    server.use(...handlers('einsatzleitung', 'aktiv', []), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Noch keine Abschnitte' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Führungsorganisation entsteht/)).not.toBeInTheDocument();
    // Kopfknopf und Kachel öffnen dieselbe Erfassung.
    expect(screen.getAllByRole('button', { name: 'Abschnitt anlegen' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Ersten Abschnitt anlegen' }));
    expect(await screen.findByRole('dialog', { name: 'Abschnitt anlegen' })).toBeInTheDocument();
  });

  it('leeres Organigramm ohne Schreibrecht: Kachel gesperrt mit Grund, kein Kopfknopf', async () => {
    server.use(...handlers('beobachter', 'aktiv', []), ...organigrammHandler);
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    const kachel = await screen.findByRole('button', { name: 'Ersten Abschnitt anlegen' });
    expect(kachel).toBeDisabled();
    expect(kachel).toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('button', { name: 'Abschnitt anlegen' })).not.toBeInTheDocument();
  });

  it('nennt fehlende Einheiten als Grund und zeigt keine Stärke', async () => {
    // Der erste passende Handler gewinnt: der Fehler muss vor der Grundausstattung stehen.
    server.use(
      http.get('/api/incidents/1/units', () => new HttpResponse(null, { status: 500 })),
      ...handlers(),
      ...organigrammHandler,
    );
    rendereMit('/einsaetze/1/einsatzabschnitte?ansicht=organigramm');
    expect(await screen.findByText('Einheiten: nicht geladen')).toBeInTheDocument();
    const knoten = screen
      .getByRole('link', { name: 'Nord' })
      .closest('[data-lfh="org-knoten"]') as HTMLElement;
    expect(within(knoten).getByText('—')).toBeInTheDocument();
  });
});

/**
 * Speicherfehler am Ort (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“): eine Zeile meldet
 * an sich selbst, Auflösen im Detailpaneel, kein Fehler-Toast. Der Grund bleibt bis zum nächsten
 * Absenden; Abbrechen und der Wechsel des Abschnitts räumen ihn.
 */
describe('EinsatzabschnittePage · ?nur=kritisch grenzt die Gliederung ein (LLH-2428)', () => {
  function SuchAnzeige() {
    return <span data-testid="suche">{useLocation().search}</span>;
  }
  function rendereMit(route: string, isHandyRahmen = false) {
    const Rahmen = isHandyRahmen ? HandyRahmen : Fragment;
    return renderMitProviders(
      <Rahmen>
        <Routes>
          <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
        </Routes>
        <SuchAnzeige />
      </Rahmen>,
      { route },
    );
  }
  function a(id: number, name: string, ueber: number | null, lagezustand: string | null = null) {
    return {
      id,
      einsatz_id: 1,
      ueber_abschnitt_id: ueber,
      name,
      leiter_id: null,
      leiter_name: null,
      bemerkung: null,
      sortier: id,
      lagezustand,
    };
  }
  // Nord ─ Nord-A (kritisch), Nord ─ Nord-B · Süd · West (kritisch) ─ West-A
  const GLIEDERUNG = [
    a(1, 'Nord', null, 'planmaessig'),
    a(2, 'Nord-A', 1, 'kritisch'),
    a(3, 'Nord-B', 1),
    a(4, 'Süd', null, 'angespannt'),
    a(5, 'West', null, 'kritisch'),
    a(6, 'West-A', 5),
  ];
  const mit = (abschnitte: unknown[]) => [
    ...handlers('einsatzleitung', 'aktiv', abschnitte),
    http.get('/api/incidents/1/stab', () => HttpResponse.json({ besetzung: [] })),
  ];
  const band = () => document.querySelector('[data-lfh="filterhinweis"]');
  const suche = () => screen.getByTestId('suche').textContent;
  const imBaum = (name: string) => within(screen.getByRole('tree')).queryByText(name);

  it('zeigt die kritischen Abschnitte mit ihren Vorfahren, aufgeklappt, das Band nennt es', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    expect(await findInTree('Nord-A')).toBeInTheDocument();
    expect(imBaum('Nord')).toBeInTheDocument();
    expect(imBaum('West')).toBeInTheDocument();
    expect(imBaum('Nord-B')).toBeNull();
    expect(imBaum('Süd')).toBeNull();
    expect(imBaum('West-A')).toBeNull();
    expect(band()).toHaveTextContent('kritisch');
    expect(suche()).toBe('?nur=kritisch');
  });

  it('am Handy nennt es der Text des Filterbausteins, einzeln aufhebbar', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch', true);
    await findInTree('Nord-A');
    expect(band()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Nur kritisch aufheben' }));
    expect(suche()).toBe('');
    expect(await findInTree('Süd')).toBeInTheDocument();
  });

  it('wählt den ersten kritischen Abschnitt in Gliederungsfolge vor', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    expect(await screen.findByText('Abschnitt: Nord-A')).toBeInTheDocument();
  });

  it('die Vorwahl ist kein Zwang: eine andere Wahl bleibt', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    await screen.findByText('Abschnitt: Nord-A');
    await userEvent.click(await findInTree('West'));
    expect(await screen.findByText('Abschnitt: West')).toBeInTheDocument();
    expect(suche()).toBe('?nur=kritisch');
  });

  it('löst sich der gewählte Abschnitt, bleibt er im Detail und verlässt die Gliederung', async () => {
    server.use(...mit(GLIEDERUNG));
    const { client } = rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    await screen.findByText('Abschnitt: Nord-A');
    server.use(
      ...mit(GLIEDERUNG.map((x) => (x.id === 2 ? { ...x, lagezustand: 'planmaessig' } : x))),
    );
    await client.refetchQueries({ queryKey: einsatzKeys.abschnitte(1) });
    await waitFor(() => expect(imBaum('Nord-A')).toBeNull());
    expect(imBaum('West')).toBeInTheDocument();
    expect(screen.getByText('Abschnitt: Nord-A')).toBeInTheDocument();
  });

  it('ohne kritischen Abschnitt steht „Kein Abschnitt kritisch“', async () => {
    server.use(...mit(GLIEDERUNG.map((x) => ({ ...x, lagezustand: 'planmaessig' }))));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    expect(await screen.findByText('Kein Abschnitt kritisch')).toBeInTheDocument();
    expect(screen.queryByRole('tree')).toBeNull();
    expect(band()).toHaveTextContent('kritisch');
  });

  it('„Filter zurücksetzen“ zeigt wieder die ganze Gliederung', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    await findInTree('Nord-A');
    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(await findInTree('Süd')).toBeInTheDocument();
    expect(imBaum('Nord-B')).toBeInTheDocument();
    expect(band()).toBeNull();
    expect(suche()).toBe('');
  });

  it('der Wechsel auf das Organigramm löscht die Eingrenzung', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    await findInTree('Nord-A');
    const ansicht = screen.getByRole('radiogroup', { name: 'Ansicht' });
    await userEvent.click(within(ansicht).getByRole('radio', { name: 'Organigramm' }));
    const organigramm = await screen.findByRole('region', { name: 'Organigramm' });
    expect(within(organigramm).getByRole('link', { name: 'Süd' })).toBeInTheDocument();
    expect(band()).toBeNull();
    expect(suche()).toBe('?ansicht=organigramm');
  });

  it('neben ?ansicht=organigramm greift die Eingrenzung nicht: Organigramm ohne Band', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch&ansicht=organigramm');
    const organigramm = await screen.findByRole('region', { name: 'Organigramm' });
    expect(await within(organigramm).findByRole('link', { name: 'Süd' })).toBeInTheDocument();
    expect(band()).toBeNull();
  });

  it('ein Einzel-Deeplink gewinnt: ?abschnitt= hebt die Eingrenzung auf', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch&abschnitt=4');
    expect(await screen.findByText('Abschnitt: Süd')).toBeInTheDocument();
    await waitFor(() => expect(suche()).toBe(''));
    expect(await findInTree('Nord-B')).toBeInTheDocument();
    expect(band()).toBeNull();
  });

  it('ein neu angelegter Abschnitt hebt die Eingrenzung auf: er steht gewählt in der ganzen Gliederung', async () => {
    const bestand = [...GLIEDERUNG];
    server.use(
      ...handlers('einsatzleitung', 'aktiv', bestand),
      http.get('/api/incidents/1/sectors', () => HttpResponse.json(bestand)),
      http.post('/api/incidents/1/sectors', () => {
        const neu = a(9, 'Deich', null);
        bestand.push(neu);
        return HttpResponse.json(neu, { status: 201 });
      }),
    );
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=kritisch');
    await findInTree('Nord-A');
    await userEvent.click(screen.getByRole('button', { name: 'Abschnitt anlegen' }));
    await userEvent.type(await screen.findByRole('textbox', { name: 'Name' }), 'Deich{Enter}');
    expect(await screen.findByText('Abschnitt: Deich')).toBeInTheDocument();
    expect(await findInTree('Süd')).toBeInTheDocument();
    expect(band()).toBeNull();
    expect(suche()).toBe('');
  });

  it('ein unbekannter Wert gilt als nicht gesetzt', async () => {
    server.use(...mit(GLIEDERUNG));
    rendereMit('/einsaetze/1/einsatzabschnitte?nur=irgendwas');
    expect(await findInTree('Süd')).toBeInTheDocument();
    expect(band()).toBeNull();
    expect(screen.getByText('Abschnitt: Nord')).toBeInTheDocument();
  });
});

describe('EinsatzabschnittePage · Speicherfehler am Ort (LFH-1077)', () => {
  const sued = { ...funkAbschnitt, id: 6, name: 'Süd', sprechgruppen: [] };
  const detail = (name: string) => screen.getByRole('region', { name: `Abschnitt: ${name}` });

  async function bemerkungSpeichern() {
    const d = await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    await userEvent.click(within(d).getByRole('button', { name: 'Bemerkung eintragen' }));
    await userEvent.type(within(d).getByRole('textbox', { name: 'Bemerkung' }), 'Zufahrt Nord');
    await userEvent.click(within(d).getByRole('button', { name: 'Bemerkung speichern' }));
  }
  async function loeseAuf(name: string) {
    await userEvent.click(await findInTree(name));
    await weitereAktion(name, 'Auflösen');
    const rueckfrage = await screen.findByRole('dialog', { name: `Abschnitt „${name}“ auflösen?` });
    await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Abschnitt auflösen' }));
  }

  it('Zeile: der Grund steht an der Zeile, die Eingabe bleibt, kein Toast', async () => {
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]),
      http.patch('/api/incidents/1/sectors/5', () =>
        HttpResponse.json({ error: 'Bemerkung zu lang' }, { status: 422 }),
      ),
    );
    renderPage();
    await bemerkungSpeichern();

    expect(await within(detail('Nord')).findByRole('alert')).toHaveTextContent('Bemerkung zu lang');
    expect(within(detail('Nord')).getByRole('textbox', { name: 'Bemerkung' })).toHaveValue(
      'Zufahrt Nord',
    );
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('Zeile: das nächste Speichern räumt den Grund', async () => {
    let erster = true;
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]),
      http.patch('/api/incidents/1/sectors/5', async () => {
        if (erster) {
          erster = false;
          return HttpResponse.json({ error: 'Bemerkung zu lang' }, { status: 422 });
        }
        await delay('infinite');
        return HttpResponse.json(funkAbschnitt);
      }),
    );
    renderPage();
    await bemerkungSpeichern();
    await within(detail('Nord')).findByRole('alert');

    await userEvent.click(
      within(detail('Nord')).getByRole('button', { name: 'Bemerkung speichern' }),
    );
    await waitFor(() => expect(within(detail('Nord')).queryByRole('alert')).toBeNull());
  });

  it('Zeile: Abbrechen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [funkAbschnitt]),
      http.patch('/api/incidents/1/sectors/5', () =>
        HttpResponse.json({ error: 'Bemerkung zu lang' }, { status: 422 }),
      ),
    );
    renderPage();
    await bemerkungSpeichern();
    await within(detail('Nord')).findByRole('alert');

    await userEvent.click(
      within(detail('Nord')).getByRole('button', { name: 'Bearbeitung von Bemerkung abbrechen' }),
    );
    expect(within(detail('Nord')).queryByRole('alert')).toBeNull();
    await userEvent.click(
      within(detail('Nord')).getByRole('button', { name: 'Bemerkung eintragen' }),
    );
    await within(detail('Nord')).findByRole('button', { name: 'Bemerkung speichern' });
    expect(within(detail('Nord')).queryByRole('alert')).toBeNull();
  });

  it('Auflösen bestätigt: der Abschnitt verschwindet sofort, das Detail zeigt den ersten verbliebenen', async () => {
    let freigeben!: () => void;
    const neuabrufGesperrt = new Promise<void>((r) => {
      freigeben = r;
    });
    const liste = [funkAbschnitt, sued];
    let geloescht = false;
    server.use(
      http.get('/api/incidents/1/sectors', async () => {
        // Der Neuabruf nach dem Auflösen hängt: belegt wird der Cache, nicht der Server.
        if (geloescht) await neuabrufGesperrt;
        return HttpResponse.json(liste);
      }),
      ...handlers('einsatzleitung', 'aktiv', []),
      http.delete('/api/incidents/1/sectors/5', () => {
        geloescht = true;
        liste.splice(0, 1);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    await loeseAuf('Nord');
    expect(await screen.findByRole('region', { name: 'Abschnitt: Süd' })).toBeInTheDocument();
    expect(within(screen.getByRole('tree')).queryByText('Nord')).toBeNull();
    freigeben();
  });

  it('Auflösen: der Grund steht im Detailpaneel, der Wechsel des Abschnitts räumt ihn', async () => {
    server.use(
      ...handlers('einsatzleitung', 'aktiv', [funkAbschnitt, sued]),
      http.delete('/api/incidents/1/sectors/5', () =>
        HttpResponse.json({ error: 'Abschnitt hat aktive Aufträge' }, { status: 409 }),
      ),
    );
    renderPage();
    await loeseAuf('Nord');

    expect(await within(detail('Nord')).findByRole('alert')).toHaveTextContent(
      'Abschnitt hat aktive Aufträge',
    );
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);

    // Der Grund gehört zu „Nord“: im nächsten Abschnitt stünde er falsch.
    await userEvent.click(within(screen.getByRole('tree')).getByText('Süd'));
    await screen.findByRole('region', { name: 'Abschnitt: Süd' });
    expect(within(detail('Süd')).queryByRole('alert')).toBeNull();
    await userEvent.click(within(screen.getByRole('tree')).getByText('Nord'));
    await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    expect(within(detail('Nord')).queryByRole('alert')).toBeNull();
  });
});

/**
 * Sprechgruppen über die Einzelwege (LLH-1456, Change
 * `tjh219fc-abschnitt-fuehrungsstelle-sprechgruppen-einzelwege`, D1/D5): je Änderung ein PUT bzw.
 * DELETE, kein PATCH mit der ganzen Menge; die erste Ablehnung steht an der Zeile.
 */
describe('EinsatzabschnittePage · Sprechgruppen einzeln (LLH-1456)', () => {
  const detail = () => screen.getByRole('region', { name: 'Abschnitt: Nord' });

  /** Zustandsbehafteter Server: Einzelwege ändern den Abschnitt, den der GET der Liste liefert. */
  function einzelwege(ablehnen?: string) {
    const abschnitt: { sprechgruppen: (typeof tmoSprechgruppe | typeof dmoSprechgruppe)[] } & Omit<
      typeof funkAbschnitt,
      'sprechgruppen'
    > = { ...funkAbschnitt, sprechgruppen: [tmoSprechgruppe] };
    const anfragen: string[] = [];
    const patches: unknown[] = [];
    const alle = [tmoSprechgruppe, dmoSprechgruppe];
    const weg = ({ request, params }: { request: Request; params: { sg?: unknown } }) => {
      const sg = Number(params.sg);
      anfragen.push(`${request.method} ${sg}`);
      if (ablehnen && request.method === 'PUT') {
        return HttpResponse.json({ error: ablehnen }, { status: 422 });
      }
      const ohne = abschnitt.sprechgruppen.filter((g) => g.id !== sg);
      abschnitt.sprechgruppen =
        request.method === 'PUT' ? [...ohne, alle.find((g) => g.id === sg)!] : ohne;
      return new HttpResponse(null, { status: 204 });
    };
    server.use(
      // Vor `handlers`: der erste passende Handler gewinnt.
      http.get('/api/incidents/1/sectors', () => HttpResponse.json([abschnitt])),
      ...handlers('einsatzleitung', 'aktiv', []),
      http.put('/api/incidents/1/sectors/5/talk-groups/:sg', weg),
      http.delete('/api/incidents/1/sectors/5/talk-groups/:sg', weg),
      http.patch('/api/incidents/1/sectors/5', async ({ request }) => {
        patches.push(await request.json());
        return HttpResponse.json(abschnitt);
      }),
    );
    return { anfragen, patches };
  }

  async function waehle(bezeichnung: string) {
    await screen.findByRole('region', { name: 'Abschnitt: Nord' });
    await userEvent.click(
      within(detail()).getByRole('button', { name: 'Sprechgruppen bearbeiten' }),
    );
    await userEvent.click(within(detail()).getByRole('combobox', { name: 'Sprechgruppen' }));
    await userEvent.click(await screen.findByTitle(bezeichnung));
  }

  it('Hinzufügen schickt genau ein PUT, kein PATCH, und zeigt den neuen Stand', async () => {
    const { anfragen, patches } = einzelwege();
    renderPage();
    await waehle('DMO 31');
    await userEvent.click(
      within(detail()).getByRole('button', { name: 'Sprechgruppen speichern' }),
    );
    await waitFor(() => expect(anfragen).toEqual(['PUT 8']));
    expect(patches).toEqual([]);
    expect(
      await within(detail()).findByRole('button', { name: 'Sprechgruppen bearbeiten' }),
    ).toHaveAccessibleDescription('TMO 412_F_DRK · DMO 31');
  });

  it('Teilablehnung: Grund an der Zeile, Entwurf offen, kein Toast, gelöste bleibt gelöst', async () => {
    const { anfragen } = einzelwege('Sprechgruppe gehört nicht zum Einsatz');
    renderPage();
    await waehle('DMO 31');
    // 412_F_DRK abwählen: Tausch, erst lösen, dann zuordnen.
    const option = (await screen.findAllByTitle('412_F_DRK')).find((e) =>
      e.classList.contains('ant-select-item-option'),
    )!;
    await userEvent.click(option);
    await userEvent.click(
      within(detail()).getByRole('button', { name: 'Sprechgruppen speichern' }),
    );
    expect(await within(detail()).findByRole('alert')).toHaveTextContent(
      'Sprechgruppe gehört nicht zum Einsatz',
    );
    expect(anfragen).toEqual(['DELETE 7', 'PUT 8']);
    expect(
      within(detail()).getByRole('button', { name: 'Sprechgruppen speichern' }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });
});

/**
 * Umhängen in der Gliederung (LFH-1212): per Zeiger (dnd-kit, `ZugPointerSensor`) und per Menü
 * „Verschieben unter …“, mit Rückgängig im Toast und Live-Zufluss über die Schleuse.
 */
describe('EinsatzabschnittePage · Umhängen (LFH-1212)', () => {
  const basis = {
    einsatz_id: 1,
    leiter_id: 3,
    leiter_name: 'Leiter',
    bemerkung: null,
    sortier: 0,
    sprechgruppen: [],
  };
  // Nord ── Nord-Ost; Süd
  const nord = { ...basis, id: 5, name: 'Nord', ueber_abschnitt_id: null };
  const nordOst = { ...basis, id: 7, name: 'Nord-Ost', ueber_abschnitt_id: 5 };
  const sued = { ...basis, id: 6, name: 'Süd', ueber_abschnitt_id: null };
  const zug = {
    id: 10,
    einsatz_id: 1,
    abschnitt_id: 5,
    name: '1. Zug',
    typ_label: 'Zug',
    ist_kumuliert: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
  };

  /** Schreibt jeden PATCH mit; der Server antwortet mit dem Abschnitt bzw. der Einheit. */
  function mitPatches(rolle = 'einsatzleitung', einheiten: unknown[] = [zug]) {
    const abschnittPatches: { id: number; body: unknown }[] = [];
    const einheitPatches: { id: number; body: unknown }[] = [];
    server.use(
      // Vor den Grund-Handlern: MSW nimmt den ersten passenden.
      http.get('/api/incidents/1/units', () => HttpResponse.json(einheiten)),
      ...handlers(rolle, 'aktiv', [nord, nordOst, sued]),
      http.patch('/api/incidents/1/sectors/:aid', async ({ request, params }) => {
        const body = await request.json();
        abschnittPatches.push({ id: Number(params.aid), body });
        return HttpResponse.json({ ...nordOst, ...(body as object) });
      }),
      http.patch('/api/incidents/1/units/:eid', async ({ request, params }) => {
        const body = await request.json();
        einheitPatches.push({ id: Number(params.eid), body });
        return HttpResponse.json({ ...zug, ...(body as object) });
      }),
    );
    return { abschnittPatches, einheitPatches };
  }

  /** Ebene eines Knotens im antd-Baum (Zahl der Einzüge) und seine Stelle in der Folge. */
  function knoten(name: string) {
    const baum = screen.getByRole('tree');
    const zeilen = [...baum.querySelectorAll<HTMLElement>('.ant-tree-treenode')];
    const zeile = within(baum).getByText(name).closest('.ant-tree-treenode') as HTMLElement;
    return {
      ebene: zeile.querySelectorAll('.ant-tree-indent-unit').length,
      stelle: zeilen.indexOf(zeile),
    };
  }

  describe('Menü „Verschieben unter …“', () => {
    it('nennt die gültigen Ziele, sperrt den jetzigen Ort und schickt genau einen PATCH', async () => {
      const { abschnittPatches } = mitPatches();
      renderPage();
      await userEvent.click(await screen.findByText('Nord-Ost'));
      // Gegenprobe zum Rechtefall unten: mit Schreibrecht trägt jeder Abschnitt einen Griff.
      expect(document.querySelectorAll('[data-lfh="drag-handle"]')).toHaveLength(3);
      await weitereAktion('Nord-Ost', 'Verschieben unter …');

      const dialog = await screen.findByRole('dialog', { name: '„Nord-Ost“ verschieben unter …' });
      expect(within(dialog).getByRole('button', { name: 'Oberste Ebene' })).toBeEnabled();
      expect(within(dialog).getByRole('button', { name: 'Nord (jetziger Ort)' })).toBeDisabled();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Süd' }));

      // Der Ort zu Beginn der Handlung geht als Altwert mit (Feld-CAS, LLH-1945).
      await waitFor(() =>
        expect(abschnittPatches).toEqual([
          { id: 7, body: { ueber_abschnitt_id: 6, erwartet: { ueber_abschnitt_id: 5 } } },
        ]),
      );
      expect(await screen.findByText('„Nord-Ost“ unter „Süd“ verschoben')).toBeInTheDocument();
      await waitFor(() => expect(knoten('Nord-Ost').stelle).toBeGreaterThan(knoten('Süd').stelle));
      expect(knoten('Nord-Ost').ebene).toBe(1);
      // Der Fokus kehrt zum Abschnitt zurück, an den Auslöser, von dem der Weg ausging.
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Weitere Aktionen zu Abschnitt Nord-Ost' }),
        ).toHaveFocus(),
      );
    });

    it('lässt den Abschnitt selbst und seine Unterabschnitte weg: ein Zyklus ist unwählbar', async () => {
      mitPatches();
      renderPage();
      await userEvent.click(await findInTree('Nord'));
      await weitereAktion('Nord', 'Verschieben unter …');

      const dialog = await screen.findByRole('dialog', { name: '„Nord“ verschieben unter …' });
      const ziele = within(dialog)
        .getAllByRole('button')
        .map((b) => b.textContent)
        .filter((t) => t !== 'Abbrechen' && t !== '');
      expect(ziele).toEqual(['Oberste Ebene (jetziger Ort)', 'Süd']);
    });

    it('Rückgängig im Toast schickt den alten Über-Abschnitt zurück', async () => {
      const { abschnittPatches } = mitPatches();
      renderPage();
      await userEvent.click(await screen.findByText('Nord-Ost'));
      await weitereAktion('Nord-Ost', 'Verschieben unter …');
      const dialog = await screen.findByRole('dialog', { name: '„Nord-Ost“ verschieben unter …' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Oberste Ebene' }));
      await screen.findByText('„Nord-Ost“ auf die oberste Ebene verschoben');

      await userEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
      await waitFor(() =>
        expect(abschnittPatches).toEqual([
          { id: 7, body: { ueber_abschnitt_id: null, erwartet: { ueber_abschnitt_id: 5 } } },
          // Beim Rückgängig ist der Altwert der zuletzt gesetzte Ort.
          { id: 7, body: { ueber_abschnitt_id: 5, erwartet: { ueber_abschnitt_id: null } } },
        ]),
      );
    });

    // Feld-CAS (LLH-1945): Escape in der Rückfrage lässt das Umhängen verfallen; die Gliederung
    // zeigt den frischen Stand, nichts wird als verschoben gemeldet.
    it('aus altem Stand umgehängt: Escape in der Rückfrage lässt die Handlung verfallen', async () => {
      const { abschnittPatches } = mitPatches();
      let liste = [nord, nordOst, sued];
      server.use(
        http.get('/api/incidents/1/sectors', () => HttpResponse.json(liste)),
        http.patch('/api/incidents/1/sectors/:aid', async ({ request, params }) => {
          abschnittPatches.push({ id: Number(params.aid), body: await request.json() });
          return HttpResponse.json(
            { error: 'zwischenzeitlich geändert', grund: 'veraltet' },
            { status: 409 },
          );
        }),
      );
      renderPage();
      await userEvent.click(await screen.findByText('Nord-Ost'));
      await weitereAktion('Nord-Ost', 'Verschieben unter …');
      const dialog = await screen.findByRole('dialog', { name: '„Nord-Ost“ verschieben unter …' });
      // Ein anderer Arbeitsplatz hängt Nord-Ost inzwischen unter Süd.
      liste = [nord, { ...nordOst, ueber_abschnitt_id: 6 }, sued];
      await userEvent.click(within(dialog).getByRole('button', { name: 'Oberste Ebene' }));

      const rueckfrage = await screen.findByRole('dialog', { name: 'Zwischenzeitlich geändert' });
      expect(rueckfrage).toHaveTextContent(/Über-Abschnitt von „Nord-Ost“ inzwischen: „Süd“/);
      await userEvent.keyboard('{Escape}');

      await waitFor(() => expect(knoten('Nord-Ost').stelle).toBeGreaterThan(knoten('Süd').stelle));
      expect(abschnittPatches).toEqual([
        { id: 7, body: { ueber_abschnitt_id: null, erwartet: { ueber_abschnitt_id: 5 } } },
      ]);
      expect(screen.queryByText(/auf die oberste Ebene verschoben/)).not.toBeInTheDocument();
    });

    it('eine Ablehnung steht im Dialog, der Dialog bleibt offen, kein Toast', async () => {
      mitPatches();
      server.use(
        http.patch('/api/incidents/1/sectors/:aid', () =>
          HttpResponse.json({ error: 'Zyklus in der Abschnittshierarchie' }, { status: 422 }),
        ),
      );
      renderPage();
      await userEvent.click(await screen.findByText('Nord-Ost'));
      await weitereAktion('Nord-Ost', 'Verschieben unter …');
      const dialog = await screen.findByRole('dialog', { name: '„Nord-Ost“ verschieben unter …' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Süd' }));

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Zyklus in der Abschnittshierarchie',
      );
      // Der Dialog bleibt offen: seine Ziele stehen weiter zur Wahl.
      expect(within(dialog).getByRole('button', { name: 'Süd' })).toBeEnabled();
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('ohne Schreibrecht gibt es weder Griff noch Menü', async () => {
      mitPatches('beobachter');
      renderPage();
      await userEvent.click(await screen.findByText('Nord-Ost'));
      await screen.findByRole('region', { name: 'Abschnitt: Nord-Ost' });
      expect(document.querySelector('[data-lfh="drag-handle"]')).toBeNull();
      expect(screen.queryByRole('button', { name: /^Weitere Aktionen zu Abschnitt/ })).toBeNull();
    });
  });

  describe('Rückfrage „Auflösen“', () => {
    it('löst den Abschnitt auf, für den sie geöffnet wurde, auch wenn das Detail darunter wechselt', async () => {
      mitPatches();
      const geloescht: string[] = [];
      server.use(
        http.delete('/api/incidents/1/sectors/:aid', ({ params }) => {
          geloescht.push(String(params.aid));
          return new HttpResponse(null, { status: 204 });
        }),
      );
      const { client } = renderPage();
      // Ohne Klick steht die Vorwahl im Detail: der erste oberste Abschnitt, Nord.
      await screen.findByRole('region', { name: 'Abschnitt: Nord' });
      await weitereAktion('Nord', 'Auflösen');
      const rueckfrage = await screen.findByRole('dialog', { name: 'Abschnitt „Nord“ auflösen?' });

      // Ein anderer Arbeitsplatz hängt Nord unter Süd: die Vorwahl wird Süd.
      act(() => {
        client.setQueryData(einsatzKeys.abschnitte(1), [
          { ...nord, ueber_abschnitt_id: 6 },
          nordOst,
          sued,
        ]);
      });
      await screen.findByRole('region', { name: 'Abschnitt: Süd' });

      await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Abschnitt auflösen' }));
      await waitFor(() => expect(geloescht).toEqual(['5']));
    });
  });

  describe('Ziehen per Zeiger', () => {
    const zeiger = { isPrimary: true, button: 0, pointerId: 1 };
    const ZEILE = 40;

    /**
     * jsdom misst nichts: je Ziel ein Rechteck nach seiner Stelle im Baum, die Wurzelzone darunter.
     * `pointerWithin` entscheidet dann nach den Koordinaten des Zeigers wie im Browser.
     */
    function messeZiele() {
      return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        const ziele = [...document.querySelectorAll('[data-lfh="gliederung-ziel"]')];
        const i = ziele.indexOf(this);
        const top =
          i >= 0 ? i * ZEILE : this.matches('[data-lfh="gliederung-wurzel"]') ? 10 * ZEILE : -1;
        if (top < 0) return new DOMRect(0, 0, 0, 0);
        return new DOMRect(0, top, 300, ZEILE - 4);
      });
    }
    const mitte = (name: string) => {
      const ziel = within(screen.getByRole('tree'))
        .getByText(name)
        .closest('[data-lfh="gliederung-ziel"]') as HTMLElement;
      const r = ziel.getBoundingClientRect();
      return { clientX: r.left + 10, clientY: r.top + 10 };
    };
    const griff = (art: string, id: number) =>
      document.querySelector(`[data-drag="drag-${art}-${id}"]`) as HTMLElement;

    /** Greift, zieht über die Aktivierungsdistanz, fährt zum Ziel; `loslassen` beendet den Zug. */
    function zieheBis(start: HTMLElement, ziel: { clientX: number; clientY: number }) {
      fireEvent.pointerDown(start, { ...zeiger, clientX: 5, clientY: 5 });
      act(() => {
        fireEvent.pointerMove(document, { ...zeiger, clientX: 5, clientY: 15 });
      });
      act(() => {
        fireEvent.pointerMove(document, { ...zeiger, ...ziel });
      });
      return () =>
        act(() => {
          fireEvent.pointerUp(document, { ...zeiger, ...ziel });
        });
    }

    it('ein Abschnitt auf einen anderen wird sein Unterabschnitt; gesperrt sind er selbst und sein jetziger Ort', async () => {
      const messung = messeZiele();
      const { abschnittPatches } = mitPatches();
      renderPage();
      await screen.findByText('Nord-Ost');

      const loslassen = zieheBis(griff('abschnitt', 7), mitte('Süd'));
      const zustand = (name: string) =>
        within(screen.getByRole('tree'))
          .getByText(name)
          .closest('[data-lfh="gliederung-ziel"]')
          ?.getAttribute('data-ziel');
      expect(zustand('Süd')).toBe('frei');
      expect(zustand('Nord')).toBe('gesperrt');
      expect(zustand('Nord-Ost')).toBe('gesperrt');
      // Das Ziel unter dem Zeiger ist lesbar markiert; e2e lässt erst darauf los (LLH-2588).
      const darueber = (name: string) =>
        within(screen.getByRole('tree'))
          .getByText(name)
          .closest('[data-lfh="gliederung-ziel"]')
          ?.getAttribute('data-darueber');
      await waitFor(() => expect(darueber('Süd')).toBe('ja'));
      expect(darueber('Nord')).toBeNull();
      loslassen();

      await waitFor(() =>
        expect(abschnittPatches).toEqual([
          { id: 7, body: { ueber_abschnitt_id: 6, erwartet: { ueber_abschnitt_id: 5 } } },
        ]),
      );
      expect(await screen.findByText('„Nord-Ost“ unter „Süd“ verschoben')).toBeInTheDocument();
      messung.mockRestore();
    });

    it('ein Abschnitt auf seinen eigenen Unterabschnitt schickt nichts', async () => {
      const messung = messeZiele();
      const { abschnittPatches } = mitPatches();
      renderPage();
      await screen.findByText('Nord-Ost');

      zieheBis(griff('abschnitt', 5), mitte('Nord-Ost'))();
      // Ein Tick für eine Mutation, die nicht kommen darf.
      await act(async () => {});
      expect(abschnittPatches).toEqual([]);
      messung.mockRestore();
    });

    it('auf die Wurzelzone „Oberste Ebene“ setzt den Über-Abschnitt auf null', async () => {
      const messung = messeZiele();
      const { abschnittPatches } = mitPatches();
      renderPage();
      await screen.findByText('Nord-Ost');

      const loslassen = zieheBis(griff('abschnitt', 7), { clientX: 10, clientY: 10 * ZEILE + 10 });
      expect(await screen.findByText('Oberste Ebene')).toBeInTheDocument();
      loslassen();

      await waitFor(() =>
        expect(abschnittPatches).toEqual([
          { id: 7, body: { ueber_abschnitt_id: null, erwartet: { ueber_abschnitt_id: 5 } } },
        ]),
      );
      messung.mockRestore();
    });

    it('eine Einheit aus „Zugeordnete Einheiten“ auf einen Abschnitt ordnet sie ihm zu', async () => {
      const messung = messeZiele();
      const { einheitPatches } = mitPatches();
      renderPage();
      await userEvent.click(await findInTree('Nord'));
      await screen.findByText('1. Zug');

      zieheBis(griff('einheit', 10), mitte('Süd'))();

      await waitFor(() =>
        expect(einheitPatches).toEqual([
          { id: 10, body: { abschnitt_id: 6, erwartet: { abschnitt_id: 5 } } },
        ]),
      );
      expect(await screen.findByText('„1. Zug“ zu „Süd“ zugeordnet')).toBeInTheDocument();
      messung.mockRestore();
    });

    // Feld-CAS (LLH-1945): hat ein anderer die Einheit inzwischen umgehängt, fragt die Seite;
    // „Meine Änderung übernehmen“ schreibt ohne Altwert.
    it('Einheit aus altem Stand gezogen: Rückfrage, übernehmen schreibt ohne Altwert', async () => {
      const messung = messeZiele();
      const { einheitPatches } = mitPatches();
      let stand = { ...zug };
      server.use(
        http.get('/api/incidents/1/units', () => HttpResponse.json([stand])),
        http.patch('/api/incidents/1/units/:eid', async ({ request, params }) => {
          const body = (await request.json()) as {
            abschnitt_id: number | null;
            erwartet?: { abschnitt_id: number | null };
          };
          einheitPatches.push({ id: Number(params.eid), body });
          if (body.erwartet && body.erwartet.abschnitt_id !== stand.abschnitt_id) {
            return HttpResponse.json(
              { error: 'zwischenzeitlich geändert', grund: 'veraltet' },
              { status: 409 },
            );
          }
          stand = { ...stand, abschnitt_id: body.abschnitt_id as number };
          return HttpResponse.json(stand);
        }),
      );
      renderPage();
      await userEvent.click(await findInTree('Nord'));
      await screen.findByText('1. Zug');
      // Ein anderer Arbeitsplatz hängt den Zug inzwischen nach Nord-Ost.
      stand = { ...stand, abschnitt_id: 7, abschnitt_name: 'Nord-Ost' } as typeof stand;

      zieheBis(griff('einheit', 10), mitte('Süd'))();

      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Zwischenzeitlich geändert');
      expect(dialog).toHaveTextContent(/Abschnitt von „1\. Zug“ inzwischen: „Nord-Ost“/);
      expect(screen.queryByText('„1. Zug“ zu „Süd“ zugeordnet')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Meine Änderung übernehmen' }));
      await waitFor(() =>
        expect(einheitPatches).toEqual([
          { id: 10, body: { abschnitt_id: 6, erwartet: { abschnitt_id: 5 } } },
          { id: 10, body: { abschnitt_id: 6 } },
        ]),
      );
      expect(await screen.findByText('„1. Zug“ zu „Süd“ zugeordnet')).toBeInTheDocument();
      messung.mockRestore();
    });

    it('Rückgängig gibt einer Einheit mit geerbtem Abschnitt ihr Erben zurück (LLH-1744)', async () => {
      const gruppe = {
        ...zug,
        id: 11,
        name: 'Gruppe Nord',
        abschnitt_id: null,
        ueber_einheit_id: 10,
      };
      const messung = messeZiele();
      const { einheitPatches } = mitPatches('einsatzleitung', [zug, gruppe]);
      renderPage();
      await userEvent.click(await findInTree('Nord'));
      await screen.findByText('über 1. Zug');

      zieheBis(griff('einheit', 11), mitte('Süd'))();
      await screen.findByText('„Gruppe Nord“ zu „Süd“ zugeordnet');
      await userEvent.click(screen.getByRole('button', { name: 'Rückgängig' }));
      await waitFor(() =>
        expect(einheitPatches).toEqual([
          // Altwert ist das gespeicherte `abschnitt_id` (geerbt = `null`), nicht der wirksame.
          { id: 11, body: { abschnitt_id: 6, erwartet: { abschnitt_id: null } } },
          { id: 11, body: { abschnitt_id: null, erwartet: { abschnitt_id: 6 } } },
        ]),
      );
      messung.mockRestore();
    });

    it('eine Einheit mit geerbtem Abschnitt lässt sich nicht auf ihn selbst ziehen (LLH-1744)', async () => {
      // Gruppe 11 ohne eigenen Abschnitt unter dem 1. Zug (Nord): sie steht in Nord „über 1. Zug“.
      const gruppe = {
        ...zug,
        id: 11,
        name: 'Gruppe Nord',
        abschnitt_id: null,
        ueber_einheit_id: 10,
      };
      const messung = messeZiele();
      const { einheitPatches } = mitPatches('einsatzleitung', [zug, gruppe]);
      renderPage();
      await userEvent.click(await findInTree('Nord'));
      expect(await screen.findByText('über 1. Zug')).toBeInTheDocument();

      const loslassen = zieheBis(griff('einheit', 11), mitte('Nord'));
      expect(
        within(screen.getByRole('tree'))
          .getByText('Nord')
          .closest('[data-lfh="gliederung-ziel"]')
          ?.getAttribute('data-ziel'),
      ).toBe('gesperrt');
      loslassen();
      await act(async () => {});
      expect(einheitPatches).toEqual([]);
      messung.mockRestore();
    });

    // Feld-CAS (LLH-1945, `frontend/AGENTS.md`, Bedien-Leitlinie Punkt 4): der Altwert ist der Stand
    // zu Beginn des Zugs. Lädt der Zwischenspeicher während des Zugs nach, bleibt er der Altwert;
    // sonst passte der Vergleich auf den fremden Stand und überschriebe ihn still.
    it('ein während des Zugs nachgeladener Stand ändert den Altwert nicht', async () => {
      const messung = messeZiele();
      const { abschnittPatches } = mitPatches();
      const { client } = renderPage();
      await screen.findByText('Nord-Ost');

      const loslassen = zieheBis(griff('abschnitt', 7), mitte('Süd'));
      // Ein anderer Arbeitsplatz hängt Nord-Ost inzwischen auf die oberste Ebene.
      // Asynchron, damit die Seite den neuen Stand vor dem Loslassen rendert.
      await act(async () => {
        client.setQueryData(einsatzKeys.abschnitte(1), [
          nord,
          { ...nordOst, ueber_abschnitt_id: null },
          sued,
        ]);
        await new Promise((r) => setTimeout(r, 20));
      });
      loslassen();

      await waitFor(() =>
        expect(abschnittPatches).toEqual([
          { id: 7, body: { ueber_abschnitt_id: 6, erwartet: { ueber_abschnitt_id: 5 } } },
        ]),
      );
      messung.mockRestore();
    });

    it('eine Einheit behält den Altwert vom Beginn des Zugs', async () => {
      const messung = messeZiele();
      const { einheitPatches } = mitPatches();
      const { client } = renderPage();
      await userEvent.click(await findInTree('Nord'));
      await screen.findByText('1. Zug');

      const loslassen = zieheBis(griff('einheit', 10), mitte('Süd'));
      await act(async () => {
        client.setQueryData(einsatzKeys.einheiten(1), [{ ...zug, abschnitt_id: 7 }]);
        await new Promise((r) => setTimeout(r, 20));
      });
      loslassen();

      await waitFor(() =>
        expect(einheitPatches).toEqual([
          { id: 10, body: { abschnitt_id: 6, erwartet: { abschnitt_id: 5 } } },
        ]),
      );
      messung.mockRestore();
    });
  });

  describe('Menü „Verschieben unter …“ · Altwert beim Öffnen', () => {
    it('ein während des offenen Dialogs nachgeladener Stand ändert den Altwert nicht', async () => {
      const { abschnittPatches } = mitPatches();
      const { client } = renderPage();
      await userEvent.click(await screen.findByText('Nord-Ost'));
      await weitereAktion('Nord-Ost', 'Verschieben unter …');
      const dialog = await screen.findByRole('dialog', { name: '„Nord-Ost“ verschieben unter …' });
      // Ein anderer Arbeitsplatz hängt Nord-Ost inzwischen unter Süd.
      act(() => {
        client.setQueryData(einsatzKeys.abschnitte(1), [
          nord,
          { ...nordOst, ueber_abschnitt_id: 6 },
          sued,
        ]);
      });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Oberste Ebene' }));

      await waitFor(() =>
        expect(abschnittPatches).toEqual([
          { id: 7, body: { ueber_abschnitt_id: null, erwartet: { ueber_abschnitt_id: 5 } } },
        ]),
      );
    });
  });

  describe('Live-Zufluss', () => {
    it('ein fremder Umhang wartet unter dem Mauszeiger im Sammelbanner, „anzeigen“ übernimmt ihn', async () => {
      mitPatches();
      const { client } = renderPage();
      await screen.findByText('Nord-Ost');
      const bereich = document.querySelector('[data-lfh="gliederung-bereich"]') as HTMLElement;
      fireEvent.pointerEnter(bereich, { pointerType: 'mouse' });
      fireEvent.pointerMove(bereich, { pointerType: 'mouse' });
      expect(await screen.findByText('Live pausiert')).toBeInTheDocument();

      // Ein anderer Arbeitsplatz hängt Nord-Ost unter Süd.
      act(() => {
        client.setQueryData(einsatzKeys.abschnitte(1), [
          nord,
          { ...nordOst, ueber_abschnitt_id: 6 },
          sued,
        ]);
      });
      expect(await screen.findByText('1 umgehängt')).toBeInTheDocument();
      expect(knoten('Nord-Ost').stelle).toBeLessThan(knoten('Süd').stelle);

      await userEvent.click(screen.getByRole('button', { name: /anzeigen/ }));
      await waitFor(() => expect(knoten('Nord-Ost').stelle).toBeGreaterThan(knoten('Süd').stelle));
    });

    it('„anzeigen“ lässt den Fokus im Bereich; wer ihn verlässt, taut die Schleuse', async () => {
      mitPatches();
      const { client } = renderPage();
      await screen.findByText('Nord-Ost');
      const bereich = document.querySelector('[data-lfh="gliederung-bereich"]') as HTMLElement;
      fireEvent.pointerEnter(bereich, { pointerType: 'mouse' });
      act(() => {
        client.setQueryData(einsatzKeys.abschnitte(1), [
          nord,
          { ...nordOst, ueber_abschnitt_id: 6 },
          sued,
        ]);
      });
      await userEvent.click(await screen.findByRole('button', { name: /anzeigen/ }));

      // Der Knopf ist weg; der Fokus fiel nicht auf <body>, die Standzeile hat ihn.
      expect(document.activeElement).toBe(document.querySelector('[data-lfh="gliederung-stand"]'));
      fireEvent.pointerLeave(bereich, { pointerType: 'mouse' });
      // Ein Ziel außerhalb des Bereichs: die Zeile „Name“ des Details (LFH-1208).
      act(() => screen.getByRole('button', { name: 'Name bearbeiten' }).focus());
      expect(await screen.findByText('Live')).toBeInTheDocument();
    });

    it('ohne Zeiger und Fokus fließt der Umhang sofort', async () => {
      mitPatches();
      const { client } = renderPage();
      await screen.findByText('Nord-Ost');
      expect(screen.getByText('Live')).toBeInTheDocument();
      act(() => {
        client.setQueryData(einsatzKeys.abschnitte(1), [
          nord,
          { ...nordOst, ueber_abschnitt_id: 6 },
          sued,
        ]);
      });
      await waitFor(() => expect(knoten('Nord-Ost').stelle).toBeGreaterThan(knoten('Süd').stelle));
    });
  });
});

describe('EinsatzabschnittePage · Feldmarke ?feld= (LLH-2432)', () => {
  const zwei = [
    {
      id: 5,
      einsatz_id: 1,
      ueber_abschnitt_id: null,
      name: 'Nord',
      leiter_id: null,
      leiter_name: null,
      bemerkung: null,
      sortier: 0,
      sprechgruppen: [],
      verbindungen: [],
    },
    {
      id: 6,
      einsatz_id: 1,
      ueber_abschnitt_id: null,
      name: 'Süd',
      leiter_id: null,
      leiter_name: null,
      bemerkung: null,
      sortier: 1,
      sprechgruppen: [],
      verbindungen: [],
    },
  ];
  function Ort() {
    return <output data-testid="ort">{useLocation().search}</output>;
  }
  function springe(query: string, rolle = 'einsatzleitung') {
    server.use(...handlers(rolle, 'aktiv', zwei));
    return renderMitProviders(
      <>
        <Ort />
        <Routes>
          <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
        </Routes>
      </>,
      { route: `/einsaetze/1/einsatzabschnitte?${query}` },
    );
  }
  const ziel = () => document.querySelector<HTMLElement>('[data-feldmarke="sprechgruppen"]');
  const geraeumt = () => waitFor(() => expect(screen.getByTestId('ort')).toHaveTextContent(/^$/));

  it('?abschnitt=&feld=sprechgruppen wählt den Abschnitt, hebt das Feld hervor und räumt beide', async () => {
    springe('abschnitt=6&feld=sprechgruppen');
    expect(await screen.findByText('Abschnitt: Süd')).toBeInTheDocument();
    await geraeumt();
    await waitFor(() => expect(ziel()).toHaveClass('feld-hervorgehoben'));
    expect(ziel()).toHaveTextContent('Sprechgruppen');
    expect(within(ziel()!).getByRole('button', { name: /Sprechgruppen eintragen/ })).toHaveFocus();
    expect(screen.queryByRole('combobox', { name: 'Sprechgruppen' })).toBeNull();
  });

  // Kalter Cache (neuer Tab, direkt geöffneter Link): die Abschnitte stehen vor dem Einsatz, die
  // Seite zeichnet bis dahin nur das Gerippe. Die Marke wartet, statt still zu verfallen.
  it('lädt der Einsatz später als die Abschnitte, wartet die Feldmarke auf das Detail', async () => {
    server.use(
      http.get('/api/incidents/1', async () => {
        await delay(300);
        return HttpResponse.json({
          ...einsatz,
          meine_rolle: 'einsatzleitung',
          meine_rechte: rechteFuer('einsatzleitung'),
          status: 'aktiv',
        });
      }),
      ...handlers('einsatzleitung', 'aktiv', zwei).slice(1),
    );
    renderMitProviders(
      <>
        <Ort />
        <Routes>
          <Route path="/einsaetze/:id/einsatzabschnitte" element={<EinsatzabschnittePage />} />
        </Routes>
      </>,
      { route: '/einsaetze/1/einsatzabschnitte?abschnitt=6&feld=sprechgruppen' },
    );
    expect(await screen.findByText('Abschnitt: Süd')).toBeInTheDocument();
    await waitFor(() => expect(ziel()).toHaveClass('feld-hervorgehoben'));
    expect(within(ziel()!).getByRole('button', { name: /Sprechgruppen eintragen/ })).toHaveFocus();
    await geraeumt();
  });

  it('ohne Schreibrecht bekommt das Feld selbst den Fokus', async () => {
    springe('abschnitt=6&feld=sprechgruppen', 'beobachter');
    await geraeumt();
    await waitFor(() => expect(ziel()).toHaveClass('feld-hervorgehoben'));
    expect(ziel()).toHaveFocus();
  });

  it('einen Abschnitt, den es nicht gibt, meldet der Hinweis wie bisher; die Feldmarke ist weg, nichts ist hervorgehoben', async () => {
    springe('abschnitt=99999&feld=sprechgruppen');
    expect(await screen.findByText('Abschnitt #99999 gibt es nicht (mehr)')).toBeInTheDocument();
    await geraeumt();
    // Im Detail steht die Vorwahl (erster Abschnitt), nicht das Ziel des Links.
    expect(await screen.findByText('Abschnitt: Nord')).toBeInTheDocument();
    expect(document.querySelector('.feld-hervorgehoben')).toBeNull();
  });

  it('wer danach einen anderen Abschnitt wählt, sieht dort keine Hervorhebung, auch nicht beim Zurückwählen', async () => {
    springe('abschnitt=6&feld=sprechgruppen');
    await waitFor(() => expect(ziel()).toHaveClass('feld-hervorgehoben'));
    const baum = screen.getByRole('tree');
    await userEvent.click(within(baum).getByText('Nord'));
    expect(await screen.findByText('Abschnitt: Nord')).toBeInTheDocument();
    expect(ziel()).not.toHaveClass('feld-hervorgehoben');
    await userEvent.click(within(baum).getByText('Süd'));
    expect(await screen.findByText('Abschnitt: Süd')).toBeInTheDocument();
    expect(ziel()).not.toHaveClass('feld-hervorgehoben');
  });

  it('?feld=sprechgruppen ohne Abschnitt wird still geräumt', async () => {
    springe('feld=sprechgruppen');
    expect(await screen.findByText('Abschnitt: Nord')).toBeInTheDocument();
    await geraeumt();
    expect(document.querySelector('.feld-hervorgehoben')).toBeNull();
  });
});

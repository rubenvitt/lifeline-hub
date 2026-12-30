import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { meHandler, server } from '../../test/server';
import { AuthProvider, useAuthOptional } from '../../auth/AuthContext';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { setzeOnline } from '../../test/utils';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../../offline/queue';
import { App as AntApp, ConfigProvider } from 'antd';
import Grundriss, {
  PLATZ_KARTE_BREITE,
  PLATZ_KARTE_HOEHE,
  platzBedienform,
  platzMenueEintraege,
} from './Grundriss';
import {
  antdAlgorithmus,
  antdKnopf,
  antdToken,
  farbenDunkel,
  type Dichte,
} from '../../theme/tokens';
import type {
  ModulFreigaben,
  Person,
  PersonDetail,
  UhsBelegung,
  UhsDetail,
  UhsPlatz,
} from '../../api/types';
import { einsatzKeys } from '../../api/queryKeys';
import { setzeMasse } from '../../test/elementMasse';
import { DEFAULT_KONVENTIONEN } from '../../anzeige/format';
import type { DragEndEvent } from '@dnd-kit/core';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { waehleMenueEintrag, warteAufMenueFokus } from '../../test/menue';
import { bestaetigeVerwerfen, dialogOhneRueckfrage } from '../../test/verwerfen';

/**
 * Der Abwurf eines Zugs, abgegriffen am `DndContext` (sonst unverändert): jsdom misst keine
 * Rechtecke, ein Zug träfe kein Ziel. So prüfen Tests, was ein Abwurf auf ein Ziel auslöst.
 */
const zug = vi.hoisted(() => ({ ende: null as ((e: DragEndEvent) => void) | null }));
vi.mock('@dnd-kit/core', async (echtImport) => {
  const echt = await echtImport<typeof import('@dnd-kit/core')>();
  const { createElement } = await import('react');
  return {
    ...echt,
    DndContext: (props: Parameters<typeof echt.DndContext>[0]) => {
      zug.ende = props.onDragEnd ?? null;
      return createElement(echt.DndContext, props);
    },
  };
});

// Diese Datei prüft den Grundriss in der Drei-Spalten-Form, alle Bereiche zugleich im Baum. Seit
// LFH-970 entscheidet die gemessene Rahmenbreite, nicht die Fensterbreite; jsdom misst 0 (Reiter).
// 1300 px liegen über dem Sockel für die Mindestfläche (1223 px, `grundrissLayout.ts`). Die
// Weiche selbst prüft `GrundrissTabs.test.tsx`.
beforeEach(() => setzeMasse('grundriss-mass', { clientWidth: 1300 }));

function person(over: Partial<Person>): Person {
  return {
    id: 1,
    einsatz_id: 1,
    registrier_nr: 42,
    status: 'betroffen',
    name: null,
    vorname: null,
    geschlecht: null,
    geburtsdatum: null,
    alter_geschaetzt: null,
    herkunft_adresse: null,
    antreff_ort: null,
    melder_kontakt: null,
    notiz: null,
    erfasst_at: 'x',
    erfasst_von: 1,
    geaendert_at: 'x',
    geaendert_von: 1,
    storniert_at: null,
    versorgung: 'offen',
    aktuelle_sichtung: null,
    aktuelle_sichtung_at: null,
    aktueller_verbleib: null,
    aktuelle_uhs_id: null,
    aktueller_platz_id: null,
    ...over,
  };
}

function platz(over: Partial<UhsPlatz>): UhsPlatz {
  return {
    id: 10,
    uhs_id: 1,
    typ: 'bett',
    bezeichnung: 'Bett 1',
    pos_x: 10,
    pos_y: 10,
    verfuegbarkeit: 'frei',
    reserviert_fuer_person_id: null,
    storniert_at: null,
    ...over,
  };
}

function uhsDetail(over: Partial<UhsDetail>): UhsDetail {
  return {
    id: 1,
    einsatz_id: 1,
    abschnitt_id: null,
    typ: 'behandlungsplatz',
    bezeichnung: 'BHP 50',
    standort: null,
    notiz: null,
    lat: null,
    lon: null,
    status: 'aktiv',
    erfasst_at: 'x',
    erfasst_von: 1,
    geaendert_at: 'x',
    geaendert_von: 1,
    storniert_at: null,
    staerke: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    kraefte: [],
    plaetze: [],
    belegungen: [],
    material: [],
    ...over,
  };
}

/** Zeigt, dass die Sitzung geladen ist (Besitzer der Offline-Warteschlange). */
function AuthSonde() {
  return useAuthOptional()?.benutzer ? <span data-testid="angemeldet" /> : null;
}

/**
 * Rendert mit dem App-Theme der gewählten Dichtestufe: die Platzkarte liest ihre Bedienform aus den
 * Tokens (`platzBedienform`), antds Vorgaben ohne Theme ergäben einen Zustand, den die App in
 * `kompakt` nie hat.
 */
/** Ein Austritt aus der UHS 1 (Beginn von „Unterwegs“, LLH-1332). */
function austrittVon(personId: number, zeitpunkt_at: string, id = 1): UhsBelegung {
  return {
    id,
    einsatz_id: 1,
    person_id: personId,
    uhs_id: 1,
    platz_id: null,
    art: 'austritt',
    notiz: null,
    zeitpunkt_at,
    erfasst_von: 1,
  };
}

function renderGrundriss(
  uhs: UhsDetail,
  personen: Person[],
  schreibgeschuetzt = false,
  dichte: Dichte = 'kompakt',
  /** Nachtbetrieb mit antds dunklem Algorithmus; ohne ihn liest `useRollen` das Thema als hell. */
  nacht = false,
  platzBearbeitbar = true,
  /** Mit angemeldetem Benutzer: Besitzer der Offline-Warteschlange (LLH-1138). */
  angemeldet = false,
  /**
   * Modulfreigaben im Cache, wie sie der Einsatzrahmen vorab lädt: die Personen fragt der
   * Grundriss erst mit bekannter Freigabe ab (LLH-2247), und ein Klick vor ihnen träfe leere Listen.
   */
  freigaben: ModulFreigaben | null = freigabenFixture(),
  /** Ohne Schreibrecht in Personen (LLH-2282): Belegen gesperrt, die Plätze bleiben bedienbar. */
  belegungGesperrt = false,
) {
  server.use(
    http.get('/api/incidents/1/persons', () => HttpResponse.json(personen)),
    // Die gemeinsame Verbleib-Maske (LLH-1332) liest Rettungsmittel und Betreuungsstellen.
    http.get('/api/incidents/1/persons/hospitals', () => HttpResponse.json([])),
    http.get('/api/incidents/1/persons/transport-means', () =>
      HttpResponse.json({ im_einsatz: [], bisher: [], stamm: [] }),
    ),
    http.get('/api/incidents/1/care', () => HttpResponse.json({ stellen: [] })),
  );
  if (angemeldet) server.use(meHandler(benutzerFixture()));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  // `null`: die Freigaben scheitern (500), nichts liegt vorab im Cache.
  if (freigaben) qc.setQueryData(einsatzKeys.modulFreigaben(1), freigaben);
  server.use(
    http.get('/api/incidents/1/module-access', () =>
      freigaben
        ? HttpResponse.json(freigaben)
        : HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
    ),
  );
  const baum = (u: UhsDetail) => (
    // MemoryRouter: der Detail-Drawer nutzt useNavigate.
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <ConfigProvider
          theme={{
            token: antdToken(farbenDunkel, dichte),
            ...(nacht ? { algorithm: antdAlgorithmus(true) } : {}),
          }}
        >
          <AntApp>
            {angemeldet ? (
              <AuthProvider>
                <AuthSonde />
                <Grundriss
                  einsatzId={1}
                  uhs={u}
                  schreibgeschuetzt={schreibgeschuetzt}
                  platzBearbeitbar={platzBearbeitbar}
                  belegungGesperrt={belegungGesperrt}
                />
              </AuthProvider>
            ) : (
              <Grundriss
                einsatzId={1}
                uhs={u}
                schreibgeschuetzt={schreibgeschuetzt}
                platzBearbeitbar={platzBearbeitbar}
                belegungGesperrt={belegungGesperrt}
              />
            )}
          </AntApp>
        </ConfigProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  const ergebnis = render(baum(uhs));
  /** Neuer Serverstand derselben UHS (Live-Ereignis). */
  const neu = (u: UhsDetail) => ergebnis.rerender(baum(u));
  return { ...ergebnis, client: qc, neu };
}

describe('Grundriss – ohne Freigabe Personen (LLH-2247)', () => {
  it('fragt keine Personen ab und nennt in den Listen den Grund statt „leer“', async () => {
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    const ohnePersonen = freigabenFixture({ personen: { zugriff: false } });
    const { client } = renderGrundriss(uhs, [], false, 'kompakt', false, true, false, ohnePersonen);
    // Wartebereich, „Noch nicht aufgenommen“ und „Unterwegs“: der Grund, keine leere Liste.
    expect(await screen.findAllByText('nicht freigegeben')).toHaveLength(3);
    expect(screen.queryByText('leer')).not.toBeInTheDocument();
    expect(screen.getByText('Bett 1')).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const stand = client.getQueryState(einsatzKeys.personen(1));
    expect(stand?.fetchStatus ?? 'idle').toBe('idle');
    expect(stand?.dataUpdateCount ?? 0).toBe(0);
  });
});

describe('Grundriss – gescheiterte Freigaben (LLH-2247, Review)', () => {
  it('nennt in den Listen „nicht geladen“ statt „leer“', async () => {
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [], false, 'kompakt', false, true, false, null);
    expect(await screen.findAllByText('nicht geladen')).toHaveLength(3);
    expect(screen.queryByText('leer')).not.toBeInTheDocument();
  });
});

describe('Grundriss – Belegt-Anzeige (LFH-18)', () => {
  it('zeigt einen Platz als belegt, sobald eine Person darauf zugewiesen ist', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p]);
    // Person-Tag bestätigt, dass die Belegung geladen ist …
    expect(await screen.findByText(/R-007/)).toBeInTheDocument();
    // … und der Platz muss als belegt gekennzeichnet sein.
    expect(screen.getByText('belegt')).toBeInTheDocument();
    // Ein belegter „freier" Platz ist nicht mehr frei: „belegt" ist der einzige Status.
    expect(screen.queryByText('frei')).not.toBeInTheDocument();
  });

  it('zeigt bei belegtem, NICHT-freiem Platz beide Status (z. B. defekt + belegt)', async () => {
    // Nur „frei" widerspricht „belegt"; defekt/gesperrt/… bleiben auch bei Belegung informativ.
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'defekt' })],
    });
    renderGrundriss(uhs, [p]);
    expect(await screen.findByText('belegt')).toBeInTheDocument();
    expect(screen.getByText('defekt')).toBeInTheDocument();
  });

  it('zeigt einen unbelegten Platz NICHT als belegt', async () => {
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, []);
    expect(await screen.findByText('Bett 1')).toBeInTheDocument();
    expect(screen.queryByText('belegt')).not.toBeInTheDocument();
    // Unbelegt → Verfügbarkeit „frei" bleibt sichtbar.
    expect(screen.getByText('frei')).toBeInTheDocument();
  });
});

describe('Grundriss – Zurückweisen (LFH-17)', () => {
  it('weist eine belegte Person über das Aktionsmenü als Austritt zurück', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    let body: { art?: string } | null = null;
    server.use(
      http.post('/api/incidents/1/persons/7/uhs-occupancy', async ({ request }) => {
        body = (await request.json()) as { art?: string };
        return HttpResponse.json({
          id: 1,
          einsatz_id: 1,
          person_id: 7,
          uhs_id: 1,
          platz_id: null,
          art: 'austritt',
          notiz: null,
          zeitpunkt_at: 'x',
          erfasst_von: 1,
        });
      }),
    );
    renderGrundriss(uhs, [p]);
    await userEvent.click(await screen.findByRole('button', { name: 'zurückweisen' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.art).toBe('austritt');
  });

  it('„Rückgängig“ nach „zurückweisen“ nimmt diesen Austritt zurück; Ablehnung über der Fläche (LLH-1924)', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    const zurueck: string[] = [];
    server.use(
      http.post('/api/incidents/1/persons/7/uhs-occupancy', () =>
        HttpResponse.json({
          id: 41,
          einsatz_id: 1,
          person_id: 7,
          uhs_id: 1,
          platz_id: null,
          art: 'austritt',
          notiz: null,
          zeitpunkt_at: 'x',
          erfasst_von: 1,
        }),
      ),
      http.post('/api/incidents/1/persons/7/uhs-occupancy/:bid/undo', ({ params }) => {
        zurueck.push(String(params.bid));
        return HttpResponse.json(
          { error: 'Das Austragen liegt mehr als 10 Minuten zurück' },
          { status: 409 },
        );
      }),
    );
    renderGrundriss(uhs, [p]);
    await userEvent.click(await screen.findByRole('button', { name: 'zurückweisen' }));
    const hinweis = (await screen.findByText('R-007 zurückgewiesen')).closest(
      '.ant-message-notice',
    ) as HTMLElement;
    await userEvent.click(within(hinweis).getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(zurueck).toEqual(['41']));
    expect(
      await screen.findByText(/Das Austragen liegt mehr als 10 Minuten zurück/),
    ).toBeInTheDocument();
  });

  it('zeigt keine Patientenaktionen für unbelegte Plätze', async () => {
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, []);
    await screen.findByText('Bett 1');
    expect(screen.queryByRole('button', { name: 'zurückweisen' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    ).not.toBeInTheDocument();
  });
});

describe('Grundriss – Verbleib / Entlassung erfassen (LFH-17)', () => {
  it('erfasst Transport (Default-Art) über den Platz-Button + Modal', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    let body: {
      art?: string;
      ziel?: string | null;
      transportmittel?: string | null;
      status?: string | null;
    } | null = null;
    server.use(
      http.post('/api/incidents/1/persons/7/whereabouts', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({
          id: 1,
          einsatz_id: 1,
          person_id: 7,
          art: 'transport',
          transportmittel: 'RTW',
          ziel: 'KH Mitte',
          status: 'abtransportiert',
          notiz: null,
          zeitpunkt_at: 'x',
          erfasst_von: 1,
        });
      }),
    );
    renderGrundriss(uhs, [p]);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    );
    // Abschluss-Screen: Art ist mit Transport vorbelegt → nur Rettungsmittel + Ziel erfassen.
    await userEvent.type(await screen.findByRole('combobox', { name: /Rettungsmittel/ }), 'RTW');
    // Enter im Ziel muss die native Formularübermittlung auslösen.
    await userEvent.type(await screen.findByRole('combobox', { name: /Ziel/ }), 'KH Mitte{Enter}');
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.art).toBe('transport');
    expect(body!.status).toBe('abtransportiert');
    expect(body!.ziel).toBe('KH Mitte');
    expect(body!.transportmittel).toBe('RTW');
    expect(body).toMatchObject({ transport_durch: 'fremd' });
  });

  it('erfasst eine Entlassung vor Ort (Art umgestellt) ohne abtransportiert-Status', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    let body: { art?: string; status?: string | null } | null = null;
    server.use(
      http.post('/api/incidents/1/persons/7/whereabouts', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({
          id: 1,
          einsatz_id: 1,
          person_id: 7,
          art: 'entlassung',
          transportmittel: null,
          ziel: null,
          status: null,
          notiz: null,
          zeitpunkt_at: 'x',
          erfasst_von: 1,
        });
      }),
    );
    renderGrundriss(uhs, [p]);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    );
    // Art von Transport auf „Entlassung vor Ort" umstellen.
    await userEvent.click(await screen.findByRole('combobox', { name: 'Art' }));
    await userEvent.click(await screen.findByText('Entlassung vor Ort'));
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.art).toBe('entlassung');
    // status=abtransportiert NUR bei Transport → sonst null (Spiegel der Patienten-Ansicht).
    expect(body!.status).toBeNull();
  });

  it('setzt den Fokus beim Öffnen auf „Rettungsmittel“, nicht auf das vorbelegte „Art"', async () => {
    // Die Art ist mit Transport vorbelegt; das Rettungsmittel trägt die Fokusmarke der
    // Erfassungshülle (LLH-1332, gemeinsame Verbleib-Maske).
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p]);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    );
    const feld = await screen.findByRole('combobox', { name: /Rettungsmittel/ });
    await waitFor(() => expect(feld).toHaveFocus());
    // „Art" bleibt trotz der Umsortierung sichtbar und bedienbar.
    expect(screen.getByRole('combobox', { name: 'Art' })).toBeEnabled();
  });

  it('lässt Dialog und Eingaben stehen, wenn das Speichern scheitert', async () => {
    // Die Hülle leert erst nach erfolgreichem Speichern — das setzt `mutateAsync` in `onErfassen`
    // voraus, sonst wäre der Wortlaut trotz Fehler weg.
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    server.use(
      http.post('/api/incidents/1/persons/7/whereabouts', () =>
        HttpResponse.json({ error: 'Verbleib abgelehnt' }, { status: 500 }),
      ),
    );
    renderGrundriss(uhs, [p]);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    );
    await userEvent.type(await screen.findByRole('combobox', { name: /Rettungsmittel/ }), 'RTW');
    await userEvent.type(await screen.findByRole('combobox', { name: /Ziel/ }), 'KH Mitte');
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    expect(await screen.findByText('Verbleib abgelehnt')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Ziel/ })).toHaveValue('KH Mitte');
  });

  // Zurückgesetzt wird auf jedem Weg hinaus; hier gepinnt ist der Abbrechen-Knopf.
  it('leert den Dialog nach dem Abbrechen per Knopf (auch die Vorbelegung ist wieder da)', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p]);
    const oeffnen = await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' });
    await userEvent.click(oeffnen);
    await userEvent.type(await screen.findByRole('combobox', { name: /Ziel/ }), 'KH Mitte');
    await userEvent.click(await screen.findByRole('combobox', { name: 'Art' }));
    await userEvent.click(await screen.findByText('Entlassung vor Ort'));

    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();

    await userEvent.click(oeffnen);
    expect(await screen.findByRole('combobox', { name: /Ziel/ })).toHaveValue('');
    // antd v6 trägt den gewählten Eintrag als `title` am Select-Inhalt — das Eingabefeld der
    // Combobox ist immer leer.
    const dialog = dialogOhneRueckfrage();
    expect(within(dialog).getByTitle('Transport')).toBeInTheDocument();
    expect(within(dialog).queryByTitle('Entlassung vor Ort')).not.toBeInTheDocument();
  });
});

describe('Grundriss – Verbleib ohne Netz (LLH-1138, design.md D8)', () => {
  it('merkt den Transport vor, quittiert „Offline vorgemerkt“ und schließt den Dialog', async () => {
    await queueLeerenFuerTests();
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    const gesendet: unknown[] = [];
    server.use(
      http.post('/api/incidents/1/persons/7/whereabouts', async ({ request }) => {
        gesendet.push(await request.json());
        return HttpResponse.json({}, { status: 201 });
      }),
    );
    renderGrundriss(uhs, [p], false, 'kompakt', false, true, true);
    await screen.findByTestId('angemeldet');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    );
    setzeOnline(false);
    onTestFinished(() => setzeOnline(true));
    await userEvent.type(await screen.findByRole('combobox', { name: /Rettungsmittel/ }), 'RTW');
    await userEvent.type(await screen.findByRole('combobox', { name: /Ziel/ }), 'KH Mitte{Enter}');

    expect(await screen.findByText('Offline vorgemerkt: Verbleib R-007')).toBeInTheDocument();
    // Geschlossen: jsdom beendet antds Ausblendung nicht, der Dialog steht im Ausgang.
    await waitFor(() =>
      expect(screen.queryByRole('dialog')?.className ?? 'weg').toMatch(/zoom-leave|weg/),
    );
    expect(gesendet).toEqual([]);
    expect((await schreibaktionenLaden(benutzerFixture().id, 1)).map((z) => z.aktion)).toEqual([
      expect.objectContaining({
        art: 'verbleib',
        person_id: 7,
        bezeichnung: 'R-007',
        daten: expect.objectContaining({
          art: 'transport',
          ziel: 'KH Mitte',
          status: 'abtransportiert',
          zeitpunkt_at: expect.any(String),
        }),
      }),
    ]);
  });
});

describe('Grundriss – vorgemerkter Verbleib am Ort (LLH-1138, `frontend/src/offline/AGENTS.md`)', () => {
  it('zeigt „Offline vorgemerkt“ am Platz, solange der Verbleib in der Warteschlange steht', async () => {
    await queueLeerenFuerTests();
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p], false, 'kompakt', false, true, true);
    await screen.findByTestId('angemeldet');
    const karte = (await screen.findByText('Bett 1')).closest(
      '[data-testid="platz-karte"]',
    ) as HTMLElement;
    expect(within(karte).queryByText('Offline vorgemerkt')).toBeNull();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    );
    setzeOnline(false);
    onTestFinished(() => setzeOnline(true));
    await userEvent.type(await screen.findByRole('combobox', { name: /Rettungsmittel/ }), 'RTW');
    await userEvent.type(await screen.findByRole('combobox', { name: /Ziel/ }), 'KH Mitte{Enter}');
    // Nicht nur die flüchtige Meldung: der Platz selbst sagt es, sonst erfasst jemand doppelt.
    expect(await within(karte).findByText('Offline vorgemerkt')).toBeInTheDocument();
  });

  it('zeigt „Offline vorgemerkt“ an der Person im Wartebereich', async () => {
    await queueLeerenFuerTests();
    const p = person({ id: 8, registrier_nr: 8, aktuelle_uhs_id: 1, aktueller_platz_id: null });
    renderGrundriss(uhsDetail({ plaetze: [] }), [p], false, 'kompakt', false, true, true);
    await screen.findByTestId('angemeldet');
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Verbleib / Entlassung erfassen — R-008 · unbekannt',
      }),
    );
    setzeOnline(false);
    onTestFinished(() => setzeOnline(true));
    await userEvent.type(await screen.findByRole('combobox', { name: /Rettungsmittel/ }), 'RTW');
    await userEvent.type(await screen.findByRole('combobox', { name: /Ziel/ }), 'KH Mitte{Enter}');
    const zeile = screen
      .getAllByTestId('personen-zeile')
      .find((z) => z.textContent?.includes('R-008')) as HTMLElement;
    expect(await within(zeile).findByText('Offline vorgemerkt')).toBeInTheDocument();
  });
});

describe('Grundriss – gespielte Patienten (LLH-2719)', () => {
  it('zeigt die Marke „gespielt“ am Platz statt „belegt“ und an der Person im Wartebereich', async () => {
    const aufPlatz = person({
      id: 7,
      registrier_nr: 7,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: 10,
      played_by: 'UHS 1',
    });
    const wartend = person({
      id: 8,
      registrier_nr: 8,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: null,
      played_by: 'UHS 1',
    });
    const echt = person({ id: 9, registrier_nr: 9, aktuelle_uhs_id: 1, aktueller_platz_id: 11 });
    const uhs = uhsDetail({
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' }), platz({ id: 11, bezeichnung: 'Bett 2' })],
    });
    renderGrundriss(uhs, [aufPlatz, wartend, echt]);
    const karte = (await screen.findByText('Bett 1')).closest(
      '[data-testid="platz-karte"]',
    ) as HTMLElement;
    expect(await within(karte).findByText('gespielt · UHS 1')).toBeInTheDocument();
    expect(within(karte).queryByText('belegt')).toBeNull();
    expect(karte.querySelector('[data-lfh="personenkarte"]')).toHaveAttribute(
      'title',
      'R-007 · unbekannt · gespielt · UHS 1',
    );
    const zweite = screen.getByText('Bett 2').closest('[data-testid="platz-karte"]') as HTMLElement;
    expect(within(zweite).getByText('belegt')).toBeInTheDocument();
    expect(within(zweite).queryByText(/gespielt/)).toBeNull();
    const zeile = screen
      .getAllByTestId('personen-zeile')
      .find((z) => z.textContent?.includes('R-008')) as HTMLElement;
    expect(within(zeile).getByText('gespielt · UHS 1')).toBeInTheDocument();
  });
});

describe('Grundriss – Plätze nach Typ anlegen (LFH-16)', () => {
  it('legt über Typ + Menge mehrere Plätze an (Bulk, ohne Namensvergabe)', async () => {
    const uhs = uhsDetail({ plaetze: [], status: 'geplant' });
    let body: { typ?: string; menge?: number } | null = null;
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/bulk', async ({ request }) => {
        body = (await request.json()) as { typ?: string; menge?: number };
        return HttpResponse.json([]);
      }),
    );
    renderGrundriss(uhs, []);
    await userEvent.click(screen.getByRole('button', { name: 'Plätze anlegen' }));
    const menge = await screen.findByRole('spinbutton', { name: 'Menge' });
    await userEvent.clear(menge);
    await userEvent.type(menge, '3');
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toEqual({ typ: 'bett', menge: 3 });
  });

  it('überträgt den im Select gewählten Typ', async () => {
    const uhs = uhsDetail({ plaetze: [], status: 'geplant' });
    let body: { typ?: string; menge?: number } | null = null;
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/bulk', async ({ request }) => {
        body = (await request.json()) as { typ?: string; menge?: number };
        return HttpResponse.json([]);
      }),
    );
    renderGrundriss(uhs, []);
    await userEvent.click(screen.getByRole('button', { name: 'Plätze anlegen' }));
    await userEvent.click(await screen.findByRole('combobox', { name: 'Platz-Typ' }));
    await userEvent.click(await screen.findByText('Intensivplatz'));
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.typ).toBe('intensivplatz');
  });
});

describe('Grundriss – Leerzustand ohne Plätze (LFH-1078)', () => {
  it('geplant: „Keine Plätze", der Weg steht als „Plätze anlegen" im Kopf', async () => {
    renderGrundriss(uhsDetail({ plaetze: [], status: 'geplant' }), []);
    expect(await screen.findByText('Keine Plätze')).toBeInTheDocument();
    expect(screen.queryByText(/Lege Plätze/)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Plätze anlegen' })).toHaveLength(1);
  });

  it('schreibgeschützt: derselbe Zustand, kein Knopf', async () => {
    renderGrundriss(uhsDetail({ plaetze: [], status: 'aktiv' }), [], true);
    expect(await screen.findByText('Keine Plätze')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Plätze anlegen' })).toBeNull();
  });
});

describe('Grundriss – Spalten-Fluss (LFH-58)', () => {
  it('zeigt aus DIESER UHS im Eigentransport abgefahrene Personen in „Unterwegs“', async () => {
    const p = person({
      id: 9,
      registrier_nr: 9,
      aktuelle_uhs_id: null,
      aktueller_verbleib: 'Eigentransport 1/83-1 → KH Mitte',
      versorgung: 'unterwegs',
    });
    const austritt: UhsBelegung = {
      id: 1,
      einsatz_id: 1,
      person_id: 9,
      uhs_id: 1,
      platz_id: null,
      art: 'austritt',
      notiz: null,
      zeitpunkt_at: 'x',
      erfasst_von: 1,
    };
    const uhs = uhsDetail({ belegungen: [austritt] });
    renderGrundriss(uhs, [p]);
    expect(await screen.findByText('Unterwegs')).toBeInTheDocument();
    expect(await screen.findByText('Eigentransport 1/83-1 → KH Mitte')).toBeInTheDocument();
    // Auto-Austritt leert aktuelle_uhs_id → keine Doppelanzeige unter „Noch nicht aufgenommen".
    expect(screen.getAllByText(/R-009/)).toHaveLength(1);
  });

  it('ein an ein fremdes Rettungsmittel übergebener Patient steht nicht in „Unterwegs“ (LLH-1332)', async () => {
    const p = person({
      id: 9,
      registrier_nr: 9,
      aktuelle_uhs_id: null,
      aktueller_verbleib: 'Transport → KH Mitte',
      versorgung: 'abgeschlossen',
    });
    const uhs = uhsDetail({
      belegungen: [austrittVon(9, '2026-10-18 08:00:00')],
    });
    renderGrundriss(uhs, [p]);
    expect(await screen.findByText('Unterwegs')).toBeInTheDocument();
    expect(screen.queryByText(/R-009/)).toBeNull();
  });

  it('„Übergabe quittieren“ aus „Unterwegs“ sendet die Übergabe (LLH-1332)', async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post('/api/incidents/1/persons/9/whereabouts', async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ id: 2, person_id: 9 }, { status: 201 });
      }),
    );
    const p = person({
      id: 9,
      registrier_nr: 9,
      aktuelle_uhs_id: null,
      aktueller_verbleib: 'Eigentransport 1/83-1 → KH Mitte',
      aktuelles_verbleib_ziel: 'KH Mitte',
      aktuelles_einsatz_fahrzeug_id: 4,
      versorgung: 'unterwegs',
    });
    const uhs = uhsDetail({
      belegungen: [austrittVon(9, '2026-10-18 08:00:00')],
    });
    renderGrundriss(uhs, [p]);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Übergabe quittieren — R-009 · unbekannt' }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Übergabe quittieren' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toMatchObject({
      art: 'transport',
      transport_durch: 'eigen',
      einsatz_fahrzeug_id: 4,
      status: 'uebergeben',
      ziel: 'KH Mitte',
    });
  });

  it('ab 60 Minuten unterwegs trägt die Zeile „Übergabe offen“ (LLH-1332)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-10-18T09:05:00Z'));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const lang = person({
      id: 9,
      registrier_nr: 9,
      aktuelle_uhs_id: null,
      versorgung: 'unterwegs',
    });
    const kurz = person({
      id: 8,
      registrier_nr: 8,
      aktuelle_uhs_id: null,
      versorgung: 'unterwegs',
    });
    const uhs = uhsDetail({
      belegungen: [austrittVon(9, '2026-10-18 08:00:00'), austrittVon(8, '2026-10-18 08:50:00', 2)],
    });
    renderGrundriss(uhs, [lang, kurz]);
    const zeilen = await screen.findAllByTestId('unterwegs-zeile');
    const zeileVon = (nr: string) => zeilen.find((z) => z.textContent?.includes(nr))!;
    expect(within(zeileVon('R-009')).getByText('Übergabe offen')).toBeInTheDocument();
    expect(within(zeileVon('R-008')).queryByText('Übergabe offen')).toBeNull();
  });

  it('zeigt noch nicht aufgenommene Personen in der linken Spalte', async () => {
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    renderGrundriss(uhsDetail({}), [p]);
    expect(await screen.findByText('Noch nicht aufgenommen')).toBeInTheDocument();
    expect(await screen.findByText(/R-005/)).toBeInTheDocument();
  });
});

describe('Grundriss – Platz-Aktion kontextabhängig (LFH-58)', () => {
  it('versteckt „Plätze anlegen" bei aktiver UHS hinter „Plätze bearbeiten"', async () => {
    renderGrundriss(uhsDetail({ status: 'aktiv' }), []);
    // Aktiv: Anlegen ist NICHT sofort sichtbar, nur der sekundäre Bearbeiten-Umschalter.
    const toggle = await screen.findByRole('button', { name: 'Plätze bearbeiten' });
    expect(screen.queryByRole('button', { name: 'Plätze anlegen' })).not.toBeInTheDocument();
    // Nach Klick erscheint die Anlegen-Aktion.
    await userEvent.click(toggle);
    expect(await screen.findByRole('button', { name: 'Plätze anlegen' })).toBeInTheDocument();
  });
});

describe('Grundriss – Platz-Verfügbarkeit ohne Edit-Modus (LFH-17)', () => {
  it('bietet die Platz-Aktionen auch im Nicht-Edit-Modus (aktive UHS)', async () => {
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, []);
    await screen.findByText('Bett 1');
    // Kein „Plätze bearbeiten" aktiviert → trotzdem Platzaktionen erreichbar.
    expect(screen.getByRole('button', { name: /Platzaktionen zu Bett 1/ })).toBeInTheDocument();
  });

  it('zeigt „als frei markieren" als direkte Primäraktion für einen Platz in Aufbereitung', async () => {
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'aufbereitung' })],
    });
    let body: { verfuegbarkeit?: string } | null = null;
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/10/availability', async ({ request }) => {
        body = (await request.json()) as { verfuegbarkeit?: string };
        return HttpResponse.json({});
      }),
    );
    renderGrundriss(uhs, []);
    await userEvent.click(await screen.findByRole('button', { name: 'als frei markieren' }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body!.verfuegbarkeit).toBe('frei');
  });

  it('zeigt KEINE „als frei markieren"-Primäraktion für einen bereits freien Platz', async () => {
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'frei' })],
    });
    renderGrundriss(uhs, []);
    await screen.findByText('Bett 1');
    expect(screen.queryByRole('button', { name: 'als frei markieren' })).not.toBeInTheDocument();
    // Das vollständige Menü bleibt aber erreichbar.
    expect(screen.getByRole('button', { name: /Platzaktionen zu Bett 1/ })).toBeInTheDocument();
  });
});

describe('Grundriss – Read-only (schreibgeschuetzt)', () => {
  it('blendet Schreibaktionen aus, wenn schreibgeschuetzt', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p], true);
    // belegter Platz ist sichtbar …
    expect(await screen.findByText('belegt')).toBeInTheDocument();
    // … aber keine Schreibaktionen.
    expect(screen.queryByRole('button', { name: 'zurückweisen' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Platzaktionen zu Bett 1/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Plätze anlegen' })).not.toBeInTheDocument();
  });
});

describe('Grundriss – ohne Schreibrecht in Personen (LLH-2282)', () => {
  // Belegen ändert den Aufenthalt einer Person: der Server fordert `personen:write`. Die Plätze
  // selbst (Verfügbarkeit) gehören der UHS und bleiben bedienbar.
  it('nimmt die Belegungswege heraus, nennt den Grund und lässt die Verfügbarkeit', async () => {
    const belegt = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const wartet = person({
      id: 8,
      registrier_nr: 8,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: null,
    });
    const uhs = uhsDetail({
      plaetze: [
        platz({ id: 10, bezeichnung: 'Bett 1' }),
        platz({ id: 11, bezeichnung: 'Bett 2', pos_x: 200 }),
      ],
    });
    renderGrundriss(
      uhs,
      [belegt, wartet],
      false,
      'kompakt',
      false,
      true,
      false,
      freigabenFixture(),
      true,
    );
    expect(await screen.findByText('belegt')).toBeInTheDocument();
    expect(screen.getByText('Belegen · ohne Schreibrecht in Betroffene')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'zurückweisen' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Platzaktionen zu Bett 2/ }));
    const menue = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    )!;
    expect(within(menue).queryByRole('menuitem', { name: /Patient zuweisen/ })).toBeNull();
    expect(
      within(menue).getByRole('menuitem', { name: /als defekt markieren/ }),
    ).toBeInTheDocument();
  });

  it('mit Schreibrecht in Personen steht kein Grund', async () => {
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, []);
    await screen.findByRole('button', { name: /Platzaktionen zu Bett 1/ });
    expect(screen.queryByText(/Belegen ·/)).not.toBeInTheDocument();
  });
});

describe('Grundriss – Platzzuweisung ohne Drag (LFH-367/B5g)', () => {
  /**
   * Das geöffnete Dropdown-Menü der Platzkarte — über das sichtbare greifen, antd lässt Portale
   * geschlossener Dropdowns stehen.
   */
  function offenesMenue(): HTMLElement {
    const offen = document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]');
    if (!offen) throw new Error('kein offenes Dropdown-Menü im Baum');
    return offen as HTMLElement;
  }

  /**
   * Wählt in der Kandidatenliste des Dialogs den Eintrag mit dieser Kennung — über die
   * Optionsgruppe, weil dieselbe Person auch in der linken Spalte steht (LLH-1135).
   */
  async function waehlePatient(kennung: RegExp) {
    const gruppe = await screen.findByRole('radiogroup', { name: 'Patient' });
    await userEvent.click(within(gruppe).getByRole('radio', { name: kennung }));
  }

  function belegungRoute(personId: number, senke: { body: unknown }) {
    return http.post(`/api/incidents/1/persons/${personId}/uhs-occupancy`, async ({ request }) => {
      senke.body = await request.json();
      return HttpResponse.json({
        id: 1,
        einsatz_id: 1,
        person_id: personId,
        uhs_id: 1,
        platz_id: 10,
        art: 'eintritt',
        notiz: null,
        zeitpunkt_at: 'x',
        erfasst_von: 1,
      });
    });
  }

  it('weist eine noch nicht aufgenommene Person per Klick auf den Platz zu (art=eintritt)', async () => {
    // Der Weg läuft ohne Drag-Ereignis. Gepinnt wird der abgeschickte Body, nicht ein Mock auf
    // useMutation — der wäre auch grün, wenn der Klickweg bloß den DragEnd-Handler auslöste.
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    const senke: { body: unknown } = { body: null };
    server.use(belegungRoute(5, senke));
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByTestId('platz-karte'));
    await waehlePatient(/R-005/);
    await userEvent.click(screen.getByRole('button', { name: 'Zuweisen' }));

    await waitFor(() => expect(senke.body).not.toBeNull());
    expect(senke.body).toEqual({ art: 'eintritt', uhs_id: 1, platz_id: 10 });
  });

  it('zeigt die Platzbelegung optimistisch und rollt eine Serverablehnung zurück', async () => {
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const anderePerson = person({ id: 6, registrier_nr: 6, aktuelle_uhs_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    let freigeben: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      freigeben = resolve;
    });
    server.use(
      http.post('/api/incidents/1/persons/5/uhs-occupancy', async () => {
        await gate;
        return HttpResponse.json({ error: 'Platz inzwischen belegt' }, { status: 409 });
      }),
    );
    const { client } = renderGrundriss(uhs, [p, anderePerson]);

    await userEvent.click(await screen.findByTestId('platz-karte'));
    await waehlePatient(/R-005/);
    await userEvent.click(screen.getByRole('button', { name: 'Zuweisen' }));

    await waitFor(() => {
      const optimistisch = client.getQueryData<Person[]>(einsatzKeys.personen(1));
      expect(optimistisch?.[0]).toMatchObject({ aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    });
    expect(screen.getByText('belegt')).toBeInTheDocument();

    // Ein Live-/Refetch-Stand, der während des Requests eintrifft, darf beim Fehler nicht durch
    // einen Snapshot der Personenliste verloren gehen.
    let refetchFreigeben: (() => void) | undefined;
    const refetchGate = new Promise<void>((resolve) => {
      refetchFreigeben = resolve;
    });
    server.use(
      http.get('/api/incidents/1/persons', async () => {
        await refetchGate;
        return HttpResponse.json([{ ...p, name: 'Extern geändert' }, anderePerson]);
      }),
    );
    act(() => {
      client.setQueryData<Person[]>(einsatzKeys.personen(1), (aktuell) =>
        aktuell?.map((eintrag) =>
          eintrag.id === 5 ? { ...eintrag, name: 'Extern geändert' } : eintrag,
        ),
      );
    });

    await act(async () => {
      freigeben?.();
    });
    await waitFor(() => {
      const zurueckgerollt = client.getQueryData<Person[]>(einsatzKeys.personen(1));
      expect(zurueckgerollt?.find((eintrag) => eintrag.id === 5)).toMatchObject({
        aktuelle_uhs_id: null,
        aktueller_platz_id: null,
      });
      expect(zurueckgerollt?.find((eintrag) => eintrag.id === 5)?.name).toBe('Extern geändert');
    });
    await act(async () => {
      refetchFreigeben?.();
    });
    expect(screen.queryByText('belegt')).not.toBeInTheDocument();
  });

  it('verlegt eine Person aus dem Wartebereich auf den Platz (art=wechsel)', async () => {
    // Zweiter Fall derselben Ableitung: wer bereits in DIESER UHS ist, wechselt.
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    const senke: { body: unknown } = { body: null };
    server.use(belegungRoute(7, senke));
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByTestId('platz-karte'));
    await waehlePatient(/R-007/);
    await userEvent.click(screen.getByRole('button', { name: 'Zuweisen' }));

    await waitFor(() => expect(senke.body).not.toBeNull());
    expect(senke.body).toEqual({ art: 'wechsel', uhs_id: 1, platz_id: 10 });
  });

  it('bietet den Zuweisungsweg auch über das Platzaktionen-Menü an', async () => {
    // Im Fükw ist das Menü der Weg zum Zuweisen, weil ein `div onClick` keinen Tastaturzugang hat
    // (`platzBedienform`, Dateikopf). Der Test fährt mit der Maus: ein antd-Dropdown mit
    // `trigger={['click']}` ist in jsdom nicht per Tastatur zu öffnen. Belegt ist, dass der Eintrag
    // existiert und den Dialog öffnet — nicht, dass eine Tastatur ihn erreicht.
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    await userEvent.click(within(offenesMenue()).getByText('Patient zuweisen'));

    expect(await screen.findByRole('radiogroup', { name: 'Patient' })).toBeInTheDocument();
  });

  it('Zeilen im Dialog „Patient zuweisen“ brechen um statt über den Rand zu laufen (LLH-1793)', async () => {
    const p = person({
      id: 5,
      registrier_nr: 5,
      aktuelle_uhs_id: null,
      name: 'Maximiliane Musterfrau-Langenberg',
      zustand: 'Schnittwunde am Unterarm, blutet stark',
    });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    await userEvent.click(within(offenesMenue()).getByText('Patient zuweisen'));
    const wahl = await screen.findByRole('radiogroup', { name: 'Patient' });
    // Zeile 1 (Kennung und Name) darf umbrechen, Zeile 2 (Wartezeit, Zustand) kürzt sich; beide
    // schrumpfen mit der Breite des Dialogs (`minWidth: 0`).
    const name = within(wahl).getByText(/Maximiliane Musterfrau-Langenberg/);
    const zeile1 = name.closest<HTMLElement>('[data-lfh="kandidat-zeile1"]')!;
    const zeile2 = within(wahl)
      .getByText('Schnittwunde am Unterarm, blutet stark')
      .closest<HTMLElement>('[data-lfh="kandidat-zeile2"]')!;
    expect(zeile1.style.whiteSpace).not.toBe('nowrap');
    expect(zeile1.style.overflowWrap).toBe('break-word');
    expect(zeile2.style.minWidth).toBe('0px');
    expect(zeile2.style.whiteSpace).toBe('nowrap');
    expect(zeile2.style.overflow).toBe('hidden');
  });

  it('der Platztitel bricht an Silbengrenzen, nicht mitten im Wort ohne Trennstrich (LLH-1793)', async () => {
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Transportbereitstellung' })],
    });
    renderGrundriss(uhs, []);
    const karte = await screen.findByTestId('platz-karte');
    // `strong` setzt antd in den Titel-Span; der Stil liegt am Span darum.
    const titel = within(karte).getByText('Transportbereitstellung').parentElement!;
    // `hyphens` und `word-break` kennt jsdom nicht; beide prüft `anzeige/wortumbruch.test.ts`.
    expect(titel.style.overflowWrap).toBe('break-word');
  });

  it('löst beim Klick auf einen Menüeintrag NICHT zusätzlich die Platzzuweisung aus', async () => {
    // Das Dropdown rendert im Portal, sein Synthetic Event steigt aber im Komponentenbaum auf und
    // erreicht den Wurzel-onClick der Karte. Mit zuweisbarer Person rendern, sonst zeigte der
    // Hinweis „Niemand wartet" und die Prüfung bliebe auch ohne Riegel grün.
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'defekt' })],
    });
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/10/availability', () => HttpResponse.json({})),
    );
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    await userEvent.click(within(offenesMenue()).getByText('als frei markieren'));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('löst beim Klick auf einen Aktions-Button NICHT zusätzlich die Platzzuweisung aus', async () => {
    // Die direkten Icon-Buttons müssen auch `click` stoppen, nicht nur `pointerdown`.
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'aufbereitung' })],
    });
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/10/availability', () => HttpResponse.json({})),
    );
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByRole('button', { name: 'als frei markieren' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reagiert nicht auf den Klick, wenn der Platz bereits belegt ist', async () => {
    // Nur unbelegte Plätze nehmen per Klick auf; ein belegter trägt eigene Klickziele. Die zweite
    // Person ist nötig: mit dem Belegenden allein wäre die Kandidatenmenge leer, und die Prüfung
    // bliebe auch ohne die `belegtVon`-Bedingung grün.
    const belegend = person({
      id: 7,
      registrier_nr: 7,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: 10,
    });
    const wartend = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [belegend, wartend]);

    await userEvent.click(await screen.findByTestId('platz-karte'));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Auch der Menü-Weg schweigt: der Eintrag steht nur an zuweisbaren Plätzen.
    await userEvent.click(screen.getByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    expect(within(offenesMenue()).queryByText('Patient zuweisen')).not.toBeInTheDocument();
  });

  it('nimmt auch einen defekten oder gesperrten Platz per Klick auf', async () => {
    // „frei" heißt unbelegt, nicht `verfuegbarkeit === 'frei'` — der Klickweg ist nicht strenger
    // als der Drag-Weg.
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'gesperrt' })],
    });
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByTestId('platz-karte'));

    expect(await screen.findByRole('radiogroup', { name: 'Patient' })).toBeInTheDocument();
  });

  it('bietet keinen Zuweisungsweg im schreibgeschützten Modus', async () => {
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p], true);

    await userEvent.click(await screen.findByTestId('platz-karte'));

    expect(screen.queryByRole('radiogroup', { name: 'Patient' })).not.toBeInTheDocument();
  });

  it('bietet keinen Zuweisungsweg im Bearbeiten-Modus (dort verschiebt der Klick Layout)', async () => {
    // Im Bearbeiten-Modus ist die Karte Drag-Source fürs Layout; ein Zuweisungsdialog stellte den
    // Klick gegen die gemeinte Geste.
    const p = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, [p]);

    await userEvent.click(await screen.findByRole('button', { name: 'Plätze bearbeiten' }));
    await userEvent.click(await screen.findByTestId('platz-karte'));

    expect(screen.queryByRole('radiogroup', { name: 'Patient' })).not.toBeInTheDocument();
  });

  it('meldet statt eines Dialogs, wenn niemand zuweisbar ist', async () => {
    // Kein Dialog mit totem Primär-Knopf.
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, []);

    await userEvent.click(await screen.findByTestId('platz-karte'));

    expect(await screen.findByText('Niemand wartet')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ohne Kandidaten steht „Patient zuweisen" im Menü gesperrt, mit Grund im Wort', async () => {
    // LFH-1078: der Grund steht sichtbar am Eintrag, nicht nur im Tooltip.
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, []);

    await userEvent.click(await screen.findByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    const eintrag = within(offenesMenue())
      .getByText('Patient zuweisen · niemand wartet')
      .closest('[role="menuitem"]');
    expect(eintrag).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('Grundriss – Berührungsbedienung: kein Scroll-Riegel (LFH-367/B5g, AK3)', () => {
  // Kein `touchAction: 'none'` auf den Draggables: alle liegen in overflow:auto-Containern, die
  // Angabe schaltete das native Scrollen ab. Der PointerSensor deckt Berührung ab. Geprüft wird der
  // Inline-Style.
  it('setzt auf der Platzkarte keine Angabe, die das Scrollen der Fläche abschaltet', async () => {
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    renderGrundriss(uhs, []);
    const karte = await screen.findByTestId('platz-karte');
    expect(karte.style.touchAction).toBe('');
  });

  it('setzt auch auf der ziehbaren Personenkarte keine solche Angabe', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: null });
    const uhs = uhsDetail({ status: 'aktiv', plaetze: [] });
    renderGrundriss(uhs, [p]);
    const tag = await screen.findByText(/R-007/);
    const traeger = tag.closest('div');
    expect(traeger).not.toBeNull();
    expect(traeger!.style.touchAction).toBe('');
  });
});

describe('Grundriss – Personenkarte im Neuentwurf (LFH-621)', () => {
  // Kein antd-`Tag`: die Karte ist eine Personenmarke, die e2e-Specs greifen sie über `data-lfh` —
  // die Abwesenheit von `[data-lfh="status"], [data-marke]` gehört zur Aussage.
  it('rendert die Karte als Personenmarke mit Mono-Nummer, nicht als antd-Tag', async () => {
    const p = person({ id: 7, registrier_nr: 7, name: 'Müller', aktuelle_uhs_id: null });
    renderGrundriss(uhsDetail({}), [p]);
    const nr = await screen.findByText('R-007');
    const karte = nr.closest('[data-lfh="personenkarte"]') as HTMLElement | null;
    expect(karte).not.toBeNull();
    expect(karte).toHaveTextContent('R-007 · Müller');
    expect(karte!.closest('[data-lfh="status"], [data-marke]')).toBeNull();
    expect(karte!.querySelector('[data-lfh="status"], [data-marke]')).toBeNull();
    expect(nr.style.fontFamily).toContain('JetBrains Mono');
    expect(nr.style.fontVariantNumeric).toBe('tabular-nums');
  });
});

describe('Grundriss – Patient-Detail-Drawer (Klick)', () => {
  function detail(p: Person): PersonDetail {
    return {
      ...p,
      sichtungen: [],
      notizen: [],
      verbleib: [],
      abgleiche: [],
      transporte: [],
      massnahmen: [],
      verletzungen: [],
      gueltige_pzc_liste: 'ost-1.1',
      anlaesse: [],
    };
  }

  it('öffnet beim Klick auf eine Wartebereichs-Karte den Detail-Drawer', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: null });
    server.use(http.get('/api/incidents/1/persons/7', () => HttpResponse.json(detail(p))));
    renderGrundriss(uhsDetail({}), [p]);
    await userEvent.click(await screen.findByText(/R-007/));
    expect(await screen.findByText('Verlauf (neueste zuerst)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vollständig öffnen' })).toBeInTheDocument();
  });

  it('öffnet den Detail-Drawer auch für eine belegte Platz-Person', async () => {
    const p = person({ id: 8, registrier_nr: 8, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({ plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
    server.use(http.get('/api/incidents/1/persons/8', () => HttpResponse.json(detail(p))));
    renderGrundriss(uhs, [p]);
    await userEvent.click(await screen.findByText(/R-008/));
    expect(await screen.findByText('Verlauf (neueste zuerst)')).toBeInTheDocument();
  });

  it('öffnet den Detail-Drawer auch im schreibgeschützten Modus (nur ansehen)', async () => {
    const p = person({ id: 9, registrier_nr: 9, aktuelle_uhs_id: null });
    server.use(http.get('/api/incidents/1/persons/9', () => HttpResponse.json(detail(p))));
    renderGrundriss(uhsDetail({}), [p], true);
    await userEvent.click(await screen.findByText(/R-009/));
    expect(await screen.findByText('Verlauf (neueste zuerst)')).toBeInTheDocument();
  });

  it('zeigt eine Fehleranzeige, wenn der Detail-Abruf scheitert (kein leerer Drawer)', async () => {
    const p = person({ id: 11, registrier_nr: 11, aktuelle_uhs_id: null });
    server.use(
      http.get('/api/incidents/1/persons/11', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    renderGrundriss(uhsDetail({}), [p]);
    await userEvent.click(await screen.findByText(/R-011/));
    expect(await screen.findByText('Person konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
  });
});

/**
 * Kartenform der Platzkarte in den Berührungsstufen: in `komfortabel` ist die Karte das einzige
 * Ziel, ein Tipp öffnet das Aktionsmenü. Die Trefffläche misst `uhs-grundriss-touch.spec.ts`.
 */
describe('Grundriss – Kartenform in den Berührungsstufen (LFH-359)', () => {
  function offenesMenue(): HTMLElement {
    const offen = document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]');
    if (!offen) throw new Error('kein offenes Dropdown-Menü im Baum');
    return offen as HTMLElement;
  }
  const keinOffenesMenue = () =>
    document.querySelector('.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]') === null;
  /**
   * „Menü zu" wird am Auslöser gelesen (`aria-expanded`): antd hängt `ant-dropdown-hidden` erst am
   * Ende der Animation an, und jsdom feuert kein `transitionend`.
   */
  const menueZu = (name = 'Aktionen zu Bett 1') =>
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-expanded', 'false');
  /**
   * Die Menüeinträge in Reihenfolge, per Teilstring greifbar (Icons bringen englische aria-label
   * mit).
   */
  const eintraege = () =>
    within(offenesMenue())
      .getAllByRole('menuitem')
      .map((e) => e.textContent ?? '');

  const unbelegt = () =>
    uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] });
  const belegtePerson = () =>
    person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
  const wartend = () => person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });

  it('trägt keine Knöpfe in der Karte, die Karte selbst ist der Auslöser', async () => {
    renderGrundriss(unbelegt(), [wartend()], false, 'komfortabel');
    const karte = await screen.findByRole('button', { name: 'Aktionen zu Bett 1' });
    expect(karte).toBe(screen.getByTestId('platz-karte'));
    expect(karte).toHaveAttribute('aria-haspopup', 'menu');
    expect(within(karte).queryAllByRole('button')).toHaveLength(0);
    // Gegenprobe: die Knöpfe der Zeilenform gibt es nirgends.
    expect(screen.queryByRole('button', { name: /Platzaktionen zu/ })).not.toBeInTheDocument();
  });

  it('öffnet beim Tipp auf einen unbelegten Platz das Menü, nicht den Zuweisungsdialog', async () => {
    renderGrundriss(unbelegt(), [wartend()], false, 'komfortabel');
    await userEvent.click(await screen.findByRole('button', { name: 'Aktionen zu Bett 1' }));
    await warteAufMenueFokus();

    expect(eintraege()[0]).toContain('Patient zuweisen');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aktionen zu Bett 1' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    // Zweiter Tipp: „Patient zuweisen" öffnet den Dialog, das Menü geht zu.
    await userEvent.click(within(offenesMenue()).getByText('Patient zuweisen'));
    expect(await screen.findByRole('radiogroup', { name: 'Patient' })).toBeInTheDocument();
    menueZu();
  });

  it('führt beim belegten Platz Verbleib oben, Rettungsmittel, Person und Rückweg, zurückweisen zuletzt', async () => {
    renderGrundriss(unbelegt(), [belegtePerson()], false, 'komfortabel');
    await userEvent.click(await screen.findByRole('button', { name: 'Aktionen zu Bett 1' }));
    await warteAufMenueFokus();

    const namen = eintraege();
    expect(namen[0]).toContain('Verbleib / Entlassung erfassen');
    // LLH-1573 (design.md D3): ohne laufende Anforderung der Sprung in die Nachforderung.
    expect(namen[1]).toContain('Rettungsmittel anfordern');
    expect(namen[2]).toContain('Person öffnen');
    expect(namen[3]).toContain('Zurück in den Wartebereich');
    expect(namen[namen.length - 1]).toContain('zurückweisen');
    // Neutral seit LLH-1924: es hat ein Rückgängig (ADR-0055).
    expect(
      within(offenesMenue()).getByRole('menuitem', { name: /zurückweisen/ }).className,
    ).not.toContain('danger');
  });

  it('zeigt das laufende Rettungsmittel am Platz und bietet keine zweite Anforderung an', async () => {
    const p = person({
      id: 7,
      registrier_nr: 7,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: 10,
      rettungsmittel: { nachforderung_id: 3, art: 'RTW', status: 'unterwegs', rufnamen: [] },
    });
    renderGrundriss(unbelegt(), [p], false, 'komfortabel');
    const karte = await screen.findByRole('button', { name: 'Aktionen zu Bett 1' });
    expect(await within(karte).findByText('RTW unterwegs')).toBeInTheDocument();
    await userEvent.click(karte);
    await warteAufMenueFokus();
    expect(eintraege().join(' ')).not.toContain('Rettungsmittel anfordern');
  });

  it('öffnet über „Person öffnen" den Detail-Drawer', async () => {
    const p = belegtePerson();
    server.use(
      http.get('/api/incidents/1/persons/7', () =>
        HttpResponse.json({
          ...p,
          sichtungen: [],
          notizen: [],
          verbleib: [],
          abgleiche: [],
          transporte: [],
          massnahmen: [],
          verletzungen: [],
          gueltige_pzc_liste: 'ost-1.1',
        }),
      ),
    );
    renderGrundriss(unbelegt(), [p], false, 'komfortabel');
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Bett 1' }),
      /Person öffnen/,
    );
    expect(await screen.findByText('Verlauf (neueste zuerst)')).toBeInTheDocument();
  });

  it('öffnet über „Verbleib / Entlassung erfassen" den Verbleib-Dialog', async () => {
    renderGrundriss(unbelegt(), [belegtePerson()], false, 'komfortabel');
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Bett 1' }),
      /Verbleib \/ Entlassung erfassen/,
    );
    expect(await screen.findByRole('combobox', { name: /Ziel/ })).toBeInTheDocument();
  });

  /**
   * Ein Tipp auf die Personenmarke ist hier kein eigener Weg: er steigt zur Karte auf und öffnet
   * das Menü (verschachtelte 24-px-Ziele verbieten die Stufen).
   */
  it('öffnet beim Tipp auf die Personenmarke das Menü, nicht direkt den Drawer', async () => {
    renderGrundriss(unbelegt(), [belegtePerson()], false, 'komfortabel');
    await userEvent.click(await screen.findByText(/R-007/));
    await warteAufMenueFokus();
    expect(eintraege()[0]).toContain('Verbleib / Entlassung erfassen');
    // Der Drawer ist ein `dialog` und stünde sofort im Baum — eine Textprüfung auf seinen erst
    // später geladenen Inhalt wäre blind.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('löst mit einer Menüwahl weder die Zuweisung aus noch öffnet es das Menü erneut', async () => {
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'frei' })],
    });
    let gesendet: unknown = null;
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/10/availability', async ({ request }) => {
        gesendet = await request.json();
        return HttpResponse.json({});
      }),
    );
    // Mit zuweisbarer Person: sonst zeigte ein fälschlich ausgelöster Zuweisungsweg nur eine
    // Meldung, und die Prüfung wäre blind.
    renderGrundriss(uhs, [wartend()], false, 'komfortabel');
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Bett 1' }),
      /als defekt markieren/,
    );

    await waitFor(() => expect(gesendet).not.toBeNull());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    menueZu();
  });

  it('öffnet das Menü mit Enter und mit der Leertaste', async () => {
    renderGrundriss(unbelegt(), [wartend()], false, 'komfortabel');
    const karte = await screen.findByRole('button', { name: 'Aktionen zu Bett 1' });
    karte.focus();
    await userEvent.keyboard('{Enter}');
    await warteAufMenueFokus();
    expect(eintraege()[0]).toContain('Patient zuweisen');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    await waitFor(() => menueZu());
    karte.focus();
    await userEvent.keyboard(' ');
    // Am Auslöser gelesen, nicht am Portal (kein `transitionend` in jsdom).
    expect(karte).toHaveAttribute('aria-expanded', 'true');
  });

  /**
   * Im Bearbeiten-Modus gehört die Leertaste dem Tastatur-Zug (dnd-kit KeyboardSensor). Das Enter,
   * das einen Zug ablegt, darf nicht zusätzlich das Menü öffnen — dnd-kit beendet den Zug an
   * `document`, der Handler an der Karte läuft vorher.
   */
  it('lässt im Bearbeiten-Modus die Leertaste dem Zug und öffnet beim Ablegen kein Menü', async () => {
    // dnd-kits KeyboardSensor ruft beim Start `scrollIntoView`, das jsdom nicht kennt.
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = () => {};
    onTestFinished(() => {
      Element.prototype.scrollIntoView = vorher;
    });
    renderGrundriss(unbelegt(), [wartend()], false, 'komfortabel');
    await userEvent.click(await screen.findByRole('button', { name: 'Plätze bearbeiten' }));
    const karte = await screen.findByRole('button', { name: 'Aktionen zu Bett 1' });
    karte.focus();
    await userEvent.keyboard(' ');
    expect(karte).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    expect(karte).toHaveAttribute('aria-expanded', 'false');
    // Gegenprobe: ohne laufenden Zug öffnet Enter auch im Bearbeiten-Modus das Menü.
    karte.focus();
    await userEvent.keyboard('{Enter}');
    expect(karte).toHaveAttribute('aria-expanded', 'true');
  });

  /**
   * Kein weiteres Klickziel verschachtelt — geprüft an einer belegten Karte, denn nur dort steckt
   * die ziehbare Personenmarke; `useDraggable` setzt `role="button"` und `tabIndex` auch bei
   * `disabled`.
   */
  it('trägt auch bei belegtem Platz kein fokussierbares Ziel in der Karte', async () => {
    renderGrundriss(unbelegt(), [belegtePerson()], false, 'komfortabel');
    const karte = await screen.findByRole('button', { name: 'Aktionen zu Bett 1' });
    await within(karte).findByText(/R-007/);
    expect(within(karte).queryAllByRole('button')).toHaveLength(0);
    expect(karte.querySelectorAll('[tabindex]:not([tabindex="-1"])')).toHaveLength(0);
    // Kinder eines benannten Knopfs sind präsentational — Belegung und Person hängen als
    // Beschreibung am Kartenknopf.
    expect(karte).toHaveAccessibleDescription(/belegt.*R-007/);
  });

  it('trägt auch ohne Schreibrecht kein fokussierbares Ziel in der belegten Karte', async () => {
    renderGrundriss(unbelegt(), [belegtePerson()], true, 'komfortabel');
    const karte = await screen.findByRole('button', { name: 'Bett 1: Person öffnen' });
    await within(karte).findByText(/R-007/);
    expect(within(karte).queryAllByRole('button')).toHaveLength(0);
    expect(karte.querySelectorAll('[tabindex]:not([tabindex="-1"])')).toHaveLength(0);
  });

  /**
   * Ein Live-Update, das die Belegung ändert, baut die Einträge um (aus „Patient zuweisen" würde
   * „Verbleib / Entlassung erfassen", dazu „zurückweisen") — unter dem Finger. Das
   * offene Menü gehört zu seinem Zustand und schließt, wenn der sich ändert.
   */
  it('schließt ein offenes Menü, wenn sich die Belegung des Platzes live ändert', async () => {
    const { client } = renderGrundriss(unbelegt(), [wartend()], false, 'komfortabel');
    const karte = await screen.findByRole('button', { name: 'Aktionen zu Bett 1' });
    await userEvent.click(karte);
    expect(karte).toHaveAttribute('aria-expanded', 'true');

    act(() => {
      client.setQueryData<Person[]>(einsatzKeys.personen(1), [
        { ...wartend(), aktuelle_uhs_id: 1, aktueller_platz_id: 10 },
      ]);
    });
    await within(karte).findByText(/R-005/);
    expect(karte).toHaveAttribute('aria-expanded', 'false');

    // Und es bleibt zu, wenn die Belegung zurückspringt (Rollback nach 409).
    act(() => {
      client.setQueryData<Person[]>(einsatzKeys.personen(1), [wartend()]);
    });
    await waitFor(() => expect(within(karte).queryByText(/R-005/)).not.toBeInTheDocument());
    expect(karte).toHaveAttribute('aria-expanded', 'false');
  });

  it('bietet im Bearbeiten-Modus Verfügbarkeiten und Löschen, aber kein Zuweisen', async () => {
    renderGrundriss(unbelegt(), [wartend()], false, 'komfortabel');
    await userEvent.click(await screen.findByRole('button', { name: 'Plätze bearbeiten' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Aktionen zu Bett 1' }));
    await warteAufMenueFokus();

    const namen = eintraege();
    expect(namen.some((n) => n.includes('Patient zuweisen'))).toBe(false);
    expect(namen.some((n) => n.includes('als defekt markieren'))).toBe(true);
    expect(namen[namen.length - 1]).toContain('Platz löschen');
  });

  it('öffnet ohne Schreibrecht beim belegten Platz direkt die Person, ohne Menü', async () => {
    const p = belegtePerson();
    server.use(
      http.get('/api/incidents/1/persons/7', () =>
        HttpResponse.json({
          ...p,
          sichtungen: [],
          notizen: [],
          verbleib: [],
          abgleiche: [],
          transporte: [],
          massnahmen: [],
          verletzungen: [],
          gueltige_pzc_liste: 'ost-1.1',
        }),
      ),
    );
    renderGrundriss(unbelegt(), [p], true, 'komfortabel');
    const karte = await screen.findByRole('button', { name: 'Bett 1: Person öffnen' });
    expect(karte).not.toHaveAttribute('aria-haspopup');
    await userEvent.click(karte);
    expect(await screen.findByText('Verlauf (neueste zuerst)')).toBeInTheDocument();
    expect(keinOffenesMenue()).toBe(true);
  });

  it('macht ohne Schreibrecht einen unbelegten Platz zu keinem Ziel', async () => {
    renderGrundriss(unbelegt(), [], true, 'komfortabel');
    const karte = await screen.findByTestId('platz-karte');
    expect(karte).not.toHaveAttribute('role');
    expect(karte).not.toHaveAttribute('tabindex');
    await userEvent.click(karte);
    expect(keinOffenesMenue()).toBe(true);
  });
});

/**
 * Bedienform der Platzkarte je Dichtestufe. Die Karte ist fest 140 × 116 px (Innenraum 124 × 100),
 * weil `raster_position` im Backend die Felder vergibt. Eine Zeile aus vier Knöpfen passt nur in
 * `kompakt` (4 × 24 + 3 × 7 = 117 ≤ 124, Höhe 24); ab `komfortabel` reißen Höhe und Breite, dort
 * wird die ganze Karte das eine Bedienziel mit Menü.
 *
 * Geprüft wird die reine Entscheidung je Stufe mit den Tokens aus `antdToken(…, stufe)` gegen
 * literale Böden — `test/utils.tsx` montiert ein nacktes `ConfigProvider`, jsdom rechnet kein
 * Layout.
 */
describe('Grundriss – Bedienform der Platzkarte je Dichtestufe (LFH-359/LFH-379)', () => {
  const tokenFuer = (stufe: Dichte) => {
    const t = antdToken(farbenDunkel, stufe)!;
    return {
      controlHeight: t.controlHeight!,
      controlHeightSM: t.controlHeightSM!,
      marginSM: t.marginSM!,
    };
  };
  /** Innenbreite der Karte: 140 − 2 × 2 Rand − 2 × 6 Polsterung. */
  const INNENBREITE = 124;

  it('trägt in kompakt die Knopfzeile mit vollem marginSM, und sie passt in die Karte', () => {
    const form = platzBedienform(tokenFuer('kompakt'));
    expect(form).toEqual({ form: 'zeile', abstand: 8 });
    // Knopfbreiten + Lücken ≤ Innenbreite. Icon-only-Knöpfe sind `controlHeightSM` breit, der Boden
    // in kompakt ist 24.
    const t = tokenFuer('kompakt');
    expect(t.controlHeightSM).toBeGreaterThanOrEqual(24);
    expect(
      4 * t.controlHeightSM + 3 * (form.form === 'zeile' ? form.abstand : 0),
    ).toBeLessThanOrEqual(INNENBREITE);
  });

  it('macht in komfortabel und Handschuh die ganze Karte zum Bedienziel', () => {
    expect(platzBedienform(tokenFuer('komfortabel'))).toEqual({ form: 'karte' });
    expect(platzBedienform(tokenFuer('handschuh'))).toEqual({ form: 'karte' });
  });

  /** Ein dichteblinder Festwert flöge erst an der Ungleichheit auf. */
  it('ist über zwei Dichtestufen ungleich, statt auf einem Festwert zu kleben', () => {
    expect(platzBedienform(tokenFuer('kompakt'))).not.toEqual(
      platzBedienform(tokenFuer('komfortabel')),
    );
  });

  /**
   * Die Lücke geht ungedeckelt ein: passt der volle `marginSM` neben „zurückweisen" nicht, gibt es
   * keine Zeile.
   */
  it('baut keine Zeile, in der die Lücke neben dem Gefahrknopf gekürzt werden müsste', () => {
    // 4 × 24 + 3 × 10 = 126 > 124.
    expect(platzBedienform({ controlHeightSM: 24, marginSM: 10 })).toEqual({
      form: 'karte',
    });
  });

  it('baut keine Zeile, deren Knöpfe höher sind als die 24-px-Aktionszeile', () => {
    // Schmal genug (4 × 26 + 3 × 2 = 110), aber 26 > 24.
    expect(platzBedienform({ controlHeightSM: 26, marginSM: 2 })).toEqual({
      form: 'karte',
    });
  });

  it('trägt als Kartenziel in jeder Stufe mindestens die volle Steuerhöhe in beiden Achsen', () => {
    // Literale Böden der Staffel: 30 / 48 / 72. Die Kartenmaße kommen aus der Komponente.
    for (const [stufe, boden] of [
      ['kompakt', 30],
      ['komfortabel', 48],
      ['handschuh', 72],
    ] as const) {
      expect(tokenFuer(stufe).controlHeight, stufe).toBe(boden);
      expect(PLATZ_KARTE_BREITE, stufe).toBeGreaterThanOrEqual(boden);
      expect(PLATZ_KARTE_HOEHE, stufe).toBeGreaterThanOrEqual(boden);
    }
  });
});

/**
 * Inhalt des Platzmenüs — eine Ableitung für beide Formen: die Zeilenform behält ihr „…"-Menü, die
 * Kartenform nimmt die Knöpfe der Zeile als Einträge mit (Primäraktion oben, Gefahr hinter dem
 * Trenner). Geprüft werden Schlüsselfolge (Trenner als „—") und Sperren.
 */
describe('Grundriss – Inhalt des Platzmenüs (LFH-359)', () => {
  const grund = {
    belegt: false,
    zuweisbar: false,
    wartebereich: false,
    bearbeitbar: false,
    belegungLaeuft: false,
  };
  type Eintrag = { key?: unknown; type?: string; disabled?: boolean; danger?: boolean } | null;
  const folge = (items: Eintrag[]) => items.map((i) => (i?.type === 'divider' ? '—' : i?.key));
  const gesperrt = (items: Eintrag[]) =>
    items.filter((i) => i?.disabled).map((i) => i?.key as string);
  const gefahr = (items: Eintrag[]) => items.filter((i) => i?.danger).map((i) => i?.key as string);
  const VERF = ['frei', 'defekt', 'aufbereitung', 'gesperrt'];

  describe('Zeilenform (kompakt) — der Bestand, gepinnt', () => {
    it('unbelegt im Betrieb: Zuweisen, Trenner, Verfügbarkeiten', () => {
      const items = platzMenueEintraege({ ...grund, form: 'zeile', zuweisbar: true });
      expect(folge(items)).toEqual(['zuweisen', '—', ...VERF]);
    });
    // Verbleib steht zusätzlich zum Symbolknopf der Zeile im Menü, mit Wort (LFH-970, U73);
    // „zurückweisen" und „Person öffnen" bleiben Knöpfe bzw. Klick auf die Marke.
    it('belegt: Verbleib und Wartebereich vor den Verfügbarkeiten, keine weiteren Patientenaktionen', () => {
      const items = platzMenueEintraege({
        ...grund,
        form: 'zeile',
        belegt: true,
        wartebereich: true,
      });
      expect(folge(items)).toEqual(['verbleib', 'wartebereich', ...VERF]);
    });
    // „Rettungsmittel anfordern“ (LLH-1573, design.md D3): nur belegt und wenn erlaubt.
    it('Rettungsmittel anfordern hinter Verbleib, beide Formen', () => {
      const lage = { ...grund, belegt: true, wartebereich: true, rettungsmittel: true };
      expect(folge(platzMenueEintraege({ ...lage, form: 'zeile' }))).toEqual([
        'verbleib',
        'rettungsmittel',
        'wartebereich',
        ...VERF,
      ]);
      expect(folge(platzMenueEintraege({ ...lage, form: 'karte' })).slice(0, 3)).toEqual([
        'verbleib',
        'rettungsmittel',
        'person',
      ]);
      expect(
        folge(platzMenueEintraege({ ...grund, form: 'zeile', rettungsmittel: true })),
      ).not.toContain('rettungsmittel');
    });
    it('belegt bei laufender Belegung: Verbleib gesperrt, nicht entfernt', () => {
      const items = platzMenueEintraege({
        ...grund,
        form: 'zeile',
        belegt: true,
        wartebereich: true,
        belegungLaeuft: true,
      });
      expect(gesperrt(items)).toEqual(['verbleib', 'wartebereich']);
    });
    it('Bearbeiten-Modus: Löschen hinter dem Trenner, als Gefahr', () => {
      const items = platzMenueEintraege({ ...grund, form: 'zeile', bearbeitbar: true });
      expect(folge(items)).toEqual([...VERF, '—', 'storno']);
      expect(gefahr(items)).toEqual(['storno']);
    });
  });

  describe('Kartenform (komfortabel/Handschuh)', () => {
    it('unbelegt: „Patient zuweisen" steht oben', () => {
      const items = platzMenueEintraege({ ...grund, form: 'karte', zuweisbar: true });
      expect(folge(items)).toEqual(['zuweisen', '—', ...VERF]);
    });

    it('belegt: Verbleib oben, dann Person und Wartebereich, zurückweisen hinter dem Trenner', () => {
      const items = platzMenueEintraege({
        ...grund,
        form: 'karte',
        belegt: true,
        wartebereich: true,
      });
      expect(folge(items)).toEqual([
        'verbleib',
        'person',
        'wartebereich',
        '—',
        ...VERF,
        '—',
        'zurueckweisen',
      ]);
      // Neutral seit LLH-1924: es hat ein Rückgängig (ADR-0055).
      expect(gefahr(items)).toEqual([]);
    });

    it('Bearbeiten-Modus, unbelegt: Verfügbarkeiten und Löschen, kein Zuweisen', () => {
      const items = platzMenueEintraege({ ...grund, form: 'karte', bearbeitbar: true });
      expect(folge(items)).toEqual([...VERF, '—', 'storno']);
    });

    it('Bearbeiten-Modus, belegt: beide Gefahraktionen im selben Block', () => {
      const items = platzMenueEintraege({
        ...grund,
        form: 'karte',
        belegt: true,
        wartebereich: true,
        bearbeitbar: true,
      });
      expect(folge(items).slice(-3)).toEqual(['—', 'zurueckweisen', 'storno']);
      expect(gefahr(items)).toEqual(['storno']);
    });

    /** Sperren statt entfernen: gesperrt ist, was eine zweite Bewegung derselben Person anstößt. */
    it('sperrt bei laufender Belegung die Bewegungen der Person, entfernt aber nichts', () => {
      const lage = { ...grund, form: 'karte' as const, belegt: true, wartebereich: true };
      const frei = platzMenueEintraege(lage);
      const laufend = platzMenueEintraege({ ...lage, belegungLaeuft: true });
      expect(folge(laufend)).toEqual(folge(frei));
      expect(gesperrt(laufend)).toEqual(['verbleib', 'wartebereich', 'zurueckweisen']);
      expect(gesperrt(frei)).toEqual([]);
    });

    it('niemand wartet: Zuweisen bleibt stehen, gesperrt, der Grund steht im Wort', () => {
      const items = platzMenueEintraege({
        ...grund,
        form: 'karte',
        zuweisbar: true,
        niemandWartet: true,
      });
      expect(folge(items)).toEqual(['zuweisen', '—', ...VERF]);
      expect(gesperrt(items)).toEqual(['zuweisen']);
      expect((items[0] as { label?: unknown }).label).toBe('Patient zuweisen · niemand wartet');
    });

    it('sperrt bei laufender Belegung auch das Zuweisen eines freien Platzes', () => {
      const items = platzMenueEintraege({
        ...grund,
        form: 'karte',
        zuweisbar: true,
        belegungLaeuft: true,
      });
      expect(gesperrt(items)).toEqual(['zuweisen']);
    });
  });
});

/**
 * Der Breitenboden der Knöpfe gilt auch in der Aktionszeile: die Zeile gibt es nur in `kompakt`,
 * und dort ist der Boden (24 px) genau das Quadrat, mit dem `platzBedienform` rechnet.
 */
describe('Grundriss – Aktionszeile mit Breitenboden (LFH-381/LFH-379)', () => {
  it('alle vier Knöpfe der Platzkarte tragen in kompakt den Boden des Kontexts', async () => {
    const p = person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'aufbereitung' })],
    });
    server.use(http.get('/api/incidents/1/persons', () => HttpResponse.json([p])));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={qc}>
          <ConfigProvider
            theme={{ token: antdToken(farbenDunkel, 'kompakt') }}
            button={antdKnopf('kompakt')}
          >
            <AntApp>
              <Grundriss einsatzId={1} uhs={uhs} schreibgeschuetzt={false} />
            </AntApp>
          </ConfigProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    await screen.findByText(/R-007/);
    const knoepfe = [
      screen.getByRole('button', { name: 'Verbleib / Entlassung erfassen' }),
      screen.getByRole('button', { name: 'zurückweisen' }),
      screen.getByRole('button', { name: 'als frei markieren' }),
      screen.getByRole('button', { name: /Platzaktionen zu Bett 1/ }),
    ];
    for (const knopf of knoepfe) {
      expect(knopf.style.minWidth, knopf.getAttribute('aria-label')!).toBe('24px');
    }
  });
});

describe('Grundriss – Platzmenü während laufender Belegung (LFH-457)', () => {
  /**
   * Zwei Plätze: „Bett 1" belegt (Ausgangspunkt der Belegungs-Mutation), „Bett 2" frei (dort wird
   * danach das Menü geöffnet).
   */
  function zweiPlaetze() {
    return uhsDetail({
      status: 'aktiv',
      plaetze: [
        platz({ id: 10, bezeichnung: 'Bett 1' }),
        platz({ id: 11, bezeichnung: 'Bett 2', pos_x: 200 }),
      ],
    });
  }

  /**
   * Belegungs-Route, deren Antwort erst auf Zuruf kommt — die Mutation bleibt so lange `pending`.
   */
  function haengendeBelegung(personId: number) {
    let freigeben: (() => void) | undefined;
    const tor = new Promise<void>((aufloesen) => {
      freigeben = aufloesen;
    });
    server.use(
      http.post(`/api/incidents/1/persons/${personId}/uhs-occupancy`, async () => {
        await tor;
        return HttpResponse.json({
          id: 1,
          einsatz_id: 1,
          person_id: personId,
          uhs_id: 1,
          platz_id: null,
          art: 'wechsel',
          notiz: null,
          zeitpunkt_at: 'x',
          erfasst_von: 1,
        });
      }),
    );
    return () => freigeben?.();
  }

  /**
   * Das zuletzt geöffnete Menü. antd markiert Portale geschlossener Dropdowns in jsdom nicht immer
   * als `hidden`, ein `querySelector` träfe das Menü des zuerst geöffneten Platzes.
   */
  function menue(): HTMLElement | null {
    const offen = document.querySelectorAll(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    );
    return (offen[offen.length - 1] as HTMLElement) ?? null;
  }

  /** Startet die Belegung über „Zurück in den Wartebereich" an Bett 1 und lässt sie laufen. */
  async function starteBelegung() {
    await userEvent.click(await screen.findByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    await userEvent.click(within(menue()!).getByText('Zurück in den Wartebereich'));
  }

  it('lässt das Platzmenü eines anderen Platzes erreichbar, während eine Belegung läuft', async () => {
    // Während einer Belegung dürfen die Menü-Auslöser nicht verschwinden: ein Portal-Overlay stirbt
    // mit seinem Auslöser, ein Klick in diesem Fenster ginge ins Leere (LFH-457).
    const belegend = person({
      id: 7,
      registrier_nr: 7,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: 10,
    });
    const freigeben = haengendeBelegung(7);
    renderGrundriss(zweiPlaetze(), [belegend]);

    await starteBelegung();

    // Die Mutation läuft noch — trotzdem ist das Menü des Nachbarplatzes erreichbar und bleibt
    // offen.
    const ausloeser = screen.getByRole('button', { name: /Platzaktionen zu Bett 2/ });
    await userEvent.click(ausloeser);
    expect(within(menue()!).getByText('als in Aufbereitung markieren')).toBeInTheDocument();

    freigeben();
  });

  it('startet während einer laufenden Belegung KEINE zweite über den Klickweg', async () => {
    // Gegenaussage: während einer laufenden Belegung darf keine zweite angestoßen werden.
    const belegend = person({
      id: 7,
      registrier_nr: 7,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: 10,
    });
    const wartend = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null });
    const freigeben = haengendeBelegung(7);
    renderGrundriss(zweiPlaetze(), [belegend, wartend]);

    await starteBelegung();

    // Wurzelklick auf den freien Nachbarplatz — kein Zuweisungsdialog.
    await userEvent.click(screen.getAllByTestId('platz-karte')[1]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // … und der Menüweg dorthin steht gesperrt da, statt zu verschwinden: ein Eintrag, der aus dem
    // offenen Menü fällt und wiederkommt, verschöbe die Liste unter dem Cursor. Geprüft wird, dass
    // er sichtbar ist und nicht auslöst.
    await userEvent.click(screen.getByRole('button', { name: /Platzaktionen zu Bett 2/ }));
    const eintrag = within(menue()!).getByRole('menuitem', { name: /Patient zuweisen/ });
    expect(eintrag).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(eintrag);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    freigeben();
  });

  it('sperrt „Zurück in den Wartebereich" an einer FREMDEN Karte, statt ihn zu entfernen', async () => {
    // Derselbe Vertrag für den Rückweg: er darf während einer Belegung an keiner belegten Karte aus
    // dem Menü fallen, auch nicht an unbeteiligten.
    const bewegt = person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });
    const fremd = person({ id: 9, registrier_nr: 9, aktuelle_uhs_id: 1, aktueller_platz_id: 11 });
    const freigeben = haengendeBelegung(5);
    renderGrundriss(zweiPlaetze(), [bewegt, fremd]);

    // Belegung an Bett 1 anstoßen (über den Rückweg dieser Karte) …
    await starteBelegung();

    // … und an der FREMDEN, weiterhin belegten Karte steht der Eintrag gesperrt da.
    await userEvent.click(screen.getByRole('button', { name: /Platzaktionen zu Bett 2/ }));
    const eintrag = within(menue()!).getByRole('menuitem', { name: /Zurück in den Wartebereich/ });
    expect(eintrag).toHaveAttribute('aria-disabled', 'true');

    freigeben();
  });

  it('sperrt die Patientenaktionen der Zielkarte, solange die Belegung läuft', async () => {
    // Das optimistische Update setzt die Person sofort auf den Zielplatz; dort erscheinen „Verbleib
    // / Entlassung erfassen" und „zurückweisen" für dieselbe Person und denselben Endpunkt wie die
    // laufende Belegung — sie müssen gesperrt sein, nicht entfernt.
    const wartend = person({
      id: 5,
      registrier_nr: 5,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: null,
    });
    const freigeben = haengendeBelegung(5);
    renderGrundriss(zweiPlaetze(), [wartend]);

    // Zuweisen über den Klickweg an Bett 1 — die Person sitzt danach optimistisch dort.
    await userEvent.click((await screen.findAllByTestId('platz-karte'))[0]);
    const gruppe = await screen.findByRole('radiogroup', { name: 'Patient' });
    await userEvent.click(within(gruppe).getByRole('radio', { name: /R-005/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Zuweisen' }));

    expect(await screen.findByRole('button', { name: 'zurückweisen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Verbleib / Entlassung erfassen' })).toBeDisabled();

    freigeben();
  });
});

describe('Grundriss – Plan als Hintergrund (LFH-999)', () => {
  const plan = (over: Partial<NonNullable<UhsDetail['plan']>> = {}): UhsDetail['plan'] => ({
    uhs_id: 1,
    mime: 'image/png',
    sha256: 'ab12',
    bild_breite: 800,
    bild_hoehe: 400,
    x: 30,
    y: 40,
    breite: 1200,
    helligkeit: 60,
    kontrast: 120,
    nacht_umkehren: true,
    hinterlegt_at: 'x',
    geaendert_at: 'x',
    ...over,
  });
  const mitPlan = (over: Partial<NonNullable<UhsDetail['plan']>> = {}) =>
    uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })],
      plan: plan(over),
    });

  function bildLiefern() {
    const abrufe: string[] = [];
    server.use(
      http.get('/api/incidents/1/uhs/1/plan/image', ({ request }) => {
        abrufe.push(request.url);
        return new HttpResponse(new Blob(['png']), { headers: { 'Content-Type': 'image/png' } });
      }),
    );
    const erzeugen = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:plan');
    onTestFinished(() => erzeugen.mockRestore());
    return abrufe;
  }
  const planBild = () => screen.findByTestId('uhs-plan');

  it('legt das Bild als erstes Kind unter die Karten, ohne Zeiger und ohne Vorlesen', async () => {
    bildLiefern();
    renderGrundriss(mitPlan(), []);
    const bild = await planBild();
    expect(bild.tagName).toBe('IMG');
    expect(bild).toHaveAttribute('src', 'blob:plan');
    expect(bild).toHaveAttribute('alt', '');
    expect(bild).toHaveAttribute('aria-hidden', 'true');
    expect(bild).toHaveAttribute('draggable', 'false');
    expect(bild).toHaveStyle({
      pointerEvents: 'none',
      position: 'absolute',
      left: '30px',
      top: '40px',
      width: '1200px',
      height: '600px',
    });
    // Erstes Kind der Fläche: die Karten liegen darüber.
    const flaeche = bild.parentElement!;
    expect(flaeche.firstElementChild).toBe(bild);
    expect(flaeche).toContainElement(screen.getByTestId('platz-karte'));
  });

  it('lädt das Bild über die Adresse mit dem sha256 und einen neuen Plan neu', async () => {
    const abrufe = bildLiefern();
    const { neu } = renderGrundriss(mitPlan(), []);
    await planBild();
    expect(abrufe.map((u) => new URL(u).search)).toEqual(['?v=ab12']);
    // Ein Live-Ereignis ohne neuen Plan lädt nichts nach.
    neu(mitPlan({ helligkeit: 80 }));
    await waitFor(() =>
      expect((screen.getByTestId('uhs-plan') as HTMLElement).style.filter).toContain('80%'),
    );
    expect(abrufe).toHaveLength(1);
    // Ein ersetzter Plan hat einen neuen sha256 und damit eine neue Adresse.
    neu(mitPlan({ sha256: 'cd34' }));
    await waitFor(() =>
      expect(abrufe.map((u) => new URL(u).search)).toEqual(['?v=ab12', '?v=cd34']),
    );
  });

  it('lässt die Fläche auf den Plan wachsen', async () => {
    bildLiefern();
    renderGrundriss(mitPlan(), []);
    const flaeche = (await planBild()).parentElement!;
    // 30 + 1200 und 40 + 1200 × 400 / 800.
    expect(flaeche).toHaveStyle({ width: '1230px', height: '640px' });
  });

  it('kehrt im dunklen Thema zuerst um und dimmt dann', async () => {
    bildLiefern();
    renderGrundriss(mitPlan(), [], false, 'kompakt', true);
    expect((await planBild()).style.filter).toBe(
      'invert(1) hue-rotate(180deg) brightness(60%) contrast(120%)',
    );
  });

  it('kehrt im dunklen Thema nicht um, wenn der Plan es abschaltet', async () => {
    bildLiefern();
    renderGrundriss(mitPlan({ nacht_umkehren: false }), [], false, 'kompakt', true);
    expect((await planBild()).style.filter).toBe('brightness(60%) contrast(120%)');
  });

  it('dimmt im hellen Thema nur', async () => {
    bildLiefern();
    renderGrundriss(mitPlan(), []);
    expect((await planBild()).style.filter).toBe('brightness(60%) contrast(120%)');
  });

  it('lässt die Platzkarte deckend und in ihrer Größe', async () => {
    bildLiefern();
    renderGrundriss(mitPlan(), []);
    await planBild();
    const karte = screen.getByTestId('platz-karte');
    expect(karte).toHaveStyle({
      width: `${PLATZ_KARTE_BREITE}px`,
      height: `${PLATZ_KARTE_HOEHE}px`,
    });
    expect(karte.style.background).not.toBe('');
    expect(karte.style.background).not.toMatch(/transparent|rgba\([^)]*,\s*0(\.\d+)?\)/);
  });

  it('zeigt ohne Plan kein Bild und fragt keins ab', async () => {
    const abrufe = bildLiefern();
    renderGrundriss(uhsDetail({ status: 'aktiv', plaetze: [platz({})] }), []);
    await screen.findByTestId('platz-karte');
    expect(screen.queryByTestId('uhs-plan')).not.toBeInTheDocument();
    expect(abrufe).toHaveLength(0);
  });

  it('öffnet in „komfortabel“ beim Tipp auf einen Platz über dem Plan das Menü', async () => {
    bildLiefern();
    renderGrundriss(mitPlan(), [], false, 'komfortabel');
    await planBild();
    await userEvent.click(screen.getByRole('button', { name: 'Aktionen zu Bett 1' }));
    expect(screen.getByRole('button', { name: 'Aktionen zu Bett 1' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });
});

describe('Grundriss – Knopf „Plan“ (LFH-999)', () => {
  const aktiv = () => uhsDetail({ status: 'aktiv', plaetze: [platz({})] });
  const planKnopf = () => screen.queryByRole('button', { name: 'Plan' });
  const anhaengeLeer = () =>
    server.use(http.get('/api/incidents/1/uhs/1/attachments', () => HttpResponse.json([])));

  it('fehlt ohne Bearbeiten-Modus und erscheint mit ihm', async () => {
    anhaengeLeer();
    renderGrundriss(aktiv(), []);
    await screen.findByTestId('platz-karte');
    expect(planKnopf()).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Plätze bearbeiten' }));
    expect(planKnopf()).toBeInTheDocument();
  });

  it('fehlt ohne Schreibrecht', async () => {
    renderGrundriss(uhsDetail({ status: 'geplant', plaetze: [platz({})] }), [], true);
    await screen.findByTestId('platz-karte');
    expect(planKnopf()).not.toBeInTheDocument();
  });

  it('fehlt, wenn die Plätze nicht bearbeitbar sind (UHS-Tablet)', async () => {
    renderGrundriss(
      uhsDetail({ status: 'geplant', plaetze: [platz({})] }),
      [],
      false,
      'kompakt',
      false,
      false,
    );
    await screen.findByTestId('platz-karte');
    expect(planKnopf()).not.toBeInTheDocument();
  });

  it('klappt das Paneel „Plan“ über der Fläche auf und zu', async () => {
    anhaengeLeer();
    renderGrundriss(uhsDetail({ status: 'geplant', plaetze: [platz({})] }), []);
    const knopf = await screen.findByRole('button', { name: 'Plan' });
    expect(knopf).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Plan' })).not.toBeInTheDocument();
    await userEvent.click(knopf);
    expect(knopf).toHaveAttribute('aria-expanded', 'true');
    const region = screen.getByRole('region', { name: 'Plan' });
    expect(document.getElementById(knopf.getAttribute('aria-controls')!)).toContainElement(region);
    await userEvent.click(knopf);
    expect(screen.queryByRole('region', { name: 'Plan' })).not.toBeInTheDocument();
  });
});

describe('Grundriss – Speicherfehler am Ort (LFH-1077)', () => {
  const toasts = () => document.querySelectorAll('.ant-message-notice').length;
  /** Der Hinweis über der Fläche: je Platz eine Zeile mit Bezeichnung und Grund. */
  const flaechenGrund = (bezeichnung: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-lfh="platz-fehler"]')].find((z) =>
      z.textContent?.startsWith(bezeichnung),
    ) ?? null;
  const karte = (bezeichnung: string) =>
    screen.getAllByTestId('platz-karte').find((k) => k.textContent?.startsWith(bezeichnung))!;
  /** Der zuletzt geöffnete Dialog: rc-dialog friert schließende Dialoge in jsdom ein. */
  const dialog = async () => {
    await screen.findAllByRole('dialog');
    return screen.getAllByRole('dialog').pop()!;
  };
  function tor() {
    let frei: () => void = () => {};
    const offen = new Promise<void>((r) => (frei = r));
    return { offen, frei: () => frei() };
  }
  const zweiPlaetze = () =>
    uhsDetail({
      status: 'aktiv',
      plaetze: [
        platz({ id: 10, bezeichnung: 'Bett 1', verfuegbarkeit: 'aufbereitung' }),
        platz({ id: 11, bezeichnung: 'Bett 2', pos_x: 200, verfuegbarkeit: 'aufbereitung' }),
      ],
    });
  const belegt = () =>
    person({ id: 7, registrier_nr: 7, aktuelle_uhs_id: 1, aktueller_platz_id: 10 });

  it('Zurückweisen: der Grund steht über der Fläche beim Platz, die Karte trägt die Marke', async () => {
    server.use(
      http.post('/api/incidents/1/persons/7/uhs-occupancy', () =>
        HttpResponse.json({ error: 'Person hat offene Sichtung' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), [belegt()]);
    await userEvent.click(await screen.findByRole('button', { name: 'zurückweisen' }));

    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());
    expect(within(flaechenGrund('Bett 1')!).getByRole('alert')).toHaveTextContent(
      'Person hat offene Sichtung',
    );
    expect(karte('Bett 1')).toHaveAttribute('data-fehler', 'true');
    expect(flaechenGrund('Bett 2')).toBeNull();
    expect(karte('Bett 2')).not.toHaveAttribute('data-fehler');
    expect(toasts()).toBe(0);
  });

  it('die Karte mit Grund trägt den Rand aus `colorError`, die Meldung nennt den Platz', async () => {
    server.use(
      http.post('/api/incidents/1/persons/7/uhs-occupancy', () =>
        HttpResponse.json({ error: 'Person hat offene Sichtung' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), [belegt()]);
    await userEvent.click(await screen.findByRole('button', { name: 'zurückweisen' }));
    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());

    // Eine Farbe über jsdom normiert, wie sie im Stil der Karte steht.
    const normiert = (farbe: string) => {
      const probe = document.createElement('div');
      probe.style.color = farbe;
      return probe.style.color;
    };
    const fehlerFarbe = normiert(antdToken(farbenDunkel, 'kompakt')!.colorError!);
    expect(karte('Bett 1').style.borderColor).toBe(fehlerFarbe);
    expect(karte('Bett 2').style.borderColor).not.toBe(fehlerFarbe);
    // Vorgelesen wird der Platz mit dem Grund, nicht der Grund allein.
    expect(within(flaechenGrund('Bett 1')!).getByRole('alert')).toHaveTextContent(
      'Bett 1 · Person hat offene Sichtung',
    );
  });

  it('der Grund eines Platzes, den es nicht mehr gibt, steht nicht über der Fläche', async () => {
    server.use(
      http.post('/api/incidents/1/persons/7/uhs-occupancy', () =>
        HttpResponse.json({ error: 'Person hat offene Sichtung' }, { status: 409 }),
      ),
    );
    const { neu } = renderGrundriss(zweiPlaetze(), [belegt()]);
    await userEvent.click(await screen.findByRole('button', { name: 'zurückweisen' }));
    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());

    neu(uhsDetail({ status: 'aktiv', plaetze: [zweiPlaetze().plaetze[1]] }));
    await waitFor(() => expect(screen.queryByText('Bett 1')).toBeNull());
    expect(document.querySelector('[data-lfh="platz-fehler"]')).toBeNull();
    expect(screen.queryByText('Person hat offene Sichtung')).toBeNull();
  });

  it('Verfügbarkeit: zwei Plätze nebenläufig, die späte Ablehnung des ersten steht bei ihm', async () => {
    const erste = tor();
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/:pid/availability', async ({ params }) => {
        if (params.pid === '10') {
          await erste.offen;
          return HttpResponse.json({ error: 'Platz ist reserviert' }, { status: 409 });
        }
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    renderGrundriss(zweiPlaetze(), []);
    const [frei1, frei2] = await screen.findAllByRole('button', { name: 'als frei markieren' });
    await userEvent.click(frei1);
    await userEvent.click(frei2);
    await act(async () => erste.frei());

    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());
    expect(flaechenGrund('Bett 1')).toHaveTextContent('Platz ist reserviert');
    expect(flaechenGrund('Bett 2')).toBeNull();
    expect(toasts()).toBe(0);
  });

  it('Verfügbarkeit: die nächste Aktion am Platz räumt den Grund', async () => {
    let erster = true;
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/10/availability', async () => {
        if (erster) {
          erster = false;
          return HttpResponse.json({ error: 'Platz ist reserviert' }, { status: 409 });
        }
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    renderGrundriss(zweiPlaetze(), []);
    const knopf = (await screen.findAllByRole('button', { name: 'als frei markieren' }))[0];
    await userEvent.click(knopf);
    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());

    await userEvent.click(knopf);
    await waitFor(() => expect(flaechenGrund('Bett 1')).toBeNull());
    expect(karte('Bett 1')).not.toHaveAttribute('data-fehler');
  });

  it('Zurück in den Wartebereich: der Grund steht beim Platz, nicht in einem Dialog', async () => {
    server.use(
      http.post('/api/incidents/1/persons/7/uhs-occupancy', () =>
        HttpResponse.json({ error: 'Wartebereich voll' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), [belegt()]);
    await userEvent.click(await screen.findByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    const menue = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    )!;
    await userEvent.click(within(menue).getByText('Zurück in den Wartebereich'));

    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());
    expect(flaechenGrund('Bett 1')).toHaveTextContent('Wartebereich voll');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toasts()).toBe(0);
  });

  it('Zurück in den Wartebereich: eine Ablehnung rollt die Person auf ihr Bett zurück', async () => {
    server.use(
      http.post('/api/incidents/1/persons/7/uhs-occupancy', () =>
        HttpResponse.json({ error: 'Wartebereich voll' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), [belegt()]);
    await waitFor(() => expect(karte('Bett 1')).toHaveTextContent('R-007'));
    // Nur das Zurückrollen bringt sie zurück: jeder spätere Abruf der Personen bleibt aus.
    server.use(
      http.get('/api/incidents/1/persons', async () => {
        await delay('infinite');
        return HttpResponse.json([]);
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    const menue = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    )!;
    await userEvent.click(within(menue).getByText('Zurück in den Wartebereich'));

    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());
    expect(karte('Bett 1')).toHaveTextContent('R-007');
  });

  it('Ziehen in den Wartebereich: der Grund steht im Wartebereich, nicht über der Fläche', async () => {
    server.use(
      http.post('/api/incidents/1/persons/5/uhs-occupancy', () =>
        HttpResponse.json({ error: 'UHS nicht aktiv' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), [person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null })]);
    await screen.findAllByTestId('platz-karte');
    act(() =>
      zug.ende!({
        active: { id: 'person-5', data: { current: { kind: 'person', personId: 5 } } },
        over: { id: 'drop-inbox', data: { current: { kind: 'inbox' } } },
        delta: { x: 0, y: 0 },
      } as unknown as DragEndEvent),
    );

    const wartebereich = screen
      .getByText('Wartebereich (Eingang)')
      .closest<HTMLElement>('[data-lfh="paneel"]')!;
    expect(await within(wartebereich).findByRole('alert')).toHaveTextContent('UHS nicht aktiv');
    expect(document.querySelector('[data-lfh="platz-fehler"]')).toBeNull();
    expect(toasts()).toBe(0);
  });

  it('Platz verschieben: der Grund steht beim Platz, kein Toast', async () => {
    const vorher = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = () => {};
    onTestFinished(() => {
      Element.prototype.scrollIntoView = vorher;
    });
    server.use(
      http.patch('/api/incidents/1/uhs/1/seats/10', () =>
        HttpResponse.json({ error: 'Position belegt' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), []);
    await userEvent.click(await screen.findByRole('button', { name: 'Plätze bearbeiten' }));
    karte('Bett 1').focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());
    expect(flaechenGrund('Bett 1')).toHaveTextContent('Position belegt');
    expect(toasts()).toBe(0);
  });

  it('Platz löschen: der Grund steht beim Platz, kein Toast', async () => {
    server.use(
      http.delete('/api/incidents/1/uhs/1/seats/10', () =>
        HttpResponse.json({ error: 'Platz ist belegt' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), []);
    await userEvent.click(await screen.findByRole('button', { name: 'Plätze bearbeiten' }));
    await userEvent.click(screen.getByRole('button', { name: /Platzaktionen zu Bett 1/ }));
    const menue = document.querySelector<HTMLElement>(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    )!;
    await userEvent.click(within(menue).getByText('Platz löschen'));

    await waitFor(() => expect(flaechenGrund('Bett 1')).not.toBeNull());
    expect(flaechenGrund('Bett 1')).toHaveTextContent('Platz ist belegt');
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);
  });

  it('Patient zuweisen per Auswahl: der Grund steht im Dialog, nicht über der Fläche', async () => {
    const zweiter = tor();
    let versuche = 0;
    server.use(
      http.post('/api/incidents/1/persons/5/uhs-occupancy', async () => {
        versuche += 1;
        if (versuche > 1) await zweiter.offen;
        return HttpResponse.json({ error: 'Platz inzwischen belegt' }, { status: 409 });
      }),
    );
    renderGrundriss(
      uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })] }),
      [person({ id: 5, registrier_nr: 5, aktuelle_uhs_id: null })],
    );
    await userEvent.click(await screen.findByTestId('platz-karte'));
    const d = await dialog();
    await userEvent.click(within(d).getByRole('radio', { name: /R-005/ }));
    await userEvent.click(within(d).getByRole('button', { name: 'Zuweisen' }));

    const grund = await within(d).findByRole('alert');
    expect(grund).toHaveTextContent('Nicht zugewiesen');
    expect(grund).toHaveTextContent('Platz inzwischen belegt');
    expect(flaechenGrund('Bett 1')).toBeNull();
    expect(toasts()).toBe(0);

    await userEvent.click(within(d).getByRole('button', { name: 'Zuweisen' }));
    await waitFor(() => expect(within(d).queryByRole('alert')).toBeNull());
    expect(within(d).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    await act(async () => zweiter.frei());
    await within(d).findByRole('alert');

    await userEvent.click(within(d).getByRole('button', { name: 'Abbrechen' }));
    await userEvent.click(screen.getByTestId('platz-karte'));
    expect(within(await dialog()).queryByRole('alert')).toBeNull();
  });

  it('Verbleib: der Grund steht im Dialog, Abbrechen und Öffnen zeigen ihn nicht', async () => {
    server.use(
      http.post('/api/incidents/1/persons/7/whereabouts', () =>
        HttpResponse.json({ error: 'Verbleib abgelehnt' }, { status: 409 }),
      ),
    );
    renderGrundriss(zweiPlaetze(), [belegt()]);
    const oeffnen = await screen.findByRole('button', { name: 'Verbleib / Entlassung erfassen' });
    await userEvent.click(oeffnen);
    const d = await dialog();
    await userEvent.type(within(d).getByRole('combobox', { name: /Rettungsmittel/ }), 'RTW');
    await userEvent.click(within(d).getByRole('button', { name: 'Erfassen' }));

    expect(await within(d).findByRole('alert')).toHaveTextContent('Verbleib abgelehnt');
    expect(document.querySelectorAll('.ant-message-error')).toHaveLength(0);

    await userEvent.click(within(d).getByRole('button', { name: 'Abbrechen' }));
    await userEvent.click(oeffnen);
    expect(within(await dialog()).queryByRole('alert')).toBeNull();
  });

  it('Plätze anlegen: der Grund steht am Block, das nächste Anlegen räumt ihn, Abbrechen auch', async () => {
    let erster = true;
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/bulk', async () => {
        if (erster) {
          erster = false;
          return HttpResponse.json({ error: 'Zu viele Plätze' }, { status: 422 });
        }
        await delay('infinite');
        return HttpResponse.json([]);
      }),
    );
    renderGrundriss(uhsDetail({ plaetze: [], status: 'geplant' }), []);
    await userEvent.click(screen.getByRole('button', { name: 'Plätze anlegen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));

    const block = () =>
      screen
        .getByRole('button', { name: /Anlegen/ })
        .closest<HTMLElement>('[data-lfh="plaetze-anlegen"]')!;
    const grund = await within(block()).findByRole('alert');
    expect(grund).toHaveTextContent('Nicht angelegt');
    expect(grund).toHaveTextContent('Zu viele Plätze');
    expect(toasts()).toBe(0);

    await userEvent.click(screen.getByRole('button', { name: /Anlegen/ }));
    await waitFor(() => expect(within(block()).queryByRole('alert')).toBeNull());
  });

  it('Plätze anlegen: Abbrechen und erneutes Öffnen zeigen keinen alten Grund', async () => {
    server.use(
      http.post('/api/incidents/1/uhs/1/seats/bulk', () =>
        HttpResponse.json({ error: 'Zu viele Plätze' }, { status: 422 }),
      ),
    );
    renderGrundriss(uhsDetail({ plaetze: [], status: 'geplant' }), []);
    await userEvent.click(screen.getByRole('button', { name: 'Plätze anlegen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Anlegen' }));
    await screen.findByRole('alert');

    await userEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));
    await userEvent.click(screen.getByRole('button', { name: 'Plätze anlegen' }));
    expect(screen.getByRole('button', { name: /Anlegen/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('Grundriss – Sichtung und Dringlichkeit (LLH-1135)', () => {
  const eintritt = (personId: number, zeitpunkt_at: string, id = personId): UhsBelegung => ({
    id,
    einsatz_id: 1,
    uhs_id: 1,
    person_id: personId,
    platz_id: null,
    art: 'eintritt',
    notiz: null,
    erfasst_von: 1,
    zeitpunkt_at,
  });
  const wartend = (id: number, sichtung: Person['aktuelle_sichtung'], over: Partial<Person> = {}) =>
    person({
      id,
      registrier_nr: id,
      name: `Person ${id}`,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: null,
      aktuelle_sichtung: sichtung,
      ...over,
    });
  const wartebereich = () =>
    screen.getByText('Wartebereich (Eingang)').closest<HTMLElement>('[data-lfh="paneel"]')!;
  const folgeIn = (bereich: HTMLElement) =>
    within(bereich)
      .getAllByTestId('personen-zeile')
      .map((z) => /R-\d+/.exec(z.textContent ?? '')?.[0]);

  it('jede Personenmarke trägt die Sichtung mit Wort und Farbe: Platz, Wartebereich, Transport', async () => {
    const aufPlatz = person({
      id: 1,
      registrier_nr: 1,
      aktuelle_uhs_id: 1,
      aktueller_platz_id: 10,
      aktuelle_sichtung: 'sk1',
    });
    const ungesichtet = wartend(2, null);
    const transportiert = person({
      id: 3,
      registrier_nr: 3,
      aktuelle_sichtung: 'sk3',
      aktueller_verbleib: 'Eigentransport 1/83-1 → KH Mitte',
      versorgung: 'unterwegs',
    });
    const uhs = uhsDetail({
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })],
      belegungen: [{ ...eintritt(3, '2026-10-18 08:00:00'), art: 'austritt' }],
    });
    renderGrundriss(uhs, [aufPlatz, ungesichtet, transportiert]);

    const karte = await screen.findByTestId('platz-karte');
    await waitFor(() => expect(within(karte).getByText('SK I')).toBeInTheDocument());
    expect(within(karte).getByText('SK I')).toHaveAttribute('data-sichtung', 'sk1');
    // Ungesichtet: „—“ sichtbar, das Wort im zugänglichen Namen der Marke.
    expect(
      within(wartebereich()).getByRole('button', { name: /^ungesichtet R-002 · Person 2/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^SK III R-003 · unbekannt$/ })).toBeInTheDocument();
  });

  it('der Wartebereich steht nach Dringlichkeit, je Kategorie die längste Wartezeit zuerst', async () => {
    const uhs = uhsDetail({
      belegungen: [
        eintritt(1, '2026-10-18 08:00:00'),
        eintritt(2, '2026-10-18 08:20:00'),
        eintritt(3, '2026-10-18 08:30:00'),
        eintritt(4, '2026-10-18 08:10:00'),
        eintritt(5, '2026-10-18 07:00:00'),
      ],
    });
    renderGrundriss(uhs, [
      wartend(1, 'sk3'),
      wartend(2, 'sk1'),
      wartend(3, null),
      wartend(4, 'sk1'),
      wartend(5, 'unverletzt'),
    ]);
    await screen.findByText(/R-005/);
    expect(folgeIn(wartebereich())).toEqual(['R-003', 'R-004', 'R-002', 'R-001', 'R-005']);
  });

  it('ordnet innerhalb der Kategorie nach Transportpriorität, auch bei der Zuweisung (LLH-1325)', async () => {
    const uhs = uhsDetail({
      status: 'aktiv',
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })],
      belegungen: [
        eintritt(3, '2026-10-18 08:00:00'),
        eintritt(5, '2026-10-18 08:15:00'),
        eintritt(4, '2026-10-18 07:00:00'),
        eintritt(6, '2026-10-18 08:19:00'),
      ],
    });
    renderGrundriss(uhs, [
      wartend(3, 'sk1', { transport_prioritaet: 'normal' }),
      wartend(5, 'sk1', { transport_prioritaet: 'sofort' }),
      wartend(4, 'sk2', { transport_prioritaet: 'sofort' }),
      wartend(6, 'sk1'),
      person({ id: 7, registrier_nr: 7, aktuelle_sichtung: 'sk3' }),
      person({
        id: 8,
        registrier_nr: 8,
        aktuelle_sichtung: 'sk3',
        transport_prioritaet: 'dringlich',
      }),
    ]);
    await screen.findByText(/R-006/);
    // R-005 (SK I, sofort, 5 min) vor R-003 (SK I, normal, 20 min); R-006 (SK I, ohne) vor
    // R-004 (SK II, sofort): die Priorität sticht keine Sichtung.
    expect(folgeIn(wartebereich())).toEqual(['R-005', 'R-003', 'R-006', 'R-004']);

    await userEvent.click(await screen.findByTestId('platz-karte'));
    const radios = within(await screen.findByRole('radiogroup', { name: 'Patient' })).getAllByRole(
      'radio',
    );
    expect(radios.map((r) => /R-\d+/.exec(r.closest('label')!.textContent!)?.[0])).toEqual([
      'R-005',
      'R-003',
      'R-006',
      'R-004',
      'R-008',
      'R-007',
    ]);
  });

  it('die Transportspalte trägt die Priorität als neutrale Marke mit Wort (LLH-1325)', async () => {
    const austritt = (personId: number): UhsBelegung => ({
      ...eintritt(personId, '2026-10-18 08:00:00'),
      art: 'austritt',
    });
    renderGrundriss(uhsDetail({ belegungen: [austritt(3), austritt(4)] }), [
      person({
        id: 3,
        registrier_nr: 3,
        aktuelle_sichtung: 'sk2',
        aktueller_verbleib: 'Eigentransport',
        versorgung: 'unterwegs',
        transport_prioritaet: 'dringlich',
      }),
      person({
        id: 4,
        registrier_nr: 4,
        aktuelle_sichtung: 'sk3',
        aktueller_verbleib: 'Eigentransport',
        versorgung: 'unterwegs',
      }),
    ]);
    const spalte = (await screen.findByText('Unterwegs')).closest<HTMLElement>(
      '[data-lfh="paneel"]',
    )!;
    const marke = await within(spalte).findByText('dringlich');
    expect(marke.closest('[data-lfh="status"], [data-marke]')).not.toBeNull();
    expect(marke.closest('[data-lfh="transport-prioritaet"]')).toHaveAttribute(
      'title',
      'Transportpriorität dringlich',
    );
    // Ohne Priorität keine Marke, und die Folge bleibt die der Spalte (kein neues Sortieren).
    expect(within(spalte).getAllByText(/Transportpriorität|dringlich/)).toHaveLength(1);
    expect(
      within(spalte)
        .getAllByTestId('unterwegs-zeile')
        .map((z) => /R-\d+/.exec(z.textContent!)?.[0]),
    ).toEqual(['R-003', 'R-004']);
  });

  it('zeigt die Wartezeit im Wartebereich, den Beginn als taktische Zeit im Titel', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2026-10-18T08:12:30Z'));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const uhs = uhsDetail({
      plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })],
      belegungen: [eintritt(1, '2026-10-18 08:00:00'), eintritt(2, '2026-10-18 07:00:00')],
    });
    renderGrundriss(uhs, [wartend(1, 'sk2'), wartend(2, 'sk2', { aktueller_platz_id: 10 })]);
    await screen.findByText(/R-001/);
    const zeit = within(wartebereich()).getByText('12 min').closest('[data-lfh="wartezeit"]');
    expect(zeit).toHaveTextContent('wartet 12 min');
    expect(zeit).toHaveAttribute(
      'title',
      `seit ${zeitKurz('2026-10-18 08:00:00', DEFAULT_KONVENTIONEN)}`,
    );
    // Auf dem Platz wartet niemand: die Marke dort trägt keine Wartezeit.
    expect(within(screen.getByTestId('platz-karte')).queryByText(/min$/)).toBeNull();
  });

  it('hält die Folge, solange der Zeiger im Wartebereich ist, und sortiert danach neu', async () => {
    const uhs = uhsDetail({
      belegungen: [eintritt(1, '2026-10-18 08:00:00'), eintritt(2, '2026-10-18 08:00:00')],
    });
    const { client } = renderGrundriss(uhs, [wartend(1, 'sk2'), wartend(2, 'sk3')]);
    await screen.findByText(/R-002/);
    expect(folgeIn(wartebereich())).toEqual(['R-001', 'R-002']);

    const zeile = within(wartebereich()).getAllByTestId('personen-zeile')[0];
    fireEvent.pointerMove(zeile, { pointerType: 'mouse' });
    act(() => {
      client.setQueryData<Person[]>(einsatzKeys.personen(1), (alt) => [
        ...(alt ?? []).map((p) => (p.id === 2 ? { ...p, aktuelle_sichtung: 'sk1' as const } : p)),
        wartend(3, null),
      ]);
    });
    // Der Inhalt fließt (R-002 trägt SK I), die Folge steht; Neues steht hinten an.
    await waitFor(() => expect(within(wartebereich()).getByText('SK I')).toBeInTheDocument());
    expect(folgeIn(wartebereich())).toEqual(['R-001', 'R-002', 'R-003']);

    fireEvent.pointerLeave(zeile, { pointerType: 'mouse' });
    await waitFor(() => expect(folgeIn(wartebereich())).toEqual(['R-003', 'R-002', 'R-001']));
  });

  describe('Patient zuweisen', () => {
    function kandidaten() {
      return within(screen.getByRole('radiogroup', { name: 'Patient' })).getAllByRole('radio');
    }

    it('listet die Kandidaten mit Sichtung, Wartezeit und Zustand nach Dringlichkeit, der erste ist vorgewählt', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.parse('2026-10-18T08:30:00Z'));
      onTestFinished(() => {
        vi.useRealTimers();
      });
      const uhs = uhsDetail({
        status: 'aktiv',
        plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })],
        belegungen: [eintritt(1, '2026-10-18 08:00:00'), eintritt(2, '2026-10-18 08:25:00')],
      });
      renderGrundriss(uhs, [
        wartend(1, 'sk3', { zustand: 'gehfähig, unterkühlt' }),
        wartend(2, 'sk1', { zustand: 'Atemnot' }),
        person({ id: 3, registrier_nr: 3, aktuelle_sichtung: 'sk2' }),
        person({ id: 4, registrier_nr: 4, aktuelle_sichtung: null }),
      ]);

      await userEvent.click(await screen.findByTestId('platz-karte'));
      await screen.findByRole('radiogroup', { name: 'Patient' });
      // Erst der Wartebereich nach Dringlichkeit, dahinter „Noch nicht aufgenommen“ in derselben
      // Reihe.
      expect(kandidaten().map((r) => /R-\d+/.exec(r.closest('label')!.textContent!)?.[0])).toEqual([
        'R-002',
        'R-001',
        'R-004',
        'R-003',
      ]);
      expect(kandidaten()[0]).toBeChecked();
      const erster = kandidaten()[0].closest('label')!;
      expect(erster).toHaveTextContent('SK I');
      expect(erster).toHaveTextContent('5 min');
      expect(erster).toHaveTextContent('Atemnot');
      expect(screen.getByRole('radio', { name: /ungesichtet R-004/ })).toBeInTheDocument();
    });

    it('verlegt nicht still den Nächsten, wenn der Vorgewählte inzwischen woanders liegt', async () => {
      const uhs = uhsDetail({
        status: 'aktiv',
        plaetze: [
          platz({ id: 10, bezeichnung: 'Bett 1' }),
          platz({ id: 11, bezeichnung: 'Bett 2' }),
        ],
        belegungen: [eintritt(1, '2026-10-18 08:00:00'), eintritt(2, '2026-10-18 08:20:00')],
      });
      const gesendet: number[] = [];
      server.use(
        http.post('/api/incidents/1/persons/:pid/uhs-occupancy', ({ params }) => {
          gesendet.push(Number(params.pid));
          return HttpResponse.json({ ...eintritt(Number(params.pid), 'x'), platz_id: 10 });
        }),
      );
      const { client } = renderGrundriss(uhs, [wartend(1, 'sk3'), wartend(2, 'sk1')]);

      await userEvent.click((await screen.findAllByTestId('platz-karte'))[0]);
      await screen.findByRole('radiogroup', { name: 'Patient' });
      expect(kandidaten()[0]).toBeChecked();
      // Ein anderer Arbeitsplatz legt den Vorgewählten (R-002) auf Bett 2.
      act(() => {
        client.setQueryData<Person[]>(einsatzKeys.personen(1), (alt) =>
          (alt ?? []).map((p) => (p.id === 2 ? { ...p, aktueller_platz_id: 11 } : p)),
        );
      });
      await userEvent.click(screen.getByRole('button', { name: 'Zuweisen' }));

      expect(await screen.findByText('Nicht mehr zuweisbar')).toBeInTheDocument();
      expect(gesendet).toEqual([]);
    });

    it('„Zuweisen“ belegt den vorgewählten Kandidaten; der Absende-Knopf liegt im Formular', async () => {
      const uhs = uhsDetail({
        status: 'aktiv',
        plaetze: [platz({ id: 10, bezeichnung: 'Bett 1' })],
        belegungen: [eintritt(1, '2026-10-18 08:00:00'), eintritt(2, '2026-10-18 08:20:00')],
      });
      const senke: { body: unknown } = { body: null };
      server.use(
        http.post('/api/incidents/1/persons/2/uhs-occupancy', async ({ request }) => {
          senke.body = await request.json();
          return HttpResponse.json({ ...eintritt(2, 'x'), platz_id: 10, art: 'wechsel' });
        }),
      );
      renderGrundriss(uhs, [wartend(1, 'sk3'), wartend(2, 'sk1')]);

      await userEvent.click(await screen.findByTestId('platz-karte'));
      const knopf = await screen.findByRole('button', { name: 'Zuweisen' });
      // Erfassungs-Norm: der Absende-Knopf liegt im Formular, kein Modal-Fuß (Enter sendet nativ).
      expect(knopf.closest('form')).not.toBeNull();
      expect(document.querySelector('.ant-modal-footer')).toBeNull();
      // Der Fokus steht auf dem vorgewählten Kandidaten.
      await waitFor(() => expect(document.activeElement).toBe(kandidaten()[0]));
      await userEvent.click(knopf);

      await waitFor(() => expect(senke.body).toEqual({ art: 'wechsel', uhs_id: 1, platz_id: 10 }));
    });
  });
});

describe('Grundriss – Kacheln wachsen mit der Fläche (LLH-1940)', () => {
  /** Sicht der Bildlauffläche; gemessen wird im Callback-Ref vor dem ersten Zeichnen. */
  const sicht = (breite: number, hoehe: number) =>
    setzeMasse('grundriss-flaeche-scroll', { clientWidth: breite, clientHeight: hoehe });

  it('streckt Lage und Größe einer Karte in einer leeren Fläche auf das Doppelte', async () => {
    sicht(1300, 700);
    renderGrundriss(uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10 })] }), []);
    expect(await screen.findByTestId('platz-karte')).toHaveStyle({
      left: '20px',
      top: '20px',
      width: `${2 * PLATZ_KARTE_BREITE}px`,
      height: `${2 * PLATZ_KARTE_HOEHE}px`,
    });
  });

  it('bleibt in Grundgröße, solange die Sicht nicht gemessen ist', async () => {
    renderGrundriss(uhsDetail({ status: 'aktiv', plaetze: [platz({ id: 10 })] }), []);
    expect(await screen.findByTestId('platz-karte')).toHaveStyle({
      width: `${PLATZ_KARTE_BREITE}px`,
      height: `${PLATZ_KARTE_HOEHE}px`,
    });
  });

  it('streckt den Plan im selben Maß, die Karte deckt dieselbe Stelle', async () => {
    server.use(
      http.get('/api/incidents/1/uhs/1/plan/image', () =>
        HttpResponse.json(null, { headers: { 'Content-Type': 'image/png' } }),
      ),
    );
    const erzeugen = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:plan');
    onTestFinished(() => erzeugen.mockRestore());
    // Inhalt: Plan 30 + 1200 breit, 40 + 600 hoch → 1230 × 640; Sicht 1845 × 960 → genau 1,5.
    sicht(1845, 960);
    renderGrundriss(
      uhsDetail({
        status: 'aktiv',
        plaetze: [platz({ id: 10 })],
        plan: {
          uhs_id: 1,
          mime: 'image/png',
          sha256: 'ab12',
          bild_breite: 800,
          bild_hoehe: 400,
          x: 30,
          y: 40,
          breite: 1200,
          helligkeit: 60,
          kontrast: 120,
          nacht_umkehren: true,
          hinterlegt_at: 'x',
          geaendert_at: 'x',
        },
      }),
      [],
    );
    expect(await screen.findByTestId('uhs-plan')).toHaveStyle({
      left: '45px',
      top: '60px',
      width: '1800px',
      height: '900px',
    });
    expect(screen.getByTestId('platz-karte')).toHaveStyle({
      left: '15px',
      top: '15px',
      width: `${1.5 * PLATZ_KARTE_BREITE}px`,
    });
  });

  it('rechnet einen Zug auf das Raster zurück: 200 px bei Faktor 2 sind 100 Einheiten', async () => {
    const koerper: unknown[] = [];
    server.use(
      http.patch('/api/incidents/1/uhs/1/seats/10', async ({ request }) => {
        koerper.push(await request.json());
        return HttpResponse.json(platz({ id: 10, pos_x: 110 }));
      }),
    );
    sicht(1300, 700);
    renderGrundriss(uhsDetail({ status: 'geplant', plaetze: [platz({ id: 10 })] }), []);
    await screen.findByTestId('platz-karte');
    act(() =>
      zug.ende!({
        active: { id: 'platz-10', data: { current: { kind: 'platz', platzId: 10 } } },
        over: null,
        delta: { x: 200, y: 31 },
      } as unknown as DragEndEvent),
    );
    await waitFor(() => expect(koerper).toEqual([{ pos_x: 110, pos_y: 26 }]));
  });
});

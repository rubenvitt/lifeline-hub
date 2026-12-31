import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import type {
  Auftrag,
  Einheit,
  EinsatzAnzeige,
  LageMeldung,
  Meldung,
  NeueErinnerung,
  UebernahmeAnzeige,
} from '../../api/types';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { TEST_VORSCHLAEGE } from '../../test/fuehrungsfunktionen';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider } from '../bausteine';
import { SchritteProvider } from '../kraefte/SchritteContext';
import { SeiteProvider, useAngemeldeteSeite } from '../rahmen/SeiteContext';
import { meldung } from './meldungFixture';
import MeldungenSeite from './MeldungenSeite';

/**
 * Die Seite der Meldungen mit einem kleinen Stand hinter msw. Wer sie nutzt, leert den Browserspeicher
 * und ruft `resetStand` vor jedem Test.
 */
interface Stand {
  /** Alle Meldungen des Einsatzes, auch die erledigten. */
  meldungen: Meldung[];
  freigaben: Parameters<typeof freigabenFixture>[0];
  /** Antwortet statt des Stands, je Abruf (`offen`, `abgeschlossen`, `zahlen`, `einzeln`). */
  stoerung: Partial<Record<'offen' | 'abgeschlossen' | 'zahlen' | 'einzeln', number>>;
  abrufe: string[];
  einsatz: EinsatzAnzeige;
  uebernahmen: UebernahmeAnzeige[];
  lagemeldungen: LageMeldung[];
  /** Was geschrieben wurde, in der Folge: „status 1 gesichtet“, „takeovers 1“, „return 90“. */
  schritte: string[];
  /** Lehnt den Schritt mit diesem Text ab; der Status richtet sich nach ihm. */
  ablehnung: Partial<
    Record<
      | 'status'
      | 'confirm'
      | 'assign'
      | 'takeovers'
      | 'return'
      | 'aendere'
      | 'lage'
      | 'erteile'
      | 'verknuepfe'
      | 'loese'
      | 'erinnere'
      | 'einheit',
      string
    >
  >;
  einheiten: Einheit[];
  auftraege: Auftrag[];
  /** Hält jeden Schritt auf, bis sie erfüllt ist. */
  halt?: Promise<void>;
  client: QueryClient;
  geh: (ziel: string | number) => void;
}
export const stand = {} as Stand;

export const API = '/api/incidents/7';
const EINSATZ = {
  id: 7,
  bezeichnung: 'Übung',
  status: 'aktiv',
  einsatzart: 'uebung',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

const SEITE = 100;
const erledigtAt = (m: Meldung) => m.erledigt_at ?? m.ereigniszeit;
const isPflichtUeberfaellig = (m: Meldung) =>
  m.bestaetigung_pflicht && !m.ist_bestaetigt && (m.ist_ueberfaellig || m.eskaliert);

function antworte(art: keyof Stand['stoerung'], url: string, daten: () => unknown) {
  stand.abrufe.push(url.slice(url.indexOf('/reports')));
  const status = stand.stoerung[art];
  return status
    ? HttpResponse.json({ error: 'Störung am Server' }, { status })
    : HttpResponse.json(daten() as object);
}

/** Schreibt wie der Server und antwortet mit der Meldung danach. */
async function schreibe(
  was: keyof Stand['ablehnung'],
  ziel: string,
  tu: () => object | null,
): Promise<Response> {
  stand.schritte.push(`${was} ${ziel}`);
  await stand.halt;
  const grund = stand.ablehnung[was];
  if (grund) return HttpResponse.json({ error: grund }, { status: 409 });
  const antwort = tu();
  if (antwort instanceof Response) return antwort;
  return antwort ? HttpResponse.json(antwort) : new HttpResponse(null, { status: 204 });
}
export const auftrag = (id: number, teil: Partial<Auftrag> = {}): Auftrag =>
  ({
    id,
    einsatz_id: 7,
    bearbeitungsstatus: 'offen',
    empfaenger: [{ snap_anzeige: 'San-Zug' }],
    ...teil,
  }) as Auftrag;
/** Der Eintrag in der Lage, den der Server zu einer übernommenen Meldung zeigt. */
export const lageVon = (m: Meldung, teil: Partial<LageMeldung> = {}): LageMeldung =>
  ({
    id: 500 + m.id,
    einsatz_id: 7,
    meldung_id: m.id,
    meldung_lfd_nr: m.lfd_nr,
    text: m.inhalt,
    ort: null,
    erstellt_at: '2026-01-01 11:00:00',
    ...teil,
  }) as LageMeldung;
const aendere = (id: number, teil: (m: Meldung) => Partial<Meldung>): Meldung => {
  stand.meldungen = stand.meldungen.map((m) => (m.id === id ? { ...m, ...teil(m) } : m));
  return stand.meldungen.find((m) => m.id === id)!;
};

/** Steht die Akte statt der Liste, liest `Seite` es am Browser ab; jsdom kennt keine Container. */
const statt = document.createElement('style');
statt.textContent = '.ll-seite[data-offen] .ll-seite-inhalt { visibility: hidden; }';
/** Bis zum nächsten `resetStand`. */
export const amHandy = () => {
  setzeViewportBreite(390);
  document.head.append(statt);
};

export const resetStand = () => {
  statt.remove();
  setzeOnline(true);
  stand.einsatz = EINSATZ;
  stand.uebernahmen = [];
  stand.lagemeldungen = [];
  stand.schritte = [];
  stand.ablehnung = {};
  stand.halt = undefined;
  stand.einheiten = [];
  stand.auftraege = [];
  stand.meldungen = [meldung(1), meldung(2, { status: 'gesichtet' })];
  stand.freigaben = {};
  stand.stoerung = {};
  stand.abrufe = [];
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get(API, () => HttpResponse.json(stand.einsatz)),
    http.get(`${API}/takeovers`, () => HttpResponse.json(stand.uebernahmen)),
    http.get(`${API}/situation/reports`, () => HttpResponse.json(stand.lagemeldungen)),
    http.post(`${API}/takeovers`, async ({ request }) => {
      const { reference_id: id } = (await request.json()) as { reference_id: number };
      return schreibe('takeovers', `${id}`, () => {
        aendere(id, () => ({ bearbeiter_id: 1, bearbeiter_name: 'Nutzer' }));
        const neu: UebernahmeAnzeige = {
          id: 90,
          mine: true,
          reference_id: id,
          reference_type: 'meldung',
          role: 'S3',
          since: '2026-01-01 12:00:00',
          until: '2099-01-01 12:15:00',
          user_name: 'Nutzer',
        };
        stand.uebernahmen = [neu];
        return neu;
      });
    }),
    http.post(`${API}/takeovers/:id/return`, ({ params }) =>
      schreibe('return', `${params.id}`, () => {
        for (const u of stand.uebernahmen)
          aendere(u.reference_id, () => ({ bearbeiter_id: null, bearbeiter_name: null }));
        stand.uebernahmen = [];
        return null;
      }),
    ),
    http.post(`${API}/reports/:id/status`, async ({ request, params }) => {
      const { status } = (await request.json()) as Pick<Meldung, 'status'>;
      return schreibe('status', `${params.id} ${status}`, () =>
        aendere(Number(params.id), (m) => ({
          status,
          ist_offen: status !== 'erledigt',
          erledigt_at: m.erledigt_at ?? (status === 'erledigt' ? '2026-01-01 11:30:00' : null),
        })),
      );
    }),
    http.post(`${API}/reports/:id/assign`, async ({ request, params }) => {
      const { bearbeiter_id } = (await request.json()) as Pick<Meldung, 'bearbeiter_id'>;
      return schreibe('assign', `${params.id} ${bearbeiter_id}`, () => {
        stand.uebernahmen = [];
        return aendere(Number(params.id), () => ({ bearbeiter_id, bearbeiter_name: 'Nutzer' }));
      });
    }),
    http.post(`${API}/reports/:id/confirm`, ({ params }) =>
      schreibe('confirm', `${params.id}`, () =>
        aendere(Number(params.id), (m) => ({
          status: m.status === 'neu' ? 'gesichtet' : m.status,
          ist_bestaetigt: true,
          ist_ueberfaellig: false,
          bestaetigt_at: '2026-01-01 11:20:00',
          bestaetigt_von_id: 1,
          bestaetigt_von_name: 'Nutzer',
        })),
      ),
    ),
    http.patch(`${API}/reports/:id`, async ({ request, params }) => {
      const { lage_text, lage_ort, ...teil } = (await request.json()) as Partial<Meldung> & {
        lage_text?: string;
        lage_ort?: string;
      };
      const rumpf = { ...teil, lage_text, lage_ort };
      return schreibe('aendere', `${params.id} ${JSON.stringify(rumpf)}`, () => {
        if (teil.lagerelevant === false) stand.lagemeldungen = [];
        if (lage_text !== undefined)
          stand.lagemeldungen = stand.lagemeldungen.map((l) => ({ ...l, text: lage_text }));
        return aendere(Number(params.id), () => teil);
      });
    }),
    http.post(`${API}/reports/:id/situation-relevant`, async ({ request, params }) => {
      const rumpf = (await request.json()) as { text?: string; ort?: string };
      return schreibe('lage', `${params.id} ${JSON.stringify(rumpf)}`, () => {
        const neu = aendere(Number(params.id), () => ({ lagerelevant: true }));
        stand.lagemeldungen = [lageVon(neu, { text: rumpf.text, ort: rumpf.ort })];
        return neu;
      });
    }),
    http.post(`${API}/reports/:id/task`, ({ params }) =>
      schreibe('erteile', `${params.id}`, () =>
        aendere(Number(params.id), () => ({ auftrag_id: 40, is_auftrag_aufgehoben: false })),
      ),
    ),
    http.put(`${API}/reports/:id/task`, async ({ request, params }) => {
      const { task_id } = (await request.json()) as { task_id: number };
      return schreibe('verknuepfe', `${params.id} ${task_id}`, () =>
        aendere(Number(params.id), () => ({ auftrag_id: task_id, is_auftrag_verknuepft: true })),
      );
    }),
    http.delete(`${API}/reports/:id/task`, ({ params }) =>
      schreibe('loese', `${params.id}`, () =>
        aendere(Number(params.id), () => ({ auftrag_id: null, is_auftrag_verknuepft: false })),
      ),
    ),
    http.post(`${API}/reminders`, async ({ request }) => {
      const { titel, bezug_typ, bezug_id } = (await request.json()) as NeueErinnerung;
      return schreibe('erinnere', `${bezug_typ} ${bezug_id} ${titel}`, () => ({ id: 60 }));
    }),
    http.get(`${API}/units`, () => HttpResponse.json(stand.einheiten)),
    http.post(`${API}/units/:id/take-over`, ({ params }) =>
      schreibe('einheit', `${params.id}`, () => {
        stand.einheiten = stand.einheiten.map((e) => ({ ...e, nicht_uebernommen_seit: null }));
        return stand.einheiten[0];
      }),
    ),
    http.get(`${API}/sectors`, () => HttpResponse.json([{ id: 5, name: 'Nord' }])),
    http.get(`${API}/tasks`, () => {
      stand.abrufe.push('/tasks');
      return HttpResponse.json(stand.auftraege);
    }),
    http.get(`${API}/members`, () => HttpResponse.json([])),
    http.get('/api/command-roles', () => HttpResponse.json(TEST_VORSCHLAEGE.katalog)),
    http.get(`${API}/module-access`, () => HttpResponse.json(freigabenFixture(stand.freigaben))),
    http.get(`${API}/reports/metrics`, ({ request }) =>
      antworte('zahlen', request.url, () => {
        const richtung = new URL(request.url).searchParams.get('richtung');
        const alle = stand.meldungen.filter((m) => !richtung || m.richtung === richtung);
        const neu = alle.filter((m) => m.ist_offen && m.status === 'neu').length;
        const erledigt = alle.filter((m) => !m.ist_offen).length;
        return {
          unbearbeitet: neu,
          in_arbeit: alle.length - neu - erledigt,
          erledigt,
          alarmiert: alle.filter(isPflichtUeberfaellig).length,
        };
      }),
    ),
    http.get(`${API}/reports/:id`, ({ request, params }) => {
      const gefunden = stand.meldungen.find((m) => m.id === Number(params.id));
      if (gefunden || stand.stoerung.einzeln)
        return antworte('einzeln', request.url, () => gefunden);
      return HttpResponse.json({ error: 'nicht gefunden' }, { status: 404 });
    }),
    http.get(`${API}/reports`, ({ request }) => {
      const suche = new URL(request.url).searchParams;
      const richtung = suche.get('richtung');
      const alle = stand.meldungen.filter((m) => !richtung || m.richtung === richtung);
      if (suche.get('phase') === 'offen')
        return antworte('offen', request.url, () => alle.filter((m) => m.ist_offen));
      return antworte('abgeschlossen', request.url, () => {
        const vor = suche.get('vor_id');
        const liste = alle
          .filter((m) => !m.ist_offen)
          .filter((m) => !suche.has('bestaetigung_ueberfaellig') || isPflichtUeberfaellig(m))
          .sort((a, b) => erledigtAt(b).localeCompare(erledigtAt(a)) || b.id - a.id);
        const ab = vor ? liste.findIndex((m) => m.id === Number(vor)) + 1 : 0;
        return liste.slice(ab, ab + SEITE);
      });
    }),
  );
};

function Umgebung() {
  stand.client = useQueryClient();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  stand.geh = (ziel) => void (typeof ziel === 'number' ? navigate(ziel) : navigate(ziel));
  return (
    <>
      <p data-testid="adresse">{decodeURIComponent(pathname + search)}</p>
      <p data-testid="titel">{useAngemeldeteSeite()?.titel}</p>
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={(ziel) => navigate(ziel)} />
    </>
  );
}

export const renderSeite = (ziel = 'meldungen', client?: QueryClient) =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <SchritteProvider einsatzId={7}>
            <Umgebung />
            <Routes>
              <Route
                path="/einsaetze/:id/meldungen"
                element={<MeldungenSeite sicht="meldungen" />}
              />
              <Route
                path="/einsaetze/:id/lagemeldungen"
                element={<MeldungenSeite sicht="lage" />}
              />
              <Route path="/weg" element={<p>woanders</p>} />
            </Routes>
          </SchritteProvider>
        </QuittungProvider>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${ziel}`, client },
  );

/** Die Adresse hinter dem Einsatz, `meldungen?frage=neu`. */
export const ort = () => screen.getByTestId('adresse').textContent!.replace('/einsaetze/7/', '');
export const akte = (absender: string) => screen.findByRole('complementary', { name: absender });
/** „Neu 1: Trupp 1“ je Gruppe, in der Folge am Schirm. */
export const gruppen = () =>
  [...document.querySelectorAll<HTMLElement>('.ll-zeilen-gruppe')].map((g) => {
    const wer = [...g.querySelectorAll('.ll-zeilen-zeile')].map(
      (z) => z.querySelector('.ll-meldung-von > span:last-child')?.textContent,
    );
    return `${within(g).getByRole('heading').textContent}: ${wer.join(', ')}`;
  });

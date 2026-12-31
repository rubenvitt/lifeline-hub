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
  NeueMeldung,
  ReportSuggestion,
  UebernahmeAnzeige,
} from '../../api/types';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { TEST_VORSCHLAEGE } from '../../test/fuehrungsfunktionen';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider, Taste } from '../bausteine';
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
  /** Antwortet statt des Stands, je Abruf (`offen`, `abgeschlossen`, `zahlen`, `einzeln`, `lage`). */
  stoerung: Partial<
    Record<'offen' | 'abgeschlossen' | 'zahlen' | 'einzeln' | 'vorschlaege' | 'lage', number>
  >;
  abrufe: string[];
  einsatz: EinsatzAnzeige;
  uebernahmen: UebernahmeAnzeige[];
  lagemeldungen: LageMeldung[];
  /** Ende der letzten Lagebesprechung, wie vom Server; `null`: Es gab keine. */
  letzteLb: string | null;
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
      | 'einheit'
      | 'abweisen'
      | 'uebernimm'
      | 'verwirf'
      | 'erfasse'
      | 'eingearbeitet'
      | 'alleEingearbeitet',
      string
    >
  >;
  /** Dieser Schritt bekommt keine Antwort: Ob er geschah, weiß nur der Server. */
  ohneAntwort?: keyof Stand['ablehnung'];
  /** Offene Eingänge von Fremdsystemen, älteste zuerst. */
  vorschlaege: ReportSuggestion[];
  /** Wie viele über die gelieferten hinaus offen sind. */
  weitereVorschlaege: number;
  /** Geschriebene Meldungen je `client_id`: Eine Wiederholung legt keine zweite an. */
  jeClientId: Map<string, Meldung>;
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
  stand.abrufe.push(url.slice(url.indexOf(API) + API.length));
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
  if (stand.ohneAntwort === was) return HttpResponse.error();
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
export const lageVon = (m: Meldung, teil: Partial<LageMeldung> = {}): LageMeldung => ({
  id: m.id,
  einsatz_id: 7,
  meldung_id: m.id,
  meldung_lfd_nr: m.lfd_nr,
  meldung_absender: m.absender,
  meldung_status: m.status,
  meldungsart: m.meldungsart,
  prioritaet: m.prioritaet,
  richtung: m.richtung,
  is_von_geraet: false,
  text: m.inhalt,
  ort: null,
  lat: null,
  lon: null,
  ereigniszeit: m.ereigniszeit,
  erstellt_at: '2026-01-01 11:00:00',
  erstellt_von_id: m.erfasst_von_id,
  is_neu: true,
  ...teil,
});
export const EINGEARBEITET = {
  is_neu: false,
  gesehen_at: '2026-01-01 11:50:00',
  gesehen_von_id: 3,
  gesehen_von_name: 'M. Beispiel',
} as const;
/** Trägt eine als eingearbeitet ein; die erste Kenntnisnahme gewinnt. */
const arbeiteEin = (l: LageMeldung): LageMeldung =>
  l.is_neu
    ? { ...l, ...EINGEARBEITET, gesehen_at: '2026-01-01 12:00:00', gesehen_von_name: 'Nutzer' }
    : l;
const aendere = (id: number, teil: (m: Meldung) => Partial<Meldung>): Meldung => {
  stand.meldungen = stand.meldungen.map((m) => (m.id === id ? { ...m, ...teil(m) } : m));
  return stand.meldungen.find((m) => m.id === id)!;
};

/** Legt eine Meldung an wie der Server, je `client_id` nur eine. */
const erfasse = (daten: NeueMeldung, teil: Partial<Meldung> = {}): Meldung => {
  const cid = daten.client_id;
  const schonDa = cid ? stand.jeClientId.get(cid) : undefined;
  if (schonDa) return schonDa;
  const id = Math.max(10, ...stand.meldungen.map((m) => m.id)) + 1;
  const { absender, inhalt, meldeweg, ereigniszeit, empfaenger, meldungsart } = daten;
  const neu = meldung(id, { absender, inhalt, meldeweg, ereigniszeit, empfaenger, meldungsart });
  Object.assign(neu, teil);
  stand.meldungen = [...stand.meldungen, neu];
  if (cid) stand.jeClientId.set(cid, neu);
  return neu;
};
const herkunftVon = ({ source: s }: ReportSuggestion): Meldung['maschinen_herkunft'] => ({
  adapter: s.adapter,
  kennung: s.sender_id,
  name: s.sender_name,
  signiert: s.signed,
});
/** Jemand anders übernimmt den Eingang, wie es der Server danach zeigt. */
export const uebernimmtAnders = (v: ReportSuggestion, teil: Partial<Meldung> = {}): Meldung => {
  stand.vorschlaege = stand.vorschlaege.filter((x) => x.id !== v.id);
  return erfasse(
    {
      absender: v.source.sender_name ?? v.source.sender_id,
      inhalt: v.text,
      meldeweg: 'funk',
      ereigniszeit: v.sent_at ?? v.received_at,
      meldungsart: 'sonstige',
    } as NeueMeldung,
    { maschinen_herkunft: herkunftVon(v), erfasst_von_id: 3, ...teil },
  );
};
const nichtOffen = () =>
  HttpResponse.json({ error: 'Der Vorschlag ist nicht mehr offen' }, { status: 409 });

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
  stand.letzteLb = null;
  stand.schritte = [];
  stand.ablehnung = {};
  stand.halt = undefined;
  stand.ohneAntwort = undefined;
  stand.einheiten = [];
  stand.auftraege = [];
  stand.vorschlaege = [];
  stand.weitereVorschlaege = 0;
  stand.jeClientId = new Map();
  stand.meldungen = [meldung(1), meldung(2, { status: 'gesichtet' })];
  stand.freigaben = {};
  stand.stoerung = {};
  stand.abrufe = [];
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get(API, () => HttpResponse.json(stand.einsatz)),
    http.get(`${API}/takeovers`, () => HttpResponse.json(stand.uebernahmen)),
    http.get(`${API}/situation/reports`, ({ request }) =>
      antworte('lage', request.url, () => stand.lagemeldungen),
    ),
    http.post(`${API}/reports/:id/situation-seen`, ({ params }) =>
      schreibe('eingearbeitet', `${params.id}`, () => {
        const id = Number(params.id);
        if (!stand.lagemeldungen.some((l) => l.meldung_id === id))
          return HttpResponse.json({ error: 'nicht gefunden' }, { status: 404 });
        stand.lagemeldungen = stand.lagemeldungen.map((l) =>
          l.meldung_id === id ? arbeiteEin(l) : l,
        );
        return stand.lagemeldungen.find((l) => l.meldung_id === id)!;
      }),
    ),
    http.post(`${API}/situation/seen`, async ({ request }) => {
      const { meldung_ids: ids } = (await request.json()) as { meldung_ids: number[] };
      return schreibe('alleEingearbeitet', ids.join(' '), () => {
        const neue = stand.lagemeldungen.filter((l) => l.is_neu && ids.includes(l.meldung_id));
        stand.lagemeldungen = stand.lagemeldungen.map((l) =>
          neue.includes(l) ? arbeiteEin(l) : l,
        );
        return { gesehen: neue.length };
      });
    }),
    http.get(`${API}/briefing`, () =>
      HttpResponse.json({
        letzte_lagebesprechung: stand.letzteLb ? { abgehalten_at: stand.letzteLb } : null,
      }),
    ),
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
    http.get(`${API}/report-suggestions`, ({ request }) =>
      antworte('vorschlaege', request.url, () => ({
        items: stand.vorschlaege,
        more: stand.weitereVorschlaege,
        by_access: [...new Set(stand.vorschlaege.map((v) => v.access?.id))].flatMap((id) => {
          const seine = stand.vorschlaege.filter((v) => v.access?.id === id);
          const zugang = seine[0].access;
          return zugang ? [{ ...zugang, count: seine.length + stand.weitereVorschlaege }] : [];
        }),
      })),
    ),
    http.post(`${API}/report-suggestions/:id/accept`, async ({ request, params }) => {
      const daten = (await request.json()) as NeueMeldung;
      return schreibe('uebernimm', `${params.id} ${JSON.stringify(daten)}`, () => {
        const schonDa = stand.jeClientId.get(daten.client_id!);
        if (schonDa) return schonDa;
        const v = stand.vorschlaege.find((x) => x.id === Number(params.id));
        if (!v) return nichtOffen();
        stand.vorschlaege = stand.vorschlaege.filter((x) => x !== v);
        return erfasse(daten, { maschinen_herkunft: herkunftVon(v) });
      });
    }),
    http.post(`${API}/report-suggestions/:id/discard`, ({ params }) =>
      schreibe('verwirf', `${params.id}`, () => {
        const v = stand.vorschlaege.find((x) => x.id === Number(params.id));
        if (!v) return nichtOffen();
        stand.vorschlaege = stand.vorschlaege.filter((x) => x !== v);
        return null;
      }),
    ),
    http.post(`${API}/reports`, async ({ request }) => {
      const daten = (await request.json()) as NeueMeldung;
      return schreibe('erfasse', JSON.stringify(daten), () => erfasse(daten));
    }),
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
        lage_ort?: string | null;
      };
      const rumpf = { ...teil, lage_text, lage_ort };
      return schreibe('aendere', `${params.id} ${JSON.stringify(rumpf)}`, () => {
        const id = Number(params.id);
        const { inhalt } = stand.meldungen.find((m) => m.id === id)!;
        if (teil.lagerelevant === false)
          stand.lagemeldungen = stand.lagemeldungen.filter((l) => l.meldung_id !== id);
        stand.lagemeldungen = stand.lagemeldungen.map((l) => {
          if (l.meldung_id !== id) return l;
          const text = lage_text === undefined ? l.text : lage_text || inhalt;
          // Ein anderer Text ist für die Lage wieder neu, ein anderer Ort nicht.
          const wiederNeu = { is_neu: true, gesehen_at: null, gesehen_von_name: null };
          return {
            ...l,
            text,
            ...(text !== l.text && wiederNeu),
            ...(lage_ort !== undefined && { ort: lage_ort }),
            ...('lat' in teil && { lat: teil.lat, lon: teil.lon }),
          };
        });
        return aendere(Number(params.id), () => teil);
      });
    }),
    http.post(`${API}/reports/:id/situation-relevant`, async ({ request, params }) => {
      const rumpf = (await request.json()) as { text?: string; ort?: string };
      return schreibe('lage', `${params.id} ${JSON.stringify(rumpf)}`, () => {
        const neu = aendere(Number(params.id), () => ({ lagerelevant: true }));
        stand.lagemeldungen = [
          ...stand.lagemeldungen,
          lageVon(neu, { text: rumpf.text ?? neu.inhalt, ort: rumpf.ort ?? null }),
        ];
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
    http.post(`${API}/units/:id/reject`, ({ params }) =>
      schreibe('abweisen', `${params.id}`, () => null),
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
  const seite = useAngemeldeteSeite();
  stand.geh = (ziel) => void (typeof ziel === 'number' ? navigate(ziel) : navigate(ziel));
  return (
    <>
      <p data-testid="adresse">{decodeURIComponent(pathname + search)}</p>
      <p data-testid="titel">{seite?.titel}</p>
      {seite?.haupt && (
        <Taste
          haupt={!seite.haupt.ruhig}
          gesperrt={seite.haupt.gesperrt}
          laeuft={seite.haupt.laeuft}
          onClick={seite.haupt.onClick}
        >
          {seite.haupt.text}
        </Taste>
      )}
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
/** Was unten in der Akte steht. */
export const fuss = () =>
  [...document.querySelectorAll('.ll-akte-fuss button')].map((e) => e.textContent);
/** Die gefüllte Taste darunter. */
export const hell = () => document.querySelector('.ll-akte-fuss .ll-taste-haupt')?.textContent;
export const gruppen = () =>
  [...document.querySelectorAll<HTMLElement>('.ll-zeilen-gruppe')].map((g) => {
    const wer = [...g.querySelectorAll('.ll-zeilen-zeile')].map(
      (z) => z.querySelector('.ll-meldung-von > span:last-child')?.textContent,
    );
    return `${within(g).getByRole('heading').textContent}: ${wer.join(', ')}`;
  });

import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { auftragAbschlussCursor } from '../../api/auftraege';
import type {
  Auftrag,
  AuftragEmpfaenger,
  AuftragPatch,
  BefehlAbschnitt,
  BefehlAnzeige,
  BefehlKopf,
  EinsatzAnzeige,
  EtbEintragAnzeige,
  Meldung,
  NeuerAuftrag,
  NeueErinnerung,
  UebernahmeAnzeige,
} from '../../api/types';
import { matchesEmpfaenger } from '../../auftraege/empfaengerFilterKern';
import { serverJetzt } from '../../offline/serveruhr';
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
import AuftraegeSeite from './AuftraegeSeite';
import { useErteilenSprung } from './useErteilenSprung';
import { AUFGEHOBEN, auftrag, befehl, empfaenger, ENTWURF } from './auftragFixture';

/**
 * Die Seite der Aufträge mit einem kleinen Stand hinter msw. Wer sie nutzt, leert den Browserspeicher
 * und ruft `resetStand` vor jedem Test.
 */
interface Stand {
  /** Alle Aufträge des Einsatzes, auch die abgeschlossenen. */
  auftraege: Auftrag[];
  befehle: BefehlKopf[];
  /** Der Text je Befehl; ihn liefert nur der einzelne Abruf. */
  texte: Record<number, BefehlAbschnitt[]>;
  /** Die offenen Meldungen. */
  meldungen: Meldung[];
  /** Das Tagebuch. */
  buch: EtbEintragAnzeige[];
  uebernahmen: UebernahmeAnzeige[];
  freigaben: Parameters<typeof freigabenFixture>[0];
  /** Antwortet statt des Stands, je Abruf; `'nie'` lässt ihn hängen. */
  stoerung: Partial<Record<Abruf, number | 'nie'>>;
  abrufe: string[];
  einsatz: EinsatzAnzeige;
  /** Was geschrieben wurde, in der Folge: „quittiere 1/2“, „vollziehe 1 Deich hält“. */
  schritte: string[];
  /** Lehnt den Schritt ab, mit 422 wie der Server; „quittiere 1/2“ geht vor „quittiere“. */
  ablehnung: Record<string, string>;
  /** Dieser Schritt bekommt keine Antwort: Ob er geschah, weiß nur der Server. */
  ohneAntwort?: Schritt;
  /** Dieser Schritt geschieht, nur die Antwort geht verloren. */
  antwortVerloren?: Schritt;
  /** Was mit dem letzten neuen Auftrag hinausging. */
  erteilt?: NeuerAuftrag;
  /** Die Vorgabe der Quittierfrist in Minuten. */
  vorgabe: number | null;
  /** Hält jeden Schritt auf, bis sie erfüllt ist. */
  halt?: Promise<void>;
  client: QueryClient;
  geh: (ziel: string | number) => void;
  /** „Auftrag erteilen“ auf einer anderen Seite. */
  jump: ReturnType<typeof useErteilenSprung>;
}
type Abruf =
  | 'alle'
  | 'offen'
  | 'vollzogen'
  | 'abgeschlossen'
  | 'zahlen'
  | 'einzeln'
  | 'befehle'
  | 'befehl'
  | 'meldungen'
  | 'eintrag';
type Schritt =
  | 'quittiere'
  | 'undoQuittung'
  | 'beginne'
  | 'undoBeginn'
  | 'vollziehe'
  | 'undoVollzug'
  | 'nimmAb'
  | 'undoAbnahme'
  | 'hebeAuf'
  | 'berichtige'
  | 'erinnere'
  | 'erteile'
  | 'erteileAusMeldung'
  | 'erteileAusEintrag'
  | 'status'
  | 'quittiereBefehl'
  | 'undoBefehl'
  | 'entwirf';
export const stand = {} as Stand;

const API = '/api/incidents/7';
const EINSATZ = {
  id: 7,
  bezeichnung: 'Übung',
  status: 'aktiv',
  einsatzart: 'uebung',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;
const SEITE = 100;
const isOffen = (a: Auftrag) => ['offen', 'in_arbeit'].includes(a.bearbeitungsstatus);

async function antworte(art: Abruf, url: string, daten: () => object) {
  stand.abrufe.push(url.slice(url.indexOf(API) + API.length));
  const stoerung = stand.stoerung[art];
  if (stoerung === 'nie') await new Promise(() => undefined);
  return stoerung
    ? HttpResponse.json({ error: 'Störung am Server' }, { status: Number(stoerung) })
    : HttpResponse.json(daten());
}

/** Grenzt ein wie der Server. */
function filtere(suche: URLSearchParams): Auftrag[] {
  const [q, richtung] = [suche.get('q')?.toLowerCase(), suche.get('richtung')];
  const abschnitt = suche.get('abschnitt_id');
  const einheit = suche.get('einheit_id');
  const empf = abschnitt ? `abschnitt:${abschnitt}` : einheit ? `einheit:${einheit}` : undefined;
  return stand.auftraege.filter(
    (a) =>
      (!q || a.auftrag_text.toLowerCase().includes(q)) &&
      (!richtung || a.richtung === richtung) &&
      matchesEmpfaenger(a.empfaenger, empf),
  );
}

/** Schreibt wie der Server und antwortet mit dem Auftrag danach. */
async function schreibe(
  was: Schritt,
  ziel: string,
  tu: () => object,
  dazu = '',
): Promise<Response> {
  stand.schritte.push([was, ziel, dazu].filter(Boolean).join(' '));
  await stand.halt;
  if (stand.ohneAntwort === was) return HttpResponse.error();
  const grund = stand.ablehnung[`${was} ${ziel}`] ?? stand.ablehnung[was];
  if (grund) return HttpResponse.json({ error: grund }, { status: 422 });
  const antwort = tu();
  if (stand.antwortVerloren === was) return HttpResponse.error();
  return antwort instanceof Response ? antwort : HttpResponse.json(antwort);
}
/** Legt ihn an wie der Server, erteilt von der angemeldeten Person. */
export const erteile = (neu: NeuerAuftrag): Auftrag => {
  stand.erteilt = neu;
  const id = Math.max(0, ...stand.auftraege.map((a) => a.id)) + 1;
  const { empfaenger: an, ...rest } = neu as Partial<Auftrag>;
  const angelegt = auftrag(id, {
    ...rest,
    erstellt_at: alsBackendZeit(serverJetzt()),
    erstellt_von_id: benutzerFixture().id,
    empfaenger: an!.map((e, i) => ({
      ...empfaenger(e.einheit_id ?? 0, { snap_anzeige: NAMEN[e.einheit_id ?? 0] ?? 'Nord' }),
      ...e,
      id: 100 + i,
    })),
  });
  stand.auftraege = [...stand.auftraege, angelegt];
  return angelegt;
};
const NAMEN: Record<number, string> = { 1: 'Trupp 1', 4: 'Trupp 4' };
const nichtDa = () => HttpResponse.json({ error: 'nicht gefunden' }, { status: 404 });

/** Wer und wann, wie es der Server bei einem Schritt der angemeldeten Person festhält. */
export const vonMir = () => ({ at: alsBackendZeit(serverJetzt()), von: benutzerFixture().id });

/** Ändert einen Auftrag am Server, auch wenn es jemand anders tut. */
export const aendere = (id: number, teil: (a: Auftrag) => Partial<Auftrag>): Auftrag => {
  stand.auftraege = stand.auftraege.map((a) => (a.id === id ? { ...a, ...teil(a) } : a));
  return stand.auftraege.find((a) => a.id === id)!;
};
const aendereEmpfaenger = (
  { id, e }: { id?: unknown; e?: unknown },
  teil: (e: AuftragEmpfaenger) => Partial<AuftragEmpfaenger>,
): object => {
  const [auftragId, empfaengerId] = [Number(id), Number(e)];
  const an = stand.auftraege.find((a) => a.id === auftragId)?.empfaenger;
  if (!an?.some((x) => x.id === empfaengerId)) return nichtDa();
  return aendere(auftragId, (a) => ({
    empfaenger: a.empfaenger.map((x) => (x.id === empfaengerId ? { ...x, ...teil(x) } : x)),
    berichtigbar: false,
  }));
};

const toAnzeige = (b: BefehlKopf): BefehlAnzeige => ({
  ...b,
  aktualisiert_at: b.erstellt_at,
  abschnitte: stand.texte[b.id] ?? [],
});
type Quittung = Pick<AuftragEmpfaenger, 'quittiert_at' | 'quittiert_von_id'>;
/** Schon quittiert: Es bleibt beim Ersten, und der Zweite bekommt trotzdem ein Ja. */
const quittiere = (e: Quittung): Quittung => {
  if (e.quittiert_at) return {};
  const { at, von } = vonMir();
  return { quittiert_at: at, quittiert_von_id: von };
};
const ohneQuittung = (): Quittung => ({ quittiert_at: null, quittiert_von_id: null });
/** Setzt oder nimmt eine Quittung im Verteiler, mit den Ablehnungen des Servers. */
const setQuittung = (
  { id, v }: { id?: unknown; v?: unknown },
  teil: (e: Quittung) => Quittung,
): object => {
  const b = stand.befehle.find((x) => x.id === Number(id));
  if (!b?.verteiler.some((e) => e.id === Number(v))) return nichtDa();
  if (!b.is_quittierbar)
    return HttpResponse.json(
      { error: 'Eine neuere Fassung ist freigegeben; quittiert wird nur die jüngste' },
      { status: 422 },
    );
  const neu = {
    ...b,
    verteiler: b.verteiler.map((e) => (e.id === Number(v) ? { ...e, ...teil(e) } : e)),
  };
  stand.befehle = stand.befehle.map((x) => (x.id === b.id ? neu : x));
  return toAnzeige(neu);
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
  stand.auftraege = [auftrag(1)];
  stand.befehle = [];
  stand.texte = {};
  stand.meldungen = [];
  stand.buch = [];
  stand.uebernahmen = [];
  stand.freigaben = {};
  stand.stoerung = {};
  stand.abrufe = [];
  stand.einsatz = EINSATZ;
  stand.schritte = [];
  stand.ablehnung = {};
  stand.ohneAntwort = undefined;
  stand.halt = undefined;
  stand.antwortVerloren = undefined;
  stand.erteilt = undefined;
  stand.vorgabe = null;
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get(API, () => HttpResponse.json(stand.einsatz)),
    http.get(`${API}/sectors`, () => HttpResponse.json([{ id: 5, name: 'Nord' }])),
    http.get(`${API}/units`, () =>
      HttpResponse.json(Object.entries(NAMEN).map(([id, name]) => ({ id: Number(id), name }))),
    ),
    http.get(`${API}/settings`, () =>
      HttpResponse.json({ auftrag_quittierung_frist_min: stand.vorgabe }),
    ),
    http.post(`${API}/tasks`, async ({ request }) => {
      const neu = (await request.json()) as NeuerAuftrag;
      return schreibe('erteile', neu.auftrag_text, () => erteile(neu));
    }),
    http.post(`${API}/reports/:id/task`, async ({ request, params }) => {
      const neu = (await request.json()) as NeuerAuftrag;
      return schreibe('erteileAusMeldung', `${params.id}`, () => {
        const { id } = erteile(neu);
        stand.meldungen = stand.meldungen.map((m) =>
          m.id === Number(params.id) ? { ...m, auftrag_id: id } : m,
        );
        return stand.meldungen.find((m) => m.id === Number(params.id))!;
      });
    }),
    http.post(`${API}/reports/:id/status`, async ({ request, params }) => {
      const { status } = (await request.json()) as Pick<Meldung, 'status'>;
      return schreibe(
        'status',
        `${params.id}`,
        () => {
          stand.meldungen = stand.meldungen.map((m) =>
            m.id === Number(params.id) ? { ...m, status } : m,
          );
          return stand.meldungen.find((m) => m.id === Number(params.id))!;
        },
        status,
      );
    }),
    http.get(`${API}/etb`, ({ request }) => {
      const suche = new URL(request.url).searchParams;
      const ab = stand.buch.findIndex((e) => e.id === Number(suche.get('bis_eintrag')));
      // Wie am Server: Der Anker muss im Einsatz liegen; die Seite beginnt mit ihm.
      if (ab < 0) return HttpResponse.json({ error: 'nicht in diesem Einsatz' }, { status: 422 });
      return antworte('eintrag', request.url, () =>
        stand.buch
          .slice(0, ab + 1)
          .reverse()
          .slice(0, Number(suche.get('limit'))),
      );
    }),
    http.post(`${API}/etb/:id/task`, async ({ request, params }) => {
      const neu = (await request.json()) as NeuerAuftrag;
      return schreibe('erteileAusEintrag', `${params.id}`, () => {
        const { id } = erteile(neu);
        return aendere(id, () => ({ quell_etb_eintrag_id: Number(params.id) }));
      });
    }),
    http.post(`${API}/tasks/:id/recipients/:e/acknowledge`, ({ params }) =>
      schreibe('quittiere', `${params.id}/${params.e}`, () => aendereEmpfaenger(params, quittiere)),
    ),
    http.post(`${API}/tasks/:id/recipients/:e/undo`, ({ params }) =>
      schreibe('undoQuittung', `${params.id}/${params.e}`, () =>
        aendereEmpfaenger(params, ohneQuittung),
      ),
    ),
    http.post(`${API}/tasks/:id/execution`, async ({ request, params }) => {
      const { status, vollzugsmeldung } = (await request.json()) as {
        status: 'offen' | 'in_arbeit' | 'vollzogen';
        vollzugsmeldung?: string;
      };
      const was = { offen: 'undoBeginn', in_arbeit: 'beginne', vollzogen: 'vollziehe' } as const;
      return schreibe(
        was[status],
        `${params.id}`,
        () =>
          aendere(Number(params.id), (a) => ({
            bearbeitungsstatus: status,
            vollzug_status: status,
            berichtigbar: false,
            ...(status === 'offen' && { in_arbeit_at: null }),
            ...(status === 'in_arbeit' && { in_arbeit_at: a.in_arbeit_at ?? vonMir().at }),
            ...(status === 'vollzogen' && {
              vollzogen_at: vonMir().at,
              vollzogen_von_id: vonMir().von,
              vollzugsmeldung,
              fristen_aenderbar: false,
            }),
          })),
        vollzugsmeldung,
      );
    }),
    http.post(`${API}/tasks/:id/execution/undo`, ({ params }) =>
      schreibe('undoVollzug', `${params.id}`, () =>
        aendere(Number(params.id), (a) => {
          const status = a.in_arbeit_at ? 'in_arbeit' : 'offen';
          return {
            bearbeitungsstatus: status,
            vollzug_status: status,
            vollzogen_at: null,
            vollzogen_von_id: null,
            vollzugsmeldung: null,
          };
        }),
      ),
    ),
    http.post(`${API}/tasks/:id/accept`, ({ params }) =>
      schreibe('nimmAb', `${params.id}`, () =>
        aendere(Number(params.id), (a) => ({
          bearbeitungsstatus: 'abgenommen',
          abgenommen_at: a.abgenommen_at ?? vonMir().at,
          abgenommen_von_id: a.abgenommen_at ? a.abgenommen_von_id : vonMir().von,
        })),
      ),
    ),
    http.post(`${API}/tasks/:id/accept/undo`, ({ params }) =>
      schreibe('undoAbnahme', `${params.id}`, () =>
        aendere(Number(params.id), () => ({
          bearbeitungsstatus: 'vollzogen',
          abgenommen_at: null,
          abgenommen_von_id: null,
        })),
      ),
    ),
    http.post(`${API}/tasks/:id/void`, async ({ request, params }) => {
      const { grund } = (await request.json()) as { grund: string };
      return schreibe(
        'hebeAuf',
        `${params.id}`,
        () => aendere(Number(params.id), () => ({ ...AUFGEHOBEN, aufhebungsgrund: grund })),
        grund,
      );
    }),
    http.patch(`${API}/tasks/:id`, async ({ request, params }) => {
      const patch = (await request.json()) as AuftragPatch;
      return schreibe(
        'berichtige',
        `${params.id}`,
        () =>
          aendere(Number(params.id), (a) => {
            const { empfaenger, ...rest } = patch as Partial<Auftrag>;
            const neue = empfaenger?.map((e, i) => ({ ...a.empfaenger[0], ...e, id: 100 + i }));
            return { ...rest, empfaenger: neue ?? a.empfaenger };
          }),
        JSON.stringify(patch),
      );
    }),
    http.post(`${API}/reminders`, async ({ request }) => {
      const { titel, bezug_typ, bezug_id } = (await request.json()) as NeueErinnerung;
      return schreibe('erinnere', `${bezug_typ} ${bezug_id}`, () => ({ id: 60 }), titel);
    }),
    http.get('/api/user-settings', () => HttpResponse.json({})),
    http.get('/api/command-roles', () => HttpResponse.json(TEST_VORSCHLAEGE.katalog)),
    http.get(`${API}/reports/:id`, ({ params }) => {
      const gefunden = stand.meldungen.find((m) => m.id === Number(params.id));
      return gefunden ? HttpResponse.json(gefunden) : nichtDa();
    }),
    http.get(`${API}/module-access`, () => HttpResponse.json(freigabenFixture(stand.freigaben))),
    http.get(`${API}/takeovers`, () => HttpResponse.json(stand.uebernahmen)),
    http.post(`${API}/orders`, async ({ request }) => {
      const neu = (await request.json()) as Pick<BefehlKopf, 'vorlage' | 'titel'>;
      return schreibe('entwirf', `${neu.vorlage} ${neu.titel}`, () => {
        const id = Math.max(0, ...stand.befehle.map((b) => b.id)) + 1;
        const angelegt = befehl(id, {
          ...ENTWURF,
          ...neu,
          verteiler: [],
          ersteller_id: benutzerFixture().id,
          erstellt_at: alsBackendZeit(serverJetzt()),
        });
        stand.befehle = [...stand.befehle, angelegt];
        return toAnzeige(angelegt);
      });
    }),
    http.post(`${API}/orders/:id/distribution/:v/acknowledge`, ({ params }) =>
      schreibe('quittiereBefehl', `${params.id}/${params.v}`, () => setQuittung(params, quittiere)),
    ),
    http.post(`${API}/orders/:id/distribution/:v/undo`, ({ params }) =>
      schreibe('undoBefehl', `${params.id}/${params.v}`, () => setQuittung(params, ohneQuittung)),
    ),
    http.get(`${API}/orders/:id`, ({ request, params }) => {
      const b = stand.befehle.find((x) => x.id === Number(params.id));
      if (!b && !stand.stoerung.befehl) return nichtDa();
      return antworte('befehl', request.url, () => toAnzeige(b!));
    }),
    http.get(`${API}/orders`, ({ request }) =>
      antworte('befehle', request.url, () => stand.befehle),
    ),
    http.get(`${API}/reports`, ({ request }) =>
      antworte('meldungen', request.url, () => stand.meldungen),
    ),
    http.get(`${API}/tasks/metrics`, ({ request }) =>
      antworte('zahlen', request.url, () => {
        const alle = filtere(new URL(request.url).searchParams);
        const offen = alle.filter(isOffen).length;
        // Wie am Server: Vollzogene ohne Abnahme zählen zu den abgeschlossenen.
        return { offen, abgeschlossen: alle.length - offen };
      }),
    ),
    http.get(`${API}/tasks/:id`, ({ request, params }) => {
      const gefunden = stand.auftraege.find((a) => a.id === Number(params.id));
      if (gefunden || stand.stoerung.einzeln)
        return antworte('einzeln', request.url, () => gefunden!);
      return nichtDa();
    }),
    http.get(`${API}/tasks`, ({ request }) => {
      const suche = new URL(request.url).searchParams;
      const alle = filtere(suche);
      if (suche.get('phase') === 'offen')
        return antworte('offen', request.url, () => alle.filter(isOffen));
      if (suche.get('status') === 'vollzogen')
        return antworte('vollzogen', request.url, () =>
          alle.filter((a) => a.bearbeitungsstatus === 'vollzogen'),
        );
      if (!suche.has('phase')) return antworte('alle', request.url, () => alle);
      return antworte('abgeschlossen', request.url, () => {
        const vor = suche.get('vor_id');
        const at = (a: Auftrag) => auftragAbschlussCursor(a).zeit;
        const liste = alle
          .filter((a) => !isOffen(a))
          .sort((a, b) => at(b).localeCompare(at(a)) || b.id - a.id);
        const ab = vor ? liste.findIndex((a) => a.id === Number(vor)) + 1 : 0;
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
  stand.jump = useErteilenSprung(7);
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
      {/* Im Rahmen stehen sie unter „Mehr“. */}
      {seite?.mehr?.map(({ text, onWahl, gesperrt }) => (
        <Taste key={text} gesperrt={gesperrt} onClick={onWahl}>
          {text}
        </Taste>
      ))}
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={(ziel) => navigate(ziel)} />
    </>
  );
}

export const renderSeite = (ziel = 'auftraege') =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <SchritteProvider einsatzId={7}>
            <Umgebung />
            <Routes>
              <Route path="/einsaetze/:id/auftraege" element={<AuftraegeSeite />} />
              <Route path="*" element={<p>woanders</p>} />
            </Routes>
          </SchritteProvider>
        </QuittungProvider>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${ziel}` },
  );

/** Die Adresse hinter dem Einsatz, `auftraege?frage=quittung`. */
export const ort = () => screen.getByTestId('adresse').textContent!.replace('/einsaetze/7/', '');
export const akte = (name: string) => screen.findByRole('complementary', { name });
/** Was unten in der Akte steht. */
export const fuss = () =>
  [...document.querySelectorAll('.ll-akte-fuss button')].map((e) => e.textContent);
/** Die gefüllte Taste darunter. */
export const hell = () => document.querySelector('.ll-akte-fuss .ll-taste-haupt')?.textContent;
/** Was die Quittung unten sagt. */
export const quittung = () => document.querySelector('.ll-quittung')?.textContent ?? '';
/** „Quittung fehlt 1: auftrag-1“ je Gruppe, in der Folge am Schirm. */
export const gruppen = () =>
  [...document.querySelectorAll<HTMLElement>('.ll-zeilen-gruppe')].map((g) => {
    const ids = [...g.querySelectorAll('.ll-zeilen-zeile')].map((z) => z.id);
    return `${within(g).getByRole('heading').textContent}: ${ids.join(', ')}`.trim();
  });

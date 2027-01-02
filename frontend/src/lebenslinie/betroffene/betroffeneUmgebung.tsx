import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import type { VerbleibEingabe } from '../../api/einsatzPerson';
import type { EinsatzAnzeige, Person, Sichtung, Uhs, UhsPlatz } from '../../api/types';
import { serverJetzt } from '../../offline/serveruhr';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider, Taste } from '../bausteine';
import { SchritteProvider } from '../kraefte/SchritteContext';
import { SeiteProvider, useAngemeldeteSeite } from '../rahmen/SeiteContext';
import BetroffeneSeite from './BetroffeneSeite';
import { person } from './personFixture';

/** Die Liste der Betroffenen mit einem kleinen Stand hinter msw. `resetStand` vor jedem Test. */
interface Stand {
  personen: Person[];
  freigaben: Parameters<typeof freigabenFixture>[0];
  einsatz: EinsatzAnzeige;
  /** Antwortet statt der Liste; `'nie'` lässt sie hängen. */
  stoerung?: number | 'nie';
  /** Hält die nächsten Listen auf, bis sie erfüllt ist. */
  listeHalt?: Promise<void>;
  /** Was die Erfassung ablehnt: `'netz'` bekommt keine Antwort. */
  erfassen?: 'netz';
  /** Lehnt den Schritt ab: Code und Grund des Servers; `'netz'` bekommt keine Antwort. */
  ablehnung: Partial<Record<Schritt, readonly [number, string] | 'netz'>>;
  /** Was geschrieben wurde, in der Folge: „sichte 101 sk1 Atemnot“. */
  schritte: string[];
  /** Was als Verbleib ankam, der letzte hinten. */
  verbleibe: VerbleibEingabe[];
  uhs: Partial<Uhs>[];
  /** Die Plätze der UHS 3; `null` lädt sie nicht. */
  plaetze: Partial<UhsPlatz>[] | null;
  /** Beim Zurücknehmen ist der Platz nicht mehr frei. */
  isPlatzWeg?: boolean;
  /** Hält jeden Schritt auf, bis sie erfüllt ist. */
  halt?: Promise<void>;
  /** Jeder Abruf unter dem Einsatz, „GET /persons“. */
  abrufe: string[];
  client: QueryClient;
  geh: (ziel: string) => void;
}
type Schritt =
  | 'sichte'
  | 'status'
  | 'zustand'
  | 'notiz'
  | 'verbleib'
  | 'belegung'
  | 'aktiviere'
  | 'zurueck'
  | 'abgleich';
export const stand = {} as Stand;

const API = '/api/incidents/7';

/** Schreibt den Schritt mit; liefert die Ablehnung oder am Spiegel den Antrag. */
const tu = async (schritt: Schritt, was: string) => {
  stand.schritte.push(`${schritt} ${was}`.trim());
  await stand.halt;
  const nein = stand.ablehnung[schritt];
  if (nein === 'netz') return HttpResponse.error();
  if (nein) return HttpResponse.json({ error: nein[1] }, { status: nein[0] });
  // Der Spiegel legt für die führende Instanz einen Antrag ab, hier ändert sich nichts.
  return stand.einsatz.spiegel
    ? HttpResponse.json({ antrag: { id: 1, zustand: 'ausstehend' } }, { status: 202 })
    : undefined;
};
/** Wo die Person vor ihrer letzten Belegung war. */
let vorAustritt: Person | undefined;
/** Ändert eine Person am Server. */
export const change = (id: number, teil: (p: Person) => Partial<Person>): Person => {
  stand.personen = stand.personen.map((p) => (p.id === id ? { ...p, ...teil(p) } : p));
  return stand.personen.find((p) => p.id === id)!;
};

export const resetStand = () => {
  setzeOnline(true);
  stand.personen = [person(1)];
  stand.freigaben = {};
  stand.stoerung = undefined;
  stand.listeHalt = undefined;
  stand.erfassen = undefined;
  stand.ablehnung = {};
  stand.schritte = [];
  stand.verbleibe = [];
  stand.uhs = [
    { id: 3, bezeichnung: 'UHS Nord', status: 'aktiv' },
    { id: 4, bezeichnung: 'UHS Süd', status: 'geplant' },
  ];
  stand.plaetze = [
    { id: 31, uhs_id: 3, bezeichnung: 'Bett 1', verfuegbarkeit: 'frei' },
    { id: 32, uhs_id: 3, bezeichnung: 'Bett 2', verfuegbarkeit: 'gesperrt' },
  ];
  stand.isPlatzWeg = false;
  stand.halt = undefined;
  stand.abrufe = [];
  stand.einsatz = {
    id: 7,
    bezeichnung: 'Übung',
    status: 'aktiv',
    einsatzart: 'uebung',
    meine_rolle: 'einsatzleitung',
    meine_rechte: rechteFuer('einsatzleitung'),
  } as EinsatzAnzeige;
  server.use(
    // Schreibt jeden Abruf mit und lässt ihn durch.
    http.all(`${API}/*`, ({ request }) => {
      const { pathname, search } = new URL(request.url);
      stand.abrufe.push(`${request.method} ${pathname.slice(API.length)}${search}`);
      return undefined;
    }),
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/user-settings', () => HttpResponse.json({})),
    http.get(API, () => HttpResponse.json(stand.einsatz)),
    http.get(`${API}/module-access`, () => HttpResponse.json(freigabenFixture(stand.freigaben))),
    http.get(`${API}/uhs`, () => HttpResponse.json(stand.uhs)),
    http.get(`${API}/uhs/:id`, ({ params }) =>
      stand.plaetze
        ? HttpResponse.json({
            ...stand.uhs.find((u) => u.id === Number(params.id)),
            plaetze: stand.plaetze.filter((p) => p.uhs_id === Number(params.id)),
          })
        : HttpResponse.json({ error: 'Störung' }, { status: 500 }),
    ),
    http.post(`${API}/uhs/:id/status`, async ({ params, request }) => {
      const { status } = (await request.json()) as Pick<Uhs, 'status'>;
      const id = Number(params.id);
      const nein = await tu('aktiviere', `${id} ${status}`);
      if (nein) return nein;
      stand.uhs = stand.uhs.map((u) => (u.id === id ? { ...u, status } : u));
      return HttpResponse.json(stand.uhs.find((u) => u.id === id));
    }),
    http.get(`${API}/persons/transport-means`, () =>
      HttpResponse.json({
        im_einsatz: [{ einsatz_fahrzeug_id: 51, funkrufname: 'Ahlen 1/83-1', fahrzeugtyp: 'RTW' }],
        bisher: ['Christoph 8'],
        stamm: [],
      }),
    ),
    http.get(`${API}/persons/hospitals`, () =>
      HttpResponse.json([{ id: 1, name: 'Klinikum Mitte', location: 'Ahlen', specialties: [] }]),
    ),
    http.get(`${API}/care`, () =>
      HttpResponse.json({
        stellen: [{ id: 6, bezeichnung: 'Turnhalle', status: 'offen' }],
      }),
    ),
    http.patch(`${API}/persons/:pid`, async ({ params, request }) => {
      const { zustand, erwartet } = (await request.json()) as {
        zustand: string | null;
        erwartet?: { zustand?: string | null };
      };
      const id = Number(params.pid);
      const nein = await tu('zustand', `${id} ${zustand ?? ''}`);
      if (nein) return nein;
      const jetzt = stand.personen.find((p) => p.id === id)?.zustand ?? null;
      return (erwartet?.zustand ?? null) === jetzt
        ? HttpResponse.json(change(id, () => ({ zustand })))
        : HttpResponse.json({ error: 'veraltet', grund: 'veraltet' }, { status: 409 });
    }),
    http.post(`${API}/persons/:pid/notes`, async ({ params, request }) => {
      const { text } = (await request.json()) as { text: string };
      return (
        (await tu('notiz', `${String(params.pid)} ${text}`)) ??
        HttpResponse.json({ id: 1, text }, { status: 201 })
      );
    }),
    http.post(`${API}/persons/:pid/whereabouts`, async ({ params, request }) => {
      const daten = (await request.json()) as VerbleibEingabe;
      const id = Number(params.pid);
      const nein = await tu('verbleib', `${id} ${daten.art} ${daten.status ?? ''}`);
      if (nein) return nein;
      stand.verbleibe.push(daten);
      change(id, () => ({
        aktuelle_verbleib_art: daten.art,
        aktuelles_verbleib_ziel: daten.ziel,
        aktueller_verbleib_status: daten.status,
        aktuelles_einsatz_fahrzeug_id: daten.einsatz_fahrzeug_id,
        versorgung:
          daten.transport_durch === 'eigen' && daten.status !== 'uebergeben'
            ? 'unterwegs'
            : 'abgeschlossen',
      }));
      return HttpResponse.json({ id: 1, person_id: id, ...daten }, { status: 201 });
    }),
    http.post(`${API}/persons/:pid/uhs-occupancy`, async ({ params, request }) => {
      const { art, uhs_id, platz_id, notiz } = (await request.json()) as Record<string, unknown>;
      const id = Number(params.pid);
      const wo = [art, uhs_id, platz_id, notiz].filter((x) => x != null).join(' ');
      const nein = await tu('belegung', `${id} ${wo}`);
      if (nein) return nein;
      const neu = { aktuelle_uhs_id: uhs_id ?? null, aktueller_platz_id: platz_id ?? null };
      vorAustritt = change(id, () => ({}));
      change(id, () => neu as Partial<Person>);
      return HttpResponse.json({ id: 77, art, uhs_id, platz_id }, { status: 201 });
    }),
    http.post(`${API}/persons/:pid/uhs-occupancy/:bid/undo`, async ({ params }) => {
      const id = Number(params.pid);
      const nein = await tu('zurueck', `${id} ${String(params.bid)}`);
      if (nein) return nein;
      const { aktuelle_uhs_id, aktueller_platz_id } = vorAustritt!;
      const platz_id = stand.isPlatzWeg ? null : aktueller_platz_id;
      change(id, () => ({ aktuelle_uhs_id, aktueller_platz_id: platz_id }));
      return HttpResponse.json({
        ereignis: { id: 78, art: 'eintritt', uhs_id: aktuelle_uhs_id, platz_id },
        ohne_platz: stand.isPlatzWeg,
      });
    }),
    http.post(`${API}/persons/:pid/matches`, async ({ params, request }) => {
      const daten = Object.values((await request.json()) as object).join(' ');
      return (
        (await tu('abgleich', `${String(params.pid)} ${daten}`)) ??
        HttpResponse.json({ id: 1 }, { status: 201 })
      );
    }),
    http.get(`${API}/persons`, async () => {
      if (stand.stoerung === 'nie') await new Promise(() => undefined);
      await stand.listeHalt;
      return stand.stoerung
        ? HttpResponse.json({ error: 'Störung' }, { status: Number(stand.stoerung) })
        : HttpResponse.json(stand.personen);
    }),
    http.post(`${API}/persons`, async ({ request }) => {
      if (stand.erfassen === 'netz') return HttpResponse.error();
      const neu = person(stand.personen.length + 1, {
        ...((await request.json()) as Partial<Person>),
        erfasst_at: alsBackendZeit(serverJetzt()),
        erfasst_von: benutzerFixture().id,
      });
      stand.personen = [...stand.personen, neu];
      return HttpResponse.json(neu, { status: 201 });
    }),
    http.post(`${API}/persons/:pid/triage`, async ({ params, request }) => {
      const { kategorie, notiz } = (await request.json()) as Sichtung;
      const id = Number(params.pid);
      const nein = await tu('sichte', `${id} ${kategorie} ${notiz ?? ''}`);
      if (nein) return nein;
      const gesichtet_at = alsBackendZeit(serverJetzt());
      change(id, (p) => ({
        aktuelle_sichtung: kategorie,
        aktuelle_sichtung_at: gesichtet_at,
        status: p.status === 'erfasst' ? 'betroffen' : p.status,
      }));
      return HttpResponse.json({ id: 1, person_id: id, kategorie, notiz, gesichtet_at });
    }),
    http.post(`${API}/persons/:pid/status`, async ({ params, request }) => {
      const { status } = (await request.json()) as Pick<Person, 'status'>;
      const id = Number(params.pid);
      const nein = await tu('status', `${id} ${status}`);
      return nein ?? HttpResponse.json(change(id, () => ({ status })));
    }),
  );
};

function Umgebung() {
  stand.client = useQueryClient();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const seite = useAngemeldeteSeite();
  stand.geh = (ziel) => void navigate(ziel);
  return (
    <>
      <p data-testid="adresse">{decodeURIComponent(pathname + search)}</p>
      <p data-testid="titel">{seite?.titel}</p>
      {/* Im Rahmen stehen die weiteren unter „Mehr“. */}
      {seite &&
        [
          ...(seite.haupt ? [{ ...seite.haupt, onWahl: seite.haupt.onClick }] : []),
          ...(seite.mehr ?? []),
        ].map(({ text, onWahl, gesperrt }) => (
          <span key={text} data-testid="rahmen">
            <Taste gesperrt={gesperrt} onClick={onWahl}>
              {text}
            </Taste>
          </span>
        ))}
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={stand.geh} />
    </>
  );
}

export const renderSeite = (ziel = 'personen') =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <SchritteProvider einsatzId={7}>
            <Umgebung />
            <Routes>
              <Route path="/einsaetze/:id/personen" element={<BetroffeneSeite />} />
              <Route path="*" element={<p>woanders</p>} />
            </Routes>
          </SchritteProvider>
        </QuittungProvider>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${ziel}` },
  );

/** Die Adresse hinter dem Einsatz, `personen?sichtung=sk1`. */
export const ort = () => screen.getByTestId('adresse').textContent!.replace('/einsaetze/7/', '');
/** Eine Taste, die die Seite dem Rahmen gibt. */
export const imRahmen = async (name: string) =>
  within(
    (await screen.findAllByTestId('rahmen')).find((e) => e.textContent?.startsWith(name))!,
  ).getByRole('button');
/** „nicht gesichtet 1: person-101“ je Gruppe, in der Folge am Schirm. */
export const gruppen = () =>
  [...document.querySelectorAll<HTMLElement>('.ll-zeilen-gruppe')].map((g) => {
    const ids = [...g.querySelectorAll('.ll-zeilen-zeile')].map((z) => z.id);
    return `${within(g).queryByRole('heading')?.textContent ?? ''}: ${ids.join(', ')}`.trim();
  });

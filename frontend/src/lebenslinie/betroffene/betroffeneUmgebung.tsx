import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import type { EinsatzAnzeige, Person } from '../../api/types';
import { serverJetzt } from '../../offline/serveruhr';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { QuittungPlatz, QuittungProvider, Taste } from '../bausteine';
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
  /** Was die Erfassung ablehnt: `'netz'` bekommt keine Antwort. */
  erfassen?: 'netz';
  /** Jeder Abruf unter dem Einsatz, „GET /persons“. */
  abrufe: string[];
  client: QueryClient;
  geh: (ziel: string) => void;
}
export const stand = {} as Stand;

const API = '/api/incidents/7';

export const resetStand = () => {
  setzeOnline(true);
  stand.personen = [person(1)];
  stand.freigaben = {};
  stand.stoerung = undefined;
  stand.erfassen = undefined;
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
    http.get(`${API}/uhs`, () => HttpResponse.json([{ id: 3, bezeichnung: 'UHS Nord' }])),
    http.get(`${API}/persons`, async () => {
      if (stand.stoerung === 'nie') await new Promise(() => undefined);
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
    </>
  );
}

export const renderSeite = (ziel = 'personen') =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <Umgebung />
          <Routes>
            <Route path="/einsaetze/:id/personen" element={<BetroffeneSeite />} />
            <Route path="*" element={<p>woanders</p>} />
          </Routes>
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

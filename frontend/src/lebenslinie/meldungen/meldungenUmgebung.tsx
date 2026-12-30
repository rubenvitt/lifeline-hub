import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import type { EinsatzAnzeige, Meldung } from '../../api/types';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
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

export const resetStand = () => {
  stand.meldungen = [meldung(1), meldung(2, { status: 'gesichtet' })];
  stand.freigaben = {};
  stand.stoerung = {};
  stand.abrufe = [];
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get(API, () => HttpResponse.json(EINSATZ)),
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
    </>
  );
}

export const renderSeite = (ziel = 'meldungen', client?: QueryClient) =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <Umgebung />
        <Routes>
          <Route path="/einsaetze/:id/meldungen" element={<MeldungenSeite sicht="meldungen" />} />
          <Route path="/einsaetze/:id/lagemeldungen" element={<MeldungenSeite sicht="lage" />} />
          <Route path="/weg" element={<p>woanders</p>} />
        </Routes>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${ziel}`, client },
  );

/** Die Adresse hinter dem Einsatz, `meldungen?frage=neu`. */
export const ort = () => screen.getByTestId('adresse').textContent!.replace('/einsaetze/7/', '');
export const akte = (absender: string) => screen.findByRole('complementary', { name: absender });
/** „Neu 1: Trupp 1“ je Gruppe, in der Folge am Schirm. */
export const gruppen = () =>
  screen.queryAllByRole('region').map((g) => {
    const wer = within(g)
      .queryAllByRole('button')
      .map((z) => z.querySelector('.ll-meldung-von > span:last-child')?.textContent);
    return `${within(g).getByRole('heading').textContent}: ${wer.join(', ')}`;
  });

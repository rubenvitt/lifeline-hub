import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { auftragAbschlussCursor } from '../../api/auftraege';
import type { Auftrag, BefehlKopf, Meldung, UebernahmeAnzeige } from '../../api/types';
import { matchesEmpfaenger } from '../../auftraege/empfaengerFilterKern';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { SeiteProvider, useAngemeldeteSeite } from '../rahmen/SeiteContext';
import AuftraegeSeite from './AuftraegeSeite';
import { auftrag } from './auftragFixture';

/**
 * Die Seite der Aufträge mit einem kleinen Stand hinter msw. Wer sie nutzt, leert den Browserspeicher
 * und ruft `resetStand` vor jedem Test.
 */
interface Stand {
  /** Alle Aufträge des Einsatzes, auch die abgeschlossenen. */
  auftraege: Auftrag[];
  befehle: BefehlKopf[];
  /** Die offenen Meldungen. */
  meldungen: Meldung[];
  uebernahmen: UebernahmeAnzeige[];
  freigaben: Parameters<typeof freigabenFixture>[0];
  /** Antwortet statt des Stands, je Abruf; `'nie'` lässt ihn hängen. */
  stoerung: Partial<Record<Abruf, number | 'nie'>>;
  abrufe: string[];
  client: QueryClient;
  geh: (ziel: string | number) => void;
}
type Abruf =
  'offen' | 'vollzogen' | 'abgeschlossen' | 'zahlen' | 'einzeln' | 'befehle' | 'meldungen';
export const stand = {} as Stand;

const API = '/api/incidents/7';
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

export const resetStand = () => {
  setzeOnline(true);
  stand.auftraege = [auftrag(1)];
  stand.befehle = [];
  stand.meldungen = [];
  stand.uebernahmen = [];
  stand.freigaben = {};
  stand.stoerung = {};
  stand.abrufe = [];
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get(`${API}/module-access`, () => HttpResponse.json(freigabenFixture(stand.freigaben))),
    http.get(`${API}/takeovers`, () => HttpResponse.json(stand.uebernahmen)),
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
      return HttpResponse.json({ error: 'nicht gefunden' }, { status: 404 });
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
  stand.geh = (ziel) => void (typeof ziel === 'number' ? navigate(ziel) : navigate(ziel));
  return (
    <>
      <p data-testid="adresse">{decodeURIComponent(pathname + search)}</p>
      <p data-testid="titel">{seite?.titel}</p>
    </>
  );
}

export const renderSeite = (ziel = 'auftraege') =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <Umgebung />
        <Routes>
          <Route path="/einsaetze/:id/auftraege" element={<AuftraegeSeite />} />
          <Route path="*" element={<p>woanders</p>} />
        </Routes>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${ziel}` },
  );

/** Die Adresse hinter dem Einsatz, `auftraege?frage=quittung`. */
export const ort = () => screen.getByTestId('adresse').textContent!.replace('/einsaetze/7/', '');
export const akte = (name: string) => screen.findByRole('complementary', { name });
/** „Quittung fehlt 1: auftrag-1“ je Gruppe, in der Folge am Schirm. */
export const gruppen = () =>
  [...document.querySelectorAll<HTMLElement>('.ll-zeilen-gruppe')].map((g) => {
    const ids = [...g.querySelectorAll('.ll-zeilen-zeile')].map((z) => z.id);
    return `${within(g).getByRole('heading').textContent}: ${ids.join(', ')}`.trim();
  });

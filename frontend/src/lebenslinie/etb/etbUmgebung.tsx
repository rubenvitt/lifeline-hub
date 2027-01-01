import type { QueryClient } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { vi } from 'vitest';
import type { EinsatzAnzeige, EtbEintragAnzeige, EtbLesemarke, EtbTyp } from '../../api/types';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { CommandPaletteProvider } from '../../command-palette/CommandPaletteProvider';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { ThemeModeProvider } from '../../theme/ThemeModeProvider';
import { AblehnungPlatz, QuittungPlatz, QuittungProvider } from '../bausteine';
import { SchritteProvider } from '../kraefte/SchritteContext';
import { EintragenContext, type EintragenVorgabe } from '../rahmen/eintragenKontext';
import { useHinweisPlatz } from '../rahmen/PlatzContext';
import { SeiteProvider, useAngemeldeteSeite } from '../rahmen/SeiteContext';
import { eintrag, system } from './etbFixture';
import EtbSeite from './EtbSeite';
import { offenLeerenFuerTests } from './useOffen';

/**
 * Die Seite des Tagebuchs mit einem kleinen Stand hinter msw. Wer sie nutzt, leert den Browserspeicher
 * und ruft `resetStand` vor jedem Test.
 */
interface Stand {
  /** Das ganze Buch, älteste zuerst. */
  buch: EtbEintragAnzeige[];
  /** Antwortet statt des Stands. */
  stoerung: Partial<Record<'liste' | 'marke', number>>;
  /** So lange kommt keine Lesemarke. */
  haltMarke: Promise<void> | null;
  /** Hält die Liste auf, bis sie erfüllt ist. */
  halt?: Promise<void>;
  /** Die Suchteile aller Listenabrufe. */
  abrufe: string[];
  marke: EtbLesemarke;
  /** Bis wohin die Seite die Marke setzte. */
  gemerkt: number[];
  einsatz: EinsatzAnzeige;
  freigaben: Parameters<typeof freigabenFixture>[0];
  /** Ende und Eintrag der letzten Lagebesprechung. */
  lb: { abgehalten_at: string; etb_eintrag_id: number } | null;
  /** Was die Seite anlegte, je Weg der Rumpf. */
  gesendet: { weg: 'etb' | 'reminders' | 'task'; rumpf: Record<string, unknown> }[];
  /** Antwortet dort statt des Stands, mit diesem Grund. */
  ablehnung: Partial<Record<'etb' | 'reminders' | 'task', string>>;
  /** Hält jedes Schreiben auf, bis sie erfüllt ist. */
  haltSenden?: Promise<void>;
  /** Ob der Rahmen „Eintragen“ hat, und womit die Seite es öffnete. */
  hasEintragen: boolean;
  geoeffnet: EintragenVorgabe[];
  client: QueryClient;
  geh: (ziel: string | number) => void;
}
export const stand = {} as Stand;

const API = '/api/incidents/7';
const TYPEN: EtbTyp[] = ['meldung', 'anordnung', 'lage', 'entscheidung', 'system', 'berichtigung'];

/** Filtert wie der Server; die Volltextsuche nur nach Wortteilen. */
function trifft(e: EtbEintragAnzeige, p: URLSearchParams): boolean {
  const q = p.get('q')?.toLowerCase();
  return (
    (!q || e.inhalt.toLowerCase().includes(q)) &&
    (!p.get('typ') || e.typ === p.get('typ')) &&
    (!p.get('von') || e.ereigniszeit >= p.get('von')!) &&
    (!p.get('bis') || e.ereigniszeit < p.get('bis')!) &&
    (!p.get('einheit_id') ||
      (e.einheiten ?? []).some((x) => String(x.id) === p.get('einheit_id'))) &&
    !(p.get('ohne_system') === 'true' && e.typ === 'system')
  );
}

const nachZeit = (a: EtbEintragAnzeige, b: EtbEintragAnzeige) =>
  a.ereigniszeit.localeCompare(b.ereigniszeit) || a.id - b.id;

/** Eine Seite wie vom Server: neueste zuerst. */
function seite(p: URLSearchParams): EtbEintragAnzeige[] {
  const zahl = (name: string) => (p.has(name) ? Number(p.get(name)) : null);
  const isZeit = p.get('ordnung') === 'zeit';
  const alle = stand.buch.filter((e) => trifft(e, p));
  if (isZeit) alle.sort(nachZeit);
  const bezug = (id: number) => stand.buch.find((e) => e.id === id)!;
  const vor = (id: number | null, mit: boolean) => (e: EtbEintragAnzeige) =>
    id === null || nachZeit(e, bezug(id)) < (mit ? 1 : 0);
  const limit = zahl('limit') ?? 100;
  const ab = zahl('after_lfd_nr');
  const nach = zahl('after_eintrag') ?? zahl('ab_eintrag');
  if (ab !== null)
    return alle
      .filter((e) => e.lfd_nr > ab)
      .slice(0, limit)
      .reverse();
  if (nach !== null)
    return alle
      .filter((e) => nachZeit(e, bezug(nach)) >= (p.has('ab_eintrag') ? 0 : 1))
      .slice(0, limit)
      .reverse();
  return alle
    .filter((e) => e.lfd_nr < (zahl('before_lfd_nr') ?? Infinity))
    .filter(vor(zahl('before_eintrag'), false))
    .filter(vor(zahl('bis_eintrag'), true))
    .slice(-limit)
    .reverse();
}

const zaehle = (p: URLSearchParams) => {
  const treffer = stand.buch.filter((e) => trifft(e, p));
  return {
    gesamt: treffer.length,
    je_typ: Object.fromEntries(TYPEN.map((t) => [t, treffer.filter((e) => e.typ === t).length])),
  };
};

const schreibweg = (
  weg: Stand['gesendet'][number]['weg'],
  pfad: string,
  antwort: (rumpf: Record<string, unknown>) => object,
) =>
  http.post(`${API}${pfad}`, async ({ request }) => {
    const rumpf = (await request.json()) as Record<string, unknown>;
    stand.gesendet.push({ weg, rumpf });
    await stand.haltSenden;
    const grund = stand.ablehnung[weg];
    return grund
      ? HttpResponse.json({ error: grund }, { status: 422 })
      : HttpResponse.json(antwort(rumpf), { status: 201 });
  });

const EINSATZ = {
  id: 7,
  bezeichnung: 'Übung',
  status: 'aktiv',
  einsatzart: 'uebung',
  meine_rolle: 'einsatzleitung',
  meine_rechte: rechteFuer('einsatzleitung'),
} as EinsatzAnzeige;

export const resetStand = () => {
  setzeOnline(true);
  offenLeerenFuerTests();
  Object.assign(stand, {
    buch: [
      system(1),
      eintrag(2, { inhalt: 'Pegel steigt' }),
      eintrag(3, { typ: 'anordnung', inhalt: 'Deich sichern' }),
      eintrag(4, { inhalt: 'Deich gesichert' }),
    ],
    stoerung: {},
    haltMarke: null,
    halt: undefined,
    abrufe: [],
    marke: { neue_anzahl: 0, hoechste_lfd_nr: 4, gesichtet_lfd_nr: 4 },
    gemerkt: [],
    einsatz: EINSATZ,
    freigaben: {},
    lb: null,
    gesendet: [],
    ablehnung: {},
    haltSenden: undefined,
    hasEintragen: true,
    geoeffnet: [],
  });
  server.use(
    schreibweg('etb', '/etb', (rumpf) => {
      const nr = Math.max(0, ...stand.buch.map((e) => e.lfd_nr)) + 1;
      const neu = eintrag(nr, { erfasser_id: 1, ...rumpf });
      stand.buch.push(neu);
      return neu;
    }),
    schreibweg('reminders', '/reminders', (rumpf) => ({ id: 91, ...rumpf })),
    schreibweg('task', '/etb/:eintragId/task', () => ({ id: 61, lfd_nr: 8 })),
    http.get(`${API}/sectors`, () => HttpResponse.json([])),
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get(API, () => HttpResponse.json(stand.einsatz)),
    http.get(`${API}/module-access`, () => HttpResponse.json(freigabenFixture(stand.freigaben))),
    http.get(`${API}/briefing`, () => HttpResponse.json({ letzte_lagebesprechung: stand.lb })),
    http.get(`${API}/units`, () => HttpResponse.json([{ id: 5, name: 'THW FGr W/P' }])),
    http.get(`${API}/documents`, () => HttpResponse.json([])),
    http.get(`${API}/etb`, async ({ request }) => {
      const { search, searchParams } = new URL(request.url);
      stand.abrufe.push(search);
      await stand.halt;
      const status = stand.stoerung.liste;
      return status
        ? HttpResponse.json({ error: 'Störung am Server' }, { status })
        : HttpResponse.json(seite(searchParams));
    }),
    http.get(`${API}/etb/counts`, ({ request }) =>
      HttpResponse.json(zaehle(new URL(request.url).searchParams)),
    ),
    http.get(`${API}/etb/read-marker`, async () => {
      await stand.haltMarke;
      return HttpResponse.json(stand.marke);
    }),
    http.post(`${API}/etb/read-marker`, async ({ request }) => {
      if (stand.stoerung.marke)
        return HttpResponse.json({ error: 'Störung' }, { status: stand.stoerung.marke });
      const { bis_lfd_nr: bis } = (await request.json()) as { bis_lfd_nr: number };
      stand.gemerkt.push(bis);
      const neue = stand.buch.filter((e) => e.lfd_nr > bis && e.erfasser_id !== 1);
      stand.marke = { ...stand.marke, neue_anzahl: neue.length, gesichtet_lfd_nr: bis };
      return HttpResponse.json(stand.marke);
    }),
  );
};

const EINTRAGEN = {
  open: (vorgabe: EintragenVorgabe = {}) => void stand.geoeffnet.push(vorgabe),
};

/** Der Rahmen, soweit die Seite ihn braucht: Titel, „Mehr“, Hinweisplatz quer, Quittung. */
function Umgebung({ isQuer }: { isQuer: boolean }) {
  const ort = useLocation();
  stand.geh = useNavigate() as Stand['geh'];
  const seite = useAngemeldeteSeite();
  const { setHinweisOrt, hasHinweis } = useHinweisPlatz();
  return (
    <>
      <span data-testid="adresse">{ort.pathname + ort.search}</span>
      <h1>{seite?.titel}</h1>
      <div data-testid="kopf" data-haelt={hasHinweis ? '' : undefined}>
        {isQuer && <div ref={setHinweisOrt} data-testid="hinweis-ort" />}
      </div>
      {seite?.mehr?.map((p) => (
        <button key={p.text} type="button" onClick={p.onWahl}>
          {p.text}
        </button>
      ))}
      <QuittungPlatz />
      <AblehnungPlatz onOeffnen={(ziel) => stand.geh(ziel)} />
    </>
  );
}

interface RenderOptionen {
  isQuer?: boolean;
  client?: QueryClient;
}

export const renderSeite = (ziel = 'etb', { isQuer = false, client }: RenderOptionen = {}) =>
  renderMitProviders(
    <ThemeModeProvider>
      <SeiteProvider isNeu>
        <QuittungProvider>
          <SchritteProvider einsatzId={7}>
            <EintragenContext value={stand.hasEintragen ? EINTRAGEN : null}>
              <CommandPaletteProvider>
                <Umgebung isQuer={isQuer} />
                <Routes>
                  <Route path="/einsaetze/:id/etb" element={<EtbSeite />} />
                  <Route path="*" element={<p>woanders</p>} />
                </Routes>
              </CommandPaletteProvider>
            </EintragenContext>
          </SchritteProvider>
        </QuittungProvider>
      </SeiteProvider>
    </ThemeModeProvider>,
    { route: `/einsaetze/7/${ziel}`, client },
  );

/** Die Adresse hinter dem Einsatz, `etb?typ=meldung`. */
export const ort = () => screen.getByTestId('adresse').textContent!.replace('/einsaetze/7/', '');
/** Die Texte der Zeilen in ihrer Folge am Schirm. */
export const texte = () =>
  [...document.querySelectorAll('[data-zeile] .ll-etb-text')].map((el) => el.textContent);
/** Der Text der offenen Zeile. */
export const offene = () =>
  [...document.querySelectorAll('.ll-strom-zeile[aria-expanded="true"] .ll-etb-text')].map(
    (el) => el.textContent,
  );

/**
 * Legt eine Zeile 100 px über den unteren Rand hinaus; jsdom legt nicht aus. Liefert, wie weit die Seite
 * seitdem von selbst gerollt ist, also 100, wenn sie diese Zeile ins Bild holt, sonst 0.
 */
export function legeHinterDenRand(li: HTMLElement): () => number {
  li.getBoundingClientRect = () => new DOMRect(0, window.innerHeight - 100, 390, 200);
  const rollen = vi.fn();
  window.scrollBy = rollen as unknown as typeof window.scrollBy;
  return () => rollen.mock.calls.reduce((summe, [o]) => summe + (o as ScrollToOptions).top!, 0);
}

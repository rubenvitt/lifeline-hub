import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Fragment } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { Link, MemoryRouter, Routes, Route, useLocation } from 'react-router';
import LagemeldungenPage from './LagemeldungenPage';
import type { LageMeldung } from '../api/types';
import { alsOrtszeit } from '../anzeige/zeitEingabe';
import { HandyRahmen } from '../test/HandyRahmen';
import { setzeOnline } from '../test/utils';
import { einsatzKeys } from '../api/queryKeys';
import { freigabenFixture } from '../test/fixtures';
import { waehle } from '../test/auswahlListe';
import { queueLeerenFuerTests, schreibaktionEinreihen } from '../offline/queue';
import { rechteFuer } from '../test/rechte';

vi.mock('../live/useEinsatzLiveStream', () => ({ useEinsatzLiveStream: () => {} }));
// `useAuthOptional`: die Marke „berichtigt“ fragt, ob ein Gerät angemeldet ist (LLH-1382).
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ benutzer: { id: 1 } }),
  useAuthOptional: () => null,
}));
const ladeEinsatz = vi.fn();
const ladeModulFreigaben = vi.fn();
vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: (...a: unknown[]) => ladeEinsatz(...a),
  ladeModulFreigaben: (...a: unknown[]) => ladeModulFreigaben(...a),
}));
vi.mock('../api/einheiten', () => ({ listeEinheiten: () => Promise.resolve([]) }));
vi.mock('../api/einsatzabschnitte', () => ({ listeAbschnitte: () => Promise.resolve([]) }));
vi.mock('../fuehrung/useFunktionsVorschlaege', () => ({
  useFunktionsVorschlaege: () => ({ katalog: [], besetzung: new Map() }),
}));
const erfasseMeldungOfflineFaehig = vi.fn();
vi.mock('../offline/schreiben', () => ({
  erfasseMeldungOfflineFaehig: (...a: unknown[]) => erfasseMeldungOfflineFaehig(...a),
}));
const fetchLagebesprechungStand = vi.fn();
vi.mock('../api/lagebesprechung', () => ({
  fetchLagebesprechungStand: (...a: unknown[]) => fetchLagebesprechungStand(...a),
}));
const listeLageMeldungen = vi.fn();
const markLageMeldungGesehen = vi.fn();
const markLageMeldungenGesehen = vi.fn();
const korrigiereMeldung = vi.fn();
vi.mock('../api/meldungen', () => ({
  LAGE_GESEHEN_MAX: 500,
  korrigiereMeldung: (...a: unknown[]) => korrigiereMeldung(...a),
  listeLageMeldungen: (...a: unknown[]) => listeLageMeldungen(...a),
  markLageMeldungGesehen: (...a: unknown[]) => markLageMeldungGesehen(...a),
  markLageMeldungenGesehen: (...a: unknown[]) => markLageMeldungenGesehen(...a),
}));
const einsatz = (meine_rolle: string) => ({
  id: 1,
  bezeichnung: 'Lage',
  status: 'aktiv',
  meine_rolle,
  meine_rechte: rechteFuer(meine_rolle),
});

const lage = (over: Partial<LageMeldung> = {}): LageMeldung => ({
  id: 1,
  einsatz_id: 1,
  meldung_id: 3,
  text: 'Brücke gesperrt',
  lat: null,
  lon: null,
  erstellt_von_id: 1,
  // Übergeben eine halbe Stunde nach dem Ereignis: Zeitachse und Meta lesen verschiedene Felder.
  erstellt_at: '2026-06-12 09:00:00',
  ereigniszeit: '2026-06-12 08:30:00',
  meldung_lfd_nr: 5,
  meldung_absender: 'Florian Nord 1',
  is_neu: false,
  meldungsart: 'lagemeldung',
  prioritaet: 'normal',
  meldung_status: 'neu',
  richtung: 'intern',
  is_von_geraet: false,
  ...over,
});

/** Die Adresse der Seite, für den Zeitraum (LLH-1322). */
function Adresse() {
  // `URLSearchParams` schreibt das Leerzeichen als `+` (Filter in der Adresse, LLH-1826).
  const search = useLocation().search.replace(/\+/g, ' ');
  return <output data-testid="adresse">{decodeURIComponent(search)}</output>;
}

function renderPage(
  pfad = '/einsaetze/1/lagemeldungen',
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  isHandyRahmen = false,
) {
  const Rahmen = isHandyRahmen ? HandyRahmen : Fragment;
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={[pfad]}>
          <Routes>
            <Route
              path="/einsaetze/:id/lagemeldungen"
              element={
                <>
                  <Rahmen>
                    <LagemeldungenPage />
                  </Rahmen>
                  <Adresse />
                </>
              }
            />
            <Route path="/einsaetze/:id/meldungen" element={<div>MELDUNGEN-MODUL</div>} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>,
  );
}

describe('LagemeldungenPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ladeEinsatz.mockResolvedValue(einsatz('beobachter'));
    ladeModulFreigaben.mockResolvedValue({});
    listeLageMeldungen.mockResolvedValue([lage()]);
  });
  afterEach(() => setzeOnline(true));

  it('zeigt Lageobjekte mit nachvollziehbarer Herkunft', async () => {
    renderPage();
    expect(await screen.findByText('Brücke gesperrt')).toBeInTheDocument();
    // Zeitachse (Neuentwurf): Herkunft im Meta der Zeile, der Absender als Verfasser rechts.
    const sicht = screen.getByRole('region', { name: 'Lagemeldungen' });
    const zeile = sicht.querySelector('li[data-lfh-eintrag="zeitachse"]') as HTMLElement;
    expect(zeile).toHaveTextContent('Meldung #5');
    expect(zeile).toHaveTextContent('Florian Nord 1');
    // Typkante + Typwort des ETB-Typs „Lage" — kein Etikett, keine zweite Farbe.
    expect(zeile).toHaveAttribute('data-typ', 'lage');
    expect(within(zeile).getByText('Lage')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Datenstand \d{4}$/)).toBeInTheDocument();
  });

  /**
   * Rückweg zur Quellmeldung über den Builder aus `routing/deeplinks.ts`, kein
   * Inline-Template-Literal.
   */
  it('verlinkt die Quellmeldung über meldungenPfad und zeigt die Uhrzeit unter dem Tageskopf', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: 'Meldung #5' });
    expect(link).toHaveAttribute('href', '/einsaetze/1/meldungen?meldung=3');
    // In der Tagesgruppe genügt die taktische Uhrzeit in Ortszeit — der Tag steht im Kopf darüber.
    const ort = alsOrtszeit('2026-06-12 08:30:00')!;
    expect(screen.getByText(ort.format('HHmm'))).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '12jun26' })).toBeInTheDocument();
    expect(screen.queryByText('2026-06-12 08:30:00')).toBeNull();
  });

  /** LLH-1382, design.md D1: der Text bleibt, die Berichtigung steht als Marke mit Sprung. */
  it('zeigt an einer berichtigten Lagemeldung die Marke mit Sprung ins ETB', async () => {
    listeLageMeldungen.mockResolvedValue([
      lage({ etb_berichtigung_id: 41, etb_berichtigung_lfd_nr: 9 }),
    ]);
    renderPage();
    expect(await screen.findByText('Brücke gesperrt')).toBeInTheDocument();
    expect(screen.getByText('berichtigt')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Berichtigung im ETB, Nr. 9' })).toHaveAttribute(
      'href',
      '/einsaetze/1/etb?eintrag=41',
    );
  });

  it('zeigt ohne Berichtigung keine Marke', async () => {
    renderPage();
    expect(await screen.findByText('Brücke gesperrt')).toBeInTheDocument();
    expect(screen.queryByText('berichtigt')).toBeNull();
  });

  /** LLH-1039: Zeit der Zeile ist die Ereigniszeit, die Übergabe steht im Meta. */
  it('zeigt die Ereigniszeit als Zeit der Zeile und die Übergabe im Meta', async () => {
    listeLageMeldungen.mockResolvedValue([
      lage({
        id: 2,
        text: 'Nachgereicht',
        ereigniszeit: '2026-06-12 11:14:00',
        erstellt_at: '2026-06-12 13:05:00',
      }),
      lage({
        id: 1,
        text: 'Pegel steigt',
        ereigniszeit: '2026-06-12 12:41:00',
        erstellt_at: '2026-06-12 12:50:00',
      }),
    ]);
    renderPage();
    const sicht = await screen.findByRole('region', { name: 'Lagemeldungen' });
    await within(sicht).findByText('Nachgereicht');
    const hhmm = (s: string) => alsOrtszeit(s)!.format('HHmm');
    const zeile = within(sicht).getByText('Nachgereicht').closest('li') as HTMLElement;
    expect(within(zeile).getByText(hhmm('2026-06-12 11:14:00'))).toBeInTheDocument();
    // Übernahme am selben Tag: nur die Uhrzeit, Rolle „kurz“ gegen den Ereignistag (LLH-1061).
    expect(zeile).toHaveTextContent(`übernommen ${hhmm('2026-06-12 13:05:00')}`);
    // Später geschehen steht oben, auch wenn früher übergeben.
    const text = sicht.textContent ?? '';
    expect(text.indexOf('Pegel steigt')).toBeLessThan(text.indexOf('Nachgereicht'));
  });

  it('gruppiert nach Tag, jüngste zuerst', async () => {
    listeLageMeldungen.mockResolvedValue([
      lage({ id: 1, ereigniszeit: '2026-06-12 09:00:00', text: 'Alt' }),
      lage({ id: 2, ereigniszeit: '2026-06-13 07:00:00', text: 'Neu' }),
    ]);
    renderPage();
    const sicht = await screen.findByRole('region', { name: 'Lagemeldungen' });
    await within(sicht).findByText('Neu');
    const text = sicht.textContent ?? '';
    // Liste absichtlich aufsteigend geliefert: nur so ist die Umkehr beweiskräftig.
    expect(text.indexOf('Neu')).toBeLessThan(text.indexOf('Alt'));
    // Tageskopf als Tagesteil der DTG (Rolle „Kalendertag“, LLH-1061).
    expect(text.indexOf('13jun26')).toBeGreaterThan(-1);
    expect(text.indexOf('13jun26')).toBeLessThan(text.indexOf('12jun26'));
  });

  it('filtert auf Einträge mit Koordinaten', async () => {
    listeLageMeldungen.mockResolvedValue([
      lage({ id: 1, text: 'Ohne Ort' }),
      lage({ id: 2, text: 'Mit Ort', lat: 50.1, lon: 8.6 }),
    ]);
    renderPage();
    await screen.findByText('Ohne Ort');
    // Keine Segmentleiste: „Ort“ und „Herkunft“ schränken nur ein (Spec `bedien-umschalten`, LLH-1942).
    expect(screen.queryByRole('radiogroup')).toBeNull();
    await waehle('Ort', 'Mit Koordinaten');
    expect(screen.queryByText('Ohne Ort')).toBeNull();
    expect(screen.getByText('Mit Ort')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Ort' }).closest('.ant-select')).toHaveTextContent(
      'Mit Koordinaten',
    );
  });

  it('zeigt den Ort und springt mit Koordinate auf die Lagekarte (LLH-2307)', async () => {
    listeLageMeldungen.mockResolvedValue([
      lage({ id: 1, text: 'Nur Text', ort: 'Brücke Nord' }),
      lage({ id: 2, text: 'Mit Punkt', ort: 'Hauptstraße 5', lat: 50.1, lon: 8.6 }),
    ]);
    renderPage();
    await screen.findByText('Mit Punkt');
    const zeileMit = (text: string) =>
      screen.getByText(text).closest('li[data-lfh-eintrag="zeitachse"]') as HTMLElement;
    expect(within(zeileMit('Nur Text')).getByText('Brücke Nord')).toBeInTheDocument();
    expect(within(zeileMit('Nur Text')).queryByRole('link', { name: 'Auf Karte' })).toBeNull();
    const zeile = zeileMit('Mit Punkt');
    expect(within(zeile).getByText('Hauptstraße 5')).toBeInTheDocument();
    expect(within(zeile).getByRole('link', { name: 'Auf Karte' })).toHaveAttribute(
      'href',
      '/einsaetze/1/lagekarte?zentrum=50.1%2C8.6',
    );
  });

  it('sucht über Text und Absender und bietet bei leerem Treffer das Zurücksetzen an', async () => {
    listeLageMeldungen.mockResolvedValue([
      lage({ id: 1, text: 'Brücke gesperrt' }),
      lage({ id: 2, text: 'Deich hält', meldung_absender: 'Pegel Süd' }),
    ]);
    renderPage();
    await screen.findByText('Deich hält');
    const suche = screen.getByRole('searchbox', { name: 'Suche in Lagemeldungen' });
    await userEvent.type(suche, 'pegel');
    expect(screen.queryByText('Brücke gesperrt')).toBeNull();
    expect(screen.getByText('Deich hält')).toBeInTheDocument();
    await userEvent.clear(suche);
    await userEvent.type(suche, 'gibt es nicht');
    // Weggefiltert ist nicht leer: eigener Wortlaut und eine Aktion hinaus.
    expect(screen.getByText('Keine Lagemeldung passt zum Filter')).toBeInTheDocument();
    expect(screen.queryByText('Noch keine lagerelevanten Meldungen übergeben')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(screen.getByText('Brücke gesperrt')).toBeInTheDocument();
    expect(suche).toHaveValue('');
  });

  /**
   * LLH-1322: dieselbe Schnellwahl wie im ETB (`anzeige/ZeitraumWahl.tsx`). Die Wahl schreibt
   * absolute, minutengenaue Grenzen in die Adresse; gefiltert wird nach Ereigniszeit.
   */
  it('filtert über die Zeitraum-Schnellwahl und schreibt die Grenze in die Adresse', async () => {
    const jetzt = new Date();
    const vorMinuten = (m: number) => {
      const d = new Date(jetzt.getTime() - m * 60_000);
      return d.toISOString().replace('T', ' ').slice(0, 19);
    };
    listeLageMeldungen.mockResolvedValue([
      lage({ id: 1, text: 'Frisch', ereigniszeit: vorMinuten(10), erstellt_at: vorMinuten(5) }),
      // Eben übergeben, aber vor drei Stunden geschehen: zählt nach der Ereigniszeit.
      lage({ id: 2, text: 'Vorhin', ereigniszeit: vorMinuten(180), erstellt_at: vorMinuten(1) }),
      lage({ id: 3, text: 'Vortag', ereigniszeit: vorMinuten(60 * 30) }),
    ]);
    renderPage();
    await screen.findByText('Vortag');
    expect(screen.queryByRole('radiogroup', { name: 'Zeitfenster' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Zeitraum' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Letzte Stunde' }));
    expect(screen.getByText('Frisch')).toBeInTheDocument();
    expect(screen.queryByText('Vorhin')).toBeNull();
    expect(screen.queryByText('Vortag')).toBeNull();
    expect(screen.getByText('1 von 3 Lagemeldungen')).toBeInTheDocument();
    // Absolut und auf die Minute abgerundet, ohne `bis`.
    expect(screen.getByTestId('adresse').textContent).toMatch(
      /^\?von=\d{4}-\d{2}-\d{2} \d{2}:\d{2}:00$/,
    );
    // Zwischen 0 und 1 Uhr liegt die Grenze am Vortag: „seit 022302“ statt „seit 2302“.
    expect(
      screen.getByRole('button', { name: /^Zeitraum seit (\d{2})?\d{4}$/ }),
    ).toBeInTheDocument();
  });

  it('ein geteilter Link mit Zeitraum zeigt dieselbe Menge, „Filter zurücksetzen“ räumt ihn', async () => {
    listeLageMeldungen.mockResolvedValue([
      lage({ id: 1, text: 'Davor', ereigniszeit: '2026-06-12 07:59:59' }),
      lage({ id: 2, text: 'Am Anfang', ereigniszeit: '2026-06-12 08:00:00' }),
      lage({ id: 3, text: 'Am Ende', ereigniszeit: '2026-06-12 09:00:00' }),
      lage({ id: 4, text: 'Danach', ereigniszeit: '2026-06-12 09:00:30' }),
    ]);
    renderPage(
      '/einsaetze/1/lagemeldungen?von=2026-06-12%2008%3A00%3A00&bis=2026-06-12%2009%3A00%3A00',
    );
    // Grenzen einschließend wie der ETB-Filter am Server.
    expect(await screen.findByText('Am Anfang')).toBeInTheDocument();
    expect(screen.getByText('Am Ende')).toBeInTheDocument();
    expect(screen.queryByText('Davor')).toBeNull();
    expect(screen.queryByText('Danach')).toBeNull();
    const ort = (s: string) => alsOrtszeit(s)!.format('DDHHmm');
    expect(
      screen.getByRole('button', {
        name: `Zeitraum ${ort('2026-06-12 08:00:00')}–${ort('2026-06-12 09:00:00')}`,
      }),
    ).toBeInTheDocument();

    const suche = screen.getByRole('searchbox', { name: 'Suche in Lagemeldungen' });
    await userEvent.type(suche, 'gibt es nicht');
    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(screen.getByText('Davor')).toBeInTheDocument();
    expect(screen.getByText('Danach')).toBeInTheDocument();
    expect(screen.getByTestId('adresse')).toHaveTextContent(/^$/);
    expect(screen.getByRole('button', { name: 'Zeitraum' })).toBeInTheDocument();
  });

  describe('„Seit letzter Lagebesprechung“ wie im ETB', () => {
    const stand = {
      anzahl_lagebesprechungen: 1,
      letzte_lagebesprechung: {
        // Sekundengenau vom Server; die Wahl läuft auf der vollen Minute.
        abgehalten_at: '2026-06-12 08:30:42',
        einsatz_id: 1,
        entschluss: '',
        erfasst_at: '2026-06-12 08:35:00',
        erfasst_von_id: 1,
        etb_eintrag_id: 50,
        id: 1,
        lfd_nr: 1,
      },
    };

    it('mit Freigabe und abgehaltener Besprechung: Grenze auf der vollen Minute', async () => {
      ladeModulFreigaben.mockResolvedValue(freigabenFixture());
      fetchLagebesprechungStand.mockResolvedValue(stand);
      listeLageMeldungen.mockResolvedValue([
        lage({ id: 1, text: 'Vor der LB', ereigniszeit: '2026-06-12 08:29:59' }),
        lage({ id: 2, text: 'In derselben Minute', ereigniszeit: '2026-06-12 08:30:10' }),
      ]);
      renderPage();
      await screen.findByText('Vor der LB');
      await userEvent.click(screen.getByRole('button', { name: 'Zeitraum' }));
      const hhmm = alsOrtszeit('2026-06-12 08:30:00')!.format('DDHHmm');
      await userEvent.click(
        await screen.findByRole('button', { name: `Seit letzter Lagebesprechung (${hhmm})` }),
      );
      expect(screen.getByText('In derselben Minute')).toBeInTheDocument();
      expect(screen.queryByText('Vor der LB')).toBeNull();
      expect(screen.getByTestId('adresse')).toHaveTextContent('?von=2026-06-12 08:30:00');
      expect(screen.getByRole('button', { name: `Zeitraum seit LB ${hhmm}` })).toBeInTheDocument();
    });

    it('nennt nach der Besprechung übernommene, früher geschehene als Nachtrag (LLH-1514)', async () => {
      ladeModulFreigaben.mockResolvedValue(freigabenFixture());
      fetchLagebesprechungStand.mockResolvedValue(stand);
      listeLageMeldungen.mockResolvedValue([
        // Um 08:10:35 geschehen, um 08:45 übernommen: unter „seit LB 0830“ der Nachtrag.
        lage({
          id: 1,
          text: 'Nachgereicht',
          ereigniszeit: '2026-06-12 08:10:35',
          erstellt_at: '2026-06-12 08:45:00',
        }),
        // Dieselbe Minute, vorher übernommen: kein Nachtrag, aber unter „seit 0810“ zu sehen.
        lage({
          id: 4,
          text: 'Gleiche Minute',
          ereigniszeit: '2026-06-12 08:10:20',
          erstellt_at: '2026-06-12 08:15:00',
        }),
        // Vor der Besprechung übernommen: war bekannt, kein Nachtrag.
        lage({
          id: 2,
          text: 'Bekannt',
          ereigniszeit: '2026-06-12 08:00:00',
          erstellt_at: '2026-06-12 08:20:00',
        }),
        lage({
          id: 3,
          text: 'Danach',
          ereigniszeit: '2026-06-12 08:40:00',
          erstellt_at: '2026-06-12 08:41:00',
        }),
      ]);
      renderPage('/einsaetze/1/lagemeldungen?von=2026-06-12%2008%3A30%3A00');
      expect(await screen.findByText('Danach')).toBeInTheDocument();
      expect(screen.queryByText('Nachgereicht')).toBeNull();
      const hinweis = (await screen.findByText(/Nachtrag vor/)).closest<HTMLElement>(
        '[data-lfh="lagemeldungen-nachtraege"]',
      )!;
      const grenze = alsOrtszeit('2026-06-12 08:30:00')!.format('DDHHmm');
      expect(hinweis).toHaveTextContent(`+1 Nachtrag vor ${grenze} übernommen · anzeigen`);

      await userEvent.click(within(hinweis).getByRole('button', { name: 'anzeigen' }));
      expect(screen.getByText('Nachgereicht')).toBeInTheDocument();
      expect(screen.getByText('Danach')).toBeInTheDocument();
      expect(screen.getByText('Gleiche Minute')).toBeInTheDocument();
      expect(screen.queryByText('Bekannt')).toBeNull();
      // Die Grenze liegt auf der vollen Minute des frühesten Nachtrags.
      expect(screen.getByTestId('adresse')).toHaveTextContent(/^\?von=2026-06-12 08:10:00$/);
      // Die Grenze ist nicht mehr die der Besprechung: der Hinweis geht.
      expect(document.querySelector('[data-lfh="lagemeldungen-nachtraege"]')).toBeNull();
    });

    it('ohne Wahl „seit LB“ kein Nachtrag-Hinweis (LLH-1514)', async () => {
      ladeModulFreigaben.mockResolvedValue(freigabenFixture());
      fetchLagebesprechungStand.mockResolvedValue(stand);
      listeLageMeldungen.mockResolvedValue([
        lage({
          id: 1,
          text: 'Nachgereicht',
          ereigniszeit: '2026-06-12 08:10:00',
          erstellt_at: '2026-06-12 08:45:00',
        }),
      ]);
      // Dieselbe Grenze mit `bis` ist ein Zeitraum, nicht „seit LB“.
      renderPage(
        '/einsaetze/1/lagemeldungen?von=2026-06-12%2008%3A30%3A00&bis=2026-06-12%2009%3A00%3A00',
      );
      await screen.findByText('Keine Lagemeldung passt zum Filter');
      expect(document.querySelector('[data-lfh="lagemeldungen-nachtraege"]')).toBeNull();
    });

    it('ohne Freigabe der Lagebesprechung: keine Anfrage, keine Wahl', async () => {
      ladeModulFreigaben.mockResolvedValue(
        freigabenFixture({ lagebesprechung: { zugriff: false } }),
      );
      fetchLagebesprechungStand.mockResolvedValue(stand);
      renderPage();
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(screen.getByRole('button', { name: 'Zeitraum' }));
      await screen.findByRole('button', { name: 'Letzte Stunde' });
      expect(screen.queryByRole('button', { name: /Seit letzter Lagebesprechung/ })).toBeNull();
      expect(fetchLagebesprechungStand).not.toHaveBeenCalled();
    });
  });

  /** Leer öffnet der Knopf das Erfassen (LFH-965, LLH-1031). */
  it('zeigt Leerzustand ohne Lagemeldungen mit dem Erfassen', async () => {
    ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
    listeLageMeldungen.mockResolvedValue([]);
    const { container } = renderPage();
    expect(await screen.findByText('Noch keine Lagemeldungen')).toBeInTheDocument();
    expect(container.querySelector('.ant-empty')).toBeNull();
    // Kein Satz, der den Weg erklärt (LFH-1078).
    expect(screen.queryByText(/Meldungsliste/)).toBeNull();
    // Ohne Menge keine Filterleiste: sie filterte nichts.
    expect(screen.queryByRole('search', { name: 'Lagemeldungen filtern' })).toBeNull();
    // Startfläche ohne Nullzähler im Kopf (LLH-2640).
    expect(
      screen.getByRole('heading', { level: 2, name: 'Noch keine Lagemeldungen' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('0 Lagemeldungen')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Erste Lagemeldung erfassen' }));
    expect(await screen.findByRole('textbox', { name: 'Inhalt / Wortlaut' })).toBeInTheDocument();
  });

  it('ohne Recht ist die Kachel gesperrt und nennt den Grund (LLH-2640)', async () => {
    listeLageMeldungen.mockResolvedValue([]);
    renderPage();
    const kachel = await screen.findByRole('button', { name: 'Erste Lagemeldung erfassen' });
    expect(kachel).toBeDisabled();
    const grund = document.getElementById(kachel.getAttribute('aria-describedby')!);
    expect(grund).toHaveTextContent('ohne Schreibrecht in Meldungen');
    expect(screen.queryByRole('button', { name: 'Lagemeldung erfassen' })).toBeNull();
  });

  it('ohne Modul Meldungen fehlt der Weg, nur der Titel (LLH-2640)', async () => {
    ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
    ladeModulFreigaben.mockResolvedValue({ meldungen: { sichtbar: true, zugriff: false } });
    listeLageMeldungen.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('Modul Meldungen gesperrt')).toBeInTheDocument();
    expect(screen.getByText('Noch keine Lagemeldungen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erste Lagemeldung erfassen' })).toBeNull();
  });

  it('mit Lagemeldungen keine Startfläche (LLH-2640)', async () => {
    ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
    renderPage();
    await screen.findByText('Brücke gesperrt');
    expect(screen.queryByRole('button', { name: 'Erste Lagemeldung erfassen' })).toBeNull();
  });

  it('Fehler ist nicht leer: Fehlermeldung mit Wiederholen, kein Leerzustand', async () => {
    listeLageMeldungen.mockRejectedValue(new Error('500'));
    renderPage();
    expect(
      await screen.findByText('Lagemeldungen konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut laden' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine lagerelevanten Meldungen übergeben')).toBeNull();
  });

  // LLH-2376: ohne Netz und ohne Stand ist die Liste nicht geladen, nicht leer.
  it('ohne Netz und ohne Stand: Fehlermeldung, kein „Noch keine Lagemeldungen“ (LLH-2376)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // Einsatz und Freigaben kommen beim Kaltstart aus dem vorgehaltenen Lagebild.
    client.setQueryDefaults(einsatzKeys.einsatz(1), { staleTime: Infinity });
    client.setQueryData(einsatzKeys.einsatz(1), einsatz('beobachter'));
    client.setQueryDefaults(einsatzKeys.modulFreigaben(1), { staleTime: Infinity });
    client.setQueryData(einsatzKeys.modulFreigaben(1), {});
    setzeOnline(false);
    renderPage(undefined, client);
    expect(
      await screen.findByText('Lagemeldungen konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut laden' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Lagemeldungen')).toBeNull();
    expect(listeLageMeldungen).not.toHaveBeenCalled();
  });

  // LLH-1758: eine vorgemerkte Lagemeldung steht als „Nicht gesendet“ über der Zeitachse.
  describe('vorgemerkte Lagemeldungen (LLH-1758)', () => {
    beforeEach(async () => {
      await queueLeerenFuerTests();
    });

    it('zeigt nur vorgemerkte Lagemeldungen, keine anderen Meldungen', async () => {
      const basis = { meldeweg: 'funk' as const, ereigniszeit: '2026-11-20 12:00:00' };
      await schreibaktionEinreihen(1, 1, {
        art: 'meldung',
        daten: {
          ...basis,
          absender: 'ELW 1',
          inhalt: 'Deich hält',
          meldungsart: 'lagemeldung',
          client_id: 'l-1',
        },
      });
      await schreibaktionEinreihen(1, 1, {
        art: 'meldung',
        daten: { ...basis, absender: 'RTW 3', inhalt: 'Nur eine Meldung', client_id: 'm-1' },
      });
      renderPage();
      const abschnitt = await screen.findByRole('region', { name: 'Nicht gesendet' });
      expect(within(abschnitt).getByText(/ELW 1 · Deich hält/)).toBeInTheDocument();
      expect(within(abschnitt).queryByText(/Nur eine Meldung/)).not.toBeInTheDocument();
    });
  });

  describe('Lagemeldung als Meldungsart (LLH-1031)', () => {
    /**
     * Ist der Erfassungsdialog offen? jsdom beendet die Ausblende-Animation nicht (`ant-zoom-leave`),
     * ein schließender Dialog bliebe im Baum (wie `stammdaten/verwaltungstabellen.test.tsx`).
     */
    const erfassenOffen = () =>
      [...document.querySelectorAll('.ant-modal')].some(
        (m) => !m.classList.contains('ant-zoom-leave'),
      );

    it('erfasst eine Lagemeldung im Dialog und schließt ihn danach (LLH-1921)', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      erfasseMeldungOfflineFaehig.mockResolvedValue({
        zustand: 'gesendet',
        daten: { id: 12, lfd_nr: 6 },
      });
      renderPage();
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(screen.getByRole('button', { name: 'Lagemeldung erfassen' }));
      const paneel = await screen.findByRole('dialog', { name: 'Lagemeldung erfassen' });
      // Kein Paneel über der Zeitachse mehr, und der Kopf-Knopf wird kein „Formular schließen“.
      expect(screen.queryByRole('region', { name: 'Lagemeldung erfassen' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Formular schließen' })).toBeNull();
      await userEvent.type(
        within(paneel).getByRole('textbox', { name: 'Inhalt / Wortlaut' }),
        'Pegel steigt',
      );
      await userEvent.type(within(paneel).getByRole('combobox', { name: 'Absender' }), 'Pegel Süd');
      // Die Vorbelegungsknöpfe wechselten die Art: hier entfallen sie.
      expect(within(paneel).queryByRole('button', { name: /Sofortmeldung/ })).toBeNull();
      await userEvent.click(within(paneel).getByRole('button', { name: 'Erfassen' }));
      expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledWith(
        1,
        1,
        expect.objectContaining({
          meldungsart: 'lagemeldung',
          inhalt: 'Pegel steigt',
          absender: 'Pegel Süd',
        }),
      );
      expect(erfasseMeldungOfflineFaehig.mock.calls[0][2]).not.toHaveProperty('lat');
      await vi.waitFor(() => expect(erfassenOffen()).toBe(false));
      expect(listeLageMeldungen.mock.calls.length).toBeGreaterThan(1);
    });

    /**
     * Der Dialog hält sein Formular eingehängt (LLH-1921); ein anderer Einsatz beginnt mit einem
     * leeren, der Wortlaut aus dem vorigen geht nicht mit. Mutationsprobe: ohne `key={einsatzId}`
     * an `MeldungFormular` rot.
     */
    it('nimmt den Wortlaut nicht in einen anderen Einsatz mit', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={client}>
          <AntApp>
            <MemoryRouter initialEntries={['/einsaetze/2/lagemeldungen']}>
              <Link to="/einsaetze/1/lagemeldungen">Zu Einsatz 1</Link>
              <Link to="/einsaetze/2/lagemeldungen">Zu Einsatz 2</Link>
              <Routes>
                <Route path="/einsaetze/:id/lagemeldungen" element={<LagemeldungenPage />} />
              </Routes>
            </MemoryRouter>
          </AntApp>
        </QueryClientProvider>,
      );
      // Einsatz 2 einmal geladen: beim Rückweg steht er im Cache, die Seite hängt nicht neu ein.
      await screen.findByText('Brücke gesperrt');
      fireEvent.click(screen.getByRole('link', { name: 'Zu Einsatz 1' }));
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(screen.getByRole('button', { name: 'Lagemeldung erfassen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Lagemeldung erfassen' });
      await userEvent.type(
        within(dialog).getByRole('textbox', { name: 'Inhalt / Wortlaut' }),
        'Entwurf aus Einsatz 1',
      );
      // Die Maske liegt über dem Link; der Wechsel kommt im Einsatz etwa über die Sprungpalette.
      fireEvent.click(screen.getByRole('link', { name: 'Zu Einsatz 2' }));
      // Der Dialog des neuen Einsatzes öffnet nicht einmal kurz (Review LLH-1921): wäre er offen
      // eingehängt, stünde er jetzt im Ausblenden im Baum. Ein nie geöffneter rendert nichts.
      expect(document.querySelectorAll('.ant-modal')).toHaveLength(0);
      // Der Dialog aus Einsatz 1 ist mit seinem Formular ausgehängt (`key={einsatzId}`).
      await userEvent.click(screen.getByRole('button', { name: 'Lagemeldung erfassen' }));
      const neu = await screen.findByRole('dialog', { name: 'Lagemeldung erfassen' });
      expect(within(neu).getByRole('textbox', { name: 'Inhalt / Wortlaut' })).toHaveValue('');
    });

    // Eine spät ankommende Antwort aus dem vorigen Einsatz schließt den Dialog des neuen nicht
    // (Review LLH-1921). Mutationsprobe: `schliesseDialog` ohne Einsatzbezug → rot.
    it('eine späte Antwort aus dem vorigen Einsatz lässt den Dialog des neuen offen', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      let antworte: (v: unknown) => void = () => {};
      erfasseMeldungOfflineFaehig.mockImplementation(() => new Promise((r) => (antworte = r)));
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={client}>
          <AntApp>
            <MemoryRouter initialEntries={['/einsaetze/2/lagemeldungen']}>
              <Link to="/einsaetze/1/lagemeldungen">Zu Einsatz 1</Link>
              <Link to="/einsaetze/2/lagemeldungen">Zu Einsatz 2</Link>
              <Routes>
                <Route path="/einsaetze/:id/lagemeldungen" element={<LagemeldungenPage />} />
              </Routes>
            </MemoryRouter>
          </AntApp>
        </QueryClientProvider>,
      );
      await screen.findByText('Brücke gesperrt');
      fireEvent.click(screen.getByRole('link', { name: 'Zu Einsatz 1' }));
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(screen.getByRole('button', { name: 'Lagemeldung erfassen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Lagemeldung erfassen' });
      await userEvent.type(
        within(dialog).getByRole('textbox', { name: 'Inhalt / Wortlaut' }),
        'Aus Einsatz 1',
      );
      await userEvent.type(within(dialog).getByRole('combobox', { name: 'Absender' }), 'ELW 1');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Erfassen' }));
      await vi.waitFor(() => expect(erfasseMeldungOfflineFaehig).toHaveBeenCalledTimes(1));

      fireEvent.click(screen.getByRole('link', { name: 'Zu Einsatz 2' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Lagemeldung erfassen' }));
      await vi.waitFor(() => expect(erfassenOffen()).toBe(true));

      await act(async () => antworte({ zustand: 'gesendet', daten: { id: 12, lfd_nr: 6 } }));
      await act(() => new Promise((r) => setTimeout(r, 30)));
      expect(erfassenOffen()).toBe(true);
    });

    /** Schnellaktion „Lagemeldung erfassen“ (Spec `meldungseingang`, Adresse mit `?neu=1`). */
    it('?neu=1 öffnet das Formular mit der Art Lagemeldung und räumt den Parameter', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      renderPage('/einsaetze/1/lagemeldungen?neu=1');
      expect(
        await screen.findByRole('dialog', { name: 'Lagemeldung erfassen' }),
      ).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByTestId('adresse')).toHaveTextContent(/^$/));
    });

    /**
     * Aus einem anderen Modul per Sprungpalette (Review LLH-1921): Einsatz und Freigaben liegen
     * schon im Cache, die Seite hängt mit `?neu=1` ein. Der Einsatz-Reset beim Einhängen darf den
     * eben geöffneten Dialog nicht gleich wieder schließen.
     */
    it('?neu=1 öffnet den Dialog auch mit Einsatz und Freigaben im Cache', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={client}>
          <AntApp>
            <MemoryRouter initialEntries={['/einsaetze/1/lagemeldungen']}>
              <Link to="/einsaetze/1/anderes">Anderes Modul</Link>
              <Link to="/einsaetze/1/lagemeldungen?neu=1">Palette</Link>
              <Routes>
                <Route path="/einsaetze/:id/lagemeldungen" element={<LagemeldungenPage />} />
                <Route path="/einsaetze/:id/anderes" element={<div>ANDERES-MODUL</div>} />
              </Routes>
            </MemoryRouter>
          </AntApp>
        </QueryClientProvider>,
      );
      await screen.findByText('Brücke gesperrt');
      fireEvent.click(screen.getByRole('link', { name: 'Anderes Modul' }));
      await screen.findByText('ANDERES-MODUL');
      fireEvent.click(screen.getByRole('link', { name: 'Palette' }));
      expect(
        await screen.findByRole('dialog', { name: 'Lagemeldung erfassen' }),
      ).toBeInTheDocument();
      await act(() => new Promise((r) => setTimeout(r, 30)));
      expect(erfassenOffen()).toBe(true);
    });

    /** Der Riegel selbst: die später ankommende Freigabe öffnet das Formular nicht nachträglich. */
    it('?neu=1 ohne Modul Meldungen öffnet auch dann nichts, wenn die Freigabe danach kommt', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      ladeModulFreigaben.mockResolvedValueOnce({ meldungen: { sichtbar: true, zugriff: false } });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      renderPage('/einsaetze/1/lagemeldungen?neu=1', client);
      expect(await screen.findByText('Modul Meldungen gesperrt')).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByTestId('adresse')).toHaveTextContent(/^$/));

      ladeModulFreigaben.mockResolvedValue({ meldungen: { sichtbar: true, zugriff: true } });
      await act(() => client.invalidateQueries());

      expect(
        await screen.findByRole('button', { name: 'Lagemeldung erfassen' }),
      ).toBeInTheDocument();
      expect(erfassenOffen()).toBe(false);
    });

    it('?neu=1 öffnet ohne Modul Meldungen nichts, räumt aber den Parameter', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      ladeModulFreigaben.mockResolvedValue({ meldungen: { sichtbar: true, zugriff: false } });
      renderPage('/einsaetze/1/lagemeldungen?neu=1');
      expect(await screen.findByText('Modul Meldungen gesperrt')).toBeInTheDocument();
      await vi.waitFor(() => expect(screen.getByTestId('adresse')).toHaveTextContent(/^$/));
      expect(erfassenOffen()).toBe(false);
    });

    it('ohne Schreibrecht: Nur Ansicht mit Grund, kein Erfassen', async () => {
      renderPage();
      await screen.findByText('Brücke gesperrt');
      expect(screen.getByText('Nur Ansicht')).toBeInTheDocument();
      expect(screen.getByText('ohne Schreibrecht in Meldungen')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Lagemeldung erfassen' })).toBeNull();
    });

    it('ohne Modul Meldungen: Nur Ansicht, die Kenntnisnahme bleibt', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      ladeModulFreigaben.mockResolvedValue({ meldungen: { sichtbar: true, zugriff: false } });
      listeLageMeldungen.mockResolvedValue([lage({ is_neu: true })]);
      renderPage();
      expect(await screen.findByText('Modul Meldungen gesperrt')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Lagemeldung erfassen' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Als gesehen markieren' })).toBeInTheDocument();
    });

    it('zeigt an der Zeile Art, Priorität, Richtung, Gerät und den Stand der Meldung', async () => {
      listeLageMeldungen.mockResolvedValue([
        lage({
          meldungsart: 'rueckmeldung',
          prioritaet: 'sofort',
          richtung: 'extern',
          meldung_status: 'in_bearbeitung',
          is_von_geraet: true,
        }),
      ]);
      renderPage();
      await screen.findByText('Brücke gesperrt');
      const zeile = screen
        .getByText('Brücke gesperrt')
        .closest('li[data-lfh-eintrag="zeitachse"]') as HTMLElement;
      expect(zeile).toHaveAttribute('data-typ', 'lage');
      expect(within(zeile).getByText('Rückmeldung')).toBeInTheDocument();
      expect(within(zeile).getByText('Sofort')).toBeInTheDocument();
      expect(within(zeile).getByText('Extern')).toBeInTheDocument();
      expect(
        within(zeile).getByRole('link', { name: 'Meldung #5 · In Bearbeitung' }),
      ).toBeInTheDocument();
      expect(zeile).toHaveTextContent('Florian Nord 1 · Gerät');
    });

    it('eine neue Meldung zeigt weder Normal-Priorität noch ihren Status', async () => {
      renderPage();
      const link = await screen.findByRole('link', { name: 'Meldung #5' });
      const zeile = link.closest('li') as HTMLElement;
      expect(within(zeile).queryByText('Normal')).toBeNull();
      expect(within(zeile).queryByText('Extern')).toBeNull();
    });

    it('zeigt die Herkunft einer übernommenen Maschinenmeldung, sonst keine Marke (LLH-2112)', async () => {
      listeLageMeldungen.mockResolvedValue([
        lage({
          id: 1,
          text: 'Vom Funknetz',
          maschinen_herkunft: {
            adapter: 'meshtastic',
            kennung: '!a1b2c3d4',
            name: 'Nord-1',
            signiert: false,
          },
        }),
        lage({ id: 2, text: 'Von Hand' }),
      ]);
      renderPage();
      await screen.findByText('Vom Funknetz');
      const mit = screen.getByText('Vom Funknetz').closest('li') as HTMLElement;
      const marke = mit.querySelector('[data-lfh="meldung-maschinen-herkunft"]');
      expect(marke).toHaveTextContent('unverifiziert übernommen · Mesh · Nord-1 · nicht signiert');
      expect(marke).toHaveAttribute('title', 'Mesh · Knoten „Nord-1“ (!a1b2c3d4) · nicht signiert');
      const ohne = screen.getByText('Von Hand').closest('li') as HTMLElement;
      expect(ohne.querySelector('[data-lfh="meldung-maschinen-herkunft"]')).toBeNull();
    });

    it('zählt Lagemeldungen im Kopf und filtert nach Herkunft', async () => {
      listeLageMeldungen.mockResolvedValue([
        lage({ id: 1, text: 'Vom Tablet', is_von_geraet: true }),
        lage({ id: 2, text: 'Übernommen', meldungsart: 'rueckmeldung' }),
      ]);
      renderPage();
      await screen.findByText('Vom Tablet');
      expect(screen.getByText('2 Lagemeldungen')).toBeInTheDocument();
      await waehle('Herkunft', 'Übernommen');
      expect(screen.queryByText('Vom Tablet')).toBeNull();
      expect(screen.getByText('Übernommen', { selector: 'li *' })).toBeInTheDocument();
      expect(screen.getByText('1 von 2 Lagemeldungen')).toBeInTheDocument();
      await waehle('Herkunft', 'Gerät');
      expect(screen.getByText('Vom Tablet')).toBeInTheDocument();
    });
  });

  describe('neu und gesehen (LLH-1206)', () => {
    const zeileMit = (text: string) =>
      screen.getByText(text).closest('li[data-lfh-eintrag="zeitachse"]') as HTMLElement;

    it('markiert neue Zeilen mit „Neu“, gesehene nennen Zeit und Person', async () => {
      listeLageMeldungen.mockResolvedValue([
        lage({ id: 2, text: 'Deich hält', is_neu: true }),
        lage({
          id: 1,
          text: 'Brücke gesperrt',
          gesehen_at: '2026-06-12 09:30:00',
          gesehen_von_id: 4,
          gesehen_von_name: 'Erika S2',
        }),
      ]);
      renderPage();
      await screen.findByText('Deich hält');
      expect(within(zeileMit('Deich hält')).getByText('Neu')).toBeInTheDocument();
      const gesehen = zeileMit('Brücke gesperrt');
      expect(within(gesehen).queryByText('Neu')).toBeNull();
      const ort = alsOrtszeit('2026-06-12 09:30:00')!.format('HHmm');
      expect(gesehen).toHaveTextContent(`gesehen ${ort} · Erika S2`);
    });

    it('ohne Schreibrecht: Marke ja, Knöpfe nein', async () => {
      listeLageMeldungen.mockResolvedValue([lage({ is_neu: true })]);
      renderPage();
      await screen.findByText('Brücke gesperrt');
      expect(screen.getByText('Neu')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /als gesehen markieren/i })).toBeNull();
    });

    it('markiert eine Zeile als gesehen', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      listeLageMeldungen.mockResolvedValue([lage({ id: 7, is_neu: true })]);
      markLageMeldungGesehen.mockResolvedValue(lage({ id: 7, is_neu: false }));
      renderPage();
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(
        within(zeileMit('Brücke gesperrt')).getByRole('button', { name: 'Als gesehen markieren' }),
      );
      expect(markLageMeldungGesehen).toHaveBeenCalledWith(1, 7);
    });

    it('markiert die angezeigten neuen als gesehen, weggefilterte bleiben neu', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('einsatzleitung'));
      listeLageMeldungen.mockResolvedValue([
        lage({ id: 4, text: 'Ältere', is_neu: true, ereigniszeit: '2026-06-12 08:45:00' }),
        lage({ id: 9, text: 'Jüngste', is_neu: true, lat: 50.1, lon: 8.6 }),
        lage({ id: 2, text: 'Gesehene', gesehen_at: '2026-06-12 09:30:00' }),
      ]);
      markLageMeldungenGesehen.mockResolvedValue({ gesehen: 1 });
      renderPage();
      await screen.findByText('Jüngste');
      await userEvent.click(screen.getByRole('button', { name: 'Alle als gesehen markieren' }));
      expect(markLageMeldungenGesehen).toHaveBeenLastCalledWith(1, [4, 9]);
      await waehle('Ort', 'Mit Koordinaten');
      await userEvent.click(screen.getByRole('button', { name: 'Alle als gesehen markieren' }));
      expect(markLageMeldungenGesehen).toHaveBeenLastCalledWith(1, [9]);
    });

    it('ohne neue Zeile kein Sammelknopf', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('einsatzleitung'));
      renderPage();
      await screen.findByText('Brücke gesperrt');
      expect(screen.queryByRole('button', { name: 'Alle als gesehen markieren' })).toBeNull();
    });

    it('eine Ablehnung steht an der Zeile, nicht im Toast', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('einsatzleitung'));
      listeLageMeldungen.mockResolvedValue([lage({ id: 7, is_neu: true })]);
      markLageMeldungGesehen.mockRejectedValue(new Error('kaputt'));
      renderPage();
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(
        within(zeileMit('Brücke gesperrt')).getByRole('button', { name: 'Als gesehen markieren' }),
      );
      expect(
        await within(zeileMit('Brücke gesperrt')).findByText(
          'Konnte nicht als gesehen markiert werden',
        ),
      ).toBeInTheDocument();
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('eine Ablehnung des Sammelknopfs steht im Seitenhinweis', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('einsatzleitung'));
      listeLageMeldungen.mockResolvedValue([lage({ id: 7, is_neu: true })]);
      markLageMeldungenGesehen.mockRejectedValue(new Error('kaputt'));
      renderPage();
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(screen.getByRole('button', { name: 'Alle als gesehen markieren' }));
      expect(await screen.findByText('Konnte nicht als gesehen markiert werden')).toBeVisible();
      expect(within(zeileMit('Brücke gesperrt')).queryByRole('alert')).toBeNull();
      expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
    });

    it('ohne Netz sind die Knöpfe gesperrt', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('einsatzleitung'));
      listeLageMeldungen.mockResolvedValue([lage({ is_neu: true })]);
      renderPage();
      await screen.findByText('Brücke gesperrt');
      act(() => setzeOnline(false));
      expect(screen.getByRole('button', { name: 'Als gesehen markieren' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Alle als gesehen markieren' })).toBeDisabled();
    });
  });

  // LLH-1066: Lage-Text und Verortung an der Zeile korrigieren.
  describe('Lage-Angaben bearbeiten (LLH-1066)', () => {
    const zeileMit = (text: string) =>
      screen.getByText(text).closest('li[data-lfh-eintrag="zeitachse"]') as HTMLElement;

    it('ändert den Lage-Text an Ort und Stelle und schließt danach', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      korrigiereMeldung.mockResolvedValue({ id: 3 });
      renderPage();
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(
        within(zeileMit('Brücke gesperrt')).getByRole('button', {
          name: 'Lage-Angaben zu Meldung #5 bearbeiten',
        }),
      );
      const formular = screen.getByRole('form', { name: 'Lage-Angaben zu Meldung #5' });
      const text = within(formular).getByRole('textbox', { name: 'Lage-Text' });
      await userEvent.clear(text);
      await userEvent.type(text, 'Brücke Nord gesperrt');
      await userEvent.click(within(formular).getByRole('button', { name: 'Speichern' }));
      expect(korrigiereMeldung).toHaveBeenCalledWith(1, 3, { lage_text: 'Brücke Nord gesperrt' });
      await vi.waitFor(() =>
        expect(screen.queryByRole('form', { name: 'Lage-Angaben zu Meldung #5' })).toBeNull(),
      );
    });

    it('zeigt eine Ablehnung im Formular, das offen bleibt', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      korrigiereMeldung.mockRejectedValue(new Error('Lage-Text zu lang'));
      renderPage();
      await screen.findByText('Brücke gesperrt');
      await userEvent.click(
        screen.getByRole('button', { name: 'Lage-Angaben zu Meldung #5 bearbeiten' }),
      );
      const formular = screen.getByRole('form', { name: 'Lage-Angaben zu Meldung #5' });
      await userEvent.clear(within(formular).getByRole('textbox', { name: 'Lage-Text' }));
      await userEvent.click(within(formular).getByRole('button', { name: 'Speichern' }));
      expect(await within(formular).findByText('Nicht gespeichert')).toBeInTheDocument();
      expect(korrigiereMeldung).toHaveBeenCalledWith(1, 3, { lage_text: '' });
    });

    it('ohne Schreibrecht kein Bearbeiten', async () => {
      renderPage();
      await screen.findByText('Brücke gesperrt');
      expect(screen.queryByRole('button', { name: /bearbeiten/i })).toBeNull();
    });

    it('ohne Modul Meldungen kein Bearbeiten', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      ladeModulFreigaben.mockResolvedValue({ meldungen: { sichtbar: true, zugriff: false } });
      renderPage();
      expect(await screen.findByText('Modul Meldungen gesperrt')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /bearbeiten/i })).toBeNull();
    });
  });
});

/** LLH-1826: Ort, Herkunft und Suche stehen neben dem Zeitraum in der Adresse. */
describe('LagemeldungenPage — Filter in der Adresse (LLH-1826)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ladeEinsatz.mockResolvedValue(einsatz('beobachter'));
    ladeModulFreigaben.mockResolvedValue({});
    listeLageMeldungen.mockResolvedValue([lage()]);
  });
  const adresse = () => screen.getByTestId('adresse').textContent;

  it('Ort und Herkunft stehen nach der Wahl in der Adresse', async () => {
    renderPage();
    await waehle('Ort', 'Mit Koordinaten');
    await vi.waitFor(() => expect(adresse()).toBe('?ort=mit'));
    await waehle('Herkunft', 'Übernommen');
    await vi.waitFor(() => expect(adresse()).toBe('?ort=mit&herkunft=uebernommen'));
  });

  it('eine Adresse mit Ort, Herkunft und Suche zeigt sie gesetzt', async () => {
    renderPage('/einsaetze/1/lagemeldungen?ort=ohne&herkunft=geraet&q=Deich');
    expect(await screen.findByRole('searchbox', { name: 'Suche in Lagemeldungen' })).toHaveValue(
      'Deich',
    );
    expect(screen.getByRole('combobox', { name: 'Ort' }).closest('.ant-select')).toHaveTextContent(
      'Ohne Koordinaten',
    );
    expect(
      screen.getByRole('combobox', { name: 'Herkunft' }).closest('.ant-select'),
    ).toHaveTextContent('Gerät');
  });

  it('die Wahl eines Zeitraums lässt den Ort in der Adresse stehen', async () => {
    renderPage('/einsaetze/1/lagemeldungen?ort=mit');
    await screen.findByRole('searchbox', { name: 'Suche in Lagemeldungen' });
    await userEvent.click(screen.getByRole('button', { name: 'Zeitraum' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Letzte Stunde' }));
    await vi.waitFor(() => expect(adresse()).toMatch(/^\?ort=mit&von=/));
  });
});

/**
 * LLH-2429: der Eingang „In die Lage übernommen“ springt mit `?meldung=<id>` zur Zeile der
 * Meldung. Die Zeile wird hervorgehoben, ein Filter, der sie verbirgt, fällt, und der Auftrag
 * verlässt die Adresse.
 */
describe('Sprung auf eine Lagemeldung (LLH-2429)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ladeEinsatz.mockResolvedValue(einsatz('beobachter'));
    ladeModulFreigaben.mockResolvedValue({});
    listeLageMeldungen.mockResolvedValue([
      lage({ id: 1, meldung_id: 3, text: 'Brücke gesperrt' }),
      lage({ id: 2, meldung_id: 4, text: 'Deich hält', lat: 50.1, lon: 8.6 }),
    ]);
  });
  const adresse = () => screen.getByTestId('adresse').textContent;
  const zeileVon = (text: string) => screen.getByText(text).closest('li');

  it('hebt die Zeile der Meldung hervor und räumt den Auftrag', async () => {
    renderPage('/einsaetze/1/lagemeldungen?meldung=3');
    await screen.findByText('Brücke gesperrt');
    await vi.waitFor(() => expect(zeileVon('Brücke gesperrt')).toHaveClass('zeile-hervorgehoben'));
    expect(zeileVon('Deich hält')).not.toHaveClass('zeile-hervorgehoben');
    await vi.waitFor(() => expect(adresse()).toBe(''));
  });

  it('ein Filter, der die Zeile verbirgt, fällt mit dem Sprung', async () => {
    renderPage('/einsaetze/1/lagemeldungen?meldung=3&ort=mit');
    await vi.waitFor(() => expect(zeileVon('Brücke gesperrt')).toHaveClass('zeile-hervorgehoben'));
    await vi.waitFor(() => expect(adresse()).toBe(''));
    expect(screen.getByText('Deich hält')).toBeInTheDocument();
  });

  it('ein Filter, der die Zeile zeigt, bleibt stehen', async () => {
    renderPage('/einsaetze/1/lagemeldungen?meldung=4&ort=mit');
    await vi.waitFor(() => expect(zeileVon('Deich hält')).toHaveClass('zeile-hervorgehoben'));
    await vi.waitFor(() => expect(adresse()).toBe('?ort=mit'));
    expect(screen.queryByText('Brücke gesperrt')).toBeNull();
  });

  it('eine Meldung, die es nicht gibt, steht als Hinweis über der Liste', async () => {
    renderPage('/einsaetze/1/lagemeldungen?meldung=99');
    expect(await screen.findByText('Lagemeldung #99 gibt es nicht (mehr)')).toBeInTheDocument();
    expect(zeileVon('Brücke gesperrt')).not.toHaveClass('zeile-hervorgehoben');
    await vi.waitFor(() => expect(adresse()).toBe(''));
  });

  describe('am Handy im neuen Rahmen', () => {
    const amHandy = (pfad?: string) => renderPage(pfad, undefined, true);
    const filter = () => screen.getByRole('button', { name: /^Filter( \(\d+\))?$/ });

    it('zeigt die Suche und eine Taste „Filter“, die Wahlen erst nach dem Druck', async () => {
      amHandy();
      expect(await screen.findByRole('searchbox')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^Filter( \(\d+\))?$/ })).toHaveLength(1);
      expect(filter()).toHaveAccessibleName('Filter');
      expect(screen.queryByRole('combobox')).toBeNull();
      expect(screen.queryByRole('button', { name: /^Zeitraum/ })).toBeNull();
      await userEvent.click(filter());
      expect(screen.getByRole('combobox', { name: 'Ort' })).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Herkunft' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Zeitraum/ })).toBeInTheDocument();
      expect(screen.getByRole('search', { name: 'Lagemeldungen filtern' })).toBeInTheDocument();
    });

    it('nennt Ort, Herkunft und Zeitraum als Text und hebt sie einzeln und zusammen auf', async () => {
      amHandy(
        '/einsaetze/1/lagemeldungen?ort=mit&herkunft=geraet&von=2026-05-01%2008:00:00&q=Deich',
      );
      await screen.findByRole('searchbox');
      expect(filter()).toHaveAccessibleName('Filter (3)');
      const gesetzt = screen.getByRole('group', { name: 'Gesetzte Filter' });
      expect(gesetzt).toHaveTextContent('Ort: Mit Koordinaten');
      expect(gesetzt).toHaveTextContent('Herkunft: Gerät');
      await userEvent.click(
        within(gesetzt).getByRole('button', { name: /^Zeitraum: .* aufheben$/ }),
      );
      expect(screen.getByTestId('adresse')).not.toHaveTextContent('von=');
      expect(screen.getByTestId('adresse')).toHaveTextContent('ort=mit');
      await userEvent.click(within(gesetzt).getByRole('button', { name: 'Alle aufheben' }));
      expect(screen.getByTestId('adresse')).toHaveTextContent(/^$/);
      expect(screen.getByRole('searchbox')).toHaveValue('');
    });

    it('trägt „Alle als gesehen markieren“ im Kopf statt in einer eigenen Zeile', async () => {
      ladeEinsatz.mockResolvedValue(einsatz('fuehrungspersonal'));
      listeLageMeldungen.mockResolvedValue([lage({ is_neu: true })]);
      amHandy();
      const taste = await screen.findByRole('button', { name: 'Alle als gesehen markieren' });
      expect(taste.closest('[data-lfh="seitenkopf-aktionen"]')).not.toBeNull();
    });
  });
});

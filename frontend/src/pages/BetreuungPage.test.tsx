import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import BetreuungPage from './BetreuungPage';
import { ladeEinsatz } from '../api/einsaetze';
import { AuthProvider } from '../auth/AuthContext';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import type { BetreuungUebersicht, Betreuungsstelle } from '../api/types';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../offline/queue';
import { meHandler, server } from '../test/server';
import { benutzerFixture, freigabenFixture } from '../test/fixtures';
import { setzeOnline } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import { waehleMenueEintrag, warteAufMenueFokus } from '../test/menue';
import { rechteFuer } from '../test/rechte';
import { HandyRahmen } from '../test/HandyRahmen';
import { waehle } from '../test/auswahlListe';

const einsatz = vi.hoisted(() => ({
  wert: {
    id: 1,
    bezeichnung: 'Hochwasser',
    status: 'aktiv',
    meine_rolle: 'einsatzleitung',
    // Erst beim Zugriff: `vi.hoisted` läuft vor den Importen.
    get meine_rechte() {
      return rechteFuer('einsatzleitung');
    },
  },
}));
const freigaben = vi.hoisted(() => ({ wert: undefined as unknown }));
vi.mock('../api/einsaetze', () => ({
  ladeEinsatz: vi.fn(() => Promise.resolve(einsatz.wert)),
  // Freigaben für die Sprung-Sperre (LFH-888); Vorgabe: alles frei.
  ladeModulFreigaben: vi.fn(() => Promise.resolve(freigaben.wert)),
}));
vi.mock('../api/einsatzabschnitte', () => ({
  listeAbschnitte: vi.fn().mockResolvedValue([{ id: 3, name: 'Deichwache Nord' }]),
}));

const api = vi.hoisted(() => ({
  ladeBetreuung: vi.fn(),
  legeStelleAn: vi.fn(),
  aendereStelle: vi.fn(),
  storniereStelle: vi.fn(),
  meldeBelegung: vi.fn(),
  nimmBelegungZurueck: vi.fn(),
  ladeBelegungKopfzahl: vi.fn(),
  ladeBelegungVerlauf: vi.fn(),
}));
vi.mock('../api/betreuung', () => api);

const stelle = (over: Partial<Betreuungsstelle> & { id: number }): Betreuungsstelle => ({
  einsatz_id: 1,
  belegungsart: 'gezaehlt',
  bezeichnung: `Stelle ${over.id}`,
  art: 'notunterkunft',
  status: 'in_betrieb',
  angelegt_at: '2026-09-23 08:00:00',
  ...over,
});

const TURNHALLE = stelle({
  id: 8,
  bezeichnung: 'Turnhalle Ost',
  kapazitaet_personen: 150,
  belegung: { id: 30, belegt: 89, zeitpunkt_at: '2026-09-23 10:00:00' },
});
const STADION = stelle({
  id: 9,
  bezeichnung: 'Weserstadion',
  art: 'anlaufstelle',
  kapazitaet_personen: 150,
  belegung: { id: 31, belegt: 140, zeitpunkt_at: '2026-09-23 10:00:00' },
});
const SCHULE = stelle({ id: 10, bezeichnung: 'Schule Nord', art: 'betreuungsstelle' });

const MIT_DATEN: BetreuungUebersicht = { stellen: [TURNHALLE, STADION, SCHULE] };

/**
 * Angemeldet als Benutzer 1: Belegungsmeldungen laufen über die Offline-Queue, und die gehört
 * einem Benutzer.
 */
const BENUTZER_ID = 1;

/** Die Seite im neuen Rahmen am Handy (nj8658vv). */
const AM_HANDY = (
  <HandyRahmen titel="Betreuung">
    <BetreuungPage />
  </HandyRahmen>
);

function renderPage(
  pfad = '/einsaetze/1/betreuung',
  vorbelegen?: (client: QueryClient) => void,
  isHandy = false,
) {
  server.use(meHandler(benutzerFixture({ id: BENUTZER_ID, anzeigename: 'Leitung' })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vorbelegen?.(client);
  const ergebnis = render(
    <QueryClientProvider client={client}>
      <AntApp>
        <AuthProvider>
          <MemoryRouter initialEntries={[pfad]}>
            <Routes>
              <Route
                path="/einsaetze/:id/betreuung"
                element={isHandy ? AM_HANDY : <BetreuungPage />}
              />
              <Route path="/einsaetze/:id/lagekarte" element={<LagekarteSonde />} />
              <Route path="/einsaetze/:id/evakuierung" element={<EvakuierungSonde />} />
              <Route path="/einsaetze/:id/betreuung/:stelleId" element={<StelleSonde />} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </AntApp>
    </QueryClientProvider>,
  );
  return { ...ergebnis, client };
}

/** Ziel des Sprungs „Auf Karte verorten": zeigt die angesteuerte Adresse. */
function LagekarteSonde() {
  const ort = useLocation();
  return <div data-testid="lagekarte-ziel">{ort.pathname + ort.search}</div>;
}

/** Ziel der Umleitung alter Bezirkslinks (LLH-1034): zeigt die angesteuerte Adresse. */
function EvakuierungSonde() {
  const ort = useLocation();
  return <div data-testid="evakuierung-ziel">{ort.pathname + ort.search}</div>;
}

/** Ziel des Kennungs-Links und der Umleitung `?stelle=` (LLH-1044): zeigt die Adresse. */
function StelleSonde() {
  const ort = useLocation();
  return <div data-testid="stelle-ziel">{ort.pathname + ort.search}</div>;
}

/**
 * Einsatz-Abrufe seit dem ersten. Eine Stelle kippt die Lagekennzahl `evakuiert` nie; der Einsatz
 * wird nach ihren Änderungen nicht neu abgerufen.
 */
async function einsatzAbrufeNach(aktion: () => Promise<void>): Promise<() => number> {
  await waitFor(() => expect(vi.mocked(ladeEinsatz)).toHaveBeenCalled());
  const vorher = vi.mocked(ladeEinsatz).mock.calls.length;
  await aktion();
  return () => vi.mocked(ladeEinsatz).mock.calls.length - vorher;
}

const zeileVon = (titel: string) => screen.getByText(titel).closest('tr') as HTMLElement;

/** Das geöffnete Menü — antd lässt die Portale geschlossener Dropdowns im Baum stehen. */
async function offenesMenue() {
  return waitFor(() => {
    const m = document.querySelector(
      '.ant-dropdown:not(.ant-dropdown-hidden) [role="menu"]',
    ) as HTMLElement | null;
    expect(m).not.toBeNull();
    return m!;
  });
}

describe('BetreuungPage (LFH-639)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    api.ladeBetreuung.mockResolvedValue(MIT_DATEN);
    freigaben.wert = freigabenFixture();
  });

  it('Leerzustand: „Keine Betreuungsstellen" mit „Erste Betreuungsstelle anlegen", ohne Band, Tabelle und Nullen (LLH-1050, LLH-2640)', async () => {
    api.ladeBetreuung.mockResolvedValue({ stellen: [] });
    renderPage();
    expect(await screen.findByText('Keine Betreuungsstellen')).toBeInTheDocument();
    // Ohne Stelle keine Nullen: das Band entfällt, ebenso die leere Tabelle.
    expect(screen.queryByRole('group', { name: 'Unterbringung in Zahlen' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Betreuungsstellen' })).toBeNull();
    // Kopfknopf und Kachel der Startfläche (LLH-2640): dieselbe Handlung, zwei Namen.
    expect(screen.getAllByRole('button', { name: 'Betreuungsstelle anlegen' })).toHaveLength(1);
    expect(screen.queryByText(/0 Stellen/)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Erste Betreuungsstelle anlegen' }));
    await screen.findByRole('dialog', { name: 'Betreuungsstelle anlegen' });
    // Die Bezirke sind das Modul Evakuierung (LLH-1034).
    expect(screen.queryByText(/Evakuierungsbezirk/)).toBeNull();
  });

  it('Leerzustand ohne Schreibrecht: die Kachel steht gesperrt, der Grund sichtbar darunter (LLH-1050)', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    api.ladeBetreuung.mockResolvedValue({ stellen: [] });
    renderPage();
    await screen.findByText('Keine Betreuungsstellen');
    expect(screen.getByRole('button', { name: 'Betreuungsstelle anlegen' })).toBeDisabled();
    const kachel = screen.getByRole('button', { name: 'Erste Betreuungsstelle anlegen' });
    expect(kachel).toBeDisabled();
    expect(kachel).toHaveAccessibleDescription('ohne Schreibrecht in Betreuung');
  });

  it('mit Stellen keine Startfläche (LLH-2640)', async () => {
    renderPage();
    await screen.findByRole('group', { name: 'Unterbringung in Zahlen' });
    expect(screen.queryByRole('button', { name: 'Erste Betreuungsstelle anlegen' })).toBeNull();
  });

  it('ein Abruffehler ist kein Leerzustand', async () => {
    api.ladeBetreuung.mockRejectedValue(new Error('500'));
    renderPage();
    expect(await screen.findByText('Betreuung konnte nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText(/Keine Betreuungsstellen/)).toBeNull();
  });

  describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
    afterEach(() => setzeOnline(true));

    it('Kaltstart ohne Netz: Ladefehler statt „Keine Betreuungsstellen“', async () => {
      setzeOnline(false);
      // Der Einsatz kommt beim Kaltstart aus dem vorgehaltenen Lagebild, die Betreuung nicht.
      renderPage(undefined, (client) => client.setQueryData(einsatzKeys.einsatz(1), einsatz.wert));
      expect(await screen.findByText('Betreuung konnte nicht geladen werden')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
      expect(screen.queryByText(/Keine Betreuungsstellen/)).toBeNull();
      expect(screen.queryByRole('group', { name: 'Unterbringung in Zahlen' })).toBeNull();
      expect(api.ladeBetreuung).not.toHaveBeenCalled();
    });
  });

  it('klappt „Unterbringung in Zahlen“ ein: eine Zeile mit Belegung und freien Plätzen (LLH-1786)', async () => {
    try {
      renderPage();
      await screen.findByText('Turnhalle Ost');
      const kopf = screen.getByRole('button', { name: /^Unterbringung in Zahlen/ });
      expect(kopf).toHaveAttribute('aria-expanded', 'true');
      await userEvent.click(kopf);
      expect(kopf).toHaveAttribute('aria-expanded', 'false');
      expect(kopf).toHaveTextContent(/in Betreuung · .* frei/);
      expect(screen.queryByRole('group', { name: 'Unterbringung in Zahlen' })).toBeNull();
    } finally {
      window.localStorage.clear();
    }
  });

  it('Block Betreuungsstellen: Tabelle, „frei" nur mit Kapazität, Auslastungswort als zweiter Kanal', async () => {
    renderPage();
    await screen.findByText('Turnhalle Ost');
    const block = screen.getByRole('region', { name: 'Betreuungsstellen' });
    expect(block.querySelector('.ant-table')).not.toBeNull();
    const turnhalle = zeileVon('Turnhalle Ost');
    expect(within(turnhalle).getByText('Notunterkunft')).toBeInTheDocument();
    expect(within(turnhalle).getByText('in Betrieb')).toBeInTheDocument();
    expect(within(turnhalle).getByText('89')).toBeInTheDocument();
    expect(within(turnhalle).getByText('61')).toBeInTheDocument();
    expect(within(zeileVon('Weserstadion')).getByText('fast voll')).toBeInTheDocument();
    // Ohne Kapazität keine Zahl freier Plätze und keine Einstufung.
    const schule = zeileVon('Schule Nord');
    expect(within(schule).getByText('keine Meldung')).toBeInTheDocument();
    expect(within(schule).queryByText(/voll|überbelegt/)).toBeNull();
  });

  /** Wert und Notiz einer Zelle des Bands „Unterbringung in Zahlen" (LLH-1050). */
  function bandZelle(titel: string): HTMLElement {
    const band = screen.getByRole('group', { name: 'Unterbringung in Zahlen' });
    const zelle = [...band.querySelectorAll<HTMLElement>('[data-lfh="kennzahl"]')].find((z) =>
      z.textContent?.startsWith(titel),
    );
    expect(zelle, `Zelle ${titel}`).toBeDefined();
    return zelle!;
  }

  it('Band „Unterbringung in Zahlen": die Summen der Stellen über der Tabelle (LLH-1050)', async () => {
    renderPage();
    await screen.findByText('Turnhalle Ost');
    // 89 + 140, die Schule hat nicht gemeldet.
    expect(bandZelle('In Betreuung')).toHaveTextContent('229');
    expect(bandZelle('In Betreuung')).toHaveTextContent('1 Stelle ohne Meldung');
    // Nur Stellen mit Kapazität: 150 + 150; die Schule hat keine.
    expect(bandZelle('Kapazität')).toHaveTextContent('300');
    expect(bandZelle('Kapazität')).toHaveTextContent('1 ohne Kapazität');
    // 61 + 10.
    expect(bandZelle('Frei')).toHaveTextContent('71');
    expect(bandZelle('Stellen in Betrieb')).toHaveTextContent('3von 3');
    expect(bandZelle('Voll/überbelegt')).toHaveTextContent('0');
    expect(bandZelle('Voll/überbelegt')).toHaveAttribute('data-ton', 'neutral');
    // Ohne Personenrecht fehlt „Davon namentlich" ganz.
    expect(screen.queryByText('Davon namentlich')).toBeNull();
    // Eine Heimat je Zahl: der Blockkopf trägt die Summe nicht mehr.
    expect(screen.queryByText(/untergebracht/)).toBeNull();
  });

  it('Band: „Frei" 0 im Ton Achtung, volle und überbelegte Stellen im Ton Alarm (LLH-1050)', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [
        stelle({
          id: 12,
          bezeichnung: 'Halle Süd',
          kapazitaet_personen: 80,
          belegung: { id: 32, belegt: 80, zeitpunkt_at: '2026-09-23 10:00:00' },
        }),
        stelle({
          id: 13,
          bezeichnung: 'Gemeindehaus',
          kapazitaet_personen: 40,
          belegung: { id: 33, belegt: 52, zeitpunkt_at: '2026-09-23 10:00:00' },
        }),
      ],
    });
    renderPage();
    await screen.findByText('Halle Süd');
    // Nie negativ: die Überbelegung im Gemeindehaus nimmt keinen Platz weg.
    expect(bandZelle('Frei')).toHaveTextContent('0');
    expect(bandZelle('Frei')).toHaveAttribute('data-ton', 'achtung');
    expect(bandZelle('Voll/überbelegt')).toHaveTextContent('2');
    expect(bandZelle('Voll/überbelegt')).toHaveAttribute('data-ton', 'alarm');
  });

  describe('Sprung auf die vollen Stellen (LLH-2464, ADR-0161)', () => {
    const HALLE = stelle({
      id: 12,
      bezeichnung: 'Halle Süd',
      kapazitaet_personen: 80,
      belegung: { id: 32, belegt: 80, zeitpunkt_at: '2026-09-23 10:00:00' },
    });
    const GEMEINDEHAUS = stelle({
      id: 13,
      bezeichnung: 'Gemeindehaus',
      kapazitaet_personen: 40,
      belegung: { id: 33, belegt: 52, zeitpunkt_at: '2026-09-23 10:00:00' },
    });
    const filterband = () => document.querySelector('[data-lfh="filterhinweis"]');

    it('„Voll/überbelegt“ über 0 und „Frei“ 0 führen auf genau die gezählten Stellen, abwählbar', async () => {
      // Die Schule hat keine Kapazität: „Frei“ steht auf 0, weil Halle und Gemeindehaus voll sind.
      api.ladeBetreuung.mockResolvedValue({ stellen: [HALLE, GEMEINDEHAUS, SCHULE] });
      renderPage();
      await screen.findByText('Schule Nord');
      const voll = screen.getByRole('link', {
        name: 'Voll/überbelegt 2: volle und überbelegte Stellen zeigen',
      });
      expect(voll).toHaveAttribute('href', '/einsaetze/1/betreuung?nur=voll');
      expect(
        screen.getByRole('link', { name: /^Frei 0.*: volle und überbelegte Stellen zeigen$/ }),
      ).toHaveAttribute('href', '/einsaetze/1/betreuung?nur=voll');
      expect(filterband()).toBeNull();

      await userEvent.click(voll);
      await waitFor(() => expect(screen.queryByText('Schule Nord')).toBeNull());
      expect(zeileVon('Halle Süd')).toBeInTheDocument();
      expect(zeileVon('Gemeindehaus')).toBeInTheDocument();
      expect(filterband()).toHaveTextContent('voll oder überbelegt');
      // Das Band zählt weiter alle Stellen; der Filter schneidet nur die Tabelle.
      expect(bandZelle('Stellen in Betrieb')).toHaveTextContent('3von 3');
      expect(bandZelle('Voll/überbelegt')).toHaveTextContent('2');

      await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
      expect(await screen.findByText('Schule Nord')).toBeInTheDocument();
      expect(filterband()).toBeNull();
    });

    it('bei 0 ist die Kennzahl kein Link, „Frei“ über 0 ebenso nicht', async () => {
      renderPage();
      await screen.findByText('Turnhalle Ost');
      const band = screen.getByRole('group', { name: 'Unterbringung in Zahlen' });
      expect(within(band).queryAllByRole('link')).toHaveLength(0);
    });

    it('Ankunft mit `?nur=voll`: „fast voll“ gehört nicht dazu; „Frei“ über 0 bleibt ohne Link', async () => {
      api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE, STADION, HALLE] });
      renderPage('/einsaetze/1/betreuung?nur=voll');
      expect(await screen.findByText('Halle Süd')).toBeInTheDocument();
      expect(screen.queryByText('Weserstadion')).toBeNull();
      expect(screen.queryByText('Turnhalle Ost')).toBeNull();
      expect(filterband()).toHaveTextContent('voll oder überbelegt');
      expect(bandZelle('Frei').tagName).not.toBe('A');
    });

    it('Ankunft mit `?nur=voll` ohne volle Stelle: leere Tabelle mit Grund, der Filter bleibt abwählbar', async () => {
      renderPage('/einsaetze/1/betreuung?nur=voll');
      expect(
        await screen.findByText('Keine vollen oder überbelegten Betreuungsstellen'),
      ).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
      expect(await screen.findByText('Turnhalle Ost')).toBeInTheDocument();
    });

    it('eine neu angelegte Stelle hebt die Eingrenzung auf: ohne Meldung ist sie nie voll', async () => {
      const neu = stelle({ id: 14, bezeichnung: 'Halle West' });
      api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE, HALLE] });
      api.legeStelleAn.mockResolvedValue(neu);
      renderPage('/einsaetze/1/betreuung?nur=voll');
      await screen.findByText('Halle Süd');
      await userEvent.click(screen.getByRole('button', { name: 'Betreuungsstelle anlegen' }));
      const dialog = await screen.findByRole('dialog', { name: 'Betreuungsstelle anlegen' });
      await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), 'Halle West');
      api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE, HALLE, neu] });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
      expect(await screen.findByText('Halle West')).toBeInTheDocument();
      expect(filterband()).toBeNull();
    });
  });

  describe('„davon namentlich" (LFH-674, design.md D7)', () => {
    const MIT_NAMENTLICH: BetreuungUebersicht = {
      ...MIT_DATEN,
      namentlich: [
        { stelle_id: TURNHALLE.id, anzahl: 2 },
        { stelle_id: SCHULE.id, anzahl: 3 },
      ],
    };

    it('steht in der Zelle „belegt" hinter der Belegung, ohne Meldung ohne „davon"', async () => {
      api.ladeBetreuung.mockResolvedValue(MIT_NAMENTLICH);
      renderPage();
      await screen.findByText('Turnhalle Ost');
      const turnhalle = zeileVon('Turnhalle Ost');
      expect(within(turnhalle).getByText('89')).toBeInTheDocument();
      const hinweis = (zeile: HTMLElement) =>
        zeile.querySelector<HTMLElement>('[data-lfh="stelle-namentlich"]');
      expect(hinweis(turnhalle)).toHaveTextContent('· davon namentlich 2');
      // Die Zahl läuft Mono mit tabular-nums, das Wort nicht.
      expect(within(hinweis(turnhalle)!).getByText('2')).toHaveStyle({
        fontVariantNumeric: 'tabular-nums',
      });
      expect(hinweis(zeileVon('Schule Nord'))).toHaveTextContent('· namentlich 3');
      // Stelle ohne Eintrag in der Liste: 0 → kein Text.
      expect(hinweis(zeileVon('Weserstadion'))).toBeNull();
    });

    it('geht in keine Summe ein — Band und „frei" lesen nur die Belegung', async () => {
      api.ladeBetreuung.mockResolvedValue(MIT_NAMENTLICH);
      renderPage();
      await screen.findByText('Turnhalle Ost');
      expect(bandZelle('In Betreuung')).toHaveTextContent('229');
      expect(within(zeileVon('Turnhalle Ost')).getByText('61')).toBeInTheDocument();
    });

    it('mit Personenrecht steht „Davon namentlich" im Band, als Summe über die Stellen (LLH-1050)', async () => {
      api.ladeBetreuung.mockResolvedValue(MIT_NAMENTLICH);
      renderPage();
      await screen.findByText('Turnhalle Ost');
      expect(bandZelle('Davon namentlich')).toHaveTextContent('5');
    });

    it('fehlt `namentlich` in der Antwort (kein Personenrecht), steht nirgends etwas', async () => {
      renderPage();
      await screen.findByText('Turnhalle Ost');
      expect(document.querySelector('[data-lfh="stelle-namentlich"]')).toBeNull();
      expect(screen.queryByText(/namentlich/)).toBeNull();
    });
  });

  it('Band ohne jede Meldung: „In Betreuung" sagt „keine Meldung", nicht 0 (LLH-1050)', async () => {
    // „nichts gemeldet" ist nicht „niemand in Betreuung".
    api.ladeBetreuung.mockResolvedValue({
      stellen: [SCHULE, stelle({ id: 11, bezeichnung: 'Halle West' })],
    });
    renderPage();
    await screen.findByText('Halle West');
    const zelle = bandZelle('In Betreuung');
    expect(zelle).toHaveTextContent('keine Meldung');
    expect(zelle).not.toHaveTextContent(/\b0\b/);
    // Ohne jede Kapazität auch keine Summe für Kapazität und Frei.
    expect(bandZelle('Kapazität')).toHaveTextContent('nicht festgelegt');
    expect(bandZelle('Frei')).not.toHaveTextContent(/\d/);
  });

  it('volle Stellen im Blickfeld: „n voll" im Seitenkopf und im Band, „fast voll" zählt nicht (LFH-678)', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [
        TURNHALLE,
        STADION, // fast voll — zählt nicht
        stelle({
          id: 12,
          bezeichnung: 'Halle Süd',
          kapazitaet_personen: 80,
          belegung: { id: 32, belegt: 80, zeitpunkt_at: '2026-09-23 10:00:00' },
        }),
        stelle({
          id: 13,
          bezeichnung: 'Gemeindehaus',
          kapazitaet_personen: 40,
          belegung: { id: 33, belegt: 52, zeitpunkt_at: '2026-09-23 10:00:00' },
        }),
        SCHULE,
      ],
    });
    renderPage();
    await screen.findByText('Halle Süd');
    // Seitenkopf: n Stellen · n in Betrieb · n voll (LLH-1050).
    expect(screen.getByText('5 Stellen · 5 in Betrieb · 2 voll')).toBeInTheDocument();
    // Band: dieselbe Zahl, dazu die Summe.
    expect(bandZelle('Voll/überbelegt')).toHaveTextContent('2');
    expect(bandZelle('In Betreuung')).toHaveTextContent('361');
    // Die Zeilen tragen weiter ihr eigenes Wort — der Kopf fasst nur zusammen.
    expect(within(zeileVon('Halle Süd')).getByText('voll')).toBeInTheDocument();
    expect(within(zeileVon('Gemeindehaus')).getByText('überbelegt')).toBeInTheDocument();
  });

  it('ohne volle Stelle kein „0 voll" im Seitenkopf (LFH-678); „in Betrieb" zählt nur den Status (LLH-1050)', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [TURNHALLE, { ...SCHULE, status: 'vorbereitet' }],
    });
    renderPage();
    await screen.findByText('Turnhalle Ost');
    expect(screen.getByText('2 Stellen · 1 in Betrieb')).toBeInTheDocument();
    expect(screen.queryByText(/· \d+ voll/)).toBeNull();
  });

  it('eine Stelle: „1 Stelle" im Seitenkopf (LLH-1050)', async () => {
    api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE] });
    renderPage();
    await screen.findByText('Turnhalle Ost');
    expect(screen.getByText('1 Stelle · 1 in Betrieb')).toBeInTheDocument();
  });

  it('genau EINE Primäraktion im Kopf: „Betreuungsstelle anlegen" (LLH-1034)', async () => {
    renderPage();
    await screen.findByText('Turnhalle Ost');
    const kopf = document.querySelector('[data-lfh="seitenkopf-aktionen"]') as HTMLElement;
    const primaer = [...kopf.querySelectorAll('button')].filter((b) =>
      b.className.includes('-btn-primary'),
    );
    expect(primaer).toHaveLength(1);
    expect(primaer[0]).toHaveAccessibleName('Betreuungsstelle anlegen');
    // Kein zweiter Anlegen-Knopf im Block, kein Bezirk mehr auf dieser Seite.
    expect(screen.getAllByRole('button', { name: 'Betreuungsstelle anlegen' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Evakuierungsbezirk anlegen' })).toBeNull();
  });

  it('Betreuungsstelle anlegen aus dem Kopf: Dialog, POST mit den Feldern', async () => {
    api.legeStelleAn.mockResolvedValue(stelle({ id: 14, bezeichnung: 'Halle West' }));
    renderPage();
    await screen.findByText('Turnhalle Ost');
    await userEvent.click(screen.getByRole('button', { name: 'Betreuungsstelle anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Betreuungsstelle anlegen' });
    await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), 'Halle West');
    await userEvent.type(within(dialog).getByLabelText('Kapazität (Personen)'), '80');
    const neu = await einsatzAbrufeNach(async () => {
      await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
      await waitFor(() =>
        expect(api.legeStelleAn).toHaveBeenCalledWith(
          1,
          expect.objectContaining({ bezeichnung: 'Halle West', kapazitaet_personen: 80 }),
        ),
      );
    });
    expect(await screen.findByText('Betreuungsstelle Halle West angelegt')).toBeInTheDocument();
    // Eine Stelle kippt die Lagekennzahl nie — der Einsatz wird nicht neu gefragt.
    expect(neu()).toBe(0);
  });

  it('Beobachter: Hinweis mit Grund, Primäraktion gesperrt — Zeilenaktionen entfallen', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    renderPage();
    await screen.findByText('Turnhalle Ost');
    expect(screen.getByText('ohne Schreibrecht in Betreuung')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Betreuungsstelle anlegen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Belegung melden/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Aktionen zu/ })).toBeNull();
  });

  it('Gegenstück mit Schreibrecht: Zeilenaktionen tragen die Zeilenkennung', async () => {
    renderPage();
    await screen.findByText('Turnhalle Ost');
    expect(
      screen.getByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' })).toBeEnabled();
  });

  it('am Spiegel: „Belegung melden“ als Antrag, ohne Zeilenmenü; quittiert „Beantragt“ ohne Rückgängig (LLH-1492)', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      spiegel: {
        gegenstelle: 'ELW 1',
        beendet: false,
        antraege_ausstehend: 0,
        antraege_abgelehnt: 0,
      },
    } as typeof einsatz.wert;
    api.meldeBelegung.mockResolvedValue({ antrag: { id: 4, zustand: 'ausstehend' } });
    renderPage();
    await screen.findByText('Turnhalle Ost');
    expect(screen.getByRole('button', { name: 'Betreuungsstelle anlegen' })).toBeDisabled();
    expect(screen.getByText('Spiegel von ELW 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Aktionen zu/ })).toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Belegung melden: Turnhalle Ost' });
    await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '95');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));
    expect(
      await screen.findByText('Beantragt: Belegungsmeldung Turnhalle Ost'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Rückgängig/ })).toBeNull();
    // Kennzahlen bleiben die des Servers: die Belegung der Turnhalle steht unverändert.
    expect(zeileVon('Turnhalle Ost')).toHaveTextContent('89');
  });

  describe('Deeplink', () => {
    const vorher = Element.prototype.scrollIntoView;
    let gescrollt: Element[];
    beforeEach(() => {
      gescrollt = [];
      Element.prototype.scrollIntoView = function (this: Element) {
        gescrollt.push(this);
      };
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = vorher;
    });

    it('ein alter Link ?bezirk=<id> leitet zur Evakuierung um, ohne die Betreuung zu laden (LLH-1034)', async () => {
      renderPage('/einsaetze/1/betreuung?bezirk=6');
      expect(await screen.findByTestId('evakuierung-ziel')).toHaveTextContent(
        '/einsaetze/1/evakuierung?bezirk=6',
      );
      expect(api.ladeBetreuung).not.toHaveBeenCalled();
    });

    it('ein unlesbarer ?bezirk= führt auf die Evakuierung ohne Auswahl (LLH-1034)', async () => {
      renderPage('/einsaetze/1/betreuung?bezirk=abc');
      expect(await screen.findByTestId('evakuierung-ziel')).toHaveTextContent(
        /^\/einsaetze\/1\/evakuierung$/,
      );
    });

    it('ein alter Link ?stelle=<id> führt auf die Detailseite der Stelle, ohne die Übersicht zu laden (LLH-1044)', async () => {
      renderPage('/einsaetze/1/betreuung?stelle=9');
      expect(await screen.findByTestId('stelle-ziel')).toHaveTextContent(
        /^\/einsaetze\/1\/betreuung\/9$/,
      );
      expect(api.ladeBetreuung).not.toHaveBeenCalled();
      expect(gescrollt).toHaveLength(0);
    });

    it('ein unlesbarer ?stelle= führt auf die Übersicht ohne Parameter (LLH-1044)', async () => {
      renderPage('/einsaetze/1/betreuung?stelle=abc');
      expect(await screen.findByText('Turnhalle Ost')).toBeInTheDocument();
    });
  });

  it('am Handy stehen „Belegung melden“ und ⋮ in der Kennung, ohne Aktionsspalte (LLH-1789)', async () => {
    setzeViewportBreite(390);
    const { container } = renderPage();
    await screen.findByRole('button', { name: 'Belegung melden für Turnhalle Ost' });
    expect(screen.queryByRole('columnheader', { name: 'Aktionen' })).toBeNull();
    const kennungen = [
      ...container.querySelectorAll<HTMLElement>('[data-lfh="datensicht-kennung-aktion"]'),
    ];
    const turnhalle = kennungen.find((k) => k.textContent?.includes('Turnhalle Ost'))!;
    expect(
      within(turnhalle).getByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
    ).toBeInTheDocument();
    expect(
      within(turnhalle).getByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' }),
    ).toBeInTheDocument();
  });

  describe('Rückgängig nach dem Melden (4.3)', () => {
    it('„Rückgängig" nimmt die GERADE gemeldete Belegung zurück, nicht die aktuelle', async () => {
      api.meldeBelegung.mockResolvedValue({ meldung_id: 91, stelle: TURNHALLE });
      api.nimmBelegungZurueck.mockResolvedValue({ meldung_id: 91, stelle: TURNHALLE });
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Belegung melden: Turnhalle Ost' });
      await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '95');
      const neu = await einsatzAbrufeNach(async () => {
        await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));
        await userEvent.click(await screen.findByRole('button', { name: /Rückgängig/ }));
        await waitFor(() => expect(api.nimmBelegungZurueck).toHaveBeenCalledWith(1, 91));
      });
      // Die aktuelle Meldung der Stelle (30) bleibt unberührt.
      expect(api.nimmBelegungZurueck).not.toHaveBeenCalledWith(1, 30);
      expect(neu()).toBe(0);
    });

    it('eine zweite Meldung ersetzt den stehenden Toast — ein Rückweg, der zur jüngsten gehört', async () => {
      api.meldeBelegung
        .mockResolvedValueOnce({ meldung_id: 91, stelle: TURNHALLE })
        .mockResolvedValueOnce({ meldung_id: 92, stelle: STADION });
      api.nimmBelegungZurueck.mockResolvedValue({ meldung_id: 92, stelle: STADION });
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
      );
      let dialog = await screen.findByRole('dialog', { name: 'Belegung melden: Turnhalle Ost' });
      await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '95');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));
      await screen.findByRole('button', { name: /Rückgängig/ });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      await userEvent.click(
        screen.getByRole('button', { name: 'Belegung melden für Weserstadion' }),
      );
      dialog = await screen.findByRole('dialog', { name: 'Belegung melden: Weserstadion' });
      await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '120');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));
      await waitFor(() =>
        expect(screen.getByText(/Belegung Weserstadion gemeldet/)).toBeInTheDocument(),
      );
      const rueckwege = screen.getAllByRole('button', { name: /Rückgängig/ });
      expect(rueckwege).toHaveLength(1);
      await userEvent.click(rueckwege[0]);
      await waitFor(() => expect(api.nimmBelegungZurueck).toHaveBeenCalledWith(1, 92));
      expect(api.nimmBelegungZurueck).not.toHaveBeenCalledWith(1, 91);
    });
  });

  describe('Melden ohne Verbindung (LFH-675)', () => {
    afterEach(async () => {
      setzeOnline(true);
      await queueLeerenFuerTests();
    });

    it('offline: Belegung wird vorgemerkt — Hinweis statt Rückgängig, Dialog schließt', async () => {
      await queueLeerenFuerTests();
      renderPage();
      const melden = await screen.findByRole('button', {
        name: 'Belegung melden für Turnhalle Ost',
      });
      // Online geladen, dann fällt das Netz weg: so liegt es im Einsatz.
      setzeOnline(false);
      await userEvent.click(melden);
      const dialog = await screen.findByRole('dialog', { name: 'Belegung melden: Turnhalle Ost' });
      await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '95');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));

      expect(await screen.findByText(/Offline vorgemerkt/)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.queryByRole('button', { name: /Rückgängig/ })).toBeNull();
      expect(api.meldeBelegung).not.toHaveBeenCalled();
      const [zeile] = await schreibaktionenLaden(BENUTZER_ID, 1);
      expect(zeile.aktion).toMatchObject({
        art: 'belegung',
        stelle_id: 8,
        bezeichnung: 'Turnhalle Ost',
        daten: { belegt: 95, zeitpunkt_at: expect.any(String) },
      });
    });

    it('online: gesendet ohne Zeitpunkt — die Serveruhr gilt, Rückgängig bleibt', async () => {
      api.meldeBelegung.mockResolvedValue({ meldung_id: 91, stelle: TURNHALLE });
      renderPage();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Belegung melden: Turnhalle Ost' });
      await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '95');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));
      expect(await screen.findByRole('button', { name: /Rückgängig/ })).toBeInTheDocument();
      expect(api.meldeBelegung.mock.calls[0][2]).not.toHaveProperty('zeitpunkt_at');
      expect(screen.queryByText(/Offline vorgemerkt/)).toBeNull();
    });
  });

  describe('Fehler einer Rücknahme (C10/H14)', () => {
    const TITEL = 'Meldung konnte nicht zurückgenommen werden';

    async function meldeBelegung() {
      await userEvent.click(
        await screen.findByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
      );
      const dialog = await screen.findByRole('dialog', { name: 'Belegung melden: Turnhalle Ost' });
      await userEvent.type(within(dialog).getByLabelText('Belegt gesamt (Personen)'), '95');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Melden' }));
      await waitFor(() =>
        expect(api.meldeBelegung).toHaveBeenCalledWith(
          1,
          8,
          { belegt: 95, client_id: expect.any(String) },
          { offlineQueueBenutzerId: BENUTZER_ID },
        ),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }

    beforeEach(() => {
      api.meldeBelegung.mockResolvedValue({ meldung_id: 91, stelle: TURNHALLE });
      api.nimmBelegungZurueck.mockRejectedValue(new ApiError(422, 'Belegungs-Rücknahme abgelehnt'));
    });

    it('steht über der Seite und verschwindet mit der nächsten Meldung', async () => {
      renderPage();
      await meldeBelegung();
      await userEvent.click(await screen.findByRole('button', { name: /Rückgängig/ }));
      await waitFor(() => expect(api.nimmBelegungZurueck).toHaveBeenCalledWith(1, 91));
      expect(await screen.findByText('Belegungs-Rücknahme abgelehnt')).toBeInTheDocument();
      expect(screen.getByText(TITEL)).toBeInTheDocument();

      await meldeBelegung();
      await waitFor(() => expect(screen.queryByText(TITEL)).toBeNull());
      expect(screen.queryByText('Belegungs-Rücknahme abgelehnt')).toBeNull();
    });
  });

  it('„Auf Karte verorten" nur an unverorteter Stelle, führt in den Platziermodus (LFH-673)', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [TURNHALLE, { ...SCHULE, lat: 51.9, lon: 8.8 }],
    });
    renderPage();
    // Verortet: kein Eintrag.
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aktionen zu Stelle Schule Nord' }),
    );
    const verortet = await offenesMenue();
    // Erst schließen, wenn das Menü seinen Fokus hat (`test/menue.ts`, LLH-1390).
    await warteAufMenueFokus();
    expect(within(verortet).queryByRole('menuitem', { name: /Auf Karte verorten/ })).toBeNull();
    await userEvent.keyboard('{Escape}');
    // Unverortet: Eintrag, Sprung mit Platzier-Auftrag.
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' }),
      /Auf Karte verorten/,
    );
    expect(await screen.findByTestId('lagekarte-ziel')).toHaveTextContent(
      // Mit Herkunft: die Karte bietet danach „Zurück zu …“ an (LLH-1125).
      '/einsaetze/1/lagekarte?platzieren=betreuungsstelle%3A8&zurueck=1',
    );
  });

  it('gesperrte Lagekarte: „Auf Karte verorten" steht gesperrt mit Grund (LFH-888)', async () => {
    freigaben.wert = freigabenFixture({ lagekarte: { zugriff: false } });
    api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE] });
    const { client } = renderPage();
    await waitFor(() => expect(client.getQueryData(einsatzKeys.modulFreigaben(1))).toBeDefined());
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' }),
    );
    const eintrag = within(await offenesMenue()).getByRole('menuitem', {
      name: /Auf Karte verorten \(Keine Berechtigung\)/,
    });
    expect(eintrag).toHaveAttribute('aria-disabled', 'true');
  });

  it('ohne Schreibrecht gibt es keinen Einstieg „Auf Karte verorten" (LFH-673)', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE] });
    renderPage();
    await screen.findByText('Turnhalle Ost');
    expect(screen.queryByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' })).toBeNull();
    expect(screen.queryByText(/Auf Karte verorten/)).toBeNull();
  });

  it('die Bezeichnung führt auf die Detailseite; das Zeilenmenü trägt kein „Bearbeiten“ mehr (LLH-1044)', async () => {
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' }),
    );
    const menue = await offenesMenue();
    await warteAufMenueFokus();
    expect(within(menue).queryByRole('menuitem', { name: /Bearbeiten/ })).toBeNull();
    expect(within(menue).getByRole('menuitem', { name: /Stornieren/ })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByRole('link', { name: 'Turnhalle Ost' }));
    expect(await screen.findByTestId('stelle-ziel')).toHaveTextContent('/einsaetze/1/betreuung/8');
  });

  it('Zeilenklick führt auf die Detailseite; Knöpfe der Zeile bedienen nur sich (LLH-1050)', async () => {
    renderPage();
    await screen.findByText('Turnhalle Ost');
    // „Belegung melden" öffnet den Dialog, die Zeile springt nicht mit.
    await userEvent.click(
      screen.getByRole('button', { name: 'Belegung melden für Turnhalle Ost' }),
    );
    await screen.findByRole('dialog', { name: 'Belegung melden: Turnhalle Ost' });
    expect(screen.queryByTestId('stelle-ziel')).toBeNull();
    await userEvent.keyboard('{Escape}');
    // Ein Klick in eine Zelle ohne eigenes Bedienziel (Status) führt auf die Seite der Stelle.
    await userEvent.click(within(zeileVon('Weserstadion')).getByText('in Betrieb'));
    expect(await screen.findByTestId('stelle-ziel')).toHaveTextContent('/einsaetze/1/betreuung/9');
  });

  it('Stelle stornieren über das Menü: eigener Dialog mit rotem Knopf, dann POST an DIESE Stelle (LFH-682)', async () => {
    api.storniereStelle.mockResolvedValue({ ...TURNHALLE, storniert_at: '2026-09-23 11:00:00' });
    renderPage();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' }),
      /Stornieren/,
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Betreuungsstelle Turnhalle Ost stornieren?',
    });
    const ok = within(dialog).getByRole('button', { name: 'Stornieren' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    const abrufeVorher = api.ladeBetreuung.mock.calls.length;
    const neu = await einsatzAbrufeNach(async () => {
      await userEvent.click(ok);
      await waitFor(() => expect(api.storniereStelle).toHaveBeenCalledWith(1, 8));
    });
    expect(api.storniereStelle).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('Betreuungsstelle Turnhalle Ost storniert')).toBeInTheDocument();
    await waitFor(() => expect(api.ladeBetreuung.mock.calls.length).toBeGreaterThan(abrufeVorher));
    expect(neu()).toBe(0);
  });

  it('Stelle stornieren: Abbrechen sendet nichts (LFH-682)', async () => {
    renderPage();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' }),
      /Stornieren/,
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Betreuungsstelle Turnhalle Ost stornieren?',
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.storniereStelle).not.toHaveBeenCalled();
  });

  it('Stelle stornieren zeigt „Stattdessen Status setzen“ und führt auf die Detailseite (LFH-1078, LLH-1044)', async () => {
    renderPage();
    await waehleMenueEintrag(
      await screen.findByRole('button', { name: 'Aktionen zu Stelle Turnhalle Ost' }),
      /Stornieren/,
    );
    const stelleStorno = await screen.findByRole('dialog', {
      name: 'Betreuungsstelle Turnhalle Ost stornieren?',
    });
    await userEvent.click(
      within(stelleStorno).getByRole('button', { name: 'Stattdessen Status setzen' }),
    );
    expect(await screen.findByTestId('stelle-ziel')).toHaveTextContent('/einsaetze/1/betreuung/8');
    expect(api.storniereStelle).not.toHaveBeenCalled();
  });

  // ── Verlauf (LFH-676) ──
  it('Verlauf: Auslöser an jeder Zeile, auch ohne Schreibrecht, Abruf erst beim Aufklappen (LFH-676)', async () => {
    einsatz.wert = {
      ...einsatz.wert,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    api.ladeBelegungVerlauf.mockResolvedValue([]);
    renderPage();
    const knopf = await screen.findByRole('button', { name: 'Verlauf zu Stelle Turnhalle Ost' });
    expect(
      screen.getByRole('button', { name: 'Verlauf zu Stelle Weserstadion' }),
    ).toBeInTheDocument();
    expect(api.ladeBelegungVerlauf).not.toHaveBeenCalled();
    await userEvent.click(knopf);
    await waitFor(() => expect(api.ladeBelegungVerlauf).toHaveBeenCalledWith(1, 8));
  });

  it('Verlauf einer geschlossenen Stelle: Hinweis statt Auslöser (LFH-676)', async () => {
    api.ladeBetreuung.mockResolvedValue({
      stellen: [{ ...TURNHALLE, status: 'geschlossen' }],
    });
    api.ladeBelegungVerlauf.mockResolvedValue([
      {
        id: 30,
        belegt: 89,
        zeitpunkt_at: '2026-09-23 10:00:00',
        erfasst_at: '2026-09-23 10:00:00',
        erfasst_von: 'Leitung',
        aktuell: true,
      },
    ]);
    renderPage();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Verlauf zu Stelle Turnhalle Ost' }),
    );
    expect(
      await screen.findByText('Stelle geschlossen: Zurücknehmen gesperrt'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /zurücknehmen$/ })).toBeNull();
  });
});

describe('BetreuungPage am Handy im neuen Rahmen (nj8658vv)', () => {
  const VOLL = stelle({
    id: 12,
    bezeichnung: 'Halle Süd',
    kapazitaet_personen: 50,
    belegung: { id: 33, belegt: 50, zeitpunkt_at: '2026-09-23 10:00:00' },
  });
  const zeige = (pfad?: string) => renderPage(pfad, undefined, true);
  const namen = () =>
    Array.from(document.querySelectorAll('[data-lfh="datensicht-karte"] a')).map(
      (a) => a.textContent,
    );
  const taste = (name = 'Filter') => screen.getByRole('button', { name });

  beforeEach(() => {
    vi.clearAllMocks();
    setzeViewportBreite(390);
    einsatz.wert = {
      id: 1,
      bezeichnung: 'Hochwasser',
      status: 'aktiv',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
    };
    api.ladeBetreuung.mockResolvedValue({ stellen: [TURNHALLE, STADION, SCHULE, VOLL] });
    freigaben.wert = freigabenFixture();
  });

  it('Karten statt Tabelle, „Filter“ steht im Seitenkopf und über der Liste keine eigene Zeile', async () => {
    zeige();
    expect(await screen.findByText('Turnhalle Ost')).toBeInTheDocument();
    expect(document.querySelector('.ant-table')).toBeNull();
    expect(taste().closest('[data-lfh="seitenkopf"]')).not.toBeNull();
    expect(document.querySelector('[data-lfh="datensicht-werkzeuge"]')).toHaveAttribute(
      'data-schwebend',
    );
    expect(screen.queryByRole('button', { name: /Spalten/ })).toBeNull();
  });

  it('hinter „Filter“ wird sortiert und gefiltert, die Taste zählt nur Eingrenzungen', async () => {
    zeige();
    await screen.findByText('Turnhalle Ost');
    await userEvent.click(taste());
    await waehle('Sortieren', 'Frei, absteigend');
    expect(namen()).toEqual(['Turnhalle Ost', 'Weserstadion', 'Halle Süd', 'Schule Nord']);
    expect(taste()).toBeInTheDocument();
    await waehle('Art', 'Anlaufstelle');
    expect(namen()).toEqual(['Weserstadion']);
    expect(taste('Filter (1)')).toBeInTheDocument();
  });

  it('`?nur=voll` steht als Text mit Taste zum Aufheben, die Taste zählt es mit', async () => {
    zeige('/einsaetze/1/betreuung?nur=voll');
    expect(await screen.findByText('Halle Süd')).toBeInTheDocument();
    expect(namen()).toEqual(['Halle Süd']);
    expect(document.querySelector('[data-lfh="filterhinweis"]')).toBeNull();
    expect(taste('Filter (1)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'voll oder überbelegt aufheben' }));
    expect(await screen.findByText('Turnhalle Ost')).toBeInTheDocument();
    expect(taste()).toHaveFocus();
  });

  it('ohne Stelle gibt es nichts zu filtern und keine Taste', async () => {
    api.ladeBetreuung.mockResolvedValue({ stellen: [] });
    zeige();
    await screen.findByText('Keine Betreuungsstellen');
    expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull();
  });
});

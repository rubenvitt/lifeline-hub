import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { AktualisierungsStatus } from '../api/offlineKarten';
import { mitProzessZone } from '../test/prozessZone';
import { meHandler, server } from '../test/server';
import { renderMitProviders, sortTarget, setzeOnline } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import type { BauJob, OfflineKarte, OfflineKatalogEintrag } from '../api/offlineKarten';
import OfflineKartenVerwaltung from './OfflineKartenVerwaltung';
import { adminFixture, betreiberFixture } from '../test/fixtures';

const admin = betreiberFixture();
const fuehrungskraft = adminFixture({
  id: 2,
  anzeigename: 'Eva',
  system_rolle: 'keiner',
  org_rolle: 'fuehrungskraft',
});

const karte: OfflineKarte = {
  id: 1,
  name: 'Deutschland – Bremen',
  pfad: 'karte-1.mbtiles',
  quell_url: 'https://example.test/de_bremen.mbtiles',
  lizenz: '© OpenStreetMap contributors (ODbL)',
  kachel_schema: 'shortbread',
  format: 'pbf',
  groesse: 44040192,
  sha256: 'abc',
  download_at: '2026-06-26 11:00:00',
  // `update_verfuegbar` ist Pflichtfeld — das Backend berechnet es für jede Zeile.
  status: 'bereit',
  aktiv_basemap: false,
  sortier: 0,
  update_verfuegbar: false,
  // LFH-993: heruntergeladen (gemanagter Pfad) mit Quell-URL.
  aktualisierbar: true,
};

const karteLaedt: OfflineKarte = {
  ...karte,
  id: 2,
  name: 'Deutschland – Bayern',
  status: 'laedt',
  groesse: null,
  sha256: null,
  download_at: null,
  aktiv_basemap: false,
  pfad: '',
};

const katalogEintrag = {
  name: 'Deutschland – Bremen',
  url: 'https://example.test/de_bremen.mbtiles',
  region: 'DE/Bremen',
  groesse: 44040192,
  lizenz: '© OpenStreetMap contributors (ODbL)',
  kachel_schema: 'shortbread',
  quelle: 'Project N.O.M.A.D.',
  sha256: 'cafef00d',
};

function mockBasis(
  benutzer: typeof admin,
  karten: OfflineKarte[] = [karte],
  katalog: OfflineKatalogEintrag[] = [katalogEintrag],
  optionen: {
    bauVerfuegbar?: boolean;
    bauJobs?: BauJob[];
    status?: Partial<AktualisierungsStatus>;
  } = {},
) {
  const { bauVerfuegbar = false, bauJobs = [], status = {} } = optionen;
  server.use(
    meHandler(benutzer),
    http.get('/api/map/offline-maps', () => HttpResponse.json(karten)),
    http.get('/api/map/offline-maps/catalog', () => HttpResponse.json(katalog)),
    // Feature-Gate und Bau-UI-Endpunkte — per Vorgabe aus (die Config-Query feuert bei jedem Mount).
    http.get('/api/map/config', () =>
      HttpResponse.json({
        online_styles: [],
        offline_verfuegbar: false,
        offline_tiles_url: null,
        offline_attribution: null,
        karten_bau_verfuegbar: bauVerfuegbar,
      }),
    ),
    http.get('/api/map/offline-maps/buildable-regions', () => HttpResponse.json([])),
    http.get('/api/map/offline-maps/build-status', () => HttpResponse.json(bauJobs)),
    // LFH-993: Status der Automatik — per Vorgabe an, ohne Kartenbau-Dienst, nichts läuft.
    http.get('/api/map/offline-maps/auto-update', () =>
      HttpResponse.json({ ...STATUS_VORGABE, ...status }),
    ),
  );
}

const STATUS_VORGABE: AktualisierungsStatus = {
  automatisch: true,
  intervall_stunden: 6,
  bau_dienst: 'nicht_konfiguriert',
  karten: [],
};

function render() {
  return renderMitProviders(<OfflineKartenVerwaltung />);
}

describe('OfflineKartenVerwaltung', () => {
  it('zeigt die Offline-Karten (Name/Status/Größe/Attribution)', async () => {
    mockBasis(admin);
    render();
    expect(await screen.findByText('Deutschland – Bremen')).toBeInTheDocument();
    expect(screen.getByText('bereit')).toBeInTheDocument();
    expect(screen.getByText('42,0 MB')).toBeInTheDocument();
    expect(screen.getByText('© OpenStreetMap contributors (ODbL)')).toBeInTheDocument();
  });

  // ── Ordnung der Katalogtabelle ──────────────────────────────────────────────────
  // Geprüft wird die WIRKUNG auf die Zeilenmenge. Die stehende Kopfzeile schiebt eine verborgene
  // Messzeile als erste Körperzeile ein — deshalb die Verengung auf `tr.ant-table-row`.

  /** Kleiner als die Vorgabe (42,0 MB) und alphabetisch davor — beide Achsen sind messbar. */
  const kleineKarte: OfflineKarte = {
    ...karte,
    id: 3,
    name: 'Deutschland – Bayern',
    groesse: 9_500_000,
    pfad: 'karte-3.mbtiles',
  };
  /** Registriert, aber noch nicht geladen: `groesse: null` heißt UNBEKANNT, nicht null Bytes. */
  const ohneGroesse: OfflineKarte = {
    ...karte,
    id: 4,
    name: 'Deutschland – Saarland',
    groesse: null,
    status: 'registriert',
    pfad: '',
    sha256: null,
    download_at: null,
  };

  it('sortiert nach Größe und engt per Suche ein', async () => {
    mockBasis(admin, [karte, kleineKarte, ohneGroesse]);
    const { container } = render();
    await screen.findByText('Deutschland – Bremen');
    const namen = () =>
      // Nur die Namenszeile der Zelle: darunter stehen „Stand …“ und „auf dem Gerät seit …“.
      Array.from(
        container.querySelectorAll('tr.ant-table-row td:first-child > div > div:first-child'),
      ).map((z) => z.textContent);

    // Voreinstellung ist die gelieferte Reihenfolge (Backend: ORDER BY sortier, id) — die Vorgabe
    // steht bewusst weder nach Größe noch alphabetisch, sonst bliebe ein versehentliches
    // `defaultSortOrder` unbemerkt.
    expect(namen()).toEqual([
      'Deutschland – Bremen',
      'Deutschland – Bayern',
      'Deutschland – Saarland',
    ]);

    // Aufsteigend nach Bytes: 9,5 MB vor 42,0 MB (über die formatierte Zeichenkette stünde „9,1 MB"
    // hinter „42,0 MB"). Die unbekannte Größe steht VORNE. Das fängt die Umkehrung
    // (`?? Infinity`) und den Absturz auf `null`, unterscheidet aber `?? -1` nicht von `?? 0`.
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /Größe/ })));
    await waitFor(() =>
      expect(namen()).toEqual([
        'Deutschland – Saarland',
        'Deutschland – Bayern',
        'Deutschland – Bremen',
      ]),
    );

    await userEvent.type(screen.getByPlaceholderText('Name oder Attribution'), 'Bremen');
    await waitFor(() => expect(namen()).toEqual(['Deutschland – Bremen']));
  });

  it('der Statusfilter verkleinert die Zeilenmenge auf die gewählte Kategorie', async () => {
    mockBasis(admin, [karte, karteLaedt]);
    const { container } = render();
    await screen.findByText('Deutschland – Bremen');
    const zeilen = () => container.querySelectorAll('tr.ant-table-row');
    expect(zeilen()).toHaveLength(2);

    // Erst den Griff belegen, dann klicken: sonst meldete ein fehlender Filter ein leeres Menü
    // statt den fehlenden Auslöser. „Status" ist die einzige Spalte mit Filter.
    const ausloeser = container.querySelector<HTMLElement>('.ant-table-filter-trigger');
    expect(ausloeser, 'die Statusspalte muss einen Filter tragen').not.toBeNull();
    await userEvent.click(ausloeser!);

    // Das Filtermenü hängt im Portal an `document.body`, und „bereit" steht auch als Etikett in der
    // ersten Zeile — der Griff muss IM Menü erfolgen.
    const menue = await waitFor(() => {
      const m = document.querySelector<HTMLElement>('.ant-table-filter-dropdown');
      expect(m).not.toBeNull();
      return m!;
    });
    await userEvent.click(within(menue).getByText(/^lädt \(\d+\)$/));
    await userEvent.click(within(menue).getByRole('button', { name: 'OK' }));

    await waitFor(() => expect(zeilen()).toHaveLength(1));
    expect(zeilen()[0].textContent).toContain('Deutschland – Bayern');
  });

  it('der Drahtwert der Statusspalte bleibt außerhalb der Freitextsuche', async () => {
    /**
     * Die Kehrseite des fehlenden `dataIndex` an der Statusspalte:
     * - `dataIndex: 'status'` wieder gesetzt → der Drahtwert „laedt" landet im Suchkorpus, obwohl
     *   die Zelle „lädt" zeigt.
     * - `dataIndex` weg, `render` nicht nachgezogen → das erste Render-Argument ist der DATENSATZ,
     *   `STATUS_TAG[…]` wird `undefined` und die Zeile stürzt ab.
     */
    mockBasis(admin, [karte, karteLaedt]);
    const { container } = render();
    await screen.findByText('Deutschland – Bremen');
    const zeilen = () => container.querySelectorAll('tr.ant-table-row');
    expect(zeilen()).toHaveLength(2);
    // Menschenlesbares Etikett statt Drahtwert — über den Text, nie über die Farbklasse.
    expect(zeilen()[1].textContent).toContain('lädt');

    const feld = screen.getByPlaceholderText('Name oder Attribution');
    await userEvent.type(feld, 'laedt');
    await waitFor(() => expect(zeilen()).toHaveLength(0));

    // Kontrolle: die Suche greift überhaupt — sonst wäre die Null oben auch mit kaputter Suche grün.
    await userEvent.clear(feld);
    await userEvent.type(feld, 'Bayern');
    await waitFor(() => expect(zeilen()).toHaveLength(1));
  });

  it('Admin sieht Download- und Zeilen-Aktionen', async () => {
    mockBasis(admin);
    render();
    await screen.findByText('Deutschland – Bremen');
    expect(screen.getByRole('button', { name: 'Region aufs Gerät bringen' })).toBeInTheDocument();
    // Spezialfälle (Per-URL / lokale Datei) stehen unter „Erweitert".
    expect(screen.getByRole('button', { name: /Erweitert/ })).toBeInTheDocument();
    // bereit → wird gemeinsam angezeigt (kein manuelles Aktivieren).
    expect(screen.getByText('wird angezeigt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Löschen' })).toBeInTheDocument();
  });

  it('Gebaute Region übernehmen (unter „Erweitert"): listet vorhandene Datei und registriert sie lokal', async () => {
    let regBody: { name: string; pfad: string } | undefined;
    mockBasis(admin, []);
    server.use(
      http.get('/api/map/offline-maps/existing', () =>
        HttpResponse.json([{ dateiname: 'osm.bremen.2026-07-02.mbtiles', groesse: 11_600_000 }]),
      ),
      http.post('/api/map/offline-maps', async ({ request }) => {
        regBody = (await request.json()) as { name: string; pfad: string };
        return HttpResponse.json({ ...karte, id: 5, name: regBody.name }, { status: 201 });
      }),
    );
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Erweitert/ }));
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Gebaute Region übernehmen' }),
    );
    // Default-Name aus dem Dateinamen abgeleitet (osm.-Präfix + Datum entfernt).
    expect(await screen.findByDisplayValue('bremen')).toBeInTheDocument();
    // LFH-1078: kein Absatz über Karten-Verzeichnis und karten-build.
    expect(screen.queryByText(/karten-build|Karten-Verzeichnis liegende/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Übernehmen' }));
    await waitFor(() => {
      expect(regBody?.pfad).toBe('osm.bremen.2026-07-02.mbtiles');
      expect(regBody?.name).toBe('bremen');
    });
  });

  it('Führungskraft sieht keine Schreibaktionen (read-only)', async () => {
    mockBasis(fuehrungskraft);
    render();
    await screen.findByText('Deutschland – Bremen');
    expect(
      screen.queryByRole('button', { name: 'Region aufs Gerät bringen' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aktivieren' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Löschen' })).not.toBeInTheDocument();
  });

  it('lädt-Zustand: zeigt Abbrechen, kein Aktivieren/Löschen', async () => {
    mockBasis(admin, [karteLaedt]);
    render();
    await screen.findByText('Deutschland – Bayern');
    expect(screen.getByText('lädt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aktivieren' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Löschen' })).not.toBeInTheDocument();
  });

  it('lädt-Zustand mit Fortschritt: zeigt Prozent-Balken aus geladen/gesamt', async () => {
    mockBasis(admin, [{ ...karteLaedt, geladen: 22020096, gesamt: 44040192 }]);
    render();
    await screen.findByText('Deutschland – Bayern');
    // antd Progress rendert den Prozentwert (50 %) als Text.
    expect(await screen.findByText('50%')).toBeInTheDocument();
  });

  it('Update verfügbar: zeigt Hinweis und Datenstand', async () => {
    mockBasis(admin, [
      {
        ...karte,
        quell_url: 'https://example.test/de_bremen_20250101.mbtiles',
        update_verfuegbar: true,
        katalog_url: 'https://example.test/de_bremen_20260320.mbtiles',
      },
    ]);
    render();
    await screen.findByText('Deutschland – Bremen');
    expect(screen.getByText('Update verfügbar')).toBeInTheDocument();
    expect(screen.getByText('Stand 2025-01-01')).toBeInTheDocument();
  });

  it('In-Place-Reload: aktive „bereit"-Zeile zeigt Balken + „aktualisiert", nur Abbrechen (laeuft-Guard)', async () => {
    mockBasis(admin, [
      {
        ...karte,
        aktiv_basemap: true,
        status: 'bereit',
        geladen: 22020096,
        gesamt: 44040192,
        // `update_verfuegbar` und `katalog_url` gesetzt, damit die Abwesenheit von „Neu laden" wirklich
        // den laeuft-Guard prüft und nicht bloß fehlende Update-Felder.
        update_verfuegbar: true,
        katalog_url: 'https://example.test/de_bremen_20260320.mbtiles',
      },
    ]);
    render();
    await screen.findByText('Deutschland – Bremen');
    // Zeile bleibt „bereit"+aktiv, zeigt aber Reload-Fortschritt (50 %) + Label „aktualisiert".
    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByText('aktualisiert')).toBeInTheDocument();
    // Während des Reloads: nur Abbrechen — kein Neu laden/Löschen/Aktivieren (laeuft-Guard).
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Jetzt aktualisieren/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Löschen' })).not.toBeInTheDocument();
  });

  it('Abbrechen ruft den Abbrechen-Endpunkt', async () => {
    let abgebrochen = false;
    mockBasis(admin, [karteLaedt]);
    server.use(
      http.post('/api/map/offline-maps/2/cancel', () => {
        abgebrochen = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(abgebrochen).toBe(true));
  });

  // ── Zeilenfehler (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“) ─────────────────
  // Der Grund einer abgelehnten Zeilenaktion steht an GENAU der Zeile, an der gehandelt wurde;
  // kein Toast. Die Tabelle pollt, der Grund bleibt trotzdem bis zur nächsten Aktion stehen.

  const zeileVon = (name: string) => screen.getByText(name).closest('tr') as HTMLElement;

  /**
   * Bestätigt die `nummer`-te geöffnete Rückfrage „Offline-Karte löschen?". Jede Zeile hängt ihre
   * eigene an `document.body`, die jüngste zuletzt; eine geschlossene bleibt in jsdom stehen.
   */
  async function bestaetigeLoeschen(nummer = 1) {
    const rueckfrage = await waitFor(() => {
      const alle = document.querySelectorAll<HTMLElement>('.ant-popconfirm');
      expect(alle.length).toBeGreaterThanOrEqual(nummer);
      return alle[nummer - 1];
    });
    await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Löschen' }));
  }

  function ohneToastNurEinFehler() {
    expect(document.querySelectorAll('[data-fehler]')).toHaveLength(1);
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  }

  it('eine abgelehnte Löschung steht an ihrer Zeile', async () => {
    mockBasis(admin, [karte, kleineKarte]);
    server.use(
      http.delete('/api/map/offline-maps/3', () =>
        HttpResponse.json({ error: 'Datei gesperrt' }, { status: 409 }),
      ),
    );
    render();
    await screen.findByText('Deutschland – Bayern');
    await userEvent.click(
      within(zeileVon('Deutschland – Bayern')).getByRole('button', { name: 'Löschen' }),
    );
    await bestaetigeLoeschen();

    expect(
      await within(zeileVon('Deutschland – Bayern')).findByText('Datei gesperrt'),
    ).toHaveAttribute('data-fehler');
    expect(zeileVon('Deutschland – Bremen').querySelector('[data-fehler]')).toBeNull();
    ohneToastNurEinFehler();
  });

  it('ein abgelehntes Abbrechen steht an seiner Zeile', async () => {
    mockBasis(admin, [karte, karteLaedt]);
    server.use(
      http.post('/api/map/offline-maps/2/cancel', () =>
        HttpResponse.json({ error: 'Download schon fertig' }, { status: 409 }),
      ),
    );
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Abbrechen' }));

    expect(
      await within(zeileVon('Deutschland – Bayern')).findByText('Download schon fertig'),
    ).toHaveAttribute('data-fehler');
    expect(zeileVon('Deutschland – Bremen').querySelector('[data-fehler]')).toBeNull();
    ohneToastNurEinFehler();
  });

  it('ein abgelehntes „Jetzt aktualisieren“ steht an seiner Zeile', async () => {
    mockBasis(admin, [karte, kleineKarte]);
    server.use(
      http.post('/api/map/offline-maps/1/update-now', () =>
        HttpResponse.json({ error: 'Kartenbau-Dienst nicht erreichbar' }, { status: 502 }),
      ),
    );
    render();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Jetzt aktualisieren: Deutschland – Bremen' }),
    );

    expect(
      await within(zeileVon('Deutschland – Bremen')).findByText(
        'Kartenbau-Dienst nicht erreichbar',
      ),
    ).toHaveAttribute('data-fehler');
    expect(zeileVon('Deutschland – Bayern').querySelector('[data-fehler]')).toBeNull();
    ohneToastNurEinFehler();
  });

  /**
   * Drei Mutationen teilen sich eine Zeile: es zählt die LETZTE Aktion an ihr. Ein gelungenes
   * „Jetzt aktualisieren“ nach einer abgelehnten Löschung räumt deren Grund, obwohl die
   * Löschmutation ihren Fehler bis zum nächsten Löschen hält.
   */
  it('die nächste Aktion an der Zeile räumt den Grund der vorigen', async () => {
    mockBasis(admin, [karte]);
    server.use(
      http.delete('/api/map/offline-maps/1', () =>
        HttpResponse.json({ error: 'Datei gesperrt' }, { status: 409 }),
      ),
      http.post('/api/map/offline-maps/1/update-now', () =>
        HttpResponse.json({ phase: 'aktuell' }),
      ),
    );
    render();
    await screen.findByText('Deutschland – Bremen');
    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }));
    await bestaetigeLoeschen();
    await within(zeileVon('Deutschland – Bremen')).findByText('Datei gesperrt');

    await userEvent.click(
      screen.getByRole('button', { name: 'Jetzt aktualisieren: Deutschland – Bremen' }),
    );
    expect(await screen.findByText('Die Karte ist aktuell')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-fehler]')).toHaveLength(0);
  });

  /**
   * `useMutation` verfolgt nur den LETZTEN Aufruf: löscht Zeile B, bevor Zeile A geantwortet hat,
   * erführe die Seite über `mutation.error` nichts von A's Ablehnung. Der Grund muss trotzdem an A
   * stehen.
   */
  it('eine Ablehnung, die nach der Aktion an einer zweiten Zeile ankommt, steht an ihrer Zeile', async () => {
    let gibFrei: () => void = () => {};
    const freigabe = new Promise<void>((r) => (gibFrei = r));
    mockBasis(admin, [karte, kleineKarte]);
    server.use(
      http.delete('/api/map/offline-maps/1', async () => {
        await freigabe;
        return HttpResponse.json({ error: 'Datei gesperrt' }, { status: 409 });
      }),
      http.delete('/api/map/offline-maps/3', () => new HttpResponse(null, { status: 204 })),
    );
    render();
    await screen.findByText('Deutschland – Bayern');
    await userEvent.click(
      within(zeileVon('Deutschland – Bremen')).getByRole('button', { name: 'Löschen' }),
    );
    await bestaetigeLoeschen(1);
    await userEvent.click(
      within(zeileVon('Deutschland – Bayern')).getByRole('button', { name: 'Löschen' }),
    );
    await bestaetigeLoeschen(2);
    gibFrei();

    expect(
      await within(zeileVon('Deutschland – Bremen')).findByText('Datei gesperrt'),
    ).toHaveAttribute('data-fehler');
    expect(zeileVon('Deutschland – Bayern').querySelector('[data-fehler]')).toBeNull();
    ohneToastNurEinFehler();
  });

  it('URL-Download: Modal-Submit → POST /download mit kachel_schema shortbread', async () => {
    let postBody: unknown = null;
    mockBasis(admin, []);
    server.use(
      http.post('/api/map/offline-maps/download', async ({ request }) => {
        postBody = await request.json();
        return HttpResponse.json({ ...karte, status: 'laedt' }, { status: 202 });
      }),
    );
    render();
    await userEvent.click(await screen.findByRole('button', { name: /Erweitert/ }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Per URL herunterladen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Eigener Extrakt');
    await userEvent.type(
      within(dialog).getByLabelText('URL (.mbtiles)'),
      'https://example.test/de.mbtiles',
    );
    await userEvent.type(within(dialog).getByLabelText('Attribution / Lizenz'), '© OSM');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Download starten' }));

    await waitFor(() => expect(postBody).not.toBeNull());
    expect(postBody).toEqual({
      name: 'Eigener Extrakt',
      url: 'https://example.test/de.mbtiles',
      lizenz: '© OSM',
      kachel_schema: 'shortbread',
    });
  });

  /**
   * Partnerpaar: die negative Hälfte allein wäre bei umformuliertem Leertext auch im Leerfall
   * grün; erst die positive Hälfte mit gleichem Literal macht daraus eine Aussage über die
   * Zustandsweiche. Meldung und Detailzeile als exakte Literale.
   */
  it('zeigt eine Fehlermeldung statt stiller Leere, wenn die Liste nicht lädt', async () => {
    mockBasis(admin);
    server.use(
      http.get('/api/map/offline-maps', () =>
        HttpResponse.json({ error: 'Kartenregistry nicht erreichbar' }, { status: 500 }),
      ),
    );
    render();
    expect(
      await screen.findByText('Offline-Karten konnten nicht geladen werden'),
    ).toBeInTheDocument();
    // Die Detailzeile stammt aus dem `{error}`-Body; ohne sie belegte der Test nur die Überschrift.
    expect(screen.getByText('Kartenregistry nicht erreichbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Offline-Karten')).not.toBeInTheDocument();
  });

  it('zeigt bei leerem Katalog den Leertext und KEINEN Fehler', async () => {
    mockBasis(admin, []);
    render();
    expect(await screen.findByText('Noch keine Offline-Karten')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });

  it('„Erneut abrufen" holt die Liste wirklich neu', async () => {
    /**
     * Gemessen wird die WIRKUNG: der zweite Abruf gelingt, die Tabelle steht. Sonst wäre
     * `onWiederholen={() => {}}` genauso grün.
     */
    let abrufe = 0;
    mockBasis(admin);
    server.use(
      http.get('/api/map/offline-maps', () => {
        abrufe += 1;
        return abrufe === 1
          ? HttpResponse.json({ error: 'Kartenregistry nicht erreichbar' }, { status: 500 })
          : HttpResponse.json([karte]);
      }),
    );
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'Erneut abrufen' }));

    expect(await screen.findByText('Deutschland – Bremen')).toBeInTheDocument();
    expect(
      screen.queryByText('Offline-Karten konnten nicht geladen werden'),
    ).not.toBeInTheDocument();
  });

  it('Bau-Status-Zeile: zeigt aktive Bau-Jobs (verschachtelter status.status) über der Tabelle', async () => {
    const bauJob: BauJob = {
      id: 7,
      slug: 'bayern',
      status: { status: 'building' },
      gestartet: '2026-07-05 10:00:00',
    };
    mockBasis(admin, [karte], [katalogEintrag], { bauVerfuegbar: true, bauJobs: [bauJob] });
    render();
    await screen.findByText('Deutschland – Bremen');
    expect(await screen.findByText('bayern: baut')).toBeInTheDocument();
  });
});

/**
 * Freitext-Spalte begrenzen: die Kappung sitzt an der ZELLE, nicht an der Spalte (Begründung
 * in `OnlineQuellenVerwaltung.test.tsx`).
 */
describe('OfflineKartenVerwaltung — Freitext-Spalte (LFH-346 · A4)', () => {
  const langeLizenz = `© ${'OpenStreetMap contributors und weitere Quellen, '.repeat(5)}ODbL`;

  it('kürzt die Attribution-Spalte und hält den vollen Wert im Titel', async () => {
    mockBasis(admin, [{ ...karte, lizenz: langeLizenz }]);
    const { container } = render();
    await screen.findByText('Deutschland – Bremen');

    const tabelle = container.querySelector('.ant-table-tbody')!.closest('table')!;
    expect(tabelle.style.tableLayout).toBe('auto');

    const zelle = screen.getByText(langeLizenz);
    expect(zelle.tagName).toBe('TD');
    expect(zelle).toHaveClass('ant-table-cell-ellipsis');
    expect(zelle).toHaveStyle({ maxWidth: '200px' });
    expect(zelle).toHaveAttribute('title', langeLizenz);
  });
});

// ── Spaltenschalter mit Zähler ──────────────────────────────────────────────────────
describe('OfflineKartenVerwaltung · Spaltenschalter', () => {
  const kopf = (c: HTMLElement) =>
    Array.from(c.querySelectorAll('th.ant-table-cell')).map((z) => z.textContent);

  /** Das OFFENE Menü — geschlossene und abgehende Portale bleiben im Baum stehen. */
  const offenesMenue = () =>
    waitFor(() => {
      const m = document.querySelector<HTMLElement>(
        '.ant-dropdown:not(.ant-dropdown-hidden):not(.ant-slide-up-leave) [role="menu"]',
      );
      expect(m).not.toBeNull();
      return m!;
    });

  it('„Größe" abwählen nimmt die Spalte weg und zählt sie', async () => {
    mockBasis(admin);
    const { container } = render();
    await screen.findByText('Deutschland – Bremen');
    expect(kopf(container)).toEqual([
      'Name',
      'Status',
      'Größe',
      'Anzeige',
      'Attribution',
      'Aktionen',
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Spalten — Offline-Karten' }));
    const wahl = within(await offenesMenue())
      .getAllByRole('checkbox')
      .map((k) => k.closest('li')?.textContent);
    expect(wahl).toEqual(['Status', 'Größe', 'Anzeige', 'Attribution']);

    await userEvent.click(within(await offenesMenue()).getByRole('checkbox', { name: 'Größe' }));
    expect(kopf(container)).not.toContain('Größe');
    expect(
      screen.getByRole('button', { name: 'Spalten · 1 ausgeblendet — Offline-Karten' }),
    ).toBeInTheDocument();
  });

  it('unter lg fällt Attribution weg — und lässt sich von Hand zurückholen', async () => {
    setzeViewportBreite(800);
    mockBasis(admin);
    const { container } = render();
    await screen.findByText('Deutschland – Bremen');
    expect(kopf(container)).not.toContain('Attribution');
    // Nach Breite verborgen ist Vorgabe: ohne eigene Wahl kein Zähler (LLH-1790).
    expect(screen.getByRole('button', { name: 'Spalten — Offline-Karten' })).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Spalten/ }));
    const attribution = within(await offenesMenue()).getByRole('checkbox', {
      name: 'Attribution',
    });
    expect(attribution).not.toBeChecked();
    await userEvent.click(attribution);
    expect(kopf(container)).toContain('Attribution');
    expect(screen.getByRole('button', { name: 'Spalten — Offline-Karten' })).toBeInTheDocument();
  });
});

// ── LFH-993: automatische Aktualisierung ─────────────────────────────────────────────
describe('OfflineKartenVerwaltung · automatische Aktualisierung (LFH-993)', () => {
  // Erwartungen in Ortszeit Berlin: 02.10. ist Sommerzeit (+2), 01.01. Winterzeit (+1).
  mitProzessZone('Europe/Berlin');

  const zeile = () => screen.findByTestId('auto-aktualisierung');

  it('zeigt Automatik, letzte und nächste Prüfung und den nächsten Kartenbau', async () => {
    mockBasis(admin, [karte], undefined, {
      status: {
        letzte_pruefung_at: '2026-10-02T08:00:00+00:00',
        naechste_pruefung_at: '2026-10-02T14:00:00+00:00',
        bau_dienst: 'erreichbar',
        naechster_bau_at: '2027-01-01T03:00:00+00:00',
      },
    });
    render();
    const z = await zeile();
    expect(
      await within(z).findByRole('switch', { name: 'Automatisch aktualisieren' }),
    ).toBeChecked();
    expect(within(z).getByText('alle 6 h')).toBeInTheDocument();
    // Wort und Zeit stehen in getrennten Elementen (Zeit in Mono), der Text der Zeile hält beide.
    expect(z).toHaveTextContent('zuletzt geprüft 021000okt26');
    expect(z).toHaveTextContent('nächste Prüfung 021600okt26');
    expect(z).toHaveTextContent('nächster Kartenbau 010400jan27');
  });

  it('Automatik aus: keine nächste Prüfung', async () => {
    mockBasis(admin, [karte], undefined, {
      status: { automatisch: false, letzte_pruefung_at: '2026-10-02T08:00:00+00:00' },
    });
    render();
    const z = await zeile();
    expect(
      await within(z).findByRole('switch', { name: 'Automatisch aktualisieren' }),
    ).not.toBeChecked();
    expect(within(z).queryByText(/nächste Prüfung/)).not.toBeInTheDocument();
  });

  it('LLH-2738: ohne Internet sind Katalog und Automatik abgeschaltet, Datei und URL bleiben', async () => {
    mockBasis(admin, [karte], undefined, {
      status: { automatisch: false, katalog_abgeschaltet: true },
    });
    render();
    const z = await zeile();
    const schalter = await within(z).findByRole('switch', { name: 'Automatisch aktualisieren' });
    expect(schalter).not.toBeChecked();
    expect(schalter).toBeDisabled();
    expect(z).toHaveTextContent('Automatisch aktualisieren: auf diesem Server abgeschaltet');
    expect(within(z).queryByRole('combobox', { name: 'Prüfabstand' })).not.toBeInTheDocument();
    expect(
      await screen.findByText('Offline-Katalog: auf diesem Server abgeschaltet'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Region aufs Gerät bringen' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gebaute Region übernehmen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Per URL herunterladen' })).toBeInTheDocument();
  });

  it('Kartenbau-Dienst nicht erreichbar bzw. nicht konfiguriert', async () => {
    mockBasis(admin, [karte], undefined, { status: { bau_dienst: 'unerreichbar' } });
    const { unmount } = render();
    expect(
      await within(await zeile()).findByText(/Kartenbau-Dienst nicht erreichbar/),
    ).toBeInTheDocument();
    unmount();

    mockBasis(admin, [karte]);
    render();
    const z = await zeile();
    await within(z).findByRole('switch', { name: 'Automatisch aktualisieren' });
    expect(within(z).queryByText(/Kartenbau/)).not.toBeInTheDocument();
  });

  it('Ausschalten und ein anderer Abstand speichern je per PUT', async () => {
    const bodies: unknown[] = [];
    mockBasis(admin);
    server.use(
      http.put('/api/map/offline-maps/auto-update/settings', async ({ request }) => {
        const b = (await request.json()) as { automatisch: boolean; intervall_stunden: number };
        bodies.push(b);
        return HttpResponse.json({ ...STATUS_VORGABE, ...b });
      }),
    );
    render();
    const z = await zeile();
    await userEvent.click(
      await within(z).findByRole('switch', { name: 'Automatisch aktualisieren' }),
    );
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({ automatisch: false, intervall_stunden: 6 });

    await userEvent.click(within(z).getByRole('combobox', { name: 'Prüfabstand' }));
    await userEvent.click(await screen.findByTitle('alle 12 h'));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({ automatisch: false, intervall_stunden: 12 });
  });

  it('ein gescheitertes Speichern lässt den Schalter stehen', async () => {
    mockBasis(admin);
    server.use(
      http.put('/api/map/offline-maps/auto-update/settings', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    render();
    const schalter = await within(await zeile()).findByRole('switch', {
      name: 'Automatisch aktualisieren',
    });
    await userEvent.click(schalter);
    // Der Grund steht am Block, nicht im Toast (LFH-1077, `frontend/AGENTS.md`, „Rückwege und
    // Fehler“).
    const block = await zeile();
    const hinweis = await within(block).findByRole('alert');
    expect(hinweis).toHaveTextContent('Einstellung nicht gespeichert');
    expect(hinweis).toHaveTextContent('kaputt');
    expect(schalter).toBeChecked();
    expect(document.querySelectorAll('.ant-message-notice')).toHaveLength(0);
  });

  it('der nächste Speicherversuch räumt den Grund', async () => {
    let versuche = 0;
    mockBasis(admin);
    server.use(
      http.put('/api/map/offline-maps/auto-update/settings', async ({ request }) => {
        versuche += 1;
        if (versuche === 1) return HttpResponse.json({ error: 'kaputt' }, { status: 500 });
        return HttpResponse.json({ ...STATUS_VORGABE, ...((await request.json()) as object) });
      }),
    );
    render();
    const block = await zeile();
    await userEvent.click(
      await within(block).findByRole('switch', { name: 'Automatisch aktualisieren' }),
    );
    await within(block).findByRole('alert');

    await userEvent.click(within(block).getByRole('combobox', { name: 'Prüfabstand' }));
    await userEvent.click(await screen.findByTitle('alle 12 h'));
    await waitFor(() => expect(versuche).toBe(2));
    await waitFor(() => expect(within(block).queryByRole('alert')).toBeNull());
  });

  it('ein gespeicherter Abstand außerhalb der Liste erscheint als eigene Option', async () => {
    mockBasis(admin, [karte], undefined, { status: { intervall_stunden: 5 } });
    render();
    expect(await within(await zeile()).findByText('alle 5 h')).toBeInTheDocument();
  });

  it('Führungskraft liest die Einstellung nur', async () => {
    mockBasis(fuehrungskraft);
    render();
    const z = await zeile();
    expect(
      await within(z).findByText(/Automatisch aktualisieren: an, alle 6 h/),
    ).toBeInTheDocument();
    expect(within(z).queryByRole('switch')).not.toBeInTheDocument();
    expect(within(z).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('Name: Stand und „auf dem Gerät seit“ in Ortszeit', async () => {
    mockBasis(admin, [{ ...karte, quell_url: 'https://example.test/de_bremen_20250101.mbtiles' }]);
    render();
    await screen.findByText('Deutschland – Bremen');
    expect(screen.getByText('Stand 2025-01-01')).toBeInTheDocument();
    // download_at '2026-06-26 11:00:00' ist UTC ohne Zone.
    expect(screen.getByText('auf dem Gerät seit 261300jun26')).toBeInTheDocument();
  });

  it.each([
    ['bau_wartet', 'Neubau wartet'],
    ['baut', 'wird neu gebaut'],
    ['wartet_auf_katalog', 'wird veröffentlicht'],
  ] as const)('Phase %s zeigt „%s“ statt der Aktion', async (phase, etikett) => {
    mockBasis(admin, [karte], undefined, { status: { karten: [{ karte_id: 1, phase }] } });
    render();
    expect(await screen.findByText(etikett)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Jetzt aktualisieren/ })).not.toBeInTheDocument();
  });

  it('Phase lädt ohne Fortschritt in der Liste zeigt „aktualisiert“', async () => {
    mockBasis(admin, [karte], undefined, {
      status: { karten: [{ karte_id: 1, phase: 'laedt' }] },
    });
    render();
    expect(await screen.findByText('aktualisiert')).toBeInTheDocument();
  });

  it('ein Fehler steht an der Karte, mit dem Grund im Tooltip', async () => {
    mockBasis(admin, [karte], undefined, {
      status: { karten: [{ karte_id: 1, fehler: 'SHA256 stimmt nicht' }] },
    });
    render();
    const tag = await screen.findByText('Update fehlgeschlagen');
    await userEvent.hover(tag);
    expect(await screen.findByText('SHA256 stimmt nicht')).toBeInTheDocument();
  });

  it('„Jetzt aktualisieren“ nur für aktualisierbare Karten und nur für Admins', async () => {
    const registriert: OfflineKarte = {
      ...karte,
      id: 5,
      name: 'Eigene Karte',
      pfad: 'eigen.mbtiles',
      aktualisierbar: false,
    };
    mockBasis(admin, [karte, registriert]);
    const { unmount } = render();
    await screen.findByText('Eigene Karte');
    const knoepfe = screen.getAllByRole('button', { name: /Jetzt aktualisieren/ });
    expect(knoepfe).toHaveLength(1);
    expect(knoepfe[0]).toHaveAccessibleName('Jetzt aktualisieren: Deutschland – Bremen');
    expect(screen.queryByRole('button', { name: 'Aktualisieren' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Neu laden' })).not.toBeInTheDocument();
    unmount();

    mockBasis(fuehrungskraft, [karte]);
    render();
    await screen.findByText('Deutschland – Bremen');
    expect(screen.queryByRole('button', { name: /Jetzt aktualisieren/ })).not.toBeInTheDocument();
  });

  it.each([
    // LFH-1078: der Zustand, nicht der Ablauf („… wird danach getauscht“).
    ['bau_wartet', 202, /^Neubau gestartet$/],
    ['laedt', 202, /^Update lädt$/],
    ['aktuell', 200, /Die Karte ist aktuell/],
  ] as const)(
    '„Jetzt aktualisieren“ mit Antwort %s meldet sich passend',
    async (phase, code, text) => {
      let getroffen = false;
      mockBasis(admin);
      server.use(
        http.post('/api/map/offline-maps/1/update-now', () => {
          getroffen = true;
          return HttpResponse.json({ phase }, { status: code });
        }),
      );
      render();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Jetzt aktualisieren: Deutschland – Bremen' }),
      );
      expect(await screen.findByText(text)).toBeInTheDocument();
      expect(getroffen).toBe(true);
    },
  );
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt Leertext', async () => {
    setzeOnline(false);
    mockBasis(admin);
    render();
    expect(
      await screen.findByText('Offline-Karten konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Offline-Karten')).toBeNull();
  });
});

import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AufbewahrungEintrag, BenutzerAnzeige } from '../api/types';
import { DEFAULT_KONVENTIONEN } from '../anzeige/format';
import { meHandler, server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import AufbewahrungUebersicht from './AufbewahrungUebersicht';
import { globalKeys } from '../api/queryKeys';
import { adminFixture, benutzerFixture } from '../test/fixtures';
import { setzeViewportBreite } from '../test/viewport';
import { zeitpunkt } from '../anzeige/zeitDarstellung';
import { kopfFilterWaehlen } from '../test/kopfFilter';
import { ort, Ortsfuehler } from '../test/ortsfuehler';
import { installiereXhrAttrappe } from '../test/xhrAttrappe';

/** Übersicht. */

const ME_ADMIN = adminFixture();
const ME_FK = benutzerFixture({ id: 2, anzeigename: 'FK', org_rolle: 'fuehrungskraft' });

const EINTRAEGE: AufbewahrungEintrag[] = [
  {
    einsatz_id: 9101,
    einsatznummer_intern: 'E-2026-0007',
    bezeichnung: 'Hochwasser Nord',
    abgeschlossen_at: '2026-05-01 10:00:00',
    retention_bis: '2026-06-01 10:00:00',
    geloescht_at: '2026-06-01 10:10:00',
    karenz_ende: '2026-07-01 10:10:00',
    zustand: 'vorgemerkt',
  },
  {
    einsatz_id: 9102,
    einsatznummer_intern: 'E-2026-0008',
    bezeichnung: 'Sturm Süd',
    abgeschlossen_at: '2026-05-02 10:00:00',
    zustand: 'ohne_frist',
  },
  {
    // LFH-751: offener Einsatz-Antrag.
    einsatz_id: 9105,
    einsatznummer_intern: 'E-2026-0009',
    bezeichnung: 'Starkregen Mitte',
    abgeschlossen_at: '2026-05-03 10:00:00',
    retention_bis: '2031-05-03 10:00:00',
    antrag_faellig_at: '2026-10-03 08:00:00',
    zustand: 'schwaerzung_beantragt',
  },
  {
    // Altbestand ohne Einsatznummer (migrations/0115: „bleibt ohne Nummer“).
    einsatz_id: 9104,
    bezeichnung: 'Altlage Ost',
    abgeschlossen_at: '2024-05-02 10:00:00',
    zustand: 'ohne_frist',
  },
  {
    einsatz_id: 9103,
    einsatznummer_intern: 'E-2025-0001',
    bezeichnung: 'Brand West',
    abgeschlossen_at: '2025-01-02 10:00:00',
    retention_bis: '2025-02-01 10:00:00',
    geloescht_at: '2025-02-01 10:10:00',
    karenz_ende: '2025-03-03 10:10:00',
    geschwaerzt_at: '2025-03-03 10:20:00',
    loeschung_am: '2035-01-02 10:00:00',
    zustand: 'geschwaerzt',
  },
  {
    // Endgültig gelöscht (LFH-750): nur noch die Zeile des Löschprotokolls, ohne Bezeichnung.
    einsatz_id: 9105,
    einsatznummer_intern: 'E-2016-0003',
    abgeschlossen_at: '2016-01-01 10:00:00',
    geschwaerzt_at: '2016-03-01 10:00:00',
    endgueltig_geloescht_at: '2026-01-01 10:00:00',
    zustand: 'endgueltig_geloescht',
  },
];

function Ort() {
  return <output aria-label="Ort">{useLocation().pathname}</output>;
}

function zeige(me: BenutzerAnzeige = ME_ADMIN, route = '/admin/aufbewahrung') {
  server.use(
    meHandler(me),
    http.get('/api/retention', () => HttpResponse.json(EINTRAEGE)),
  );
  return renderMitProviders(
    <>
      <Ortsfuehler />
      <Routes>
        <Route path="/admin/aufbewahrung" element={<AufbewahrungUebersicht />} />
        <Route path="/admin/aufbewahrung/:einsatzId" element={<Ort />} />
        <Route path="/admin/uebersicht" element={<Ort />} />
      </Routes>
    </>,
    { route },
  );
}

/** Die Tabelle als Ganzes — antd rendert Kopf und Körper als zwei `table`-Elemente. */
async function tabelle(): Promise<HTMLElement> {
  await screen.findAllByRole('table');
  return document.querySelector<HTMLElement>('.ant-table')!;
}

describe('AufbewahrungUebersicht', () => {
  it('zeigt Einsatznummer, Zustand mit Wort und das Karenz-Ende in der Anzeigezeit', async () => {
    // Ab 1600 px steht jede Angabe als Spalte (Spec „Aufbewahrungsübersicht“); darunter weicht
    // „Vorgemerkt am“ in den Spaltenschalter (Test unten, LFH-1149).
    setzeViewportBreite(1600);
    zeige();
    const t = await tabelle();
    await within(t).findByText('E-2026-0007');
    expect(within(t).getByText('zur Löschung vorgemerkt')).toBeInTheDocument();
    expect(within(t).getAllByText('ohne Frist')).toHaveLength(2);
    expect(within(t).getByText('geschwärzt')).toBeInTheDocument();
    // Zeitpunkt der Vormerkung — Pflichtangabe der Übersicht (Spec „Aufbewahrungsübersicht").
    expect(within(t).getByRole('columnheader', { name: /Vorgemerkt am/ })).toBeInTheDocument();
    expect(
      within(t).getByText(zeitpunkt('2026-06-01 10:10:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
    // Karenz-Ende als taktische DTG, nicht als roher UTC-String.
    expect(
      within(t).getByText(zeitpunkt('2026-07-01 10:10:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
    expect(t).not.toHaveTextContent('2026-07-01 10:10:00');
    // Keine DB-id im sichtbaren Text.
    for (const id of ['9101', '9102', '9103', '9104']) expect(t).not.toHaveTextContent(id);
  });

  it('LFH-751: offener Einsatz-Antrag mit Zustand und Fälligkeit', async () => {
    setzeViewportBreite(1600);
    zeige();
    const t = await tabelle();
    await within(t).findByText('E-2026-0009');
    expect(within(t).getByText('Schwärzung beantragt')).toBeInTheDocument();
    expect(
      within(t).getByRole('columnheader', { name: /Schwärzung auf Antrag ab/ }),
    ).toBeInTheDocument();
    expect(
      within(t).getByText(zeitpunkt('2026-10-03 08:00:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
  });

  it('unter 1600 px weichen Vormerkung, Antrags-Fälligkeit und Schwärzung in den Spaltenschalter (LFH-1149)', async () => {
    // Fensterbreite unter `xxl` (Vorgabe 1024): die drei Zustandsdaten stehen nicht in der
    // Tabelle, der Zähler nennt sie, und der Schalter holt sie zurück (Spec
    // „Aufbewahrungsübersicht“, Szenario „Führungsarbeitsplatz“).
    zeige();
    const t = await tabelle();
    await within(t).findByText('E-2026-0007');
    for (const kopf of [/Vorgemerkt am/, /Schwärzung auf Antrag ab/, /Geschwärzt am/]) {
      expect(within(t).queryByRole('columnheader', { name: kopf })).toBeNull();
    }
    for (const kopf of [/Frist/, /Karenz-Ende/, /Löschung am/]) {
      expect(within(t).getAllByRole('columnheader', { name: kopf }).length).toBeGreaterThan(0);
    }

    // Nach Breite verborgen ist Vorgabe: ohne eigene Wahl kein Zähler (LLH-1790).
    await userEvent.click(screen.getByRole('button', { name: /^Spalten —/ }));
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Vorgemerkt am' }));
    expect(
      within(await tabelle()).getByRole('columnheader', { name: /Vorgemerkt am/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Spalten · 2 ausgeblendet/ })).toBeInTheDocument();
  });

  it('filtert im Kopf „Zustand“, mehrere Zustände zugleich, und schreibt den Filter in die Adresse (LLH-1096)', async () => {
    zeige();
    const t = await tabelle();
    await within(t).findByText('E-2026-0007');
    expect(screen.queryByRole('radiogroup', { name: 'Zustand' })).toBeNull();
    await kopfFilterWaehlen('Zustand', ['geschwärzt (1)', 'zur Löschung vorgemerkt (1)']);
    await waitFor(() => expect(within(t).queryByText('E-2026-0008')).toBeNull());
    expect(within(t).getByText('E-2025-0001')).toBeInTheDocument();
    expect(within(t).getByText('E-2026-0007')).toBeInTheDocument();
    await waitFor(() =>
      expect(ort.aktuell).toBe('/admin/aufbewahrung?f.zustand=vorgemerkt%2Cgeschwaerzt'),
    );
  });

  it('beginnt beim Stand aus der Adresse: Zustand gefiltert, nach Frist sortiert (LLH-1096)', async () => {
    zeige(ME_ADMIN, '/admin/aufbewahrung?f.zustand=ohne_frist,geschwaerzt&sort=nummer:ab');
    const t = await tabelle();
    await within(t).findByText('E-2026-0008');
    expect(within(t).queryByText('E-2026-0007')).toBeNull();
    const nummern = [...t.querySelectorAll('tbody tr[data-row-key] td:first-child')].map(
      (z) => z.textContent,
    );
    expect(nummern).toEqual(['ohne Nr. · Altlage Ost', 'E-2026-0008', 'E-2025-0001']);
    expect(
      screen.getByRole('button', { name: 'Filter Zustand: geschwärzt entfernen' }),
    ).toBeInTheDocument();
  });

  it('führt per Zeilenklick in die Akte unter der stabilen id', async () => {
    zeige();
    const t = await tabelle();
    await userEvent.click(await within(t).findByText('Sturm Süd'));
    expect(await screen.findByLabelText('Ort')).toHaveTextContent('/admin/aufbewahrung/9102');
  });

  it('die Führungskraft landet in der Verwaltung, nicht im Archiv', async () => {
    zeige(ME_FK);
    expect(await screen.findByLabelText('Ort')).toHaveTextContent('/admin/uebersicht');
  });

  it('die fixierte Kennung ist ein Link in die Akte — auch ohne Einsatznummer nie „—“', async () => {
    zeige();
    const t = await tabelle();
    const mitNummer = await within(t).findByRole('link', { name: 'E-2026-0007' });
    expect(mitNummer).toHaveAttribute('href', '/admin/aufbewahrung/9101');
    const ohneNummer = within(t).getByRole('link', { name: 'ohne Nr. · Altlage Ost' });
    expect(ohneNummer).toHaveAttribute('href', '/admin/aufbewahrung/9104');
    expect(within(t).queryByRole('link', { name: '—' })).toBeNull();
  });

  it('zeigt den Löschtermin des Skeletts und beim gelöschten Einsatz den Löschzeitpunkt', async () => {
    zeige();
    const t = await tabelle();
    await within(t).findByText('E-2025-0001');
    expect(within(t).getByRole('columnheader', { name: /Löschung am/ })).toBeInTheDocument();
    expect(
      within(t).getByText(zeitpunkt('2035-01-02 10:00:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
    expect(
      within(t).getByText(zeitpunkt('2026-01-01 10:00:00', DEFAULT_KONVENTIONEN)),
    ).toBeInTheDocument();
  });

  it('ein endgültig gelöschter Einsatz führt in keine Akte und nennt statt der Bezeichnung die Löschung', async () => {
    zeige();
    const t = await tabelle();
    const nummer = await within(t).findByText('E-2016-0003');
    expect(within(t).queryByRole('link', { name: 'E-2016-0003' })).toBeNull();
    expect(within(t).getAllByText('endgültig gelöscht').length).toBeGreaterThanOrEqual(2);
    await userEvent.click(nummer);
    expect(screen.queryByLabelText('Ort')).toBeNull();
    // Die übrigen Zeilen führen weiter in die Akte.
    expect(within(t).getByRole('link', { name: 'E-2025-0001' })).toHaveAttribute(
      'href',
      '/admin/aufbewahrung/9103',
    );
  });
});

describe('AufbewahrungUebersicht — verwahrt (LLH-1494)', () => {
  it('ein verwahrter Einsatz nennt die Gegenstelle, führt in keine Akte und hat keinen Löschtermin', async () => {
    server.use(
      meHandler(ME_ADMIN),
      http.get('/api/retention', () =>
        HttpResponse.json([
          {
            einsatz_id: 9201,
            einsatznummer_intern: 'E-2026-0011',
            abgeschlossen_at: '2026-10-01 10:00:00',
            endgueltig_geloescht_at: '2026-11-01 10:00:00',
            gegenstelle: 'Hub Kreis',
            zustand: 'verwahrt',
          },
        ] satisfies AufbewahrungEintrag[]),
      ),
    );
    renderMitProviders(
      <Routes>
        <Route path="/admin/aufbewahrung" element={<AufbewahrungUebersicht />} />
        <Route path="/admin/aufbewahrung/:einsatzId" element={<Ort />} />
      </Routes>,
      { route: '/admin/aufbewahrung' },
    );
    const t = await tabelle();
    await within(t).findByText('E-2026-0011');
    expect(within(t).getByText('An Hub Kreis übergeben')).toBeInTheDocument();
    expect(within(t).getAllByText('verwahrt').length).toBeGreaterThanOrEqual(1);
    expect(within(t).queryByRole('link', { name: 'E-2026-0011' })).toBeNull();
    expect(
      within(t).queryByText(zeitpunkt('2026-11-01 10:00:00', DEFAULT_KONVENTIONEN)),
    ).toBeNull();
  });
});

describe('AufbewahrungUebersicht — gescheiterter Abruf (LFH-756)', () => {
  it('ein Ladefehler behauptet keinen leeren Bestand', async () => {
    server.use(
      meHandler(ME_ADMIN),
      http.get('/api/retention', () =>
        HttpResponse.json({ error: 'Datenbank ausgelastet' }, { status: 503 }),
      ),
    );
    renderMitProviders(<AufbewahrungUebersicht />, { route: '/admin/aufbewahrung' });
    expect(await screen.findByText('Aufbewahrung nicht ladbar')).toBeInTheDocument();
    expect(screen.queryByText('Keine abgeschlossenen Einsätze')).toBeNull();
    expect(screen.queryByText('Keine Daten')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('ein gescheiterter Neuabruf lässt die Zeilen stehen und meldet den veralteten Stand', async () => {
    const { client } = zeige();
    const t = await tabelle();
    await within(t).findByText('E-2026-0007');
    server.use(
      http.get('/api/retention', () =>
        HttpResponse.json({ error: 'Datenbank ausgelastet' }, { status: 503 }),
      ),
    );
    await client.invalidateQueries({ queryKey: globalKeys.aufbewahrung() });
    expect(await screen.findByText(/Aktualisierung fehlgeschlagen/)).toBeInTheDocument();
    expect(screen.queryByText('Aufbewahrung nicht ladbar')).toBeNull();
    expect(within(t).getByText('E-2026-0007')).toBeInTheDocument();
  });

  it('ein 403 beim Neuabruf räumt die Zeilen', async () => {
    const { client } = zeige();
    const t = await tabelle();
    await within(t).findByText('E-2026-0007');
    server.use(
      http.get('/api/retention', () =>
        HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
      ),
    );
    await client.invalidateQueries({ queryKey: globalKeys.aufbewahrung() });
    expect(await screen.findByText('Aufbewahrung nicht ladbar')).toBeInTheDocument();
    expect(screen.queryByText('E-2026-0007')).toBeNull();
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: „nicht ladbar“ statt „Keine abgeschlossenen Einsätze“', async () => {
    setzeOnline(false);
    zeige();
    expect(await screen.findByText('Aufbewahrung nicht ladbar')).toBeInTheDocument();
    expect(screen.queryByText('Keine abgeschlossenen Einsätze')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('AufbewahrungUebersicht — Archiv einspielen (LLH-1711)', () => {
  const BLOCK = new File(['age-block'], 'einsatz-E-2026-0007-block-1.sqlite.age');
  const SCHLUESSEL = 'AGE-SECRET-KEY-1QQQQ';

  /** Zeigt die Seite; `verfuegbar: 'fehler'` lässt die Verfügbarkeitsabfrage scheitern. */
  function zeigeMitEinsatz(verfuegbar: boolean | 'fehler' = true) {
    const abfrage = { gefragt: false };
    server.use(
      meHandler(ME_ADMIN),
      http.get('/api/retention', () => HttpResponse.json(EINTRAEGE)),
      http.get('/api/admin/archive/import', () => {
        abfrage.gefragt = true;
        return verfuegbar === 'fehler'
          ? HttpResponse.json({ error: 'kaputt' }, { status: 500 })
          : HttpResponse.json({ verfuegbar });
      }),
    );
    const { client } = renderMitProviders(
      <Routes>
        <Route path="/admin/aufbewahrung" element={<AufbewahrungUebersicht />} />
        <Route path="/einsaetze/:einsatzId" element={<Ort />} />
      </Routes>,
      { route: '/admin/aufbewahrung' },
    );
    return { abfrage, client };
  }

  /** Öffnet den Dialog, wählt den Block und fügt den Schlüssel als Text ein. */
  async function ausfuellen() {
    await userEvent.click(await screen.findByRole('button', { name: 'Archiv einspielen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Archiv einspielen' });
    await userEvent.upload(within(dialog).getByLabelText('Archivblock'), BLOCK);
    // antd legt das Radio-Input unter seine Beschriftung (pointer-events: none).
    await userEvent.click(within(dialog).getByText('Eingefügt'));
    await userEvent.type(within(dialog).getByLabelText('Schlüssel'), SCHLUESSEL);
    return dialog;
  }

  it('fehlt an einer Instanz, bei der sich eine andere meldet', async () => {
    const { abfrage } = zeigeMitEinsatz(false);
    await tabelle();
    // Erst nach der Antwort ist die Abwesenheit ein Befund, vorher fehlte der Knopf ohnehin.
    await waitFor(() => expect(abfrage.gefragt).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('button', { name: 'Archiv einspielen' })).toBeNull();
  });

  it('bietet die Aktion an, wenn die Verfügbarkeit nicht abrufbar ist: der Server entscheidet', async () => {
    zeigeMitEinsatz('fehler');
    expect(await screen.findByRole('button', { name: 'Archiv einspielen' })).toBeInTheDocument();
  });

  it('zählt die Passphrase in Bytes wie der Server', async () => {
    const anfragen = installiereXhrAttrappe();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    zeigeMitEinsatz();
    const dialog = await ausfuellen();
    // 600 Umlaute sind 600 Zeichen, aber 1200 Bytes.
    await userEvent.click(within(dialog).getByLabelText('Passphrase der Schlüsseldatei'));
    await userEvent.paste('ä'.repeat(600));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Einspielen' }));
    expect(await within(dialog).findByText('Passphrase zu lang')).toBeInTheDocument();
    expect(anfragen).toHaveLength(0);
  });

  it('sperrt Abbrechen, solange eingespielt wird, und nennt eine Ablehnung „Nicht eingespielt“', async () => {
    const anfragen = installiereXhrAttrappe();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    zeigeMitEinsatz();
    const dialog = await ausfuellen();
    expect(within(dialog).getByLabelText('Passphrase der Schlüsseldatei')).toHaveAttribute(
      'maxLength',
      '1024',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Einspielen' }));
    await waitFor(() => expect(anfragen).toHaveLength(1));
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    anfragen[0].uebertragen();
    anfragen[0].antworten(400, { error: 'Die Aufbewahrung dieses Einsatzes ist abgelaufen' });
    expect(await within(dialog).findByText('Nicht eingespielt')).toBeInTheDocument();
    expect(within(dialog).queryByText('Nicht abgelegt')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeEnabled();
  });

  it('schickt Schlüssel und Block und behält bei einer Ablehnung die Eingaben', async () => {
    const anfragen = installiereXhrAttrappe();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    zeigeMitEinsatz();
    const dialog = await ausfuellen();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Einspielen' }));
    await waitFor(() => expect(anfragen).toHaveLength(1));
    const fd = anfragen[0].body as FormData;
    expect(anfragen[0].url).toBe('/api/admin/archive/import');
    expect([...fd.keys()]).toEqual(['schluessel', 'block']);
    expect(fd.get('schluessel')).toBe(SCHLUESSEL);
    expect(fd.get('block')).toBe(BLOCK);

    anfragen[0].uebertragen();
    anfragen[0].antworten(400, { error: 'Der Schlüssel passt nicht zu dieser Sicherung' });
    expect(await within(dialog).findByText(/Schlüssel passt nicht/)).toBeInTheDocument();
    expect(within(dialog).getByText(BLOCK.name)).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Schlüssel')).toHaveValue(SCHLUESSEL);
  });

  it('zeigt nach dem Einspielen Einsatz, Frist in der Anzeigezeit und Hinweise und führt hinein', async () => {
    const anfragen = installiereXhrAttrappe();
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const seite = zeigeMitEinsatz();
    const dialog = await ausfuellen();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Einspielen' }));
    await waitFor(() => expect(anfragen).toHaveLength(1));
    anfragen[0].uebertragen();
    anfragen[0].antworten(200, {
      einsatz_id: 77,
      bezeichnung: 'Hochwasser Nord',
      einsatznummer: 'E-2026-0007',
      org_name: 'Test-Orga',
      loeschen_at: '2026-11-15 18:00:00',
      inhalte: 3,
      hinweise: [
        'Eine Frist des Blocks endet am 2026-11-15 18:00:00 (UTC); der Einsatz geht dann schon.',
        'Vor dem Einspielen geschwärzt (Frist abgelaufen): personenauskunft',
      ],
      frist_endet_at: '2026-11-15 18:00:00',
    });
    const ergebnis = await screen.findByRole('region', { name: 'Eingespielt' });
    // Der private Schlüssel bleibt nicht als Variable einer Mutation im Cache.
    await waitFor(() =>
      expect(
        JSON.stringify(
          seite.client
            .getMutationCache()
            .getAll()
            .map((m) => m.state.variables),
        ),
      ).not.toContain(SCHLUESSEL),
    );
    expect(within(ergebnis).getByText(/E-2026-0007 · Hochwasser Nord/)).toBeInTheDocument();
    const bis = zeitpunkt('2026-11-15 18:00:00', DEFAULT_KONVENTIONEN);
    expect(ergebnis).toHaveTextContent(bis);
    // Der Satz mit UTC-Zeit des Befehls steht nicht da; die Frist nennt die Anzeigezeit.
    expect(ergebnis).not.toHaveTextContent('(UTC)');
    expect(within(ergebnis).getByText(/geschwärzt.*personenauskunft/)).toBeInTheDocument();
    await userEvent.click(within(ergebnis).getByRole('button', { name: 'Einsatz öffnen' }));
    expect(await screen.findByLabelText('Ort')).toHaveTextContent('/einsaetze/77');
  });
});

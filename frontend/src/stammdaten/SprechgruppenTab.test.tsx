import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders, sortTarget, setzeOnline } from '../test/utils';
import { herkunftHandler } from '../test/stammdatenHerkunft';
import SprechgruppenTab from './SprechgruppenTab';
import { adminFixture } from '../test/fixtures';
import { keinStehenderFehler, stehenderFehler } from '../test/stehenderFehler';
import { kopfFilterWaehlen } from '../test/kopfFilter';
import { ort, Ortsfuehler } from '../test/ortsfuehler';
import { setzeViewportBreite } from '../test/viewport';
import {
  eintraegeVon,
  erwarteBrowsermenue,
  knopfreiheVon,
  oeffneKontextmenue,
} from '../test/kontextmenue';

const admin = adminFixture();
const nichtAdmin = adminFixture({ system_rolle: 'keiner' });

const sprechgruppe = {
  id: 1,
  einsatz_id: null,
  einsatz_lokal: false,
  bezeichnung: '412_F_DRK',
  betriebsart: 'TMO',
  // `as string | null`, damit eine Zeile den Hinweis auch weglassen kann — das braucht die
  // Korpus-Probe unten, siehe `aktivPaar`.
  hinweis: 'Führungskanal' as string | null,
  aktiv: true,
  sortier: 0,
};

/**
 * Das Paar für die Korpus- und die Filterprobe: eine aktive, eine deaktivierte Zeile.
 *
 * ALLE drei Spalten mit Datenbezug sind ausdrücklich überschrieben: der Hinweis
 * „Führungskanal" aus `sprechgruppe` trägt BEIDE Suchfragmente der Probe („ru", „al") und
 * machte die Zusicherung stumpf. `hinweis: null` hält die Zeilen frei von Zufallstreffern.
 */
const aktivPaar = [
  {
    ...sprechgruppe,
    id: 1,
    bezeichnung: '412_F_DRK',
    betriebsart: 'TMO',
    hinweis: null,
    aktiv: true,
  },
  {
    ...sprechgruppe,
    id: 2,
    bezeichnung: '208_D_DRK',
    betriebsart: 'DMO',
    hinweis: null,
    aktiv: false,
  },
];

/** Die Leitspalte aller Datenzeilen — der Kopf ist ein eigenes `<table>`, siehe KatalogTabelle. */
const bezeichnungen = (c: HTMLElement) =>
  [...c.querySelectorAll('tr.ant-table-row td:first-child')].map((z) => z.textContent);

function render(
  benutzer: typeof admin,
  liste: unknown[] = [sprechgruppe],
  route = '/admin/stammdaten/sprechgruppen',
) {
  server.use(
    meHandler(benutzer),
    http.get('/api/talk-groups', () => HttpResponse.json(liste)),
  );
  return renderMitProviders(
    <>
      <Ortsfuehler />
      <SprechgruppenTab />
    </>,
    { route },
  );
}

describe('SprechgruppenTab', () => {
  it('zeigt Katalog-Sprechgruppen', async () => {
    render(admin);
    expect(await screen.findByText('412_F_DRK')).toBeInTheDocument();
  });

  it('zeigt Betriebsart als Tag', async () => {
    render(admin);
    await screen.findByText('412_F_DRK');
    expect(screen.getByText('TMO')).toBeInTheDocument();
  });

  it('Admin sieht „Sprechgruppe anlegen" und Aktionen', async () => {
    render(admin);
    await screen.findByText('412_F_DRK');
    expect(screen.getByRole('button', { name: 'Sprechgruppe anlegen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bearbeiten' })).toBeInTheDocument();
  });

  // Ordnung statt bloßer Anwesenheit: geprüft wird, was Suche, Sortierung und Filter mit den
  // Zeilen TUN.
  // Der Filterkorb hängt in einem Portal an `document.body`, nicht im Container — und der Text
  // „DMO" steht auch als Tag im Tabellenkörper, deshalb wird alles auf den Korb verengt.
  it('filtert nach Betriebsart und engt per Suche ein', async () => {
    const dmo = { ...sprechgruppe, id: 2, bezeichnung: '208_D_DRK', betriebsart: 'DMO' };
    // Die dritte Gruppe unterscheidet die numerische Kollation von der zeichenweisen: ohne
    // `numeric: true` sortiert 42_… hinter 412_….
    const kurz = { ...sprechgruppe, id: 3, bezeichnung: '42_F_DRK' };
    const { container } = render(admin, [sprechgruppe, dmo, kurz]);
    await screen.findByText('412_F_DRK');
    expect(bezeichnungen(container)).toEqual(['412_F_DRK', '208_D_DRK', '42_F_DRK']);

    // Erst die Suche — sie lässt sich leeren; die Filterauswahl käme nur über die
    // „Reset"-Schaltfläche zurück, und die ist nach dem Anwenden deaktiviert.
    const feld = screen.getByPlaceholderText(/Bezeichnung/);
    await userEvent.type(feld, '412');
    await waitFor(() => expect(bezeichnungen(container)).toEqual(['412_F_DRK']));
    await userEvent.clear(feld);
    await waitFor(() => expect(bezeichnungen(container)).toHaveLength(3));

    // Aufsteigend nach Bezeichnung, numerisch: 42 vor 208 vor 412. Zeichenweise käme
    // 208, 412, 42 heraus — die Erwartung fällt also auch, wenn nur `numeric: true` verschwindet.
    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /Bezeichnung/ })));
    await waitFor(() =>
      expect(bezeichnungen(container)).toEqual(['42_F_DRK', '208_D_DRK', '412_F_DRK']),
    );

    const kopf = screen.getByRole('columnheader', { name: /Betriebsart/ });
    await userEvent.click(kopf.querySelector('.ant-table-filter-trigger') as HTMLElement);
    const korb = document.querySelector('.ant-table-filter-dropdown') as HTMLElement;
    await userEvent.click(within(korb).getByText(/^DMO \(\d+\)$/));
    // `test/utils.tsx` montiert `ConfigProvider` ohne Locale — die Schaltfläche heißt „OK".
    await userEvent.click(within(korb).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(bezeichnungen(container)).toEqual(['208_D_DRK']));
  });

  /**
   * Die Aktiv-Spalte darf NICHTS zum Suchkorpus beitragen, der die ROHWERTE der Spalten mit
   * `dataIndex` liest: mit `dataIndex: 'aktiv'` träfe „al" jede inaktive Zeile (`false`), „ru"
   * jede aktive (`true`) — Treffer ohne Entsprechung im Sichtbaren.
   *
   * Die Kontrollsuche vorweg ist nötig: ohne sie wäre die leere Erwartung auch grün, wenn das
   * Feld gar nicht gefunden oder der Platzhalter vertippt wäre.
   */
  it('die Aktiv-Spalte trägt nichts zum Suchkorpus bei', async () => {
    const { container } = render(admin, aktivPaar);
    await screen.findByText('412_F_DRK');
    const feld = screen.getByPlaceholderText(/Bezeichnung/);

    await userEvent.type(feld, '412');
    await waitFor(() => expect(bezeichnungen(container)).toEqual(['412_F_DRK']));
    await userEvent.clear(feld);
    await waitFor(() => expect(bezeichnungen(container)).toHaveLength(2));

    await userEvent.type(feld, 'al');
    await waitFor(() => expect(bezeichnungen(container)).toEqual([]));
    await userEvent.clear(feld);
    await waitFor(() => expect(bezeichnungen(container)).toHaveLength(2));

    await userEvent.type(feld, 'ru');
    await waitFor(() => expect(bezeichnungen(container)).toEqual([]));
  });

  /**
   * Die zweite Filterachse, eigens geprüft, weil ihre Filterwerte BOOLEANS sind. antds
   * `React.Key | boolean`-Typisierung nimmt auch `'false'` an: der Vertipper kompiliert, matcht
   * aber nie und fällt nur über die Zeilenmenge auf.
   */
  it('der Aktiv-Filter verengt auf die deaktivierten Zeilen', async () => {
    const { container } = render(admin, aktivPaar);
    await screen.findByText('412_F_DRK');
    expect(bezeichnungen(container)).toHaveLength(2);

    // `/^Aktiv/` statt `/Aktiv/`: die Aktionen-Spalte steht direkt daneben, und eine
    // Umbenennung dort soll die Auswahl hier nicht mehrdeutig machen.
    const kopf = screen.getByRole('columnheader', { name: /^Aktiv/ });
    await userEvent.click(kopf.querySelector('.ant-table-filter-trigger') as HTMLElement);
    const korb = document.querySelector('.ant-table-filter-dropdown') as HTMLElement;
    // „Inaktiv" steht auch als Tag im Tabellenkörper, deshalb auf den Korb verengt.
    await userEvent.click(within(korb).getByText(/^Inaktiv \(\d+\)$/));
    await userEvent.click(within(korb).getByRole('button', { name: 'OK' }));
    await waitFor(() => expect(bezeichnungen(container)).toEqual(['208_D_DRK']));
  });

  /**
   * Primäraktion SICHTBAR UND GESPERRT, Zeilenaktionsspalte weg (LFH-346): der Knopf im Kopf
   * nennt über den Hinweis den Grund, n Zeilen × 2 gesperrte Knöpfe kosteten Platz für null
   * Handlungsmöglichkeit.
   */
  it('Nicht-Admin sieht die Primäraktion gesperrt und keine Zeilenaktionen', async () => {
    render(nichtAdmin);
    await screen.findByText('412_F_DRK');
    expect(screen.getByRole('button', { name: 'Sprechgruppe anlegen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).not.toBeInTheDocument();
  });

  /**
   * Partnerpaar zu AK4 (LFH-331): die negative Hälfte allein wäre auch im Leerfall trivial
   * grün; erst die positive darunter mit demselben Literal macht sie zu einer Aussage über die
   * Zustandsweiche.
   *
   * Der lokale `render`-Helfer verdrahtet `/api/talk-groups` fest auf die Liste, die Handler
   * stehen deshalb inline.
   */
  it('zeigt bei gescheitertem Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      meHandler(admin),
      http.get('/api/talk-groups', () => new HttpResponse(null, { status: 500 })),
    );
    renderMitProviders(<SprechgruppenTab />);

    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Sprechgruppen')).not.toBeInTheDocument();
  });

  it('zeigt bei leerem Katalog den Leertext und KEINEN Fehler', async () => {
    render(admin, []);

    expect(await screen.findByText('Noch keine Sprechgruppen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });
});

/**
 * Freitext-Spalte begrenzen (LFH-346). Die Kappung sitzt an der ZELLE, nicht an der Spalte:
 * `KatalogTabelle` fährt unter `scroll={{ x: 'max-content' }}` mit `table-layout: auto`, und
 * dort ist eine Spaltenbreite wirkungslos (Herleitung in
 * `karten/OnlineQuellenVerwaltung.test.tsx`).
 */
describe('SprechgruppenTab — Freitext-Spalte (LFH-346 · A4)', () => {
  const langerHinweis = `${'Führungskanal des Abschnitts, nur nach Freigabe belegen. '.repeat(4)}Ende`;

  it('kürzt die Hinweis-Spalte und hält den vollen Wert im Titel', async () => {
    const { container } = render(admin, [{ ...sprechgruppe, hinweis: langerHinweis }]);
    await screen.findByText('412_F_DRK');

    const tabelle = container.querySelector('.ant-table-tbody')!.closest('table')!;
    expect(tabelle.style.tableLayout).toBe('auto');

    const zelle = screen.getByText(langerHinweis);
    expect(zelle.tagName).toBe('TD');
    expect(zelle).toHaveClass('ant-table-cell-ellipsis');
    expect(zelle).toHaveStyle({ maxWidth: '240px' });
    expect(zelle).toHaveAttribute('title', langerHinweis);
  });
});

/**
 * Ein gescheitertes Deaktivieren steht an der SEITE, nicht im Toast (LFH-473): nach drei Sekunden
 * wäre der Toast weg und die Zeile stünde unverändert da. Das nächste Absenden räumt den Hinweis
 * (react-query setzt `error` beim Übergang nach `pending` zurück) — deshalb hängt der zweite
 * Versuch, statt zu gelingen.
 */
describe('SprechgruppenTab — Fehlschlag des Deaktivierens (LFH-473)', () => {
  it('hinterlässt einen stehenden Hinweis, den das nächste Absenden räumt', async () => {
    let versuch = 0;
    server.use(
      http.post('/api/talk-groups/:id/deactivate', () => {
        versuch += 1;
        if (versuch > 1) return new Promise<never>(() => {});
        return HttpResponse.json(
          { error: 'Sprechgruppe ist einem laufenden Einsatz zugeordnet' },
          { status: 409 },
        );
      }),
    );
    render(admin);
    await screen.findByText('412_F_DRK');

    await userEvent.click(screen.getByRole('button', { name: 'Deaktivieren' }));
    // Die Rückfrage ist ein Modal mit benanntem Knopf (LFH-980), nicht „OK“.
    await userEvent.click(await screen.findByRole('button', { name: 'Sprechgruppe deaktivieren' }));
    const hinweis = await stehenderFehler('Sprechgruppe ist einem laufenden Einsatz zugeordnet');
    expect(hinweis).toHaveTextContent('Nicht deaktiviert');

    await userEvent.click(screen.getByRole('button', { name: 'Deaktivieren' }));
    // Die Rückfrage ist ein Modal mit benanntem Knopf (LFH-980), nicht „OK“.
    await userEvent.click(await screen.findByRole('button', { name: 'Sprechgruppe deaktivieren' }));
    await keinStehenderFehler('Sprechgruppe ist einem laufenden Einsatz zugeordnet');
    expect(versuch).toBe(2);
  });
});

/**
 * Sortieren und Filtern im Spaltenkopf (LLH-1096): Netz und Sicherheit filtern mit Werten aus den
 * Zeilen, die Betriebsart sortiert; der Stand steht in der Adresse. Der Hinweis ist Freitext und
 * bleibt ohne.
 */
describe('SprechgruppenTab · Sortieren und Filtern (LLH-1096)', () => {
  const paar = [
    { ...sprechgruppe, id: 1, betriebsart: 'TMO', netz: 'BOS-Nord', sicherheit: null },
    {
      ...sprechgruppe,
      id: 2,
      bezeichnung: '208_D_DRK',
      betriebsart: 'DMO',
      netz: null,
      sicherheit: 'offen',
    },
  ];
  const folge = () =>
    [...document.querySelectorAll('tbody tr[data-row-key]')].map((z) =>
      z.getAttribute('data-row-key'),
    );

  it('Sortieren und Filtern ändern die Menge und die Adresse', async () => {
    setzeViewportBreite(1600);
    render(nichtAdmin, paar);
    await screen.findByText('412_F_DRK');
    expect(folge()).toEqual(['1', '2']);

    await kopfFilterWaehlen('Netz', ['BOS-Nord (1)']);
    await waitFor(() => expect(folge()).toEqual(['1']));
    await waitFor(() =>
      expect(ort.aktuell).toBe('/admin/stammdaten/sprechgruppen?f.netz=BOS-Nord'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));

    await userEvent.click(sortTarget(screen.getByRole('columnheader', { name: /^Betriebsart/ })));
    await waitFor(() => expect(folge()).toEqual(['2', '1']));
    await waitFor(() =>
      expect(ort.aktuell).toBe('/admin/stammdaten/sprechgruppen?sort=betriebsart%3Aauf'),
    );
    expect(screen.queryByRole('button', { name: /^Hinweis filtern/ })).toBeNull();
  });

  it('eine Adresse mit Filter zeigt dieselbe Liste', async () => {
    setzeViewportBreite(1600);
    render(nichtAdmin, paar, '/admin/stammdaten/sprechgruppen?f.sicherheit=offen');
    await screen.findByText('208_D_DRK');
    expect(screen.queryByText('412_F_DRK')).toBeNull();
  });
});

describe('SprechgruppenTab · Kontextmenü (LLH-1599)', () => {
  it('am breiten Schirm zeigt das Kontextmenü die Knöpfe der Zeile', async () => {
    setzeViewportBreite(1280);
    render(admin, aktivPaar);
    for (const name of ['412_F_DRK', '208_D_DRK']) {
      const zeile = (await screen.findByText(name)).closest('tr')!;
      const menue = await oeffneKontextmenue(within(zeile).getAllByRole('cell')[1]);
      expect(menue).toHaveAttribute('aria-label', `Aktionen zu Sprechgruppe ${name}`);
      expect(eintraegeVon(menue)).toEqual(knopfreiheVon(zeile));
      await userEvent.keyboard('{Escape}');
      await waitFor(() =>
        expect(document.querySelector('[data-lfh="datensatz-kontextmenue-anker"]')).toBeNull(),
      );
    }
  });

  it('„Deaktivieren“ im Kontextmenü fragt wie der Knopf nach', async () => {
    setzeViewportBreite(1280);
    render(admin, aktivPaar);
    const zeile = (await screen.findByText('412_F_DRK')).closest('tr')!;
    const menue = await oeffneKontextmenue(within(zeile).getAllByRole('cell')[1]);
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Deaktivieren' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('412_F_DRK');
  });

  it('ohne Verwaltungsrecht bleibt das Browsermenü', async () => {
    setzeViewportBreite(1280);
    render(nichtAdmin, aktivPaar);
    const zeile = (await screen.findByText('412_F_DRK')).closest('tr')!;
    erwarteBrowsermenue(within(zeile).getAllByRole('cell')[1]);
  });
});

describe('SprechgruppenTab mit Stammdaten vom Hub (kjezbk06 D6)', () => {
  it('sperrt die Sprechgruppe vom Hub und lässt die eigene bearbeitbar', async () => {
    server.use(herkunftHandler({ sprechgruppe: ['1'] }));
    render(admin, [
      { ...sprechgruppe, id: 1, bezeichnung: '412_F_DRK' },
      { ...sprechgruppe, id: 2, bezeichnung: '413_F_DRK', hinweis: null },
    ]);
    const hubZeile = (await screen.findByText('412_F_DRK')).closest('tr')!;
    await waitFor(() => expect(within(hubZeile).getByText('vom Hub')).toBeInTheDocument());
    expect(within(hubZeile).getByText('Wird am Hub gepflegt')).toBeInTheDocument();
    // Gesperrt heißt auch: kein eigenes Kontextmenü (LLH-1599 × kjezbk06).
    erwarteBrowsermenue(within(hubZeile).getAllByRole('cell')[1]);
    expect(within(hubZeile).queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(within(hubZeile).queryByRole('button', { name: 'Deaktivieren' })).toBeNull();

    const lokal = screen.getByText('413_F_DRK').closest('tr')!;
    expect(within(lokal).getByText('nur hier')).toBeInTheDocument();
    expect(within(lokal).getByRole('button', { name: 'Bearbeiten' })).toBeEnabled();
    expect(within(lokal).getByRole('button', { name: 'Deaktivieren' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Sprechgruppe anlegen' })).toBeEnabled();
  });

  describe('Altbestand: Name zugleich Einsatz-Sprechgruppe (LLH-1645)', () => {
    it('markiert die Katalog-Sprechgruppe und nennt die Einsätze in der Marke', async () => {
      server.use(
        http.get('/api/talk-groups/also-local', () =>
          HttpResponse.json([
            { sprechgruppe_id: 1, einsatz_id: 4, einsatz: 'Hochwasser Elbe' },
            { sprechgruppe_id: 1, einsatz_id: 9, einsatz: 'Stadtfest' },
          ]),
        ),
      );
      render(admin, aktivPaar);
      const marke = await screen.findByText('auch lokal in „Hochwasser Elbe“, „Stadtfest“');
      expect(marke.closest('tr')).toHaveTextContent('412_F_DRK');
      expect(screen.getAllByText(/^auch lokal/)).toHaveLength(1);
    });

    it('fragt ohne Verwaltungsrecht nicht nach', async () => {
      let gefragt = false;
      server.use(
        http.get('/api/talk-groups/also-local', () => {
          gefragt = true;
          return HttpResponse.json([]);
        }),
      );
      render(nichtAdmin, aktivPaar);
      await screen.findByText('412_F_DRK');
      expect(gefragt).toBe(false);
      expect(screen.queryByText(/^auch lokal/)).toBeNull();
    });
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt Leertext', async () => {
    setzeOnline(false);
    render(admin);
    expect(
      await screen.findByText('Sprechgruppen konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Sprechgruppen')).toBeNull();
  });
});

import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders, sortTarget, setzeOnline } from '../test/utils';
import { herkunftHandler } from '../test/stammdatenHerkunft';
import EtbBausteineTab from './EtbBausteineTab';
import { adminFixture } from '../test/fixtures';
import { offeneRueckfrage } from '../test/rueckfrage';
import { keinStehenderFehler, stehenderFehler } from '../test/stehenderFehler';

const admin = adminFixture();
const nichtAdmin = adminFixture({ system_rolle: 'keiner' });

const bausteine = [
  {
    id: 1,
    label: 'Lage unverändert',
    typ: 'lage',
    inhalt: 'Lage unverändert.',
    meldeweg: null,
    veranlassung: null,
    sortier: 10,
  },
];

/**
 * Zweiter Baustein NUR für die Ordnungs-Prüfung, als Parameter: eine zweite Zeile machte den
 * `getByRole`-Griff auf „Bearbeiten" mehrdeutig. Er steht fachlich hinten (`sortier` 20) und
 * alphabetisch vorn, sonst bewiese der Sortierklick nichts.
 */
const zweiBausteine = [
  bausteine[0],
  {
    id: 2,
    label: 'Abschnitt gebildet',
    typ: 'entscheidung',
    inhalt: 'Einsatzabschnitt gebildet.',
    meldeweg: null,
    veranlassung: null,
    sortier: 20,
  },
];

/**
 * Die Leitspalte aller Datenzeilen — der Kopf ist ein eigenes `<table>`, siehe KatalogTabelle.
 *
 * Gegriffen wird die MARKE, nicht `td:first-child`: Label und Inhalt teilen eine Zelle, deren
 * `textContent` sonst beides aneinanderhängte.
 */
const labels = (c: HTMLElement) =>
  [...c.querySelectorAll('tr.ant-table-row [data-lfh="baustein-label"]')].map((z) => z.textContent);

/**
 * Der Eintrag IM Filtermenü. Das Typ-Label steht zweimal im Dokument — in der Zelle als `Tag`
 * und im Menü —, ein schlichtes `findByText` bräche an der Mehrdeutigkeit. Und das Menü hängt
 * in einem Portal unter `document.body`, nicht unter dem `container`.
 */
async function menueEintrag(text: string): Promise<HTMLElement> {
  const treffer = (await screen.findAllByText(new RegExp(`^${text} \\(\\d+\\)$`))).find((k) =>
    k.closest('.ant-table-filter-dropdown'),
  );
  if (!treffer) throw new Error(`Kein Filtereintrag „${text}" im Menü`);
  return treffer;
}

function render(benutzer: typeof admin, liste: unknown[] = bausteine) {
  server.use(
    meHandler(benutzer),
    http.get('/api/etb-snippets', () => HttpResponse.json(liste)),
  );
  return renderMitProviders(<EtbBausteineTab />);
}

describe('EtbBausteineTab', () => {
  it('zeigt Bausteine', async () => {
    render(admin);
    expect(await screen.findByText('Lage unverändert')).toBeInTheDocument();
  });

  it('Admin sieht Anlegen + Aktionen', async () => {
    render(admin);
    await screen.findByText('Lage unverändert');
    expect(screen.getByRole('button', { name: 'Baustein anlegen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Bearbeiten' })).toBeInTheDocument();
  });

  /**
   * Primäraktion SICHTBAR UND GESPERRT, Zeilenaktionsspalte weg (LFH-346): der Knopf im Kopf
   * nennt über den Hinweis den Grund, n Zeilen × 2 gesperrte Knöpfe kosteten Platz für null
   * Handlungsmöglichkeit.
   */
  it('Nicht-Admin sieht die Primäraktion gesperrt und keine Zeilenaktionen', async () => {
    render(nichtAdmin);
    await screen.findByText('Lage unverändert');
    expect(screen.getByRole('button', { name: 'Baustein anlegen' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Bearbeiten' })).not.toBeInTheDocument();
  });

  it('Ordnung: die Leitspalte sortiert, Suche und Typ-Filter verengen', async () => {
    const { container } = render(admin, zweiBausteine);
    await screen.findByText('Lage unverändert');
    // Einstieg ist die fachliche Reihenfolge des Servers (`sortier`), nicht das Alphabet.
    expect(labels(container)).toEqual(['Lage unverändert', 'Abschnitt gebildet']);

    // Der Sortierauslöser sitzt in der Kopfzelle der fixierten Leitspalte; ob der Klick am
    // 390-px-Schirm ankommt, belegt jsdom NICHT.
    await userEvent.click(
      sortTarget(container.querySelector<HTMLElement>('th.ant-table-cell-fix-start')!),
    );
    expect(labels(container)).toEqual(['Abschnitt gebildet', 'Lage unverändert']);

    // Gesucht wird über das LABEL — „gebildet" steht nur dort, nicht im zweiten Label.
    const feld = screen.getByPlaceholderText('Label oder Inhalt');
    await userEvent.type(feld, 'gebildet');
    expect(labels(container)).toEqual(['Abschnitt gebildet']);
    await userEvent.clear(feld);
    expect(labels(container)).toHaveLength(2);

    // Die andere Hälfte: der `suchText`-Haken der Leitspalte hebt Label UND Inhalt in den
    // Korpus, obwohl der Inhalt im `render` steht. „Einsatzabschnitt" steht nur im Inhalt der
    // zweiten Zeile; „Abschnitt" allein träfe deren Label mit und bewiese nichts.
    await userEvent.type(feld, 'Einsatzabschnitt');
    expect(labels(container)).toEqual(['Abschnitt gebildet']);
    await userEvent.clear(feld);

    // Gefiltert wird die ZEILENMENGE, nicht die Anwesenheit des Trichters: antd zeichnet ihn
    // schon bei gesetztem `filters`, gefiltert wird aber erst mit `onFilter`.
    await userEvent.click(container.querySelector<HTMLElement>('.ant-table-filter-trigger')!);
    await userEvent.click(await menueEintrag('Lage'));
    await userEvent.click(
      document.querySelector<HTMLElement>('.ant-table-filter-dropdown-btns .ant-btn-primary')!,
    );
    expect(labels(container)).toEqual(['Lage unverändert']);
  });

  /**
   * Partnerpaar zu AK4 (LFH-331): die negative Hälfte allein wäre auch im Leerfall trivial
   * grün; erst die positive darunter mit demselben Literal macht sie zu einer Aussage über die
   * Zustandsweiche.
   */
  it('zeigt bei gescheitertem Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      meHandler(admin),
      http.get('/api/etb-snippets', () => new HttpResponse(null, { status: 500 })),
    );
    renderMitProviders(<EtbBausteineTab />);

    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Keine Bausteine')).not.toBeInTheDocument();
  });

  it('zeigt bei leerem Katalog den Leertext und KEINEN Fehler', async () => {
    render(admin, []);

    expect(await screen.findByText('Keine Bausteine')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });
});

/**
 * Zwei-Zeilen-Zelle und Freitext-Begrenzung (LFH-346).
 *
 * Label und Inhalt werden zusammen gelesen („was fügt dieser Baustein ein?"), nicht
 * verglichen. Warum die Kappung an der ZELLE sitzt und nicht an der Spalte, steht in
 * `karten/OnlineQuellenVerwaltung.test.tsx`.
 */
describe('EtbBausteineTab — Zwei-Zeilen-Zelle (LFH-346 · A4)', () => {
  const langerInhalt = `${'Einsatzabschnitt gebildet, Führung übernommen, Kräfte angefordert. '.repeat(4)}Ende`;

  it('trägt Label und Inhalt in EINER Zelle, gekürzt und mit Tooltip', async () => {
    const { container } = render(admin, [{ ...bausteine[0], inhalt: langerInhalt }]);
    await screen.findByText('Lage unverändert');

    // Eine Spalte statt zweier: die Kopfzeile kennt „Inhalt" nicht mehr.
    expect(screen.getByRole('columnheader', { name: /Baustein/ })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Inhalt' })).not.toBeInTheDocument();

    // Beide Werte im SELBEN `<td>` — sonst wäre die Zelle nur umbenannt, nicht vereint.
    const labelKnoten = container.querySelector('[data-lfh="baustein-label"]')!;
    const zelle = labelKnoten.closest('td')!;
    expect(zelle).toContainElement(screen.getByText(langerInhalt));

    const tabelle = container.querySelector('.ant-table-tbody')!.closest('table')!;
    expect(tabelle.style.tableLayout).toBe('auto');
    expect(zelle).toHaveStyle({ maxWidth: '320px' });

    // Die Kürzung selbst rechnet der Browser. Belegbar ist, DASS sie konfiguriert ist — antd
    // setzt die Klasse unabhängig vom Messweg (Muster `pages/lagekarte/Inspector.test.tsx`).
    expect(screen.getByText(langerInhalt)).toHaveClass('ant-typography-ellipsis');
  });

  it('nennt im Suchplatzhalter nur, was die Suche wirklich liest', async () => {
    render(admin);
    await screen.findByText('Lage unverändert');
    // Der `suchText`-Haken der Leitspalte liest beides, der Platzhalter darf es also versprechen.
    // Dass er es hält, misst der Ordnungs-Test oben mit „Einsatzabschnitt".
    expect(screen.getByPlaceholderText('Label oder Inhalt')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Label')).toBeNull();
  });
});

/**
 * Ein gescheitertes Deaktivieren steht an der SEITE, nicht im Toast (LFH-473): nach drei Sekunden
 * wäre der Toast weg und die Zeile stünde unverändert da. Das nächste Absenden räumt den Hinweis
 * (react-query setzt `error` beim Übergang nach `pending` zurück) — deshalb hängt der zweite
 * Versuch, statt zu gelingen.
 */
describe('EtbBausteineTab — Fehlschlag des Deaktivierens (LFH-473)', () => {
  it('hinterlässt einen stehenden Hinweis, den das nächste Absenden räumt', async () => {
    let versuch = 0;
    server.use(
      http.post('/api/etb-snippets/:id/deactivate', () => {
        versuch += 1;
        if (versuch > 1) return new Promise<never>(() => {});
        return HttpResponse.json({ error: 'Baustein wird gerade bearbeitet' }, { status: 409 });
      }),
    );
    render(admin);
    await screen.findByText('Lage unverändert');

    await userEvent.click(screen.getByRole('button', { name: 'Deaktivieren' }));
    await userEvent.click(
      within(await offeneRueckfrage()).getByRole('button', { name: 'Baustein deaktivieren' }),
    );
    const hinweis = await stehenderFehler('Baustein wird gerade bearbeitet');
    expect(hinweis).toHaveTextContent('Nicht deaktiviert');

    await userEvent.click(screen.getByRole('button', { name: 'Deaktivieren' }));
    await userEvent.click(
      within(await offeneRueckfrage()).getByRole('button', { name: 'Baustein deaktivieren' }),
    );
    await keinStehenderFehler('Baustein wird gerade bearbeitet');
    expect(versuch).toBe(2);
  });
});

describe('EtbBausteineTab mit Stammdaten vom Hub (kjezbk06 D6)', () => {
  it('sperrt den Baustein vom Hub und lässt den eigenen bearbeitbar', async () => {
    server.use(herkunftHandler({ etb_baustein: ['1'] }));
    render(admin, zweiBausteine);
    const hubZeile = (await screen.findByText('Lage unverändert')).closest('tr')!;
    await waitFor(() => expect(within(hubZeile).getByText('vom Hub')).toBeInTheDocument());
    expect(within(hubZeile).getByText('Wird am Hub gepflegt')).toBeInTheDocument();
    expect(within(hubZeile).queryByRole('button', { name: 'Bearbeiten' })).toBeNull();
    expect(within(hubZeile).queryByRole('button', { name: 'Deaktivieren' })).toBeNull();
    // Die Marke trägt weiter nur das Label, nicht das Abzeichen.
    expect(labels(document.body)).toEqual(['Lage unverändert', 'Abschnitt gebildet']);

    const lokal = screen.getByText('Abschnitt gebildet').closest('tr')!;
    expect(within(lokal).getByText('nur hier')).toBeInTheDocument();
    expect(within(lokal).getByRole('button', { name: 'Bearbeiten' })).toBeEnabled();
    expect(within(lokal).getByRole('button', { name: 'Deaktivieren' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Baustein anlegen' })).toBeEnabled();
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt Leertext', async () => {
    setzeOnline(false);
    render(admin);
    expect(
      await screen.findByText('ETB-Schnellbausteine konnten nicht geladen werden'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Keine Bausteine')).toBeNull();
  });
});

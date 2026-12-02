import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders, sortTarget, setzeOnline } from '../test/utils';
import { herkunftHandler } from '../test/stammdatenHerkunft';
import StichworteTab from './StichworteTab';
import { adminFixture } from '../test/fixtures';
import { offeneRueckfrage } from '../test/rueckfrage';
import { keinStehenderFehler, stehenderFehler } from '../test/stehenderFehler';
import { waehle } from '../test/auswahlListe';

// Deckt das Admin-Gating der Stichwort-Sektion ab.

const admin = adminFixture();
const nichtAdmin = adminFixture({ system_rolle: 'keiner' });

// Voreinstellung bleibt EINE Zeile: die Prüfungen unten greifen „Löschen" per `getByRole`
// (Einzahl), eine zweite Zeile machte sie mehrdeutig.
function renderTab(benutzer: typeof admin, vorschlaege = [{ id: 1, text: 'H1' }]) {
  server.use(
    meHandler(benutzer),
    http.get('/api/keyword-suggestions', () => HttpResponse.json(vorschlaege)),
  );
  return renderMitProviders(<StichworteTab />);
}

describe('StichworteTab', () => {
  it('zeigt geladene Stichworte', async () => {
    renderTab(admin);
    expect(await screen.findByText('H1')).toBeInTheDocument();
    // Kein Zweck-Absatz unter dem Titel (LFH-1078).
    expect(screen.queryByText(/Combobox/)).toBeNull();
  });

  it('Admin sieht Hinzufügen und Löschen', async () => {
    renderTab(admin);
    await screen.findByText('H1');
    expect(screen.getByRole('button', { name: 'Anlegen' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Löschen' })).toBeInTheDocument();
  });

  /**
   * Zwei Zuschnitte (LFH-346): die PRIMÄRAKTION steht gesperrt — versteckt wäre „kein Recht"
   * von „diese Seite kann das nicht" nicht zu unterscheiden; den Grund nennt der Hinweis. Die
   * ZEILENAKTIONEN entfallen: n Zeilen × 2 gesperrte Knöpfe kosteten Platz für null
   * Handlungsmöglichkeit.
   */
  it('Nicht-Admin: Hinzufügen GESPERRT (samt Feld), Löschen weg', async () => {
    renderTab(nichtAdmin);
    await screen.findByText('H1');
    expect(screen.getByRole('button', { name: 'Anlegen' })).toBeDisabled();
    // Das Feld gehört mit dazu: ein gesperrter Knopf über einem beschreibbaren Feld
    // lädt zum Tippen ein, das nirgends ankommt.
    expect(screen.getByLabelText('Neues Stichwort')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Löschen' })).not.toBeInTheDocument();
  });

  /**
   * Die EINZIGE unumkehrbare Aktion der Stammdaten (LFH-363): sonst heißt die destruktive
   * Aktion „Außer Dienst"/„Deaktivieren" mit ihrer Umkehrung daneben. Ein gelöschter Vorschlag
   * ist weg.
   *
   * Die erste Hälfte ist die eigentliche Aussage: der Klick auf „Löschen" allein darf die
   * Mutation NICHT auslösen — sonst wäre die zweite auch ohne Rückfrage grün.
   */
  it('Löschen fragt zurück, bevor es löscht', async () => {
    let geloescht: number | null = null;
    renderTab(admin);
    server.use(
      http.delete('/api/keyword-suggestions/:id', ({ params }) => {
        geloescht = Number(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await screen.findByText('H1');

    await userEvent.click(screen.getByRole('button', { name: 'Löschen' }));
    expect(geloescht).toBeNull();

    await userEvent.click(await screen.findByRole('button', { name: 'Stichwort löschen' }));
    await waitFor(() => expect(geloescht).toBe(1));
  });

  /**
   * Der Ladezustand gehört GENAU der gelöschten Zeile (LFH-346) — ein Spinner an jeder Zeile
   * behauptete einen Fortschritt an fremden Datensätzen.
   *
   * Die zweite Zeile ist die eigentliche Aussage. Der Bestätigungsknopf nennt die Handlung
   * („Stichwort löschen“, LFH-1090).
   */
  it('zeigt den Ladezustand NUR an der gelöschten Zeile', async () => {
    const { container } = renderTab(admin, [
      { id: 1, text: 'H1' },
      { id: 2, text: 'H2' },
    ]);
    server.use(http.delete('/api/keyword-suggestions/:id', () => new Promise(() => {})));
    await screen.findByText('H1');
    const erste = container.querySelector('[data-row-key="1"]') as HTMLElement;
    const zweite = container.querySelector('[data-row-key="2"]') as HTMLElement;

    await userEvent.click(within(erste).getByRole('button', { name: 'Löschen' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Stichwort löschen' }));

    await waitFor(() =>
      expect(within(erste).getByRole('button', { name: /Löschen/ })).toHaveClass('ant-btn-loading'),
    );
    expect(within(zweite).getByRole('button', { name: 'Löschen' })).not.toHaveClass(
      'ant-btn-loading',
    );
  });

  it('die Leitspalte sortiert numerisch, ohne die Serverreihenfolge zu verdrängen', async () => {
    /**
     * Der Vorrat folgt EINER Regel:
     *
     *   lexikografisch aufsteigend == Serverreihenfolge,
     *   numerisch aufsteigend      != Serverreihenfolge.
     *
     * `H10` vor `H2` erfüllt beides. Daraus folgt:
     *
     * 1. Die erste Erwartung pinnt, dass KEIN `defaultSortOrder` gesetzt ist. (Das Backend
     *    liefert `ORDER BY sortier, text`, und `sortier` steht der Antwort nicht bei; einmal
     *    weggeworfen, wäre die fachliche Reihenfolge nicht wiederherstellbar.)
     * 2. Die zweite pinnt den `sorter`: ohne ihn fiele schon der Griff auf den Sortierkopf.
     * 3. Sie pinnt zugleich `{ numeric: true }` — rein lexikografisch stünde `H10` weiter vorn.
     *    An einstelligen Nummern liefern beide Kollationen dasselbe, daher `H10`.
     *
     * Die Texte überlappen als Teilzeichenketten nicht — mit `H1` statt `H2` wäre `toContain` blind.
     */
    const { container } = renderTab(admin, [
      { id: 1, text: 'H10' },
      { id: 2, text: 'H2' },
    ]);
    await screen.findByText('H10');
    // `tr.ant-table-row` verengt auf Datenzeilen: `sticky` schiebt eine verborgene
    // Messzeile als erste Körperzeile ein (Kopfkommentar von `KatalogTabelle`).
    const ersteZeile = () => container.querySelector('tr.ant-table-row')!.textContent;

    expect(ersteZeile()).toContain('H10');

    // Erst der Griff, dann der Klick: sonst meldete ein fehlender `sorter` einen null-Zugriff
    // statt den fehlenden Sortierkopf.
    const kopf = container.querySelector<HTMLElement>('th.ant-table-column-has-sorters');
    expect(kopf, 'die Leitspalte muss sortierbar sein').not.toBeNull();
    await userEvent.click(sortTarget(kopf!));
    expect(ersteZeile()).toContain('H2');
  });

  it('die Freitextsuche verkleinert die Zeilenmenge', async () => {
    /**
     * Gemessen wird die WIRKUNG, nicht die Anwesenheit des `suche`-Props: ohne das Prop gibt es
     * kein Suchfeld, und der Griff fällt schon am `null`.
     *
     * `input[type="search"]` ist eindeutig: die Schnellerfassung unten ist ein `type="text"`.
     * Der Platzhalter sichert die Zuordnung zusätzlich ab.
     */
    const { container } = renderTab(admin, [
      { id: 1, text: 'H1' },
      { id: 2, text: 'B2' },
    ]);
    await screen.findByText('H1');
    const zeilen = () => container.querySelectorAll('tr.ant-table-row');
    expect(zeilen()).toHaveLength(2);

    const feld = container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(feld, 'die Stichwort-Tabelle muss ein Suchfeld tragen').not.toBeNull();
    expect(feld!.placeholder).toBe('Stichwort oder Vorlage');

    await userEvent.type(feld!, 'B2');
    expect(zeilen()).toHaveLength(1);
    expect(zeilen()[0].textContent).toContain('B2');
  });
  /**
   * Partnerpaar zu AK4 (LFH-331): die negative Hälfte allein wäre auch im Leerfall trivial
   * grün; erst die positive darunter mit demselben Literal macht sie zu einer Aussage über die
   * Zustandsweiche.
   */
  it('zeigt bei gescheitertem Abruf den Fehler und NICHT den Leertext', async () => {
    server.use(
      meHandler(admin),
      http.get('/api/keyword-suggestions', () => new HttpResponse(null, { status: 500 })),
    );
    renderMitProviders(<StichworteTab />);

    expect(await screen.findByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Stichworte')).not.toBeInTheDocument();
  });

  it('zeigt bei leerem Katalog den Leertext und KEINEN Fehler', async () => {
    renderTab(admin, []);

    expect(await screen.findByText('Noch keine Stichworte')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut abrufen' })).not.toBeInTheDocument();
  });
});

/**
 * Fehlschläge stehen an der SEITE, nicht im Toast (LFH-473). Der Slot ist EINER für zwei
 * Handlungen (Hinzufügen und Löschen); wer eine auslöst, räumt auch den Fehler der
 * anderen — sonst stünde nach dem nächsten Versuch ein alter Grund über der Seite.
 */
describe('StichworteTab — Fehlschläge als stehender Hinweis (LFH-473)', () => {
  it('Löschen: der Hinweis steht und geht beim nächsten Absenden', async () => {
    let versuch = 0;
    server.use(
      http.delete('/api/keyword-suggestions/:id', () => {
        versuch += 1;
        if (versuch > 1) return new Promise<never>(() => {});
        return HttpResponse.json({ error: 'Stichwort wird gerade verwendet' }, { status: 409 });
      }),
    );
    renderTab(admin);
    await screen.findByText('H1');

    await userEvent.click(screen.getAllByRole('button', { name: 'Löschen' })[0]);
    await userEvent.click(
      within(await offeneRueckfrage()).getByRole('button', { name: 'Stichwort löschen' }),
    );
    const hinweis = await stehenderFehler('Stichwort wird gerade verwendet');
    expect(hinweis).toHaveTextContent('Nicht gelöscht');

    await userEvent.click(screen.getAllByRole('button', { name: 'Löschen' })[0]);
    await userEvent.click(
      within(await offeneRueckfrage()).getByRole('button', { name: 'Stichwort löschen' }),
    );
    await keinStehenderFehler('Stichwort wird gerade verwendet');
    expect(versuch).toBe(2);
  });

  it('Hinzufügen: der Hinweis steht, das Feld behält den Text, Löschen räumt ihn', async () => {
    server.use(
      http.post('/api/keyword-suggestions', () =>
        HttpResponse.json({ error: 'Stichwort gibt es schon' }, { status: 409 }),
      ),
      http.delete('/api/keyword-suggestions/:id', () => new Promise<never>(() => {})),
    );
    renderTab(admin);
    await screen.findByText('H1');

    await userEvent.type(screen.getByLabelText('Neues Stichwort'), 'H1{Enter}');
    const hinweis = await stehenderFehler('Stichwort gibt es schon');
    expect(hinweis).toHaveTextContent('Nicht angelegt');
    expect(screen.getByLabelText('Neues Stichwort')).toHaveValue('H1');

    await userEvent.click(screen.getAllByRole('button', { name: 'Löschen' })[0]);
    await userEvent.click(
      within(await offeneRueckfrage()).getByRole('button', { name: 'Stichwort löschen' }),
    );
    await keinStehenderFehler('Stichwort gibt es schon');
  });
});

/**
 * Kopplung an eine Einsatz-Vorlage (LLH-1375, Spec `einsatz-vorlagen`, „Ein Stichwort-Vorschlag
 * kann auf eine Vorlage zeigen“): je Zeile eine Auswahl, sofort gespeichert, nur für den Admin.
 */
describe('StichworteTab · Vorlage je Stichwort (LLH-1375)', () => {
  const VORLAGEN = [
    {
      id: 3,
      bezeichnung: 'MANV',
      einsatzart: 'realeinsatz',
      ausgeblendet: ['lagebesprechung'],
      sortier: 30,
    },
    { id: 4, bezeichnung: 'Kleinlage', ausgeblendet: [], sortier: 10 },
  ];

  function mitVorlagen(benutzer: typeof admin, vorschlaege: object[]) {
    const anfragen: { pfad: string; rumpf: unknown }[] = [];
    server.use(
      meHandler(benutzer),
      http.get('/api/keyword-suggestions', () => HttpResponse.json(vorschlaege)),
      http.get('/api/incident-templates', () => HttpResponse.json(VORLAGEN)),
      http.put('/api/keyword-suggestions/:id/template', async ({ request, params }) => {
        const rumpf = (await request.json()) as { vorlage_id: number | null };
        anfragen.push({ pfad: new URL(request.url).pathname, rumpf });
        return HttpResponse.json({ id: Number(params.id), text: 'MANV15', ...rumpf });
      }),
    );
    renderMitProviders(<StichworteTab />);
    return anfragen;
  }

  it('Admin wählt eine Vorlage, sie wird sofort gespeichert', async () => {
    const anfragen = mitVorlagen(admin, [{ id: 5, text: 'MANV15' }]);
    await screen.findByText('MANV15');
    await waehle('Vorlage zu MANV15', 'MANV');
    await waitFor(() =>
      expect(anfragen).toEqual([
        { pfad: '/api/keyword-suggestions/5/template', rumpf: { vorlage_id: 3 } },
      ]),
    );
    const feld = screen.getByRole('combobox', { name: 'Vorlage zu MANV15' });
    await waitFor(() => expect(feld.closest('.ant-select')?.textContent).toBe('MANV'));
  });

  it('„keine“ löst die Kopplung (`vorlage_id: null`)', async () => {
    const anfragen = mitVorlagen(admin, [{ id: 5, text: 'MANV15', vorlage_id: 3 }]);
    await screen.findByText('MANV15');
    const feld = screen.getByRole('combobox', { name: 'Vorlage zu MANV15' });
    await waitFor(() => expect(feld.closest('.ant-select')?.textContent).toBe('MANV'));
    await waehle('Vorlage zu MANV15', 'keine');
    await waitFor(() =>
      expect(anfragen).toEqual([
        { pfad: '/api/keyword-suggestions/5/template', rumpf: { vorlage_id: null } },
      ]),
    );
    await waitFor(() => expect(feld.closest('.ant-select')?.textContent).toBe('keine'));
  });

  it('eine Ablehnung steht an der Zeile, der Serverstand kehrt zurück', async () => {
    mitVorlagen(admin, [{ id: 5, text: 'MANV15' }]);
    let abgelehnt = false;
    server.use(
      http.put('/api/keyword-suggestions/:id/template', () => {
        abgelehnt = true;
        return HttpResponse.json({ error: 'Vorlage unbekannt' }, { status: 400 });
      }),
    );
    await screen.findByText('MANV15');
    await waehle('Vorlage zu MANV15', 'Kleinlage');
    await waitFor(() => expect(abgelehnt).toBe(true));
    const zeile = screen.getByText('MANV15').closest('tr')!;
    expect(await within(zeile).findByText('Vorlage unbekannt')).toBeInTheDocument();
    const feld = screen.getByRole('combobox', { name: 'Vorlage zu MANV15' });
    await waitFor(() => expect(feld.closest('.ant-select')?.textContent).toBe('keine'));
  });

  it('Nicht-Admin liest den Namen der Vorlage, ohne Auswahl', async () => {
    mitVorlagen(nichtAdmin, [
      { id: 5, text: 'MANV15', vorlage_id: 3 },
      { id: 6, text: 'H1' },
    ]);
    const zeile = (await screen.findByText('MANV15')).closest('tr')!;
    expect(await within(zeile).findByText('MANV')).toBeInTheDocument();
    expect(within(screen.getByText('H1').closest('tr')!).getByText('—')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Vorlage zu/ })).toBeNull();
  });
});

describe('StichworteTab mit Stammdaten vom Hub (kjezbk06 D6)', () => {
  it('sperrt das Stichwort vom Hub samt Vorlagen-Auswahl und lässt das eigene bearbeitbar', async () => {
    server.use(herkunftHandler({ stichwort_vorschlag: ['1'] }));
    renderTab(admin, [
      { id: 1, text: 'H1' },
      { id: 2, text: 'H2' },
    ]);
    const hubZeile = (await screen.findByText('H1')).closest('tr')!;
    await waitFor(() => expect(within(hubZeile).getByText('vom Hub')).toBeInTheDocument());
    expect(within(hubZeile).getByText('Wird am Hub gepflegt')).toBeInTheDocument();
    expect(within(hubZeile).queryByRole('button', { name: 'Löschen' })).toBeNull();
    expect(within(hubZeile).getByRole('combobox', { name: 'Vorlage zu H1' })).toBeDisabled();

    const lokal = screen.getByText('H2').closest('tr')!;
    expect(within(lokal).getByText('nur hier')).toBeInTheDocument();
    expect(within(lokal).getByRole('button', { name: 'Löschen' })).toBeEnabled();
    expect(within(lokal).getByRole('combobox', { name: 'Vorlage zu H2' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Anlegen' })).toBeEnabled();
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt Leertext', async () => {
    setzeOnline(false);
    renderTab(admin);
    expect(await screen.findByText('Stichworte konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Stichworte')).toBeNull();
  });
});

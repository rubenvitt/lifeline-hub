import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../test/server';
import { freigabenFixture } from '../test/fixtures';
import { renderMitProviders } from '../test/utils';
import { listeVon, oeffne, optionenVon, waehle } from '../test/auswahlListe';
import { ApiError } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import type { Einheit, Einsatzabschnitt, ModulFreigaben } from '../api/types';
import MaterialOrtAngabe, {
  type MaterialOrtKontext,
  useMaterialOrtKontext,
} from './MaterialOrtAngabe';
import { buildEinheitOptions } from './kraeftebaumKern';
import type { MaterialOrtRef } from './materialPosten';

const einheiten = [
  { id: 1, name: 'Staffel A', ueber_einheit_id: null, abschnitt_id: null },
  { id: 3, name: 'Rettungsstaffel', ueber_einheit_id: null, abschnitt_id: null },
] as Einheit[];

function kontext(freigaben?: ModulFreigaben, namen = true): MaterialOrtKontext {
  return {
    einsatzId: 1,
    namen: namen
      ? {
          einheit: (id) => einheiten.find((e) => e.id === id)?.name,
          fahrzeug: (id) => (id === 4 ? 'Florian 1/83-1' : undefined),
          uhs: (id) => ({ 7: 'Turnhalle', 9: 'Zelt Nord' })[id],
          bereitstellungsraum: (id) => (id === 6 ? 'BR Nord' : undefined),
        }
      : {},
    quellen: {
      einheiten: buildEinheitOptions(einheiten, []),
      fahrzeuge: [{ id: 4, funkrufname: 'Florian 1/83-1', beendet_at: null }],
      uhs: [
        { id: 7, bezeichnung: 'Turnhalle', status: 'aktiv', storniert_at: null },
        { id: 9, bezeichnung: 'Zelt Nord', status: 'aufgeloest', storniert_at: null },
      ],
      br: [{ id: 6, bezeichnung: 'BR Nord', status: 'geplant', storniert_at: null }],
      freigaben,
    },
  };
}

function renderAngabe(
  p: {
    ort?: MaterialOrtRef | null;
    darfSchreiben?: boolean;
    kontext?: MaterialOrtKontext;
    onSpeichern?: (ziel: MaterialOrtRef | null) => Promise<unknown>;
  } = {},
) {
  const onSpeichern = p.onSpeichern ?? vi.fn().mockResolvedValue(undefined);
  renderMitProviders(
    <MaterialOrtAngabe
      kennung="Wolldecke"
      ort={p.ort ?? null}
      kontext={p.kontext ?? kontext()}
      darfSchreiben={p.darfSchreiben ?? true}
      onSpeichern={onSpeichern}
    />,
  );
  return { onSpeichern };
}

const NAME = 'Ort zu Wolldecke';

describe('MaterialOrtAngabe (LLH-1225 D3)', () => {
  it('ohne Schreibrecht: der Name führt in sein Modul, je Ortsart', () => {
    const faelle: [MaterialOrtRef, string, string][] = [
      [{ art: 'einheit', id: 3 }, 'Rettungsstaffel', '/einsaetze/1/einheiten/3'],
      [{ art: 'fahrzeug', id: 4 }, 'Florian 1/83-1', '/einsaetze/1/fahrzeuge?fahrzeug=4'],
      [
        { art: 'uhs', id: 7 },
        'UHS Turnhalle',
        '/einsaetze/1/unfallhilfsstellen/7?bereich=material',
      ],
      [{ art: 'bereitstellungsraum', id: 6 }, 'BR Nord', '/einsaetze/1/bereitstellungsraeume/6'],
    ];
    for (const [ort, name, href] of faelle) {
      const { unmount } = renderMitProviders(
        <MaterialOrtAngabe
          kennung="Wolldecke"
          ort={ort}
          kontext={kontext()}
          darfSchreiben={false}
          onSpeichern={vi.fn()}
        />,
      );
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
      unmount();
    }
  });

  it('ohne Leserecht „zugeordnet“, ohne Ort „ohne Ort“, nie ein Strich', () => {
    renderAngabe({
      ort: { art: 'einheit', id: 3 },
      darfSchreiben: false,
      kontext: kontext(undefined, false),
    });
    expect(screen.getByTestId('material-ort')).toHaveTextContent(/^zugeordnet$/);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('ohne Ort und ohne Schreibrecht: „ohne Ort“', () => {
    renderAngabe({ darfSchreiben: false });
    expect(screen.getByTestId('material-ort')).toHaveTextContent(/^ohne Ort$/);
  });

  it('mit Schreibrecht führt der Name in sein Modul, daneben EIN Stift (LLH-2275)', () => {
    renderAngabe({ ort: { art: 'uhs', id: 7 } });
    expect(screen.getByRole('link', { name: 'UHS Turnhalle' })).toHaveAttribute(
      'href',
      '/einsaetze/1/unfallhilfsstellen/7?bereich=material',
    );
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: `${NAME} bearbeiten` })).not.toHaveTextContent(
      'UHS Turnhalle',
    );
  });

  it('ohne Ort ist der Auslöser die Angabe selbst und nennt „ohne Ort“', () => {
    renderAngabe();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByRole('button', { name: `${NAME} bearbeiten` })).toHaveTextContent(
      'ohne Ort',
    );
  });

  it('Verlassen ohne Speichern sendet nichts; „Speichern“ sendet das Ziel', async () => {
    const { onSpeichern } = renderAngabe({ ort: { art: 'einheit', id: 1 } });
    await userEvent.click(screen.getByRole('button', { name: `${NAME} bearbeiten` }));
    await waehle(NAME, 'UHS Turnhalle');
    fireEvent.blur(screen.getByRole('combobox', { name: NAME }));
    await userEvent.click(document.body);
    expect(onSpeichern).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: `${NAME} speichern` }));
    await waitFor(() =>
      expect(onSpeichern).toHaveBeenCalledWith(
        { art: 'uhs', id: 7 },
        { beimOeffnen: { art: 'einheit', id: 1 } },
      ),
    );
  });

  it('Enter sendet; „ohne Ort“ löst', async () => {
    const { onSpeichern } = renderAngabe({ ort: { art: 'bereitstellungsraum', id: 6 } });
    await userEvent.click(screen.getByRole('button', { name: `${NAME} bearbeiten` }));
    await waehle(NAME, 'ohne Ort');
    fireEvent.submit(screen.getByRole('combobox', { name: NAME }).closest('form')!);
    await waitFor(() =>
      expect(onSpeichern).toHaveBeenCalledWith(null, {
        beimOeffnen: { art: 'bereitstellungsraum', id: 6 },
      }),
    );
  });

  it('bietet je Ortsart eine Gruppe; ohne Leserecht auf ein Modul fehlt seine', async () => {
    renderAngabe({
      kontext: kontext({ bereitstellungsraeume: { zugriff: false } } as unknown as ModulFreigaben),
    });
    await userEvent.click(screen.getByRole('button', { name: `${NAME} bearbeiten` }));
    await oeffne(NAME);
    const gruppen = listeVon(NAME)!.querySelectorAll('.ant-select-item-group');
    expect([...gruppen].map((g) => g.textContent)).toEqual([
      'Einheiten',
      'Fahrzeuge',
      'Unfallhilfsstellen',
    ]);
    expect(optionenVon(NAME)).toEqual([
      'ohne Ort',
      'Staffel A',
      'Rettungsstaffel',
      'Florian 1/83-1',
      'UHS Turnhalle',
    ]);
  });

  it('ein aufgelöster aktueller Ort steht gesperrt mit Namen in der Auswahl', async () => {
    renderAngabe({ ort: { art: 'uhs', id: 9 } });
    await userEvent.click(screen.getByRole('button', { name: `${NAME} bearbeiten` }));
    await oeffne(NAME);
    expect(optionenVon(NAME, '-disabled')).toEqual(['UHS Zelt Nord']);
  });

  it('eine Ablehnung steht an der Angabe', async () => {
    const onSpeichern = vi.fn().mockRejectedValue(new ApiError(422, 'UHS ist aufgelöst'));
    renderAngabe({ onSpeichern });
    await userEvent.click(screen.getByRole('button', { name: `${NAME} bearbeiten` }));
    await waehle(NAME, 'UHS Turnhalle');
    await userEvent.click(screen.getByRole('button', { name: `${NAME} speichern` }));
    expect(await screen.findByText(/UHS ist aufgelöst/)).toBeInTheDocument();
  });
});

/** Die Ort-Zelle mit dem Kontext, den die Seite lädt (wie `MaterialPage`). */
function GeladeneAngabe() {
  const { kontext } = useMaterialOrtKontext(1, true);
  return (
    <MaterialOrtAngabe
      kennung="Wolldecke"
      ort={null}
      kontext={kontext}
      darfSchreiben
      onSpeichern={vi.fn()}
    />
  );
}

describe('Einheiten der Ort-Auswahl nach Abschnittsrang (LLH-1277)', () => {
  // Anlagefolge der Einheiten: Nord vor ohne Abschnitt vor Süd; der Rang der Abschnitte: Süd vor Nord.
  const geladeneEinheiten = [
    { id: 1, name: 'Zug Nord', ueber_einheit_id: null, abschnitt_id: 5, abschnitt_name: 'EA Nord' },
    { id: 2, name: 'Reserve', ueber_einheit_id: null, abschnitt_id: null },
    { id: 3, name: 'Zug Süd', ueber_einheit_id: null, abschnitt_id: 7, abschnitt_name: 'EA Süd' },
    { id: 4, name: 'Staffel S1', ueber_einheit_id: 3, abschnitt_id: null },
  ] as Einheit[];
  const abschnitte = [
    { id: 7, einsatz_id: 1, ueber_abschnitt_id: null, name: 'EA Süd' },
    { id: 5, einsatz_id: 1, ueber_abschnitt_id: null, name: 'EA Nord' },
  ] as Einsatzabschnitt[];
  const einheitenIn = (optionen: string[]) =>
    optionen.filter((o) => geladeneEinheiten.some((e) => o.endsWith(e.name)));

  function routen(freigaben: ModulFreigaben) {
    const abschnittAbrufe: string[] = [];
    server.use(
      http.get('/api/incidents/1/module-access', () => HttpResponse.json(freigaben)),
      http.get('/api/incidents/1/units', () => HttpResponse.json(geladeneEinheiten)),
      http.get('/api/incidents/1/sectors', ({ request }) => {
        abschnittAbrufe.push(request.url);
        return HttpResponse.json(abschnitte);
      }),
      http.get('/api/incidents/1/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      http.get('/api/incidents/1/staging-areas', () => HttpResponse.json([])),
    );
    return { abschnittAbrufe };
  }

  it('lädt die Abschnitte und ordnet wie die Fahrzeugseite', async () => {
    routen(freigabenFixture());
    renderMitProviders(<GeladeneAngabe />);
    await userEvent.click(screen.getByRole('button', { name: `${NAME} bearbeiten` }));
    await oeffne(NAME);
    const erwartet = ['Zug Süd', 'Zug Süd › Staffel S1', 'Zug Nord', 'Reserve'];
    await waitFor(() => expect(einheitenIn(optionenVon(NAME))).toEqual(erwartet));
    // Dieselbe Folge wie die Einheit-Auswahl der Fahrzeugseite (`FahrzeugePage.tsx`).
    expect(buildEinheitOptions(geladeneEinheiten, abschnitte).map((o) => o.pfad)).toEqual(erwartet);
  });

  it('ohne Leserecht auf die Abschnitte: kein Abruf, die Anlagefolge bleibt', async () => {
    const { abschnittAbrufe } = routen(freigabenFixture({ einsatzabschnitte: { zugriff: false } }));
    renderMitProviders(<GeladeneAngabe />);
    await userEvent.click(screen.getByRole('button', { name: `${NAME} bearbeiten` }));
    await oeffne(NAME);
    await waitFor(() =>
      expect(einheitenIn(optionenVon(NAME))).toEqual([
        'Zug Nord',
        'Reserve',
        'Zug Süd',
        'Zug Süd › Staffel S1',
      ]),
    );
    expect(abschnittAbrufe).toEqual([]);
  });
});

/** Die Ort-Zelle einer Einheit, lesend, mit dem Kontext der Seite. */
function GeladenerOrt() {
  const { kontext } = useMaterialOrtKontext(1, true);
  return (
    <MaterialOrtAngabe
      kennung="Wolldecke"
      ort={{ art: 'einheit', id: 3 }}
      kontext={kontext}
      darfSchreiben={false}
      onSpeichern={vi.fn()}
    />
  );
}

describe('Ortsnamen nach einem Ladefehler (LLH-2674)', () => {
  function routen(einheitenAntwort: () => Response) {
    server.use(
      http.get('/api/incidents/1/module-access', () => HttpResponse.json(freigabenFixture())),
      http.get('/api/incidents/1/units', einheitenAntwort),
      http.get('/api/incidents/1/sectors', () => HttpResponse.json([])),
      http.get('/api/incidents/1/vehicles', () => HttpResponse.json([])),
      http.get('/api/incidents/1/uhs', () => HttpResponse.json([])),
      http.get('/api/incidents/1/staging-areas', () => HttpResponse.json([])),
    );
  }

  it('der vorgehaltene Stand nennt den Namen nach einem Verbindungsfehler weiter', async () => {
    routen(() => HttpResponse.json(einheiten));
    const { client } = renderMitProviders(<GeladenerOrt />);
    expect(await screen.findByText('Rettungsstaffel')).toBeInTheDocument();

    server.use(http.get('/api/incidents/1/units', () => HttpResponse.error()));
    await client.refetchQueries({ queryKey: einsatzKeys.einheiten(1) });

    expect(client.getQueryState(einsatzKeys.einheiten(1))?.status).toBe('error');
    expect(screen.getByText('Rettungsstaffel')).toBeInTheDocument();
    expect(screen.queryByText('zugeordnet')).toBeNull();
  });

  it('nie geladen: „zugeordnet“ statt eines Namens', async () => {
    routen(() => new HttpResponse(null, { status: 500 }));
    renderMitProviders(<GeladenerOrt />);
    expect(await screen.findByText('zugeordnet')).toBeInTheDocument();
    expect(screen.queryByText('Rettungsstaffel')).toBeNull();
  });
});

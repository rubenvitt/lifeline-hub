import { screen } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import { server } from '../../test/server';
import { datensatzAbfrage } from '../../command-palette/datensatzAbfrage';
import type { GefahrBewertung, Gefahrengebiet } from '../../api/types';
import GefahrengebietVorschau from './GefahrengebietVorschau';

const gebiet = (o: Partial<Gefahrengebiet> = {}): Gefahrengebiet =>
  ({
    id: 3,
    einsatz_id: 5,
    label: 'Chemiepark Süd',
    hoechste_warnstufe: 'hoch',
    zonen_ids: [21, 22],
    ...o,
  }) as Gefahrengebiet;

const matrix: GefahrBewertung[] = [
  {
    id: 1,
    gefahrengebiet_id: 3,
    gefahrentyp: 'brand',
    schutzobjekt: 'menschen',
    warnstufe: 'hoch',
  } as GefahrBewertung,
];

function liefere(
  gebiete: Gefahrengebiet[],
  matrixAntwort: () => Response | Promise<Response> = () => HttpResponse.json(matrix),
) {
  let abrufe = 0;
  server.use(
    http.get('/api/incidents/5/hazard-areas', () => {
      abrufe += 1;
      return HttpResponse.json(gebiete);
    }),
    http.get('/api/incidents/5/hazard-areas/3/matrix', matrixAntwort),
  );
  return () => abrufe;
}

describe('GefahrengebietVorschau (LFH-664)', () => {
  it('zeigt höchste Warnstufe mit Wort, Zonenzahl und den Matrixauszug', async () => {
    liefere([gebiet({ id: 4, label: 'Anderes' }), gebiet()]);
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    expect(await screen.findByText('hoch')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(await screen.findByRole('cell', { name: 'Brand × Menschen: hoch' })).toHaveTextContent(
      'H',
    );
    // Der Name ist schon Kopf der Palette.
    expect(screen.queryByText('Chemiepark Süd')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  /**
   * „keine" heißt „keine Stufe gesetzt", nicht „unbewertet": im Severity-MAX des Backends haben
   * `keine` und gar keine Bewertung denselben Rang (LFH-357).
   */
  it('nennt „keine" als „keine Stufe gesetzt", ohne „unbewertet" zu behaupten', async () => {
    liefere([gebiet({ hoechste_warnstufe: 'keine' })], () => HttpResponse.json([]));
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    expect(await screen.findByText('keine Stufe gesetzt')).toBeInTheDocument();
    expect(screen.queryByText(/unbewertet/)).not.toBeInTheDocument();
    expect(await screen.findByText('Keine Gefahr über Stufe „keine“.')).toBeInTheDocument();
  });

  /** LLH-2306: die Gefahren des Gebiets mit Zeichen und Wort, schwerste zuerst. */
  it('nennt die Gefahren mit Zeichen und Wort', async () => {
    liefere([gebiet({ gefahrentypen: ['explosion', 'brand'] })]);
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    const feld = await screen.findByTestId('vorschau-gefahren');
    expect(feld).toHaveTextContent('Explosion');
    expect(feld).toHaveTextContent('Brand');
    expect(feld.querySelectorAll('svg')).toHaveLength(2);
  });

  it('zeigt ohne bewertete Gefahr „—“ statt eines Zeichens', async () => {
    liefere([gebiet({ gefahrentypen: [] })]);
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    const feld = await screen.findByTestId('vorschau-gefahren');
    expect(feld).toHaveTextContent('—');
    expect(feld.querySelector('svg')).toBeNull();
  });

  /** LLH-1090: statt der Zellzählung steht die Beurteilung des Gebiets. */
  it('nennt ein nie bestätigtes Gebiet „unbestätigt“', async () => {
    liefere([gebiet()]);
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    expect(await screen.findByText('unbestätigt')).toBeInTheDocument();
  });

  it('nennt Zeit und Person einer bestätigten Beurteilung', async () => {
    liefere([
      gebiet({
        beurteilt_at: '2026-10-20 13:15:00',
        beurteilt_von: 2,
        beurteilt_von_name: 'Einsatzleitung',
      }),
    ]);
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    expect(
      await screen.findByText(/^bestätigt \d{6}[a-z]{3}\d{2} · Einsatzleitung$/),
    ).toBeInTheDocument();
    expect(screen.queryByText('unbestätigt')).not.toBeInTheDocument();
  });

  it('zeigt das Gebiet, während die Matrix noch lädt', async () => {
    liefere([gebiet()], async () => {
      await delay('infinite');
      return HttpResponse.json([]);
    });
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    expect(await screen.findByText('hoch')).toBeInTheDocument();
    expect(screen.getByLabelText('Die Gefahrenmatrix wird geladen')).toBeInTheDocument();
  });

  it('verdeckt das Gebiet nicht, wenn die Matrix scheitert', async () => {
    liefere([gebiet()], () => new HttpResponse(null, { status: 500 }));
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Gefahrenmatrix konnte nicht geladen werden',
    );
    expect(screen.getByText('hoch')).toBeInTheDocument();
  });

  it('sagt, dass das Gefahrengebiet nicht mehr vorhanden ist', async () => {
    liefere([gebiet({ id: 4 })]);
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />);

    expect(
      await screen.findByText('Das Gefahrengebiet ist nicht mehr vorhanden.'),
    ).toBeInTheDocument();
  });

  /** Die Matrix ist die benannte Ausnahme (die Trefferliste trägt sie nicht). */
  it('liest das geladene Gebiet ohne Abruf der Gebietsliste', async () => {
    const abrufe = liefere([]);
    const client = new QueryClient();
    client.setQueryData(datensatzAbfrage.gefahrengebiete(5).queryKey, [gebiet()]);
    renderMitProviders(<GefahrengebietVorschau einsatzId={5} id={3} />, { client });

    expect(await screen.findByRole('cell', { name: 'Brand × Menschen: hoch' })).toBeInTheDocument();
    expect(abrufe()).toBe(0);
  });
});

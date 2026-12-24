import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App, ConfigProvider } from 'antd';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, GRUND_VERALTET } from '../api/client';
import { listeEinsatzFahrzeuge, updateDisposition } from '../api/einsatzFahrzeuge';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzFahrzeug, FahrzeugStatus } from '../api/types';
import { useFahrzeugStatusWechsel } from './useFahrzeugStatusWechsel';

/**
 * Der eine Schreibweg für den FMS-Status eines Fahrzeugs (LLH-2245): Fahrzeugliste, FMS-Tableau und
 * die Fahrzeuge einer Einheit teilen Sperre, optimistische Anzeige, Rücknahme bei Ablehnung,
 * Rückfrage bei fremdem Wechsel und den Grund an der Zeile.
 */

vi.mock('../api/einsatzFahrzeuge', () => ({
  updateDisposition: vi.fn(),
  listeEinsatzFahrzeuge: vi.fn(),
  nimmStatuswechselZurueck: vi.fn(),
}));

const KATALOG = [
  { id: 102, label: '2 – Frei auf Wache', kategorie: 'verfuegbar', fms_anker: 2, sortier: 20 },
  { id: 104, label: '4 – Am Einsatzort', kategorie: 'gebunden', fms_anker: 4, sortier: 40 },
  { id: 107, label: '7 – Transport', kategorie: 'gebunden', fms_anker: 7, sortier: 70 },
] as FahrzeugStatus[];

const fahrzeug = (id: number, statusId: number | null) =>
  ({
    id,
    funkrufname: `FW 1/44-${id}`,
    status_id: statusId,
    status_label: statusId === 104 ? '4 – Am Einsatzort' : null,
    status_kategorie: statusId === 104 ? 'gebunden' : 'verfuegbar',
    status_farbe: null,
  }) as EinsatzFahrzeug;

const KEY = einsatzKeys.fahrzeuge(1);

function aufbau() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  client.setQueryData<EinsatzFahrzeug[]>(KEY, [fahrzeug(30, 104), fahrzeug(31, 104)]);
  const zeilen = { beginne: vi.fn(), melde: vi.fn() };
  const huelle = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      {/* Ohne Bewegung: jsdom beendet die Ausblendung der Rückfrage nie. */}
      <ConfigProvider theme={{ token: { motion: false } }}>
        <App>{children}</App>
      </ConfigProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(() => useFahrzeugStatusWechsel(1, KATALOG, zeilen), {
    wrapper: huelle,
  });
  const zeile = (id: number) =>
    client.getQueryData<EinsatzFahrzeug[]>(KEY)!.find((f) => f.id === id)!;
  return { client, result, zeilen, zeile };
}

beforeEach(() => {
  vi.mocked(updateDisposition).mockReset();
  vi.mocked(listeEinsatzFahrzeuge).mockReset();
});

describe('useFahrzeugStatusWechsel (LLH-2245)', () => {
  it('Optionen aus dem Katalog im FMS-Format', () => {
    const { result } = aufbau();
    const b = result.current.bedienungVon(fahrzeug(30, 104));
    expect(b.optionen.map((o) => o.label)).toEqual([
      'S2 · Frei auf Wache',
      'S4 · Am Einsatzort',
      'S7 · Transport',
    ]);
    expect(b.aktuell).toBe(104);
    expect(b.titel).toBe('FW 1/44-30');
    expect(b.gesperrt).toBe(false);
  });

  it('während ein Wechsel läuft: alle gesperrt, nur die eigene Zeile läuft, weitere Wahl verpufft', async () => {
    let antworte: (f: EinsatzFahrzeug) => void = () => undefined;
    vi.mocked(updateDisposition).mockImplementation(
      () => new Promise((r) => (antworte = r as (f: EinsatzFahrzeug) => void)),
    );
    const { result, zeile } = aufbau();
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(102));
    await waitFor(() => expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(true));
    expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(true);
    expect(result.current.bedienungVon(zeile(31)).laeuft).toBe(false);
    // Optimistisch: die Zeile trägt den angefragten Status schon vor der Antwort.
    expect(zeile(30).status_id).toBe(102);

    act(() => result.current.bedienungVon(zeile(31)).onWaehlen(102));
    expect(updateDisposition).toHaveBeenCalledTimes(1);
    // Der gesehene Status geht als Altwert mit.
    expect(updateDisposition).toHaveBeenCalledWith(1, 30, { status_id: 102 }, { status_id: 104 });

    await act(async () => antworte(fahrzeug(30, 102)));
    await waitFor(() => expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(false));
  });

  it('Ablehnung: Status zurück, Grund an genau dieser Zeile', async () => {
    const abgelehnt = new ApiError(409, 'Fahrzeug wurde inzwischen entlassen');
    vi.mocked(updateDisposition).mockRejectedValue(abgelehnt);
    // Der Status steht noch wie gesehen: kein Feldkonflikt, also keine Rückfrage.
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([fahrzeug(30, 104), fahrzeug(31, 104)]);
    const { result, zeilen, zeile } = aufbau();
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(102));
    await waitFor(() =>
      expect(zeilen.melde).toHaveBeenCalledWith(30, abgelehnt, 'Status nicht geändert'),
    );
    expect(zeilen.beginne).toHaveBeenCalledWith(30);
    expect(screen.queryByText('Zwischenzeitlich geändert')).not.toBeInTheDocument();
    expect(zeile(30).status_id).toBe(104);
  });

  it('Erfolg: die Antwort ohne Beleg in den Cache, die Einheiten neu laden', async () => {
    vi.mocked(updateDisposition).mockResolvedValue({
      ...fahrzeug(30, 102),
      status_ruecknahme: { status_id: 102, vorher_status_id: 104 },
    } as never);
    const { client, result, zeile } = aufbau();
    const neuLaden = vi.spyOn(client, 'invalidateQueries');
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(102));
    await waitFor(() =>
      expect(neuLaden).toHaveBeenCalledWith({ queryKey: einsatzKeys.einheiten(1) }),
    );
    expect(zeile(30)).not.toHaveProperty('status_ruecknahme');
    expect(zeile(30).status_id).toBe(102);
  });

  it('lädt die Fahrzeugliste je Wechsel genau einmal neu', async () => {
    vi.mocked(updateDisposition).mockResolvedValue(fahrzeug(30, 102) as never);
    const { client, result, zeile } = aufbau();
    const neuLaden = vi.spyOn(client, 'invalidateQueries');
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(102));
    await waitFor(() => expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(true));
    await waitFor(() => expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(false));
    expect(
      neuLaden.mock.calls.filter(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(KEY)),
    ).toHaveLength(1);
  });
});

describe('useFahrzeugStatusWechsel bei fremdem Statuswechsel', () => {
  const veraltet = () => new ApiError(409, 'Zwischenzeitlich geändert', { grund: GRUND_VERALTET });

  /** Gesehen S2, inzwischen hat jemand S4 gesetzt, gewählt wird S7. */
  async function fremderWechsel(inzwischen = 104, gewaehlt = 107) {
    vi.mocked(updateDisposition).mockRejectedValueOnce(veraltet());
    vi.mocked(listeEinsatzFahrzeuge).mockResolvedValue([
      fahrzeug(30, inzwischen),
      fahrzeug(31, 104),
    ]);
    const a = aufbau();
    act(() => a.result.current.bedienungVon(fahrzeug(30, 102)).onWaehlen(gewaehlt));
    await waitFor(() => expect(listeEinsatzFahrzeuge).toHaveBeenCalled());
    return a;
  }

  it('fragt „Zwischenzeitlich geändert“ und nennt Fahrzeug und neuen Status', async () => {
    const { zeilen, zeile } = await fremderWechsel();
    expect(await screen.findByRole('dialog')).toHaveTextContent('Zwischenzeitlich geändert');
    expect(
      screen.getByText('Status von FW 1/44-30 inzwischen: „S4 · Am Einsatzort“'),
    ).toBeInTheDocument();
    expect(updateDisposition).toHaveBeenCalledWith(1, 30, { status_id: 107 }, { status_id: 102 });
    // Die Zeile zeigt den fremden Status, und die Rückfrage ist kein Fehler an der Zeile.
    expect(zeile(30).status_id).toBe(104);
    expect(zeilen.melde).not.toHaveBeenCalled();
  });

  it('„Meine Änderung übernehmen“ setzt ohne Altwert', async () => {
    const { zeilen, zeile } = await fremderWechsel();
    vi.mocked(updateDisposition).mockResolvedValueOnce(fahrzeug(30, 107) as never);
    await userEvent.click(await screen.findByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(zeile(30).status_id).toBe(107));
    expect(updateDisposition).toHaveBeenLastCalledWith(1, 30, { status_id: 107 }, undefined);
    expect(zeilen.melde).not.toHaveBeenCalled();
  });

  it('„Verwerfen und neu laden“ lässt den fremden Status stehen', async () => {
    const { result, zeilen, zeile } = await fremderWechsel();
    await userEvent.click(await screen.findByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(updateDisposition).toHaveBeenCalledTimes(1);
    expect(zeile(30).status_id).toBe(104);
    expect(zeilen.melde).not.toHaveBeenCalled();
    expect(result.current.bedienungVon(zeile(30)).gesperrt).toBe(false);
  });

  it('hat der andere denselben Status gesetzt, gibt es nichts zu fragen', async () => {
    const { result, zeilen, zeile } = await fremderWechsel(107, 107);
    await waitFor(() => expect(zeile(30).status_id).toBe(107));
    await waitFor(() => expect(result.current.mutation.isPending).toBe(false));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(updateDisposition).toHaveBeenCalledTimes(1);
    expect(zeilen.melde).not.toHaveBeenCalled();
  });

  it('gesperrt vom 409 bis zur Entscheidung, auch beim Nachladen; ein zweiter Klick verpufft', async () => {
    let liefere: (l: EinsatzFahrzeug[]) => void = () => undefined;
    vi.mocked(updateDisposition).mockRejectedValueOnce(veraltet());
    vi.mocked(listeEinsatzFahrzeuge).mockImplementation(() => new Promise((r) => (liefere = r)));
    const { result, zeile } = aufbau();
    act(() => result.current.bedienungVon(fahrzeug(30, 102)).onWaehlen(107));
    await waitFor(() => expect(listeEinsatzFahrzeuge).toHaveBeenCalled());
    await waitFor(() => expect(result.current.mutation.isPending).toBe(false));

    expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(true);
    expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(true);
    act(() => result.current.bedienungVon(zeile(31)).onWaehlen(102));
    expect(updateDisposition).toHaveBeenCalledTimes(1);

    await act(async () => liefere([fahrzeug(30, 104), fahrzeug(31, 104)]));
    await screen.findByRole('dialog');
    // Unter der Rückfrage zeigt die Zeile den fremden Status und bleibt gesperrt.
    expect(result.current.bedienungVon(zeile(30)).aktuell).toBe(104);
    expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() => expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(false));
    expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(false);
  });

  it('ein Wechsel am zweiten Fahrzeug bricht das Nachladen des ersten nicht ab', async () => {
    let liefere: (l: EinsatzFahrzeug[]) => void = () => undefined;
    vi.mocked(updateDisposition)
      .mockRejectedValueOnce(veraltet())
      .mockImplementationOnce(() => new Promise(() => undefined));
    vi.mocked(listeEinsatzFahrzeuge).mockImplementation(() => new Promise((r) => (liefere = r)));
    const { client, result, zeilen, zeile } = aufbau();
    // Der Cache trägt, was gesehen wurde: ein abgebrochenes Nachladen lieferte genau diesen Stand.
    client.setQueryData<EinsatzFahrzeug[]>(KEY, [fahrzeug(30, 102), fahrzeug(31, 104)]);
    act(() => void result.current.setzeStatus(fahrzeug(30, 102), 107, 102));
    await waitFor(() => expect(listeEinsatzFahrzeuge).toHaveBeenCalled());

    // Die Einheit lässt das zu: ein Wechsel an einem anderen Fahrzeug, während das erste lädt.
    act(() => void result.current.setzeStatus(fahrzeug(31, 104), 102, 104));
    await waitFor(() => expect(zeile(31).status_id).toBe(102));
    await act(async () => liefere([fahrzeug(30, 104), fahrzeug(31, 104)]));

    expect(await screen.findByRole('dialog')).toHaveTextContent('Zwischenzeitlich geändert');
    expect(zeilen.melde).not.toHaveBeenCalled();
    expect(zeile(30).status_id).toBe(104);
    // Nur die eigene Zeile wird übernommen: die optimistische Anzeige des zweiten bleibt stehen.
    expect(zeile(31).status_id).toBe(102);
  });

  it('scheitert das Nachladen, steht der 409 an der Zeile und die Sperre ist frei', async () => {
    const abgelehnt = veraltet();
    vi.mocked(updateDisposition).mockRejectedValueOnce(abgelehnt);
    vi.mocked(listeEinsatzFahrzeuge).mockRejectedValue(new TypeError('Failed to fetch'));
    const { result, zeilen, zeile } = aufbau();
    act(() => result.current.bedienungVon(zeile(30)).onWaehlen(107));
    await waitFor(() =>
      expect(zeilen.melde).toHaveBeenCalledWith(30, abgelehnt, 'Status nicht geändert'),
    );
    await waitFor(() => expect(result.current.bedienungVon(zeile(31)).gesperrt).toBe(false));
    expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(false);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    vi.mocked(updateDisposition).mockResolvedValueOnce(fahrzeug(31, 102) as never);
    act(() => result.current.bedienungVon(zeile(31)).onWaehlen(102));
    await waitFor(() => expect(updateDisposition).toHaveBeenCalledTimes(2));
  });

  it('nach der Entscheidung gilt die Liste als veraltet: das Nachladen übernahm nur die eigene Zeile', async () => {
    const { client, result, zeile } = await fremderWechsel();
    await screen.findByRole('dialog');
    // Das Eintragen der frischen Zeile hebt das Veralten aus dem 409 auf.
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() => expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(false));
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(true);
  });

  it('solange ein zweites Fahrzeug wechselt, lädt das Ende des ersten die Liste nicht neu', async () => {
    const { client, result, zeile } = await fremderWechsel();
    await screen.findByRole('dialog');
    let antworte: (f: EinsatzFahrzeug) => void = () => undefined;
    vi.mocked(updateDisposition).mockImplementationOnce(
      () => new Promise((r) => (antworte = r as (f: EinsatzFahrzeug) => void)),
    );
    act(() => void result.current.setzeStatus(fahrzeug(31, 104), 102, 104));
    await waitFor(() => expect(zeile(31).status_id).toBe(102));

    await userEvent.click(screen.getByRole('button', { name: 'Verwerfen und neu laden' }));
    await waitFor(() => expect(result.current.bedienungVon(zeile(30)).laeuft).toBe(false));
    // Der Server antwortete sonst mit dem alten Status und löschte die optimistische Anzeige.
    expect(client.getQueryState(KEY)?.isInvalidated).toBe(false);

    await act(async () => antworte(fahrzeug(31, 102)));
    await waitFor(() => expect(client.getQueryState(KEY)?.isInvalidated).toBe(true));
  });

  it('der Status beim Öffnen des Menüs zählt, nicht der inzwischen angekommene', async () => {
    vi.mocked(updateDisposition).mockResolvedValue(fahrzeug(30, 107) as never);
    const { result } = aufbau();
    act(() => result.current.bedienungVon(fahrzeug(30, 104)).onWaehlen(107, 102));
    await waitFor(() =>
      expect(updateDisposition).toHaveBeenCalledWith(1, 30, { status_id: 107 }, { status_id: 102 }),
    );
  });

  it('ohne gesetzten Status geht `null` als Altwert mit', async () => {
    vi.mocked(updateDisposition).mockResolvedValue(fahrzeug(30, 104) as never);
    const { result } = aufbau();
    act(() => result.current.bedienungVon(fahrzeug(30, null)).onWaehlen(104));
    await waitFor(() =>
      expect(updateDisposition).toHaveBeenCalledWith(
        1,
        30,
        { status_id: 104 },
        { status_id: null },
      ),
    );
  });
});

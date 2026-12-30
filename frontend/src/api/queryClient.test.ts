import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver, onlineManager } from '@tanstack/react-query';
import { lagebildDehydrierOptionen } from '../offline/lagebildFilter';
import { ApiError, NetzFehler } from './client';
import { ETB_FREI_GC_MS, erzeugeQueryClient } from './queryClient';
import { einsatzKeys } from './queryKeys';
import { HOECHSTLIEGEZEIT_MS } from '../offline/lagebildStart';
import { ladeGedaechtnis, speichereGedaechtnis } from '../wetter/unwetterGedaechtnis';
import { SITZUNG_ABGELAUFEN, sitzungsMeldungZuruecksetzen } from '../auth/sitzungsEvent';

afterEach(() => sitzungsMeldungZuruecksetzen());

/** Führt eine Mutation aus, die mit `fehler` scheitert, und wartet ihr Ende ab. */
async function mutationScheitert(fehler: unknown) {
  const client = erzeugeQueryClient({ mutations: { retry: false } });
  await client
    .getMutationCache()
    .build(client, { mutationFn: () => Promise.reject(fehler) })
    .execute(undefined)
    .catch(() => {});
}

/** Führt eine Query aus, die mit `fehler` scheitert, und wartet ihr Ende ab. */
async function queryScheitert(fehler: unknown) {
  const client = erzeugeQueryClient({ queries: { retry: false } });
  await client
    .fetchQuery({ queryKey: ['test-401'], queryFn: () => Promise.reject(fehler) })
    .catch(() => {});
}

describe('erzeugeQueryClient — globale 401-Erkennung', () => {
  it('meldet den Sitzungsablauf, wenn eine Mutation 401 liefert', async () => {
    const horcher = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, horcher);
    await mutationScheitert(new ApiError(401, 'Nicht angemeldet'));
    window.removeEventListener(SITZUNG_ABGELAUFEN, horcher);
    expect(horcher).toHaveBeenCalledTimes(1);
  });

  it('meldet den Sitzungsablauf, wenn eine Query 401 liefert', async () => {
    const horcher = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, horcher);
    await queryScheitert(new ApiError(401, 'Nicht angemeldet'));
    window.removeEventListener(SITZUNG_ABGELAUFEN, horcher);
    expect(horcher).toHaveBeenCalledTimes(1);
  });

  it('meldet keinen Sitzungsablauf für einen ungültigen Schlüssel ohne Sitzung (LLH-1496)', async () => {
    const horcher = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, horcher);
    await queryScheitert(new ApiError(401, 'Nicht angemeldet', { ohneSitzung: true }));
    window.removeEventListener(SITZUNG_ABGELAUFEN, horcher);
    expect(horcher).not.toHaveBeenCalled();
  });

  it('schweigt bei jedem anderen ApiError — die lokalen onError-Handler melden ihn', async () => {
    const horcher = vi.fn();
    const konsole = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.addEventListener(SITZUNG_ABGELAUFEN, horcher);
    await mutationScheitert(new ApiError(422, 'Ort darf nicht leer sein'));
    await mutationScheitert(new ApiError(409, 'Stornierter Schaden'));
    await queryScheitert(new ApiError(500, 'kaputt'));
    window.removeEventListener(SITZUNG_ABGELAUFEN, horcher);
    expect(horcher).not.toHaveBeenCalled();
    expect(konsole).not.toHaveBeenCalled();
    konsole.mockRestore();
  });

  it('protokolliert unerwartete Nicht-ApiError-Fehler, meldet aber keinen Sitzungsablauf', async () => {
    const horcher = vi.fn();
    const konsole = vi.spyOn(console, 'error').mockImplementation(() => {});
    window.addEventListener(SITZUNG_ABGELAUFEN, horcher);
    await mutationScheitert(new TypeError('Failed to fetch'));
    window.removeEventListener(SITZUNG_ABGELAUFEN, horcher);
    expect(horcher).not.toHaveBeenCalled();
    expect(konsole).toHaveBeenCalledTimes(1);
    konsole.mockRestore();
  });

  it('behandelt einen klassifizierten NetzFehler als erwarteten Betriebszustand', async () => {
    const konsole = vi.spyOn(console, 'error').mockImplementation(() => {});
    await mutationScheitert(new NetzFehler());
    expect(konsole).not.toHaveBeenCalled();
    konsole.mockRestore();
  });

  it('übernimmt die übergebenen defaultOptions', () => {
    const client = erzeugeQueryClient({ queries: { retry: false, gcTime: 0 } });
    expect(client.getDefaultOptions().queries?.gcTime).toBe(0);
  });
});

describe('erzeugeQueryClient — Produktionsdefaults', () => {
  it('wiederholt ausschließlich NetzFehler bei Queries höchstens zweimal mit Backoff', () => {
    const optionen = erzeugeQueryClient().getDefaultOptions().queries;
    const retry = optionen?.retry;
    const retryDelay = optionen?.retryDelay;

    expect(typeof retry).toBe('function');
    expect(typeof retryDelay).toBe('function');
    if (typeof retry !== 'function' || typeof retryDelay !== 'function') {
      throw new Error('Query-Retry-Defaults fehlen');
    }

    expect(retry(0, new NetzFehler())).toBe(true);
    expect(retry(1, new NetzFehler())).toBe(true);
    expect(retry(2, new NetzFehler())).toBe(false);
    expect(retry(0, new ApiError(503, 'nicht verfügbar'))).toBe(false);
    expect(retry(0, new TypeError('Programmierfehler'))).toBe(false);
    expect(retryDelay(0, new NetzFehler())).toBe(1_000);
    expect(retryDelay(1, new NetzFehler())).toBe(2_000);
  });

  it('wiederholt Mutationen nie automatisch', () => {
    expect(erzeugeQueryClient().getDefaultOptions().mutations?.retry).toBe(0);
  });
});

describe('erzeugeQueryClient — Liegezeit der Lagebild-Allowlist (LFH-723, design.md D8)', () => {
  it('hält gelistete Keys so lange im Speicher, wie sie auf der Platte liegen dürfen', () => {
    const client = erzeugeQueryClient();
    expect(client.getQueryDefaults(einsatzKeys.etbListe(7, {})).gcTime).toBe(HOECHSTLIEGEZEIT_MS);
    expect(client.getQueryDefaults(einsatzKeys.personen(7)).gcTime).toBe(HOECHSTLIEGEZEIT_MS);
    expect(client.getQueryDefaults(['karte-config']).gcTime).toBe(HOECHSTLIEGEZEIT_MS);
  });

  it('hält freie ETB-Varianten nur kurz, feste 24 h (LFH-939, design.md D4)', () => {
    const client = erzeugeQueryClient();
    const gc = (queryKey: readonly unknown[], gcTime?: number) =>
      client.defaultQueryOptions(gcTime === undefined ? { queryKey } : { queryKey, gcTime }).gcTime;
    expect(gc(einsatzKeys.etbListe(7, { q: 'Pumpe' }))).toBe(ETB_FREI_GC_MS);
    expect(gc(einsatzKeys.etbZaehler(7, { von: '2026-10-01' }))).toBe(ETB_FREI_GC_MS);
    expect(gc(einsatzKeys.etbListe(7, {}))).toBe(HOECHSTLIEGEZEIT_MS);
    expect(gc(einsatzKeys.etbListe(7, { typ: 'meldung' }))).toBe(HOECHSTLIEGEZEIT_MS);
    // Eine ausdrückliche Angabe des Aufrufers (Palette) gewinnt.
    expect(gc(einsatzKeys.etbListe(7, { q: 'x', limit: 5 }), 30_000)).toBe(30_000);
    // Der echte Cache-Eintrag trägt die kurze Liegezeit.
    void client.prefetchQuery({
      queryKey: einsatzKeys.etbListe(7, { q: 'y' }),
      queryFn: () => new Promise(() => {}),
    });
    const query = client.getQueryCache().find({ queryKey: einsatzKeys.etbListe(7, { q: 'y' }) });
    expect(query?.gcTime).toBe(ETB_FREI_GC_MS);
  });

  it('hält Meldungs-Keys außerhalb der festen Ansichten nur kurz (LLH-2492)', () => {
    const client = erzeugeQueryClient();
    const gc = (queryKey: readonly unknown[], gcTime?: number) =>
      client.defaultQueryOptions(gcTime === undefined ? { queryKey } : { queryKey, gcTime }).gcTime;
    expect(gc(einsatzKeys.meldungEinzeln(7, 3))).toBe(ETB_FREI_GC_MS);
    expect(gc(einsatzKeys.meldungenPhase(7, 'abgeschlossen', 'alle'))).toBe(ETB_FREI_GC_MS);
    expect(gc(einsatzKeys.meldungen(7))).toBe(ETB_FREI_GC_MS);
    expect(gc(einsatzKeys.meldungenPhase(7, 'offen', 'alle'))).toBe(HOECHSTLIEGEZEIT_MS);
    expect(gc(einsatzKeys.meldungKennzahlen(7, 'alle'))).toBe(HOECHSTLIEGEZEIT_MS);
    expect(gc(einsatzKeys.meldungenRueckmeldungen(7))).toBe(HOECHSTLIEGEZEIT_MS);
    // Eine ausdrückliche Angabe des Aufrufers gewinnt.
    expect(gc(einsatzKeys.meldungEinzeln(7, 3), 30_000)).toBe(30_000);
  });

  it('lässt ungelistete Keys beim Vorgabewert', () => {
    const client = erzeugeQueryClient();
    expect(client.getQueryDefaults(einsatzKeys.chatNachrichten(7)).gcTime).toBeUndefined();
    expect(client.getQueryDefaults(['benutzer']).gcTime).toBeUndefined();
  });

  it('setzt nichts, wenn eigene defaultOptions übergeben werden (Testclient)', () => {
    const client = erzeugeQueryClient({ queries: { gcTime: 0 } });
    expect(client.getQueryDefaults(einsatzKeys.personen(7)).gcTime).toBeUndefined();
  });
});

describe('erzeugeQueryClient — Rechteentzug räumt das Lagebild (LFH-723, design.md D6)', () => {
  const verboten = () => Promise.reject(new ApiError(403, 'Kein Zugriff'));

  function beobachten(client: QueryClient, queryKey: readonly unknown[], queryFn: () => unknown) {
    const beobachter = new QueryObserver(client, { queryKey, queryFn, retry: false });
    return beobachter.subscribe(() => {});
  }

  it('räumt bei 403 auf den Einsatz alle Daten dieses Einsatzes, andere bleiben', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false } });
    client.setQueryData(einsatzKeys.personen(7), [{ id: 1 }]);
    client.setQueryData(einsatzKeys.etbZaehler(7, {}), { anzahl: 3 });
    client.setQueryData(einsatzKeys.personen(8), [{ id: 2 }]);
    client.setQueryData(einsatzKeys.einsatz(7), { id: 7 });
    await client
      .fetchQuery({ queryKey: einsatzKeys.einsatz(7), queryFn: verboten })
      .catch(() => {});
    expect(client.getQueryData(einsatzKeys.personen(7))).toBeUndefined();
    expect(client.getQueryData(einsatzKeys.etbZaehler(7, {}))).toBeUndefined();
    expect(client.getQueryData(einsatzKeys.einsatz(7))).toBeUndefined();
    expect(client.getQueryData(einsatzKeys.personen(8))).toEqual([{ id: 2 }]);
  });

  it('räumt bei 404 auf den Einsatz ebenso', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false } });
    client.setQueryData(einsatzKeys.personen(7), [{ id: 1 }]);
    await client
      .fetchQuery({
        queryKey: einsatzKeys.einsatz(7),
        queryFn: () => Promise.reject(new ApiError(404, 'weg')),
      })
      .catch(() => {});
    expect(client.getQueryData(einsatzKeys.personen(7))).toBeUndefined();
  });

  it('räumt bei 403 auf ein Modul nur dessen Prefix in diesem Einsatz', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false } });
    client.setQueryData(einsatzKeys.personen(7), [{ id: 1 }]);
    client.setQueryData(einsatzKeys.etbZaehler(7, {}), { anzahl: 3 });
    client.setQueryData(einsatzKeys.personen(8), [{ id: 2 }]);
    await client
      .fetchQuery({ queryKey: einsatzKeys.personen(7), queryFn: verboten })
      .catch(() => {});
    expect(client.getQueryData(einsatzKeys.personen(7))).toBeUndefined();
    expect(client.getQueryData(einsatzKeys.etbZaehler(7, {}))).toEqual({ anzahl: 3 });
    expect(client.getQueryData(einsatzKeys.personen(8))).toEqual([{ id: 2 }]);
  });

  it.each([
    ['auf den Einsatz', einsatzKeys.einsatz(7), false],
    ['auf das Wetter', einsatzKeys.wetter(7), false],
    ['auf ein anderes Modul', einsatzKeys.personen(7), true],
  ])(
    '403 %s räumt gemerkte Unwetterwarnungen nur, wenn es sie betrifft',
    async (_, queryKey, isGemerkt) => {
      const client = erzeugeQueryClient({ queries: { retry: false } });
      const gesehen = {
        stufe: 'schwer' as const,
        gesehenAt: Date.now(),
        gerufenUm: 1,
        quittiertUm: 2,
      };
      const voll = { ...gesehen, warnungen: [{ ereignis: 'GEWITTER' }] };
      for (const einsatz of [7, 8]) speichereGedaechtnis(31, einsatz, { g: voll });
      await client.fetchQuery({ queryKey, queryFn: verboten }).catch(() => {});
      expect(ladeGedaechtnis(31, 7)).toEqual({ g: isGemerkt ? voll : gesehen });
      expect(ladeGedaechtnis(31, 8)).toEqual({ g: voll });
    },
  );

  it('läuft bei zwei beobachteten Queries desselben Prefix nicht in eine Abrufschleife', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false } });
    const liste = vi.fn(verboten);
    const zaehler = vi.fn(verboten);
    client.setQueryData(einsatzKeys.etbListe(7, {}), { pages: [], pageParams: [] });
    client.setQueryData(einsatzKeys.etbZaehler(7, {}), { anzahl: 3 });
    // Das Einhängen ruft beide je einmal ab (Daten ohne staleTime sind veraltet); beide
    // scheitern mit 403. Danach muss Ruhe sein — ein Räumen, das beobachtete Geschwister
    // entfernte, ließe sie sich gegenseitig neu anstoßen.
    const ab1 = beobachten(client, einsatzKeys.etbListe(7, {}), liste);
    const ab2 = beobachten(client, einsatzKeys.etbZaehler(7, {}), zaehler);
    await new Promise((r) => setTimeout(r, 100));
    expect(liste).toHaveBeenCalledTimes(1);
    expect(zaehler).toHaveBeenCalledTimes(1);
    // Beide stehen ohne Daten im Fehlerzustand — die Seite zeigt ihren Fehlerzweig statt
    // „Stand veraltet" mit dem alten Stand.
    for (const key of [einsatzKeys.etbListe(7, {}), einsatzKeys.etbZaehler(7, {})]) {
      const zustand = client.getQueryState(key);
      expect(zustand?.status).toBe('error');
      expect(zustand?.data).toBeUndefined();
    }
    ab1();
    ab2();
  });

  it('hält einen geleerten Bereich von der Platte fern, bis er wieder erfolgreich lädt', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false } });
    const filter = lagebildDehydrierOptionen(client).shouldDehydrateQuery!;
    client.setQueryData(einsatzKeys.personen(7), [{ id: 1 }]);
    await client
      .fetchQuery({ queryKey: einsatzKeys.personen(7), queryFn: verboten })
      .catch(() => {});
    client.setQueryData(einsatzKeys.personen(7), [{ id: 9 }]);
    const query = () => client.getQueryCache().find({ queryKey: einsatzKeys.personen(7) })!;
    expect(filter(query())).toBe(false);
    await client.fetchQuery({
      queryKey: einsatzKeys.personen(7),
      queryFn: async () => [{ id: 3 }],
    });
    expect(filter(query())).toBe(true);
  });

  it('räumt bei 401 nichts — der Sitzungsablauf geht über die Sitzungswache', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false } });
    client.setQueryData(einsatzKeys.personen(7), [{ id: 1 }]);
    await client
      .fetchQuery({
        queryKey: einsatzKeys.einsatz(7),
        queryFn: () => Promise.reject(new ApiError(401, 'weg')),
      })
      .catch(() => {});
    expect(client.getQueryData(einsatzKeys.personen(7))).toEqual([{ id: 1 }]);
  });

  it('räumt bei einem Netzfehler nichts', async () => {
    const client = erzeugeQueryClient({ queries: { retry: false } });
    client.setQueryData(einsatzKeys.personen(7), [{ id: 1 }]);
    await client
      .fetchQuery({
        queryKey: einsatzKeys.personen(7),
        queryFn: () => Promise.reject(new NetzFehler()),
      })
      .catch(() => {});
    expect(client.getQueryData(einsatzKeys.personen(7))).toEqual([{ id: 1 }]);
  });
});

describe('erzeugeQueryClient — Object-URLs der HEIC-Vorschau (LFH-759)', () => {
  it('gibt beide URLs frei, sobald die Query den Cache verlässt (auch beim Abmelden)', () => {
    const freigeben = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const client = erzeugeQueryClient();
    client.setQueryData(einsatzKeys.anhangHeicVorschau(7, '/a/1'), {
      klein: 'blob:klein-1',
      gross: 'blob:gross-1',
    });
    client.setQueryData(einsatzKeys.etb(7), []);
    client.clear();
    expect(freigeben).toHaveBeenCalledWith('blob:klein-1');
    expect(freigeben).toHaveBeenCalledWith('blob:gross-1');
    expect(freigeben).toHaveBeenCalledTimes(2);
    freigeben.mockRestore();
  });
});

describe('erzeugeQueryClient — Object-URLs bei Datenwechsel (LFH-759)', () => {
  it('gibt die alten URLs frei, wenn die Daten wechseln, und jede nur einmal', () => {
    const freigeben = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const client = erzeugeQueryClient();
    const key = einsatzKeys.anhangHeicVorschau(7, '/a/1');
    client.setQueryData(key, { klein: 'blob:k1', gross: 'blob:g1' });
    // Rechteentzug setzt die Daten einer beobachteten Query auf undefined.
    client.getQueryCache().find({ queryKey: key })!.setState({ data: undefined });
    expect(freigeben.mock.calls.flat()).toEqual(['blob:k1', 'blob:g1']);
    client.setQueryData(key, { klein: 'blob:k2', gross: 'blob:g2' });
    client.setQueryData(key, { fehler: true });
    client.clear();
    expect(freigeben.mock.calls.flat()).toEqual(['blob:k1', 'blob:g1', 'blob:k2', 'blob:g2']);
    freigeben.mockRestore();
  });
});

describe('erzeugeQueryClient — Object-URL des UHS-Plans (LFH-999)', () => {
  it('gibt die URL frei, wenn der Plan wechselt oder den Cache verlässt', () => {
    const freigeben = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const client = erzeugeQueryClient();
    client.setQueryData(einsatzKeys.uhsPlanBild(7, 2, 'a'), 'blob:plan-a');
    client.setQueryData(einsatzKeys.uhsPlanBild(7, 2, 'a'), 'blob:plan-a2');
    expect(freigeben.mock.calls.flat()).toEqual(['blob:plan-a']);
    client.setQueryData(einsatzKeys.uhsPlanBild(7, 2, 'b'), 'blob:plan-b');
    client.clear();
    expect(freigeben.mock.calls.flat()).toEqual(['blob:plan-a', 'blob:plan-a2', 'blob:plan-b']);
    freigeben.mockRestore();
  });
});

describe('erzeugeQueryClient — Mutationen pausieren nie (LLH-1950)', () => {
  /** Führt eine Mutation ohne Netz aus und gibt ihren Zustand zurück, sobald sie steht. */
  async function ohneNetz(client: QueryClient, optionen: { networkMode?: 'online' } = {}) {
    const mutationFn = vi.fn().mockRejectedValue(new NetzFehler());
    onlineManager.setOnline(false);
    try {
      const mutation = client.getMutationCache().build(client, { mutationFn, ...optionen });
      void mutation.execute(undefined).catch(() => {});
      await new Promise((r) => setTimeout(r, 0));
      return { mutationFn, state: mutation.state };
    } finally {
      onlineManager.setOnline(true);
    }
  }

  it('ruft die mutationFn ohne Netz sofort auf (Prod-Vorgaben)', async () => {
    const { mutationFn, state } = await ohneNetz(erzeugeQueryClient());
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(state.isPaused).toBe(false);
    expect(state.status).toBe('error');
  });

  it('ruft die mutationFn ohne Netz sofort auf, auch mit eigenen Mutations-Vorgaben', async () => {
    const { mutationFn, state } = await ohneNetz(
      erzeugeQueryClient({ mutations: { retry: false } }),
    );
    expect(mutationFn).toHaveBeenCalledTimes(1);
    expect(state.isPaused).toBe(false);
    expect(state.status).toBe('error');
  });

  it('lässt ein ausdrückliches networkMode an der Mutation stehen', async () => {
    const { mutationFn, state } = await ohneNetz(erzeugeQueryClient(), { networkMode: 'online' });
    expect(mutationFn).not.toHaveBeenCalled();
    expect(state.isPaused).toBe(true);
  });
});

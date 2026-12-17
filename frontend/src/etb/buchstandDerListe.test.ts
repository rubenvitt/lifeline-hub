import { QueryClient } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import type { EtbLesemarke } from '../api/types';
import {
  buchstandDerSeiten,
  lesemarkeVorAbruf,
  seiteMitStand,
  teilenMitStaenden,
  type Seitenstaende,
} from './buchstandDerListe';

/** Höchststand des Buchs, den die geladene Liste kennen kann (LLH-2518). */

function marke(hoechste: number | null): EtbLesemarke {
  return {
    neue_anzahl: 0,
    hoechste_lfd_nr: hoechste,
    gesichtet_lfd_nr: null,
    gesichtet_at: null,
  } as EtbLesemarke;
}

function offen<T>() {
  let erfuellen!: (wert: T) => void;
  const versprechen = new Promise<T>((r) => (erfuellen = r));
  return { versprechen, erfuellen };
}

const LESEMARKE = ['etb', 7, 'lesemarke'];
const LISTE = ['etb', 7, { ordnung: 'zeit' }];

let qc: QueryClient;
afterEach(() => qc?.clear());

function neuerClient() {
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  return qc;
}

describe('buchstandDerSeiten', () => {
  it('ist das Kleinste über die Seiten', () => {
    const staende: Seitenstaende = new WeakMap();
    const a: number[] = [];
    const b: number[] = [];
    staende.set(a, 12);
    staende.set(b, 9);
    expect(buchstandDerSeiten([a, b], staende)).toBe(9);
  });

  it('ist unbekannt, sobald eine Seite keinen Stand trägt', () => {
    const staende: Seitenstaende = new WeakMap();
    const a: number[] = [];
    staende.set(a, 12);
    expect(buchstandDerSeiten([a, []], staende)).toBeUndefined();
    expect(buchstandDerSeiten([], staende)).toBeUndefined();
    expect(buchstandDerSeiten(undefined, staende)).toBeUndefined();
  });

  it('ist null, wenn das Buch beim Abruf einer Seite leer war', () => {
    const staende: Seitenstaende = new WeakMap();
    const a: number[] = [];
    const b: number[] = [];
    staende.set(a, null);
    staende.set(b, 4);
    expect(buchstandDerSeiten([a, b], staende)).toBeNull();
  });
});

describe('teilenMitStaenden', () => {
  it('gibt den neuen Stand an eine gleich gebliebene Seite weiter, die der Cache behält', () => {
    const staende: Seitenstaende = new WeakMap();
    const teilen = teilenMitStaenden(staende);
    const alt = { pages: [[{ id: 1 }], [{ id: 2 }]], pageParams: [undefined, 1] };
    staende.set(alt.pages[0], 5);
    staende.set(alt.pages[1], 5);
    // Neu gelesen: Seite 1 gleich, Seite 2 mit einem weiteren Eintrag.
    const neu = { pages: [[{ id: 1 }], [{ id: 2 }, { id: 3 }]], pageParams: [undefined, 1] };
    staende.set(neu.pages[0], 8);
    staende.set(neu.pages[1], 8);
    const geteilt = teilen(alt, neu) as typeof alt;
    expect(geteilt.pages[0]).toBe(alt.pages[0]);
    expect(buchstandDerSeiten(geteilt.pages, staende)).toBe(8);
  });
});

describe('lesemarkeVorAbruf', () => {
  it('nimmt eine gültige Lesemarke aus dem Cache, ohne neu zu lesen', async () => {
    neuerClient().setQueryData(LESEMARKE, marke(4));
    let gelesen = 0;
    const m = await lesemarkeVorAbruf(qc, LESEMARKE, async () => {
      gelesen += 1;
      return marke(99);
    });
    expect(m?.hoechste_lfd_nr).toBe(4);
    expect(gelesen).toBe(0);
  });

  it('wartet auf die Lesemarke, die dasselbe Ereignis verworfen hat', async () => {
    neuerClient().setQueryData(LESEMARKE, marke(4));
    await qc.invalidateQueries({ queryKey: LESEMARKE });
    const m = await lesemarkeVorAbruf(qc, LESEMARKE, async () => marke(5));
    expect(m?.hoechste_lfd_nr).toBe(5);
  });

  it('schließt sich dem Neulesen an, das einen eben begonnenen Abruf abbricht', async () => {
    neuerClient().setQueryData(LESEMARKE, marke(4));
    const erster = offen<EtbLesemarke>();
    const zweiter = offen<EtbLesemarke>();
    const antworten = [erster.versprechen, zweiter.versprechen];
    const laden = () => antworten.shift()!;
    // Die Seite des Abrufs fragt zuerst (Lesemarke ungültig, noch nicht neu gelesen) …
    qc.getQueryCache().find({ queryKey: LESEMARKE })!.invalidate();
    const vorAbruf = lesemarkeVorAbruf(qc, LESEMARKE, laden);
    // … dann liest das Ereignis die Lesemarke neu und bricht den ersten Abruf ab.
    qc.getQueryCache()
      .find({ queryKey: LESEMARKE })!
      .fetch({ queryKey: LESEMARKE, queryFn: laden }, { cancelRefetch: true })
      .catch(() => undefined);
    erster.erfuellen(marke(5));
    zweiter.erfuellen(marke(6));
    expect((await vorAbruf)?.hoechste_lfd_nr).toBe(6);
  });

  it('nimmt ohne Lesemarke-Antwort den gespeicherten Stand', async () => {
    neuerClient().setQueryData(LESEMARKE, marke(4));
    await qc.invalidateQueries({ queryKey: LESEMARKE });
    const m = await lesemarkeVorAbruf(qc, LESEMARKE, () => Promise.reject(new Error('503')));
    expect(m?.hoechste_lfd_nr).toBe(4);
  });
});

/*
 * Das Fehlerbild des Tickets: Die Liste wird gelesen, danach wird Nachtrag 3 committet, danach
 * kommt die Lesemarke mit ihm an — vor der Liste. Der Höchststand der Liste ist der von vor ihrem
 * Abruf (2), nicht der der Lesemarke (3): sonst läge Nr. 3 beim nächsten Abruf nicht über dem
 * Höchststand, und der Hinweis „Nachtrag weiter oben“ fehlte.
 */
describe('Ankunft Liste → Commit → Lesemarke', () => {
  it('trägt die Seite den Stand von vor ihrem Abruf', async () => {
    neuerClient().setQueryData(LESEMARKE, marke(2));
    const staende: Seitenstaende = new WeakMap();
    const buch = [2, 1];
    let liste = offen<number[]>();
    const lesen = () => {
      const gelesen = [...buch];
      liste = offen<number[]>();
      return { gelesen, antwort: liste.versprechen };
    };
    const abfrage = () =>
      qc.fetchInfiniteQuery({
        queryKey: LISTE,
        initialPageParam: 0,
        getNextPageParam: () => undefined,
        structuralSharing: teilenMitStaenden(staende),
        staleTime: 0,
        queryFn: () =>
          seiteMitStand(
            staende,
            () => lesemarkeVorAbruf(qc, LESEMARKE, async () => marke(Math.max(...buch))),
            async () => {
              const { gelesen, antwort } = lesen();
              await antwort;
              return gelesen;
            },
          ),
      });

    const erster = abfrage();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    // Nach dem Lesen der Liste: Nachtrag 3 wird committet, die Lesemarke kommt mit ihm an.
    buch.unshift(3);
    qc.setQueryData(LESEMARKE, marke(3));
    liste.erfuellen([]);
    const daten = await erster;
    expect(daten.pages[0]).toEqual([2, 1]);
    expect(buchstandDerSeiten(daten.pages, staende)).toBe(2);

    // Der nächste Abruf bringt Nr. 3 und hebt den Höchststand.
    const zweiter = abfrage();
    await new Promise((r) => setTimeout(r, 0));
    liste.erfuellen([]);
    const danach = await zweiter;
    expect(danach.pages[0]).toEqual([3, 2, 1]);
    expect(buchstandDerSeiten(danach.pages, staende)).toBe(3);
  });
});

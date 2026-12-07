import { afterEach, describe, expect, it } from 'vitest';
import { QueryClient, dehydrate } from '@tanstack/react-query';
import type { PersistedClient } from '@tanstack/query-persist-client-core';
import { ApiError, NetzFehler } from '../api/client';
import { erzeugeQueryClient } from '../api/queryClient';
import type { BenutzerAnzeige, MeAntwort } from '../api/types';
import { merkeGeraet } from '../geraet/geraetMarke';
import { einsatzKeys, globalKeys } from '../api/queryKeys';
import {
  LAGEBILD_DB,
  lagebildAnlegen,
  lagebildLesen,
  lagebildLoeschenPlatte,
} from './lagebildSpeicher';
import {
  lagebildAnmelden,
  lagebildBeenden,
  lagebildKennungNachtragen,
  lagebildLoeschen,
  lagebildStarten,
  lagebildUnterbrechen,
} from './lagebildSitzung';
import { HOECHSTLIEGEZEIT_MS } from './lagebildStart';
import { nichtGeladen } from './lagebildKuerzung';
import { rohLesen } from '../test/rohIdb';
import { queueAlleLaden, queueEinreihen, queueLeerenFuerTests } from './queue';

const A = { id: 7, benutzername: 'a', anzeigename: 'A' } as BenutzerAnzeige;
const B = { id: 8, benutzername: 'b', anzeigename: 'B' } as BenutzerAnzeige;
const DROSSEL = 20;
const warte = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wartet, bis der gedrosselte Persister den Stand geschrieben hat. */
async function warteAufGeschrieben(pruefen: (anzahl: number) => boolean) {
  for (let i = 0; i < 50; i++) {
    const satz = await lagebildLesen();
    if (satz && pruefen(satz.client.clientState.queries.length)) return satz;
    await warte(DROSSEL);
  }
  throw new Error('nicht geschrieben');
}

const clients: QueryClient[] = [];
function neuerClient() {
  const qc = new QueryClient();
  clients.push(qc);
  return qc;
}

afterEach(async () => {
  for (const qc of clients.splice(0)) await lagebildBeenden(qc);
  await lagebildLoeschenPlatte();
});

describe('Lagebild-Sitzung', () => {
  it('schreibt nach dem Start mit Serverbestätigung die Allowlist und nur sie', async () => {
    const qc = neuerClient();
    expect(await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL })).toBe(A);
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    qc.setQueryData(einsatzKeys.chatNachrichten(3), [{ id: 2 }]);
    const satz = await warteAufGeschrieben((n) => n > 0);
    expect(satz.benutzer).toEqual(A);
    expect(satz.client.clientState.queries.map((q) => q.queryKey)).toEqual([
      einsatzKeys.personen(3),
    ]);
  });

  it('schreibt auch, was schon VOR dem Abonnieren im Cache lag', async () => {
    // Serverbestätigt hängen die Seiten ihre Abfragen ein, während die Wiederherstellung noch
    // läuft — sind sie fertig, bevor das Abonnement steht, kommt kein Cache-Ereignis mehr
    // (gemessen an der Lagekarte im e2e: der Datensatz blieb leer).
    const qc = neuerClient();
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    const satz = await warteAufGeschrieben((n) => n > 0);
    expect(satz.client.clientState.queries.map((q) => q.queryKey)).toEqual([
      einsatzKeys.personen(3),
    ]);
  });

  /** Legt einen Datensatz des Benutzers A mit den gegebenen Ständen an. */
  async function vorratAnlegen(fuellen: (qc: QueryClient) => void) {
    const quelle = new QueryClient();
    fuellen(quelle);
    await lagebildAnlegen({
      benutzer: A,
      bestaetigtAt: Date.now(),
      buster: __APP_VERSION__,
      client: { timestamp: Date.now(), buster: __APP_VERSION__, clientState: dehydrate(quelle) },
    });
  }

  const plattenKeys = async () =>
    ((await lagebildLesen())?.client.clientState.queries ?? []).map((q) => q.queryKey);

  describe('serverbestätigt: kein Hydrieren, der Vorrat wird beim Speichern zusammengeführt', () => {
    // Gemessen in der CI (PR #175): nach einem Neuladen legte die Wiederherstellung den älteren
    // ETB-Stand in den Speicher, die Deeplink-Logik (`?eintrag=`) las „Daten da" als „geladen",
    // fand den neuen Eintrag nicht und räumte den Parameter — und die Personenkarte baute sich
    // nie auf. Online ist der Server die Wahrheit; der Vorrat wird nur offline gebraucht.

    it('legt beim Start nichts in den Speicher', async () => {
      await vorratAnlegen((q) => q.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]));
      const qc = neuerClient();
      expect(await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL })).toBe(A);
      expect(qc.getQueryCache().getAll()).toHaveLength(0);
    });

    it('führt Vorrat und Live-Stand zusammen, der Live-Stand gewinnt', async () => {
      await vorratAnlegen((q) => {
        q.setQueryData(einsatzKeys.personen(3), [{ id: 1, name: 'alt' }]);
        q.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
      });
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      await qc.fetchQuery({
        queryKey: einsatzKeys.personen(3),
        queryFn: async () => [{ id: 1, name: 'neu' }],
      });
      await qc.fetchQuery({ queryKey: einsatzKeys.etbZaehler(3, {}), queryFn: async () => 7 });
      const satz = await warteAufGeschrieben((n) => n >= 3);
      const personen = satz.client.clientState.queries.filter(
        (q) => q.queryKey[0] === 'einsatz-personen',
      );
      expect(personen).toHaveLength(1);
      expect(personen[0].state.data).toEqual([expect.objectContaining({ id: 1, name: 'neu' })]);
      expect(await plattenKeys()).toEqual(
        expect.arrayContaining([
          einsatzKeys.personen(3),
          einsatzKeys.einheiten(3),
          einsatzKeys.etbZaehler(3, {}),
        ]),
      );
    });

    it('nimmt einen per 403/404 entzogenen Bereich auch aus dem Vorrat', async () => {
      await vorratAnlegen((q) => {
        q.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
        q.setQueryData(einsatzKeys.einsatz(4), { id: 4 });
        q.setQueryData(einsatzKeys.etbZaehler(4, {}), 2);
        q.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
      });
      const qc = erzeugeQueryClient({ queries: { retry: false } });
      clients.push(qc);
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      await qc
        .fetchQuery({
          queryKey: einsatzKeys.personen(3),
          queryFn: () => Promise.reject(new ApiError(403, 'Kein Zugriff')),
        })
        .catch(() => {});
      await qc
        .fetchQuery({
          queryKey: einsatzKeys.einsatz(4),
          queryFn: () => Promise.reject(new ApiError(404, 'weg')),
        })
        .catch(() => {});
      await expect
        .poll(plattenKeys, { timeout: 2000, interval: DROSSEL })
        .not.toContainEqual(einsatzKeys.einsatz(4));
      const keys = await plattenKeys();
      expect(keys).not.toContainEqual(einsatzKeys.personen(3));
      expect(keys).not.toContainEqual(einsatzKeys.etbZaehler(4, {}));
      expect(keys).toContainEqual(einsatzKeys.einheiten(3));
    });

    it('nimmt nach einer Schwärzung zwischen zwei Sitzungen den Einsatz aus dem Vorrat (LFH-996)', async () => {
      await vorratAnlegen((q) => {
        q.setQueryData(einsatzKeys.einsatz(4), { id: 4 });
        q.setQueryData(einsatzKeys.personen(4), [{ id: 1, name: 'Muster' }]);
        q.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
      });
      await warte(5);
      const qc = erzeugeQueryClient({ queries: { retry: false } });
      clients.push(qc);
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      await qc.fetchQuery({
        queryKey: globalKeys.einsaetze(),
        queryFn: async () => [{ id: 4, teilschwaerzungen: 1 }, { id: 3 }],
      });
      await expect
        .poll(plattenKeys, { timeout: 2000, interval: DROSSEL })
        .toContainEqual(globalKeys.einsaetze());
      const keys = await plattenKeys();
      expect(keys).not.toContainEqual(einsatzKeys.personen(4));
      expect(keys).not.toContainEqual(einsatzKeys.einsatz(4));
      expect(keys).toContainEqual(einsatzKeys.einheiten(3));
    });

    it('nimmt einen aus der Einsatzliste verschwundenen Einsatz aus dem Vorrat (LFH-996)', async () => {
      await vorratAnlegen((q) => {
        q.setQueryData(globalKeys.einsaetze(), [{ id: 4 }, { id: 3 }]);
        q.setQueryData(einsatzKeys.personen(4), [{ id: 1 }]);
        q.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
      });
      const qc = erzeugeQueryClient({ queries: { retry: false } });
      clients.push(qc);
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      await qc.fetchQuery({ queryKey: globalKeys.einsaetze(), queryFn: async () => [{ id: 3 }] });
      await expect
        .poll(plattenKeys, { timeout: 2000, interval: DROSSEL })
        .not.toContainEqual(einsatzKeys.personen(4));
      expect(await plattenKeys()).toContainEqual(einsatzKeys.einheiten(3));
    });

    it('holt einen live überdeckten Vorrat-Stand nicht zurück (LFH-939)', async () => {
      await vorratAnlegen((q) => {
        q.setQueryData(einsatzKeys.personen(3), [{ id: 1, name: 'alt' }]);
        q.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
      });
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      await qc.fetchQuery({
        queryKey: einsatzKeys.personen(3),
        queryFn: async () => [{ id: 1, name: 'neu' }],
      });
      const personenAufPlatte = async () =>
        (await lagebildLesen())?.client.clientState.queries.find(
          (q) => q.queryKey[0] === 'einsatz-personen',
        )?.state.data;
      await expect
        .poll(personenAufPlatte, { timeout: 2000, interval: DROSSEL })
        .toEqual([expect.objectContaining({ id: 1, name: 'neu' })]);
      // Die Live-Query verlässt den Cache: der ältere Vorrat-Stand kommt nicht wieder.
      qc.removeQueries({ queryKey: einsatzKeys.personen(3) });
      qc.setQueryData(einsatzKeys.abschnitte(3), [{ id: 9 }]);
      await expect
        .poll(plattenKeys, { timeout: 2000, interval: DROSSEL })
        .toContainEqual(einsatzKeys.abschnitte(3));
      const keys = await plattenKeys();
      expect(keys).not.toContainEqual(einsatzKeys.personen(3));
      expect(keys).toContainEqual(einsatzKeys.einheiten(3));
    });

    it('behält bei erneuter Anmeldung derselben Person den Vorrat', async () => {
      await vorratAnlegen((q) => q.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]));
      const qc = neuerClient();
      await lagebildAnmelden(qc, A, { drosselMs: DROSSEL });
      qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
      await warteAufGeschrieben((n) => n >= 2);
      expect(await plattenKeys()).toEqual(
        expect.arrayContaining([einsatzKeys.einheiten(3), einsatzKeys.personen(3)]),
      );
    });
  });

  describe('Betroffene ohne Freitexte auf der Platte (LFH-1095)', () => {
    const VOLL = {
      id: 1,
      name: 'Muster',
      aktuelle_sichtung: 'sk2',
      aktuelle_uhs_id: 5,
      herkunft_adresse: 'Hauptstraße 1',
      melder_kontakt: '0170 4711',
      notiz: 'Diabetikerin',
      zustand: 'unterkühlt',
      antreff_ort: 'Keller',
      antreff_lat: 53.07,
      antreff_lon: 8.8,
    };
    const FREITEXTE = ['Hauptstraße', '0170 4711', 'Diabetikerin', 'unterkühlt', 'Keller', '53.07'];

    /** Die Platte, roh gelesen (eigene Verbindung, `test/rohIdb.ts`). */
    const roh = async () => JSON.stringify(await rohLesen(LAGEBILD_DB, 'stand'));

    it('schreibt die Personenliste ohne Freitexte, der Live-Cache bleibt voll', async () => {
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      qc.setQueryData(einsatzKeys.personen(3), [VOLL]);
      await warteAufGeschrieben((n) => n > 0);
      const platte = await roh();
      expect(platte).toContain('Muster');
      expect(platte).toContain('sk2');
      for (const wert of FREITEXTE) expect(platte).not.toContain(wert);
      expect(qc.getQueryData(einsatzKeys.personen(3))).toEqual([VOLL]);
    });

    it('kürzt einen alten Vollstand beim Wiederherstellen und beim nächsten Speichern', async () => {
      await vorratAnlegen((q) => q.setQueryData(einsatzKeys.personen(3), [VOLL]));
      expect(await roh()).toContain('Diabetikerin');
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'netzfehler' }, { drosselMs: DROSSEL });
      const [p] = qc.getQueryData<Record<string, unknown>[]>(einsatzKeys.personen(3))!;
      expect(p).toMatchObject({ id: 1, name: 'Muster', aktuelle_sichtung: 'sk2' });
      expect(p).not.toHaveProperty('notiz');
      expect(nichtGeladen(p, 'notiz')).toBe(true);
      qc.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
      await warteAufGeschrieben((n) => n >= 2);
      for (const wert of FREITEXTE) expect(await roh()).not.toContain(wert);
    });

    it('schreibt einen alten Vollstand schon beim Start mit Server gekürzt zurück', async () => {
      // `lagebildStarten` legt den Datensatz mit dem Vorrat neu an, BEVOR der Persister läuft.
      await vorratAnlegen((q) => q.setQueryData(einsatzKeys.personen(4), [VOLL]));
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: 60_000 });
      const platte = await roh();
      expect(platte).toContain('Muster');
      for (const wert of FREITEXTE) expect(platte).not.toContain(wert);
    });

    it('kürzt auch einen Vorrat, den die serverbestätigte Sitzung nur weiterträgt', async () => {
      await vorratAnlegen((q) => q.setQueryData(einsatzKeys.personen(4), [VOLL]));
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      qc.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
      await warteAufGeschrieben((n) => n >= 2);
      expect(await plattenKeys()).toContainEqual(einsatzKeys.personen(4));
      for (const wert of FREITEXTE) expect(await roh()).not.toContain(wert);
    });
  });

  it('hält den letzten Stand, wenn ein Abruf an der Leitung scheitert', async () => {
    // Fällt der Server im laufenden Tab weg, stehen die Queries nach den Wiederholungen auf
    // `error` — MIT ihren Daten. Ein Filter „nur success" nähme sie bei der nächsten
    // Speicherung von der Platte, und genau das Neuladen danach fände nichts.
    const qc = erzeugeQueryClient({ queries: { retry: false } });
    clients.push(qc);
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    await qc.fetchQuery({ queryKey: einsatzKeys.personen(3), queryFn: async () => [{ id: 1 }] });
    await warteAufGeschrieben((n) => n > 0);
    await qc
      .fetchQuery({
        queryKey: einsatzKeys.personen(3),
        queryFn: () => Promise.reject(new NetzFehler()),
        staleTime: 0,
      })
      .catch(() => {});
    expect(qc.getQueryState(einsatzKeys.personen(3))?.status).toBe('error');
    qc.setQueryData(einsatzKeys.einheiten(3), []);
    await warteAufGeschrieben((n) => n >= 2);
    expect(await plattenKeys()).toContainEqual(einsatzKeys.personen(3));
    await lagebildBeenden(qc);

    // Und die Wiederherstellung ohne Netz bringt ihn als Stand, nicht als Fehler.
    const offline = neuerClient();
    await lagebildStarten(offline, { art: 'netzfehler' });
    expect(offline.getQueryState(einsatzKeys.personen(3))?.status).toBe('success');
    expect(offline.getQueryData(einsatzKeys.personen(3))).toEqual([
      expect.objectContaining({ id: 1 }),
    ]);
  });

  it('überdeckt ohne Netz einen jüngeren Fehler nicht mit dem vorgehaltenen Stand', async () => {
    // Die Query steht im Cache schon auf `error`, ohne Daten. `hydrate` übernähme den älteren
    // Stand, weil 0 < dataUpdatedAt, und die Seite zeigte ihn als Erfolg statt ihres Fehlers.
    await vorratAnlegen((q) => q.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]));
    const qc = erzeugeQueryClient({ queries: { retry: false } });
    clients.push(qc);
    await qc
      .fetchQuery({
        queryKey: einsatzKeys.personen(3),
        queryFn: () => Promise.reject(new ApiError(503, 'weg')),
      })
      .catch(() => {});
    await lagebildStarten(qc, { art: 'netzfehler' }, { drosselMs: DROSSEL });
    expect(qc.getQueryState(einsatzKeys.personen(3))?.status).toBe('error');
    expect(qc.getQueryData(einsatzKeys.personen(3))).toBeUndefined();
  });

  it('stellt einen Einzelstand älter als 24 h nicht wieder her', async () => {
    const quelle = new QueryClient();
    quelle.setQueryData(einsatzKeys.personen(3), [{ id: 1 }], {
      updatedAt: Date.now() - HOECHSTLIEGEZEIT_MS - 1,
    });
    quelle.setQueryData(einsatzKeys.einheiten(3), [{ id: 5 }]);
    await lagebildAnlegen({
      benutzer: A,
      bestaetigtAt: Date.now(),
      buster: __APP_VERSION__,
      client: { timestamp: Date.now(), buster: __APP_VERSION__, clientState: dehydrate(quelle) },
    });
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'netzfehler' });
    expect(qc.getQueryData(einsatzKeys.personen(3))).toBeUndefined();
    expect(qc.getQueryData(einsatzKeys.einheiten(3))).toEqual([{ id: 5 }]);
  });

  it('meldet ohne Serverbestätigung niemanden an, wenn der Stand nicht lesbar ist', async () => {
    // Review LFH-723 (Minor): scheitert die Wiederherstellung, ist der Datensatz weg — eine
    // Offline-Anmeldung ohne jeden Stand verspräche etwas, das nicht da ist.
    await lagebildAnlegen({
      benutzer: A,
      bestaetigtAt: Date.now(),
      buster: __APP_VERSION__,
      client: {
        timestamp: Date.now(),
        buster: __APP_VERSION__,
        clientState: { queries: 'kaputt' } as unknown as PersistedClient['clientState'],
      },
    });
    const qc = neuerClient();
    expect(await lagebildStarten(qc, { art: 'netzfehler' })).toBeNull();
    expect(await lagebildLesen()).toBeUndefined();
  });

  it('stellt den Stand nach einem Netzfehler als dieselbe Person wieder her', async () => {
    const erster = neuerClient();
    await lagebildStarten(erster, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    erster.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildBeenden(erster);

    const zweiter = neuerClient();
    expect(await lagebildStarten(zweiter, { art: 'netzfehler' }, { drosselMs: DROSSEL })).toEqual(
      A,
    );
    expect(zweiter.getQueryData(einsatzKeys.personen(3))).toEqual([
      expect.objectContaining({ id: 1 }),
    ]);
  });

  it('speicherung_laesst_daten_ueber_budget_draussen und stellt sie nicht wieder her (LLH-2130)', async () => {
    const MIB = 1024 * 1024;
    const fc = { type: 'FeatureCollection', features: [] };
    const erster = neuerClient();
    await lagebildStarten(erster, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    erster.setQueryData(einsatzKeys.fremdebenen(3), [
      { id: 1, data_size: 12 * MIB, created_at: '2026-11-25T10:00:00Z' },
      { id: 2, data_size: 6 * MIB, created_at: '2026-11-25T10:00:00Z' },
    ]);
    erster.setQueryData(einsatzKeys.fremdebeneDaten(3, 1), fc);
    erster.setQueryData(einsatzKeys.fremdebeneDaten(3, 2), fc);
    const satz = await warteAufGeschrieben((n) => n >= 2);
    expect(satz.client.clientState.queries.map((q) => q.queryKey)).toEqual([
      einsatzKeys.fremdebenen(3),
      einsatzKeys.fremdebeneDaten(3, 2),
    ]);
    await lagebildBeenden(erster);

    const zweiter = neuerClient();
    await lagebildStarten(zweiter, { art: 'netzfehler' }, { drosselMs: DROSSEL });
    expect(zweiter.getQueryData(einsatzKeys.fremdebeneDaten(3, 2))).toEqual(fc);
    expect(zweiter.getQueryData(einsatzKeys.fremdebeneDaten(3, 1))).toBeUndefined();
  });

  it('behält Fremdebenen-Daten aus dem Vorrat, wenn die Liste live kommt (LLH-2130)', async () => {
    const fc = { type: 'FeatureCollection', features: [] };
    const ebenen = [{ id: 2, data_size: 100, created_at: '2026-11-25T10:00:00Z' }];
    const erster = neuerClient();
    await lagebildStarten(erster, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    erster.setQueryData(einsatzKeys.fremdebenen(3), ebenen);
    erster.setQueryData(einsatzKeys.fremdebeneDaten(3, 2), fc);
    await warteAufGeschrieben((n) => n >= 2);
    await lagebildBeenden(erster);

    // Serverbestätigt: der Stand bleibt Vorrat, die Liste kommt live, die Daten nicht.
    const zweiter = neuerClient();
    await lagebildStarten(zweiter, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    zweiter.setQueryData(einsatzKeys.fremdebenen(3), ebenen);
    await warte(DROSSEL * 3);
    zweiter.setQueryData(einsatzKeys.betreuung(3), []);
    await warte(DROSSEL * 3);
    const satz = await warteAufGeschrieben((n) => n >= 2);
    expect(satz.client.clientState.queries.map((q) => q.queryKey)).toContainEqual(
      einsatzKeys.fremdebeneDaten(3, 2),
    );
  });

  it('stellt die Liste der Bereitstellungsräume und die Seite eines Raums ungekürzt wieder her, Verlauf und Dialogdaten nicht (LLH-1318, LLH-2492)', async () => {
    const raum = {
      id: 4,
      bezeichnung: 'BR Sportplatz',
      standort: 'Sportplatz Nord, Zufahrt Tor 2',
      notiz: 'Einweiser am Tor',
      status: 'aktiv',
    };
    const erster = neuerClient();
    await lagebildStarten(erster, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    erster.setQueryData(einsatzKeys.br(3), [raum]);
    erster.setQueryData(einsatzKeys.brDetail(3, 4), { ...raum, einheiten: [] });
    erster.setQueryData(einsatzKeys.brVerlauf(3, 4), [{ id: 1 }]);
    erster.setQueryData(einsatzKeys.brErwartet(3, 4), [{ id: 2 }]);
    erster.setQueryData(einsatzKeys.brStammTreffer(3, 4, 'hlf'), [{ id: 3 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildBeenden(erster);

    const zweiter = neuerClient();
    await lagebildStarten(zweiter, { art: 'netzfehler' }, { drosselMs: DROSSEL });
    expect(zweiter.getQueryData(einsatzKeys.br(3))).toEqual([raum]);
    expect(zweiter.getQueryData(einsatzKeys.brDetail(3, 4))).toEqual({ ...raum, einheiten: [] });
    expect(zweiter.getQueryData(einsatzKeys.brVerlauf(3, 4))).toBeUndefined();
    expect(zweiter.getQueryData(einsatzKeys.brErwartet(3, 4))).toBeUndefined();
    expect(zweiter.getQueryData(einsatzKeys.brStammTreffer(3, 4, 'hlf'))).toBeUndefined();
  });

  it('löscht bei einer Server-Ablehnung und stellt nichts wieder her', async () => {
    const erster = neuerClient();
    await lagebildStarten(erster, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    erster.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildBeenden(erster);

    const zweiter = neuerClient();
    expect(await lagebildStarten(zweiter, { art: 'abgelehnt' })).toBeNull();
    expect(zweiter.getQueryCache().getAll()).toHaveLength(0);
    expect(await lagebildLesen()).toBeUndefined();
  });

  it('stellt für einen anderen Benutzer nichts wieder her und ersetzt den Datensatz', async () => {
    const erster = neuerClient();
    await lagebildStarten(erster, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    erster.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildBeenden(erster);

    const zweiter = neuerClient();
    expect(await lagebildStarten(zweiter, { art: 'ok', benutzer: B })).toBe(B);
    expect(zweiter.getQueryCache().getAll()).toHaveLength(0);
    const satz = await lagebildLesen();
    expect(satz?.benutzer).toEqual(B);
    expect(satz?.client.clientState.queries).toEqual([]);
  });

  it('verwirft einen Stand, dessen letzte Bestätigung älter als 24 h ist', async () => {
    await lagebildAnlegen({
      benutzer: A,
      bestaetigtAt: Date.now() - HOECHSTLIEGEZEIT_MS - 1,
      buster: __APP_VERSION__,
      client: {
        timestamp: Date.now(),
        buster: __APP_VERSION__,
        clientState: { queries: [], mutations: [] },
      },
    });
    const qc = neuerClient();
    expect(await lagebildStarten(qc, { art: 'netzfehler' })).toBeNull();
    expect(await lagebildLesen()).toBeUndefined();
  });

  it('räumt beim Löschen Speicher und Platte und schreibt danach nichts mehr', async () => {
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    // Eine Änderung, deren gedrosselter Durchlauf noch aussteht:
    qc.setQueryData(einsatzKeys.einheiten(3), [{ id: 2 }]);
    await lagebildLoeschen(qc);
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
    await warte(DROSSEL * 4);
    expect(await lagebildLesen()).toBeUndefined();
    // Auch spätere Änderungen legen nichts wieder an.
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warte(DROSSEL * 4);
    expect(await lagebildLesen()).toBeUndefined();
  });

  it('Unterbrechung löscht die Platte, behält den Query-Cache und schreibt nichts mehr (LLH-1770)', async () => {
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildUnterbrechen(qc);
    expect(await lagebildLesen()).toBeUndefined();
    expect(qc.getQueryData(einsatzKeys.personen(3))).toEqual([{ id: 1 }]);
    qc.setQueryData(einsatzKeys.einheiten(3), [{ id: 2 }]);
    await warte(DROSSEL * 4);
    expect(await lagebildLesen()).toBeUndefined();
  });

  it('nach der Unterbrechung legt die Anmeldung derselben Person neu an und speichert wieder (LLH-1770)', async () => {
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildUnterbrechen(qc);
    await lagebildAnmelden(qc, A, { drosselMs: DROSSEL });
    expect(qc.getQueryData(einsatzKeys.personen(3))).toEqual([{ id: 1 }]);
    const satz = await warteAufGeschrieben((n) => n > 0);
    expect(satz.benutzer).toEqual(A);
  });

  it('lässt die Offline-Queue beim Löschen stehen', async () => {
    await queueLeerenFuerTests();
    await queueEinreihen(A.id, 3, { typ: 'meldung', inhalt: 'Beweis' } as Parameters<
      typeof queueEinreihen
    >[2]);
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'ok', benutzer: A });
    await lagebildLoeschen(qc);
    expect(await queueAlleLaden(A.id)).toHaveLength(1);
    await queueLeerenFuerTests();
  });

  it('räumt bei der Anmeldung eines anderen Benutzers den Stand des vorherigen', async () => {
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildAnmelden(qc, B, { drosselMs: DROSSEL });
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
    const satz = await lagebildLesen();
    expect(satz?.benutzer).toEqual(B);
    expect(satz?.client.clientState.queries).toEqual([]);
  });

  it('behält bei erneuter Anmeldung derselben Person Speicher und Platte', async () => {
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
    qc.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]);
    await warteAufGeschrieben((n) => n > 0);
    await lagebildAnmelden(qc, A, { drosselMs: DROSSEL });
    expect(qc.getQueryData(einsatzKeys.personen(3))).toEqual([{ id: 1 }]);
    expect((await lagebildLesen())?.client.clientState.queries).toHaveLength(1);
  });

  it('bewegt die Bestätigung mit einem Fetch-Erfolg, nicht mit setQueryData', async () => {
    const qc = neuerClient();
    await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL, jetzt: 1000 });
    expect((await lagebildLesen())?.bestaetigtAt).toBe(1000);
    qc.setQueryData(einsatzKeys.personen(3), []);
    await warte(DROSSEL * 3);
    expect((await lagebildLesen())?.bestaetigtAt).toBe(1000);
    await qc.fetchQuery({ queryKey: einsatzKeys.einheiten(3), queryFn: async () => [] });
    await warte(DROSSEL * 3);
    expect((await lagebildLesen())?.bestaetigtAt).toBeGreaterThan(1000);
  });

  describe('gekoppeltes Gerät (LLH-2493, ADR-0165): enger Stand seiner Ansicht', () => {
    const geraet = (ansicht: string, laeuftAbAt = '2099-01-01T00:00:00Z') =>
      ({
        id: 9,
        benutzername: 'geraet-3',
        anzeigename: 'UHS Nord · Tablet 1',
        geraet: {
          kopplung_id: 3,
          einsatz_id: 5,
          ansicht,
          bezeichnung: 'Tablet 1',
          laeuft_ab_at: laeuftAbAt,
          stelle_id: 2,
          uhs_id: 2,
        },
      }) as unknown as MeAntwort;
    const UHS = geraet('uhs-tablet');

    /** Legt einen Datensatz des Geräts mit den gegebenen Ständen an. */
    async function geraetVorrat(benutzer: MeAntwort, fuellen: (qc: QueryClient) => void) {
      const quelle = new QueryClient();
      fuellen(quelle);
      await lagebildAnlegen({
        benutzer,
        bestaetigtAt: Date.now(),
        buster: __APP_VERSION__,
        client: { timestamp: Date.now(), buster: __APP_VERSION__, clientState: dehydrate(quelle) },
      });
    }

    afterEach(() => merkeGeraet(false));

    it('schreibt mit Serverbestätigung den Kopf mit Kopplung und nur die Liste der Ansicht', async () => {
      const qc = neuerClient();
      expect(await lagebildStarten(qc, { art: 'ok', benutzer: UHS }, { drosselMs: DROSSEL })).toBe(
        UHS,
      );
      qc.setQueryData(einsatzKeys.personen(5), [{ id: 1 }]);
      qc.setQueryData(einsatzKeys.etbListe(5, {}), [{ id: 2 }]);
      qc.setQueryData(einsatzKeys.person(5, 1), { id: 1 });
      const satz = await warteAufGeschrieben((n) => n > 0);
      expect(satz.benutzer.geraet?.ansicht).toBe('uhs-tablet');
      expect(satz.client.clientState.queries.map((q) => q.queryKey)).toEqual([
        einsatzKeys.personen(5),
      ]);
    });

    it('meldet das Gerät ohne Netz aus dem eigenen Stand an und hydriert ihn', async () => {
      await geraetVorrat(UHS, (q) => q.setQueryData(einsatzKeys.personen(5), [{ id: 1 }]));
      merkeGeraet(true);
      const qc = neuerClient();
      const benutzer = await lagebildStarten(qc, { art: 'netzfehler' }, { drosselMs: DROSSEL });
      expect(benutzer?.geraet?.ansicht).toBe('uhs-tablet');
      // Gekürzt wie bei einer Person (LFH-1095): ohne Freitexte.
      expect(qc.getQueryData(einsatzKeys.personen(5))).toEqual([
        expect.objectContaining({ id: 1 }),
      ]);
    });

    it('räumt ohne Netz den Stand einer abgelaufenen Kopplung', async () => {
      const abgelaufen = geraet('uhs-tablet', '2020-01-01T00:00:00Z');
      await geraetVorrat(abgelaufen, (q) => q.setQueryData(einsatzKeys.personen(5), [{ id: 1 }]));
      merkeGeraet(true);
      const qc = neuerClient();
      expect(await lagebildStarten(qc, { art: 'netzfehler' }, { drosselMs: DROSSEL })).toBeNull();
      expect(qc.getQueryData(einsatzKeys.personen(5))).toBeUndefined();
      expect(await lagebildLesen()).toBeUndefined();
    });

    it('hält am Lagemonitor nichts und räumt einen vorhandenen Stand', async () => {
      await vorratAnlegen((q) => q.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]));
      const monitor = geraet('lagemonitor');
      const qc = neuerClient();
      expect(
        await lagebildStarten(qc, { art: 'ok', benutzer: monitor }, { drosselMs: DROSSEL }),
      ).toBe(monitor);
      qc.setQueryData(einsatzKeys.einsatz(5), { id: 5 });
      await warte(DROSSEL * 3);
      expect(await lagebildLesen()).toBeUndefined();
    });

    it('hält ohne Netz und ohne eigenen Stand niemanden angemeldet', async () => {
      await vorratAnlegen((q) => q.setQueryData(einsatzKeys.personen(3), [{ id: 1 }]));
      merkeGeraet(true);
      const qc = neuerClient();
      expect(await lagebildStarten(qc, { art: 'netzfehler' }, { drosselMs: DROSSEL })).toBeNull();
      expect(qc.getQueryData(einsatzKeys.personen(3))).toBeUndefined();
      expect(await lagebildLesen()).toBeUndefined();
    });

    it('legt beim Koppeln den Datensatz an und speichert die Liste der Ansicht', async () => {
      const qc = neuerClient();
      await lagebildAnmelden(qc, UHS, { drosselMs: DROSSEL });
      qc.setQueryData(einsatzKeys.personen(5), [{ id: 2 }]);
      qc.setQueryData(einsatzKeys.einheiten(5), []);
      const satz = await warteAufGeschrieben((n) => n > 0);
      expect(satz.benutzer.id).toBe(9);
      expect(satz.client.clientState.queries.map((q) => q.queryKey)).toEqual([
        einsatzKeys.personen(5),
      ]);
    });

    it('trägt die Speicherkennung auch am Gerät nach (LLH-2205)', async () => {
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'ok', benutzer: UHS }, { drosselMs: DROSSEL });
      expect((await lagebildLesen())?.benutzer.speicher_kennung).toBeUndefined();
      const kennung = 'k'.repeat(32);
      await lagebildKennungNachtragen(
        qc,
        { ...UHS, speicher_kennung: kennung },
        { drosselMs: DROSSEL },
      );
      expect((await lagebildLesen())?.benutzer.speicher_kennung).toBe(kennung);
    });

    it('räumt den Stand des Geräts, wenn danach eine Person angemeldet ist', async () => {
      await geraetVorrat(UHS, (q) => q.setQueryData(einsatzKeys.personen(5), [{ id: 1 }]));
      const qc = neuerClient();
      await lagebildStarten(qc, { art: 'ok', benutzer: A }, { drosselMs: DROSSEL });
      expect(qc.getQueryData(einsatzKeys.personen(5))).toBeUndefined();
      const satz = await lagebildLesen();
      expect(satz?.benutzer.id).toBe(A.id);
      expect(satz?.client.clientState.queries).toEqual([]);
      // Die Person schreibt wieder ihre eigene Liste, nicht die der Geräteansicht.
      qc.setQueryData(einsatzKeys.einheiten(5), []);
      const geschrieben = await warteAufGeschrieben((n) => n > 0);
      expect(geschrieben.client.clientState.queries.map((q) => q.queryKey)).toEqual([
        einsatzKeys.einheiten(5),
      ]);
    });
  });
});

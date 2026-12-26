import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { meldeBelegung } from '../api/betreuung';
import { meldeStand } from '../api/evakuierung';
import { ApiError, AusgangUnbekannt, NetzFehler } from '../api/client';
import { bucheEintreffen } from '../api/einsatzBereitstellungsraum';
import { bucheMaterialBewegung } from '../api/einsatzMaterial';
import { legeSchadenAn } from '../api/einsatzSchaden';
import { erledigeErinnerung, quittiereErinnerung } from '../api/erinnerungen';
import { erfasseAnruf } from '../api/infotelefon';
import {
  markiereBenachrichtigungenGelesen,
  quittiereBenachrichtigung,
} from '../api/benachrichtigungen';
import { erfasseEtb } from '../api/etb';
import {
  createMassnahme,
  createVerletzung,
  erfasseSichtung,
  erfasseVerbleib,
  legeNotizAn,
  legePersonAn,
  saveTransport,
  saveAnlass,
} from '../api/einsatzPerson';
import { legeMeldungAn } from '../api/meldungen';
import { einsatzKeys } from '../api/queryKeys';
import { quittiert as gedaechtnis } from '../alarm/benachrichtigungGedaechtnis';
import type {
  EinsatzMaterial,
  MaterialMovementResult,
  Person,
  Verpflegung,
  VerpflegungZeitfenster,
} from '../api/types';
import { erfasseAusgabe } from '../api/verpflegung';
import { SITZUNG_ABGELAUFEN, sitzungsMeldungZuruecksetzen } from '../auth/sitzungsEvent';
import { abgleichFuer } from './useOfflineSync';
import {
  OFFLINE_SCHREIBAKTION_GESENDET_EVENT,
  type OfflineSchreibaktionGesendet,
} from './ereignisse';
import {
  OFFLINE_QUEUE_EVENT,
  abgelehntLaden,
  abgelehntOhneAnhaengeWiederholen,
  queueAltbestandUebernehmen,
  queueEinreihen,
  queueLeerenFuerTests,
  queueZaehlerLaden,
  schreibaktionEinreihen,
  schreibaktionenAbgelehntLaden,
} from './queue';
import { useOfflineSync } from './useOfflineSync';
import { confirmGeraetKonto } from './fruehereKopplung';
import { merkeVerpflegungsausgabeVor } from './schreiben';
import { useVorgemerkteAusgaben } from './useVorgemerkteAusgaben';
import { KEINE_SONDERKOST, ausgabe as serverAusgabe, zeitfenster } from '../test/verpflegungDaten';

vi.mock('../api/etb', () => ({ erfasseEtb: vi.fn() }));
vi.mock('../api/einsatzPerson', () => ({
  legePersonAn: vi.fn(),
  erfasseSichtung: vi.fn(),
  erfasseVerbleib: vi.fn(),
  legeNotizAn: vi.fn(),
  saveTransport: vi.fn(),
  saveAnlass: vi.fn(),
  createMassnahme: vi.fn(),
  createVerletzung: vi.fn(),
}));
vi.mock('../api/meldungen', () => ({ legeMeldungAn: vi.fn() }));
vi.mock('../api/betreuung', () => ({ meldeBelegung: vi.fn() }));
vi.mock('../api/evakuierung', () => ({ meldeStand: vi.fn() }));
vi.mock('../api/verpflegung', () => ({ erfasseAusgabe: vi.fn() }));
vi.mock('../api/einsatzBereitstellungsraum', () => ({ bucheEintreffen: vi.fn() }));
vi.mock('../api/einsatzMaterial', () => ({ bucheMaterialBewegung: vi.fn() }));
vi.mock('../api/einsatzSchaden', () => ({ legeSchadenAn: vi.fn() }));
vi.mock('../api/erinnerungen', () => ({
  erledigeErinnerung: vi.fn(),
  quittiereErinnerung: vi.fn(),
}));
vi.mock('../api/infotelefon', () => ({ erfasseAnruf: vi.fn() }));
vi.mock('../api/benachrichtigungen', () => ({
  markiereBenachrichtigungenGelesen: vi.fn(),
  quittiereBenachrichtigung: vi.fn(),
}));

const BENUTZER_A = 11;
const BENUTZER_B = 22;

function neuerClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function wrapperFuer(client = neuerClient()) {
  const Wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, Wrapper };
}

function online(wert: boolean): void {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: wert });
}

function ohneWebLocks(): void {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
}

beforeEach(async () => {
  vi.clearAllMocks();
  online(true);
  ohneWebLocks();
  vi.mocked(erfasseEtb).mockResolvedValue({} as Awaited<ReturnType<typeof erfasseEtb>>);
  vi.mocked(legePersonAn).mockResolvedValue({ id: 1 } as Person);
  vi.mocked(legeMeldungAn).mockResolvedValue({} as Awaited<ReturnType<typeof legeMeldungAn>>);
  await queueLeerenFuerTests();
});

describe('globaler benutzergebundener Offline-Flush (LFH-334)', () => {
  it('sendet ETB, Person und Meldung ohne geöffnete Fachseite', async () => {
    await queueEinreihen(BENUTZER_A, 7, {
      typ: 'meldung',
      inhalt: 'ETB',
      client_id: 'etb-1',
    });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { status: 'vermisst', client_id: 'person-1' },
    });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'meldung',
      daten: {
        absender: 'ELW',
        meldeweg: 'funk',
        inhalt: 'Lage',
        ereigniszeit: '2026-08-06 12:00:00',
        client_id: 'meldung-1',
      },
    });

    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
        ausstehend: 0,
        abgelehnt: 0,
        nicht_zugeordnet: 0,
      }),
    );
    expect(erfasseEtb).toHaveBeenCalledOnce();
    expect(legePersonAn).toHaveBeenCalledOnce();
    expect(legeMeldungAn).toHaveBeenCalledOnce();
    expect(erfasseEtb).toHaveBeenCalledWith(7, expect.objectContaining({ client_id: 'etb-1' }), {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(legePersonAn).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ client_id: 'person-1' }),
      { offlineQueueBenutzerId: BENUTZER_A },
    );
    expect(legeMeldungAn).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ client_id: 'meldung-1' }),
      { offlineQueueBenutzerId: BENUTZER_A },
    );
  });

  it('macht fachliche Ablehnung sichtbar statt endlos zu wiederholen', async () => {
    vi.mocked(legePersonAn).mockRejectedValue(new ApiError(422, 'Status unzulässig'));
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { client_id: 'person-2' },
    });
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
        ausstehend: 0,
        abgelehnt: 1,
        nicht_zugeordnet: 0,
      }),
    );
    expect(legePersonAn).toHaveBeenCalledOnce();
  });

  it('sendet einen wegen weggeräumter Anhänge abgelehnten ETB-Eintrag ohne sie (LFH-746)', async () => {
    // Der Server kennt die Dateien nach der Karenz des Verwaisten-Sweeps nicht mehr: jede
    // Anfrage, die sie nennt, endet in 400 und legt nichts an.
    vi.mocked(erfasseEtb).mockImplementation(async (_einsatzId, eintrag) => {
      if (eintrag.anhang_ids?.length) {
        throw new ApiError(400, 'Anhang unbekannt oder nicht mehr vorhanden');
      }
      return {} as Awaited<ReturnType<typeof erfasseEtb>>;
    });
    await queueEinreihen(BENUTZER_A, 7, {
      typ: 'meldung',
      inhalt: 'Lagefoto Brücke',
      client_id: 'etb-mit-foto',
      anhang_ids: [41],
    });
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });

    await waitFor(async () => expect(await abgelehntLaden(BENUTZER_A, 7)).toHaveLength(1));
    const [abgelehnt] = await abgelehntLaden(BENUTZER_A, 7);
    expect(abgelehnt.grund).toBe('Anhang unbekannt oder nicht mehr vorhanden');

    expect(await abgelehntOhneAnhaengeWiederholen(BENUTZER_A, abgelehnt.id!)).toBe(true);

    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
        ausstehend: 0,
        abgelehnt: 0,
        nicht_zugeordnet: 0,
      }),
    );
    expect(erfasseEtb).toHaveBeenCalledTimes(2);
    expect(erfasseEtb).toHaveBeenLastCalledWith(
      7,
      { typ: 'meldung', inhalt: 'Lagefoto Brücke', client_id: 'etb-mit-foto' },
      { offlineQueueBenutzerId: BENUTZER_A },
    );
  });

  it('sendet nach einem Benutzerwechsel ausschließlich die neue Identität', async () => {
    online(false);
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'A', client_id: 'person-a' },
    });
    await schreibaktionEinreihen(BENUTZER_B, 7, {
      art: 'person',
      daten: { name: 'B', client_id: 'person-b' },
    });
    const { Wrapper } = wrapperFuer();
    const { rerender } = renderHook(({ benutzerId }) => useOfflineSync(benutzerId), {
      wrapper: Wrapper,
      initialProps: { benutzerId: BENUTZER_A },
    });

    rerender({ benutzerId: BENUTZER_B });
    online(true);
    window.dispatchEvent(new Event('online'));

    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_B, 7)).toMatchObject({
        ausstehend: 0,
      }),
    );
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1 });
    expect(legePersonAn).toHaveBeenCalledTimes(1);
    expect(legePersonAn).toHaveBeenCalledWith(7, expect.objectContaining({ name: 'B' }), {
      offlineQueueBenutzerId: BENUTZER_B,
    });
  });

  it('holt einen während des Flushs eingereihten Datensatz im Dirty-Nachlauf ab', async () => {
    let erstenAufloesen!: (person: Person) => void;
    vi.mocked(legePersonAn)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            erstenAufloesen = resolve;
          }),
      )
      .mockResolvedValueOnce({ id: 2 } as Person);
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Erste', client_id: 'person-1' },
    });
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(() => expect(legePersonAn).toHaveBeenCalledOnce());

    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Zweite', client_id: 'person-2' },
    });
    erstenAufloesen({ id: 1 } as Person);

    await waitFor(() => expect(legePersonAn).toHaveBeenCalledTimes(2));
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
        ausstehend: 0,
      }),
    );
  });

  it('wartet auf Web Locks und liest die Queue erst nach Lock-Erhalt neu', async () => {
    let lockFreigeben!: () => void;
    const request = vi.fn(
      (_name: string, callback: (lock: Lock) => Promise<boolean>) =>
        new Promise<boolean>((resolve, reject) => {
          lockFreigeben = () => void callback({} as Lock).then(resolve, reject);
        }),
    );
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: { request } as unknown as LockManager,
    });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Vor Lock', client_id: 'person-lock-1' },
    });
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(() => expect(request).toHaveBeenCalledOnce());
    expect(request.mock.calls[0]).toHaveLength(2);

    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Im Lock-Warten', client_id: 'person-lock-2' },
    });
    lockFreigeben();

    await waitFor(() => expect(legePersonAn).toHaveBeenCalledTimes(2));
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
        ausstehend: 0,
      }),
    );
    expect(request).toHaveBeenCalledOnce();
  });

  it('bearbeitet weitere Einsätze trotz transientem Fehler im ersten Einsatz', async () => {
    vi.mocked(legePersonAn).mockImplementation(async (einsatzId) => {
      if (einsatzId === 7) throw new NetzFehler();
      return { id: 8 } as Person;
    });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { client_id: 'transient' },
    });
    await schreibaktionEinreihen(BENUTZER_A, 8, {
      art: 'person',
      daten: { client_id: 'erfolgreich' },
    });
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });

    await waitFor(() =>
      expect(legePersonAn).toHaveBeenCalledWith(
        8,
        expect.objectContaining({ client_id: 'erfolgreich' }),
        { offlineQueueBenutzerId: BENUTZER_A },
      ),
    );
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1 });
    expect(await queueZaehlerLaden(BENUTZER_A, 8)).toMatchObject({ ausstehend: 0 });
    unmount();
  });

  it('behält eine stale Cross-Tab-Queue bei 412 transient, ohne die Sitzung abzumelden', async () => {
    vi.mocked(legePersonAn).mockRejectedValue(
      new ApiError(412, 'Offline-Queue gehört zu einem anderen Benutzer'),
    );
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Alter Tab', client_id: 'stale-tab-1' },
    });

    sitzungsMeldungZuruecksetzen();
    const sitzungsAblauf = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, sitzungsAblauf);
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });

    await waitFor(() => expect(legePersonAn).toHaveBeenCalledOnce());
    expect(legePersonAn).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ client_id: 'stale-tab-1' }),
      { offlineQueueBenutzerId: BENUTZER_A },
    );
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
      ausstehend: 1,
      abgelehnt: 0,
      nicht_zugeordnet: 0,
    });
    expect(sitzungsAblauf).not.toHaveBeenCalled();
    window.removeEventListener(SITZUNG_ABGELAUFEN, sitzungsAblauf);
    unmount();
  });

  it('merged eine gesendete Person nur in vorhandenen Cache und meldet die client_id', async () => {
    const { client, Wrapper } = wrapperFuer();
    const vorhanden = { id: 41, registrier_nr: 40 } as Person;
    const gesendet = { id: 42, registrier_nr: 41 } as Person;
    client.setQueryData<Person[]>(einsatzKeys.personen(7), [vorhanden]);
    vi.mocked(legePersonAn).mockResolvedValue(gesendet);
    const ereignisse: OfflineSchreibaktionGesendet[] = [];
    const listener = (event: Event) => {
      ereignisse.push((event as CustomEvent<OfflineSchreibaktionGesendet>).detail);
    };
    window.addEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, listener);
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { client_id: 'korrelation-1' },
    });

    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    expect(client.getQueryData<Person[]>(einsatzKeys.personen(7))).toEqual([vorhanden, gesendet]);
    expect(client.getQueryState(einsatzKeys.personen(7))?.isInvalidated).toBe(true);
    expect(ereignisse[0]).toMatchObject({
      art: 'person',
      benutzerId: BENUTZER_A,
      einsatzId: 7,
      clientId: 'korrelation-1',
      daten: gesendet,
    });
    window.removeEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, listener);
  });

  it('überträgt die vorgemerkte UHS und invalidiert ihre Ansichten nach dem Replay', async () => {
    const { client, Wrapper } = wrapperFuer();
    client.setQueryData(einsatzKeys.uhs(7), []);
    client.setQueryData(einsatzKeys.uhsDetail(7, 9), {});
    vi.mocked(legePersonAn).mockResolvedValue({ id: 42, aktuelle_uhs_id: 9 } as Person);
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { client_id: 'uhs-replay', uhs_id: 9 },
    });
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(() =>
      expect(client.getQueryState(einsatzKeys.uhsDetail(7, 9))?.isInvalidated).toBe(true),
    );
    expect(client.getQueryState(einsatzKeys.uhs(7))?.isInvalidated).toBe(true);
    expect(legePersonAn).toHaveBeenCalledExactlyOnceWith(
      7,
      { client_id: 'uhs-replay', uhs_id: 9 },
      { offlineQueueBenutzerId: BENUTZER_A },
    );
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0 });
  });

  it('erzeugt ohne bestehenden Personen-Cache keine unvollständige Singleton-Liste', async () => {
    const { client, Wrapper } = wrapperFuer();
    vi.mocked(legePersonAn).mockResolvedValue({ id: 42 } as Person);
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { client_id: 'ohne-cache' },
    });
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });

    await waitFor(() => expect(legePersonAn).toHaveBeenCalledOnce());
    expect(client.getQueryData(einsatzKeys.personen(7))).toBeUndefined();
  });
});

describe('Stand- und Belegungsmeldungen in der Offline-Queue (LFH-675)', () => {
  const stand = {
    art: 'stand' as const,
    bezirk_id: 3,
    bezeichnung: 'Uferstraße',
    daten: {
      evakuiert: 200,
      erhebung: 'gezaehlt' as const,
      zeitpunkt_at: '2026-09-24 10:00:00',
      client_id: 'stand-1',
    },
  };
  const belegung = {
    art: 'belegung' as const,
    stelle_id: 4,
    bezeichnung: 'Turnhalle Ost',
    daten: { belegt: 37, zeitpunkt_at: '2026-09-24 10:01:00', client_id: 'beleg-1' },
  };

  it('sendet beide mit dem Queue-Besitzer, entfernt sie und invalidiert Evakuierung, Betreuung und ETB', async () => {
    const { client, Wrapper } = wrapperFuer();
    client.setQueryData(einsatzKeys.evakuierung(7), {});
    client.setQueryData(einsatzKeys.betreuung(7), {});
    client.setQueryData(einsatzKeys.betreuungKopfzahl(7), {});
    client.setQueryData(einsatzKeys.etb(7), []);
    vi.mocked(meldeStand).mockResolvedValue({} as Awaited<ReturnType<typeof meldeStand>>);
    vi.mocked(meldeBelegung).mockResolvedValue({} as Awaited<ReturnType<typeof meldeBelegung>>);
    await schreibaktionEinreihen(BENUTZER_A, 7, stand);
    await schreibaktionEinreihen(BENUTZER_A, 7, belegung);

    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
    expect(meldeStand).toHaveBeenCalledExactlyOnceWith(7, 3, stand.daten, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(meldeBelegung).toHaveBeenCalledExactlyOnceWith(7, 4, belegung.daten, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(legeMeldungAn).not.toHaveBeenCalled();
    // Der Stand trifft das Modul Evakuierung, die Belegung das Modul Betreuung (LLH-1034).
    expect(client.getQueryState(einsatzKeys.evakuierung(7))?.isInvalidated).toBe(true);
    expect(client.getQueryState(einsatzKeys.betreuung(7))?.isInvalidated).toBe(true);
    expect(client.getQueryState(einsatzKeys.betreuungKopfzahl(7))?.isInvalidated).toBe(true);
    expect(client.getQueryState(einsatzKeys.etb(7))?.isInvalidated).toBe(true);
  });

  it('legt eine fachlich abgelehnte Meldung unter „abgelehnt“ ab', async () => {
    vi.mocked(meldeBelegung).mockRejectedValue(new ApiError(422, 'Stelle geschlossen'));
    await schreibaktionEinreihen(BENUTZER_A, 7, belegung);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
  });

  it('lässt sie bei einem transienten Fehler stehen', async () => {
    vi.mocked(meldeStand).mockRejectedValue(new NetzFehler());
    await schreibaktionEinreihen(BENUTZER_A, 7, stand);
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(() => expect(meldeStand).toHaveBeenCalled());
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1, abgelehnt: 0 });
    unmount();
  });
});

describe('Materialbewegungen in der Offline-Queue (LLH-2536)', () => {
  const bewegung = {
    art: 'materialbewegung' as const,
    material_id: 4,
    bezeichnung: 'Rettungsdecke',
    daten: {
      kind: 'issue' as const,
      quantity: 3,
      client_id: 'mb-1',
      recorded_at: '2026-12-09 09:40:00',
    },
  };
  const posten = (ausgegeben: number) =>
    ({ id: 4, art: 'verbrauchsgut', menge: 50, ausgegeben }) as unknown as EinsatzMaterial;

  it('schreibt den bestätigten Posten vor dem Entfernen in den Cache und invalidiert', async () => {
    const { client, Wrapper } = wrapperFuer();
    client.setQueryData<EinsatzMaterial[]>(einsatzKeys.material(7), [posten(12)]);
    vi.mocked(bucheMaterialBewegung).mockResolvedValue({
      material: posten(15),
      movement: {},
    } as unknown as MaterialMovementResult);
    await schreibaktionEinreihen(BENUTZER_A, 7, bewegung);
    const beimEntfernen: (number | undefined)[] = [];
    const merke = () =>
      beimEntfernen.push(
        client.getQueryData<EinsatzMaterial[]>(einsatzKeys.material(7))?.[0]?.ausgegeben,
      );
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    expect(bucheMaterialBewegung).toHaveBeenCalledExactlyOnceWith(7, 4, bewegung.daten, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    // Dieselbe `client_id` wie beim ersten Versuch: der Server erkennt ein Replay.
    expect(beimEntfernen[0]).toBe(15);
    expect(client.getQueryState(einsatzKeys.material(7))?.isInvalidated).toBe(true);
  });

  it('eine Ablehnung (mehr als übrig) geht in den Wiederherstellungsbereich', async () => {
    const { Wrapper } = wrapperFuer();
    vi.mocked(bucheMaterialBewegung).mockRejectedValue(new ApiError(409, 'Nur noch 1 übrig'));
    await schreibaktionEinreihen(BENUTZER_A, 7, bewegung);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
        ausstehend: 0,
        abgelehnt: 1,
      }),
    );
  });
});

describe('Verpflegungsausgaben in der Offline-Queue (LFH-688)', () => {
  const ausgabe = {
    art: 'ausgabe' as const,
    zeitfenster_id: 9,
    bezeichnung: 'Mittag',
    daten: { menge: 120, zeitpunkt_at: '2026-09-24 09:40:00', client_id: 'ausgabe-1' },
  };
  const fenster = (id: number, gesamt: number) =>
    ({ id, ausgegeben: { gesamt } }) as unknown as VerpflegungZeitfenster;

  it('schreibt das bestätigte Zeitfenster vor dem Entfernen in den Cache und invalidiert', async () => {
    const { client, Wrapper } = wrapperFuer();
    client.setQueryData<Verpflegung>(einsatzKeys.verpflegung(7), {
      zeitfenster: [fenster(8, 0), fenster(9, 100)],
      stellen: [],
      empfaenger: { einheiten: [], abschnitte: [], betreuungsstellen: [] },
    });
    vi.mocked(erfasseAusgabe).mockResolvedValue({ ausgabe_id: 5, zeitfenster: fenster(9, 220) });
    await schreibaktionEinreihen(BENUTZER_A, 7, ausgabe);
    // Beim Entfernen der Zeile (Queue-Ereignis) muss die Ausgabe schon bestätigt im Cache stehen,
    // sonst fehlte sie einen Takt lang auf der Karte (design.md D7).
    const beimEntfernen: (number | undefined)[] = [];
    const merke = () =>
      beimEntfernen.push(
        client
          .getQueryData<Verpflegung>(einsatzKeys.verpflegung(7))
          ?.zeitfenster.find((z) => z.id === 9)?.ausgegeben.gesamt,
      );
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    expect(erfasseAusgabe).toHaveBeenCalledExactlyOnceWith(7, 9, ausgabe.daten, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(beimEntfernen[0]).toBe(220);
    expect(
      client.getQueryData<Verpflegung>(einsatzKeys.verpflegung(7))?.zeitfenster.map((z) => z.id),
    ).toEqual([8, 9]);
    expect(client.getQueryState(einsatzKeys.verpflegung(7))?.isInvalidated).toBe(true);
    expect(legeMeldungAn).not.toHaveBeenCalled();
  });

  it('ein gesammeltes Bündel (10 EP, 2 vegetarisch) steht ausstehend, wird gesendet und steht danach genau einmal da (LLH-1032)', async () => {
    const { client, Wrapper } = wrapperFuer();
    const vorher = zeitfenster({
      id: 9,
      einsatz_id: 7,
      ausgaben: [serverAusgabe({ id: 4, zeitfenster_id: 9 })],
    });
    client.setQueryData<Verpflegung>(einsatzKeys.verpflegung(7), {
      zeitfenster: [vorher],
      stellen: [],
      empfaenger: { einheiten: [], abschnitte: [], betreuungsstellen: [] },
    });
    const nachher = zeitfenster({
      id: 9,
      einsatz_id: 7,
      ausgegeben: {
        gesamt: vorher.ausgegeben.gesamt + 10,
        sonderkost: { ...vorher.ausgegeben.sonderkost, vegetarisch: 2 },
      },
      ausgaben: [
        ...vorher.ausgaben,
        serverAusgabe({
          id: 5,
          zeitfenster_id: 9,
          menge: 10,
          sonderkost: { ...KEINE_SONDERKOST, vegetarisch: 2 },
        }),
      ],
    });
    vi.mocked(erfasseAusgabe).mockResolvedValue({ ausgabe_id: 5, zeitfenster: nachher });

    // Verlassen der Ansicht ohne Netz: das Bündel geht direkt in die Warteschlange (D5).
    online(false);
    await merkeVerpflegungsausgabeVor(
      BENUTZER_A,
      7,
      { id: 9, bezeichnung: 'Mittag' },
      {
        menge: 10,
        sonderkost: { vegetarisch: 2 },
      },
    );
    const vorgemerkt = renderHook(() => useVorgemerkteAusgaben(BENUTZER_A, 7), {
      wrapper: Wrapper,
    });
    await waitFor(() => expect(vorgemerkt.result.current).toHaveLength(1));
    expect(vorgemerkt.result.current[0].aktion).toMatchObject({
      zeitfenster_id: 9,
      daten: { menge: 10, sonderkost: { vegetarisch: 2 } },
    });

    const beimEntfernen: (number | undefined)[] = [];
    const merke = () =>
      beimEntfernen.push(
        client.getQueryData<Verpflegung>(einsatzKeys.verpflegung(7))?.zeitfenster[0].ausgegeben
          .gesamt,
      );
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      online(true);
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    expect(erfasseAusgabe).toHaveBeenCalledExactlyOnceWith(
      7,
      9,
      {
        menge: 10,
        sonderkost: { vegetarisch: 2 },
        zeitpunkt_at: expect.any(String),
        client_id: expect.any(String),
      },
      { offlineQueueBenutzerId: BENUTZER_A },
    );
    // Beim Entfernen der Zeile steht die bestätigte Menge schon im Cache: kein Takt ohne sie.
    expect(beimEntfernen[0]).toBe(vorher.ausgegeben.gesamt + 10);
    const zf = client.getQueryData<Verpflegung>(einsatzKeys.verpflegung(7))!.zeitfenster[0];
    expect(zf.ausgegeben).toMatchObject({
      gesamt: vorher.ausgegeben.gesamt + 10,
      sonderkost: { vegetarisch: 2 },
    });
    expect(zf.ausgaben.filter((a) => a.id === 5)).toHaveLength(1);
    await waitFor(() => expect(vorgemerkt.result.current).toHaveLength(0));
  });

  it('legt ohne vorhandenen Cache keinen an', async () => {
    const { client, Wrapper } = wrapperFuer();
    vi.mocked(erfasseAusgabe).mockResolvedValue({ ausgabe_id: 5, zeitfenster: fenster(9, 220) });
    await schreibaktionEinreihen(BENUTZER_A, 7, ausgabe);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0 }),
    );
    expect(client.getQueryData(einsatzKeys.verpflegung(7))).toBeUndefined();
  });

  it('legt eine abgelehnte Ausgabe (gelöschtes Zeitfenster, 404) unter „abgelehnt“ ab', async () => {
    vi.mocked(erfasseAusgabe).mockRejectedValue(new ApiError(404, 'Nicht gefunden'));
    await schreibaktionEinreihen(BENUTZER_A, 7, ausgabe);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
  });

  it('legt eine Ausgabe an einer inzwischen aufgelösten Stelle (409) samt Stelle unter „abgelehnt“ ab (LLH-1040)', async () => {
    vi.mocked(erfasseAusgabe).mockRejectedValue(
      new ApiError(409, 'Die Verpflegungsstelle ist aufgelöst'),
    );
    const anStelle = { ...ausgabe, daten: { ...ausgabe.daten, verpflegungsstelle_id: 21 } };
    await schreibaktionEinreihen(BENUTZER_A, 7, anStelle);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
    const [abgelehnt] = await schreibaktionenAbgelehntLaden(BENUTZER_A, 7);
    expect(abgelehnt.aktion).toMatchObject({ daten: { verpflegungsstelle_id: 21 } });
    expect(abgelehnt.grund).toContain('aufgelöst');
  });

  it('lässt sie bei einem transienten Fehler stehen', async () => {
    vi.mocked(erfasseAusgabe).mockRejectedValue(new NetzFehler());
    await schreibaktionEinreihen(BENUTZER_A, 7, ausgabe);
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(() => expect(erfasseAusgabe).toHaveBeenCalled());
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1, abgelehnt: 0 });
    unmount();
  });
});

describe('Eintreffen am Bereitstellungsraum in der Offline-Queue (LLH-1075 Teil III)', () => {
  const eintreffen = {
    art: 'eintreffen' as const,
    br_id: 4,
    bezeichnung: 'BR Sportplatz',
    name: 'FL-MUS 1-44-1',
    daten: {
      unangemeldet: { fahrzeuge: [{ funkrufname: 'FL-MUS 1-44-1' }] },
      client_id: 'eintreffen-1',
      zeitpunkt_at: '2026-10-16 12:12:00',
    },
  };
  const ergebnis = { einheit_id: 30, fahrzeug_ids: [5] } as Awaited<
    ReturnType<typeof bucheEintreffen>
  >;

  it('sendet mit dem Queue-Besitzer, lädt Raum und Kräfte nach, bevor die Zeile verschwindet', async () => {
    const { client, Wrapper } = wrapperFuer();
    const keys = [
      einsatzKeys.br(7),
      einsatzKeys.brDetail(7, 4),
      einsatzKeys.brVerlauf(7, 4),
      einsatzKeys.einheiten(7),
      einsatzKeys.fahrzeuge(7),
      einsatzKeys.kraefteZeitachse(7),
      einsatzKeys.meldungen(7),
      einsatzKeys.etb(7),
    ];
    for (const key of keys) client.setQueryData(key, []);
    vi.mocked(bucheEintreffen).mockResolvedValue(ergebnis);
    await schreibaktionEinreihen(BENUTZER_A, 7, eintreffen);
    const beimEntfernen: (boolean | undefined)[] = [];
    const merke = () =>
      beimEntfernen.push(client.getQueryState(einsatzKeys.brDetail(7, 4))?.isInvalidated);
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    expect(bucheEintreffen).toHaveBeenCalledExactlyOnceWith(7, 4, eintreffen.daten, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(beimEntfernen[0]).toBe(true);
    for (const key of keys)
      expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
  });

  it('abgerissene Antwort: der nächste Versuch sendet dieselbe client_id, die Zeile geht genau einmal', async () => {
    vi.mocked(bucheEintreffen)
      .mockRejectedValueOnce(new AusgangUnbekannt())
      .mockResolvedValueOnce(ergebnis);
    await schreibaktionEinreihen(BENUTZER_A, 7, eintreffen);
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(() => expect(bucheEintreffen).toHaveBeenCalledTimes(1));
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1, abgelehnt: 0 });
    window.dispatchEvent(new Event('online'));
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
    expect(bucheEintreffen).toHaveBeenCalledTimes(2);
    const [erster, zweiter] = vi.mocked(bucheEintreffen).mock.calls.map((c) => c[2]);
    expect(zweiter).toEqual(erster);
    expect(zweiter.client_id).toBe('eintreffen-1');
    unmount();
  });

  it.each([
    [409, 'HLF 20 steht schon im Bereitstellungsraum BR Schule'],
    [422, 'Bereitstellungsraum ist nicht aktiv'],
    [403, 'Keine Berechtigung'],
  ])('legt eine Ablehnung %i beim Nachsenden unter „abgelehnt“ ab', async (status, grund) => {
    vi.mocked(bucheEintreffen).mockRejectedValue(new ApiError(status, grund));
    await schreibaktionEinreihen(BENUTZER_A, 7, eintreffen);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
    expect(await schreibaktionenAbgelehntLaden(BENUTZER_A, 7)).toEqual([
      expect.objectContaining({ aktion: eintreffen, grund }),
    ]);
  });
});

describe('Schaden in der Offline-Queue (LLH-2495)', () => {
  const schaden = {
    art: 'schaden' as const,
    bezeichnung: 'Sachschaden · Hauptstr. 3',
    daten: {
      typ: 'sachschaden' as const,
      ausmass: 'mittel' as const,
      ort: 'Hauptstr. 3',
      client_id: 'schaden-1',
      zeitpunkt_at: '2026-12-06 09:00:00',
    },
  };

  it('sendet vorgemerkten Schaden und lädt die Schäden neu, bevor die Zeile verschwindet', async () => {
    const { client, Wrapper } = wrapperFuer();
    const keys = [einsatzKeys.schaeden(7), einsatzKeys.schadenMarker(7), einsatzKeys.etb(7)];
    for (const key of keys) client.setQueryData(key, []);
    vi.mocked(legeSchadenAn).mockResolvedValue({ id: 5 } as Awaited<
      ReturnType<typeof legeSchadenAn>
    >);
    await schreibaktionEinreihen(BENUTZER_A, 7, schaden);
    const beimEntfernen: (boolean | undefined)[] = [];
    const merke = () =>
      beimEntfernen.push(client.getQueryState(einsatzKeys.schaeden(7))?.isInvalidated);
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    expect(legeSchadenAn).toHaveBeenCalledExactlyOnceWith(7, schaden.daten, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(beimEntfernen[0]).toBe(true);
    for (const key of keys)
      expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
  });

  it('legt eine Ablehnung (Einsatz abgeschlossen) unter „abgelehnt“ ab', async () => {
    vi.mocked(legeSchadenAn).mockRejectedValue(
      new ApiError(409, 'Einsatz ist abgeschlossen und schreibgeschützt'),
    );
    await schreibaktionEinreihen(BENUTZER_A, 7, schaden);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
  });
});

describe('Erinnerung erledigt/erübrigt in der Offline-Queue (LLH-2495, ADR-0166)', () => {
  const abschluss = (ziel: 'erledigt' | 'quittiert') => ({
    art: 'erinnerung_abschluss' as const,
    erinnerung_id: 42,
    bezeichnung: 'Lagemeldung S2',
    daten: { ziel, zeitpunkt_at: '2026-12-06 09:00:00' },
  });

  it('sendet vorgemerkten Abschluss mit zeitpunkt_at und lädt die Erinnerungen neu, bevor die Zeile verschwindet', async () => {
    const { client, Wrapper } = wrapperFuer();
    client.setQueryData(einsatzKeys.erinnerungen(7), []);
    vi.mocked(erledigeErinnerung).mockResolvedValue({ id: 42 } as Awaited<
      ReturnType<typeof erledigeErinnerung>
    >);
    vi.mocked(quittiereErinnerung).mockResolvedValue({ id: 43 } as Awaited<
      ReturnType<typeof quittiereErinnerung>
    >);
    await schreibaktionEinreihen(BENUTZER_A, 7, abschluss('erledigt'));
    await schreibaktionEinreihen(BENUTZER_A, 7, { ...abschluss('quittiert'), erinnerung_id: 43 });
    const beimEntfernen: (boolean | undefined)[] = [];
    const merke = () =>
      beimEntfernen.push(client.getQueryState(einsatzKeys.erinnerungen(7))?.isInvalidated);
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    const optionen = { offlineQueueBenutzerId: BENUTZER_A };
    expect(erledigeErinnerung).toHaveBeenCalledExactlyOnceWith(
      7,
      42,
      '2026-12-06 09:00:00',
      optionen,
    );
    expect(quittiereErinnerung).toHaveBeenCalledExactlyOnceWith(
      7,
      43,
      '2026-12-06 09:00:00',
      optionen,
    );
    expect(beimEntfernen[0]).toBe(true);
  });

  it('422 geht mit Grund in den Wiederherstellungsbereich', async () => {
    const grund = 'Die Erinnerung wurde nach der Erfassung wieder geöffnet';
    vi.mocked(erledigeErinnerung).mockRejectedValue(new ApiError(422, grund));
    await schreibaktionEinreihen(BENUTZER_A, 7, abschluss('erledigt'));
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
    expect(await schreibaktionenAbgelehntLaden(BENUTZER_A, 7)).toEqual([
      expect.objectContaining({ aktion: abschluss('erledigt'), grund }),
    ]);
  });
});

describe('Einträge einer Person in der Offline-Queue (LLH-1138, design.md D8)', () => {
  const faelle = [
    {
      art: 'sichtung' as const,
      api: erfasseSichtung,
      daten: { kategorie: 'sk1' as const, notiz: null, bestaetigt_personal_id: 5 },
    },
    { art: 'verbleib' as const, api: erfasseVerbleib, daten: { art: 'transport' as const } },
    { art: 'notiz' as const, api: legeNotizAn, daten: { text: 'Infusion läuft' } },
    {
      art: 'transport' as const,
      api: saveTransport,
      daten: { prioritaet: 'dringlich' as const, art: null, fachrichtung: null },
    },
    { art: 'anlass' as const, api: saveAnlass, daten: { anlass: 'psychisch' as const } },
    { art: 'massnahme' as const, api: createMassnahme, daten: { art: 'zugang' as const } },
    {
      art: 'verletzung' as const,
      api: createVerletzung,
      daten: { ansicht: 'vorn' as const, region: 'kopf' as const, art: 'wunde_blutung' as const },
    },
  ];
  const aktion = <F extends (typeof faelle)[number]>(f: F) =>
    ({
      art: f.art,
      person_id: 10,
      bezeichnung: 'R-012',
      daten: { ...f.daten, client_id: `${f.art}-1`, zeitpunkt_at: '2026-10-18 14:10:00' },
    }) as Parameters<typeof schreibaktionEinreihen>[2];

  it.each(faelle)(
    '$art: sendet genau einmal mit Erfassungszeit und Queue-Besitzer, lädt das Detail vor dem Entfernen',
    async (f) => {
      const { client, Wrapper } = wrapperFuer();
      const keys = [
        einsatzKeys.person(7, 10),
        einsatzKeys.personen(7),
        einsatzKeys.personenAuswahl(7),
        einsatzKeys.etb(7),
      ];
      for (const key of keys) client.setQueryData(key, []);
      vi.mocked(f.api).mockResolvedValue({ id: 99 } as never);
      const eintrag = aktion(f);
      await schreibaktionEinreihen(BENUTZER_A, 7, eintrag);
      const beimEntfernen: (boolean | undefined)[] = [];
      const merke = () =>
        beimEntfernen.push(client.getQueryState(einsatzKeys.person(7, 10))?.isInvalidated);
      window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
      try {
        renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
        await waitFor(async () =>
          expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
            ausstehend: 0,
            abgelehnt: 0,
          }),
        );
      } finally {
        window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
      }
      expect(f.api).toHaveBeenCalledExactlyOnceWith(7, 10, (eintrag as { daten: unknown }).daten, {
        offlineQueueBenutzerId: BENUTZER_A,
      });
      expect(beimEntfernen[0]).toBe(true);
      for (const key of keys)
        expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
    },
  );

  it('ein Verbleib lädt auch die UHS der Person nach (Austritt aus der UHS)', async () => {
    const { client, Wrapper } = wrapperFuer();
    client.setQueryData(einsatzKeys.personen(7), [{ id: 10, aktuelle_uhs_id: 3 } as Person]);
    client.setQueryData(einsatzKeys.uhs(7), []);
    client.setQueryData(einsatzKeys.uhsDetail(7, 3), {});
    vi.mocked(erfasseVerbleib).mockResolvedValue({ id: 99 } as never);
    await schreibaktionEinreihen(BENUTZER_A, 7, aktion(faelle[1]));
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0 }),
    );
    expect(client.getQueryState(einsatzKeys.uhs(7))?.isInvalidated).toBe(true);
    expect(client.getQueryState(einsatzKeys.uhsDetail(7, 3))?.isInvalidated).toBe(true);
  });

  it('ein Verbleib hat Liste und UHS neu geladen, bevor „Offline vorgemerkt“ verschwindet', async () => {
    // `frontend/src/offline/AGENTS.md`, „Was vorgemerkt ist …“: die Zeile verschwindet erst, wenn
    // die Fachansicht den neuen Stand hat; sonst stünde die Person einen Takt lang ohne Hinweis
    // mit dem alten Stand in Liste und Grundriss.
    const { client, Wrapper } = wrapperFuer();
    let stand = 'alt';
    client.setQueryData(einsatzKeys.personen(7), [{ id: 10, aktuelle_uhs_id: 3 } as Person]);
    client.setQueryData(einsatzKeys.uhsDetail(7, 3), { stand });
    vi.mocked(erfasseVerbleib).mockImplementation(async () => {
      stand = 'neu';
      return { id: 99 } as never;
    });
    await schreibaktionEinreihen(BENUTZER_A, 7, aktion(faelle[1]));
    const beimEntfernen: unknown[] = [];
    const merke = () =>
      beimEntfernen.push({
        personen: client.getQueryData<(Person & { stand?: string })[]>(einsatzKeys.personen(7))?.[0]
          ?.stand,
        uhs: client.getQueryData<{ stand: string }>(einsatzKeys.uhsDetail(7, 3))?.stand,
      });
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      renderHook(
        () => {
          useOfflineSync(BENUTZER_A);
          useQuery({
            queryKey: einsatzKeys.personen(7),
            queryFn: async () => [{ id: 10, aktuelle_uhs_id: null, stand } as unknown as Person],
            staleTime: Infinity,
          });
          useQuery({
            queryKey: einsatzKeys.uhsDetail(7, 3),
            queryFn: async () => ({ stand }),
            staleTime: Infinity,
          });
        },
        { wrapper: Wrapper },
      );
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0 }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    expect(beimEntfernen[0]).toEqual({ personen: 'neu', uhs: 'neu' });
  });

  it('abgerissene Antwort: der nächste Versuch sendet dieselbe client_id, die Notiz steht einmal', async () => {
    vi.mocked(legeNotizAn)
      .mockRejectedValueOnce(new AusgangUnbekannt())
      .mockResolvedValueOnce({ id: 99 } as never);
    await schreibaktionEinreihen(BENUTZER_A, 7, aktion(faelle[2]));
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(() => expect(legeNotizAn).toHaveBeenCalledTimes(1));
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1, abgelehnt: 0 });
    window.dispatchEvent(new Event('online'));
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
    const [erster, zweiter] = vi.mocked(legeNotizAn).mock.calls.map((c) => c[2]);
    expect(zweiter).toEqual(erster);
    expect(zweiter.client_id).toBe('notiz-1');
    unmount();
  });

  it.each([
    [422, 'Person ist nicht anwesend (Status vermisst)'],
    [409, 'Stornierte Person kann nicht gesichtet werden'],
    [403, 'Keine Berechtigung'],
  ])('legt eine Ablehnung %i mit Grund unter „abgelehnt“ ab', async (status, grund) => {
    vi.mocked(erfasseSichtung).mockRejectedValue(new ApiError(status, grund));
    const eintrag = aktion(faelle[0]);
    await schreibaktionEinreihen(BENUTZER_A, 7, eintrag);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
    expect(await schreibaktionenAbgelehntLaden(BENUTZER_A, 7)).toEqual([
      expect.objectContaining({ aktion: eintrag, grund }),
    ]);
  });
});

/** LFH-387: während eines Benutzerkonflikts scheitert jeder Abgleich am Server (412) und stieße
 *  jedes Mal eine Prüfung an — also pausieren, statt alle 30 s gegen die Wand zu laufen. */
describe('„Alle gelesen“ der Eingänge in der Offline-Queue (LLH-1422)', () => {
  const gelesen = { art: 'eingaenge_gelesen' as const, daten: { bis_id: 42 } };

  it('sendet nach der Rückkehr und lädt den Verlauf neu, bevor die Zeile verschwindet', async () => {
    const { client, Wrapper } = wrapperFuer();
    const key = einsatzKeys.benachrichtigungVerlauf(7);
    client.setQueryData(key, { eintraege: [], ungelesen: 0 });
    vi.mocked(markiereBenachrichtigungenGelesen).mockResolvedValue(undefined);
    await schreibaktionEinreihen(BENUTZER_A, 7, gelesen);
    const beimEntfernen: (boolean | undefined)[] = [];
    const merke = () => beimEntfernen.push(client.getQueryState(key)?.isInvalidated);
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    try {
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
    }
    expect(markiereBenachrichtigungenGelesen).toHaveBeenCalledExactlyOnceWith(7, 42, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(beimEntfernen[0]).toBe(true);
  });

  it('bleibt bei einem Leitungsfehler stehen und geht beim nächsten Versuch genau einmal', async () => {
    vi.mocked(markiereBenachrichtigungenGelesen)
      .mockRejectedValueOnce(new NetzFehler())
      .mockResolvedValueOnce(undefined);
    await schreibaktionEinreihen(BENUTZER_A, 7, gelesen);
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(() => expect(markiereBenachrichtigungenGelesen).toHaveBeenCalledTimes(1));
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1, abgelehnt: 0 });
    window.dispatchEvent(new Event('online'));
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
    expect(markiereBenachrichtigungenGelesen).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('legt eine Ablehnung (Einsatz nicht mehr lesbar) unter „abgelehnt“ ab', async () => {
    vi.mocked(markiereBenachrichtigungenGelesen).mockRejectedValue(
      new ApiError(403, 'Keine Berechtigung'),
    );
    await schreibaktionEinreihen(BENUTZER_A, 7, gelesen);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
    expect(await schreibaktionenAbgelehntLaden(BENUTZER_A, 7)).toEqual([
      expect.objectContaining({ aktion: gelesen, grund: 'Keine Berechtigung' }),
    ]);
  });
});

describe('Einzeln quittierter Eingang in der Offline-Queue (LLH-1477)', () => {
  const quittiert = {
    art: 'benachrichtigung_quittiert' as const,
    daten: { benachrichtigung_id: 42 },
  };

  it.each([
    ['den Verlauf', einsatzKeys.benachrichtigungVerlauf(7), { eintraege: [], ungelesen: 0 }],
    ['die offenen Alarme', einsatzKeys.alarme(7), { entries: [], total: 0, unseen: 0 }],
  ])(
    'quittiert nach der Rückkehr und lädt %s neu, bevor die Zeile verschwindet',
    async (_, key, leer) => {
      const { client, Wrapper } = wrapperFuer();
      client.setQueryData<unknown>(key, leer);
      vi.mocked(quittiereBenachrichtigung).mockResolvedValue(undefined);
      await schreibaktionEinreihen(BENUTZER_A, 7, quittiert);
      const beimEntfernen: (boolean | undefined)[] = [];
      const merke = () => beimEntfernen.push(client.getQueryState(key)?.isInvalidated);
      window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
      try {
        renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
        await waitFor(async () =>
          expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
            ausstehend: 0,
            abgelehnt: 0,
          }),
        );
      } finally {
        window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
      }
      expect(quittiereBenachrichtigung).toHaveBeenCalledExactlyOnceWith(42, {
        offlineQueueBenutzerId: BENUTZER_A,
      });
      expect(beimEntfernen[0]).toBe(true);
    },
  );

  it('bleibt bei einem Leitungsfehler stehen und geht beim nächsten Versuch genau einmal', async () => {
    vi.mocked(quittiereBenachrichtigung)
      .mockRejectedValueOnce(new NetzFehler())
      .mockResolvedValueOnce(undefined);
    await schreibaktionEinreihen(BENUTZER_A, 7, quittiert);
    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(() => expect(quittiereBenachrichtigung).toHaveBeenCalledTimes(1));
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1, abgelehnt: 0 });
    window.dispatchEvent(new Event('online'));
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
    expect(quittiereBenachrichtigung).toHaveBeenCalledTimes(2);
    unmount();
  });

  it('räumt eine inzwischen aufgeräumte Benachrichtigung (404) ohne Karte ab', async () => {
    vi.mocked(quittiereBenachrichtigung).mockRejectedValue(new ApiError(404, 'Nicht gefunden'));
    await schreibaktionEinreihen(BENUTZER_A, 7, quittiert);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
    expect(quittiereBenachrichtigung).toHaveBeenCalledTimes(1);
  });

  it('legt eine andere Ablehnung unter „abgelehnt“ ab', async () => {
    vi.mocked(quittiereBenachrichtigung).mockRejectedValue(new ApiError(403, 'Keine Berechtigung'));
    await schreibaktionEinreihen(BENUTZER_A, 7, quittiert);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
    expect(await schreibaktionenAbgelehntLaden(BENUTZER_A, 7)).toEqual([
      expect.objectContaining({ aktion: quittiert, grund: 'Keine Berechtigung' }),
    ]);
  });

  it('gibt den Eingang nach einer Ablehnung wieder frei und lädt den Verlauf neu', async () => {
    const { client, Wrapper } = wrapperFuer();
    const key = einsatzKeys.benachrichtigungVerlauf(7);
    client.setQueryData(key, { eintraege: [], ungelesen: 0 });
    client.setQueryData(einsatzKeys.alarme(7), { entries: [], total: 0, unseen: 0 });
    gedaechtnis.add(42);
    vi.mocked(quittiereBenachrichtigung).mockRejectedValue(new ApiError(403, 'Keine Berechtigung'));
    await schreibaktionEinreihen(BENUTZER_A, 7, quittiert);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(() => expect(gedaechtnis.has(42)).toBe(false));
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(client.getQueryState(einsatzKeys.alarme(7))?.isInvalidated).toBe(true);
  });
});

describe('abgleichFuer (LFH-387)', () => {
  const anna = { id: 1 } as Parameters<typeof abgleichFuer>[0];
  it('gleicht für den angemeldeten Benutzer ab', () => {
    expect(abgleichFuer(anna, false)).toBe(1);
  });
  it('pausiert während eines Konflikts und ohne Benutzer', () => {
    expect(abgleichFuer(anna, true)).toBeUndefined();
    expect(abgleichFuer(null, false)).toBeUndefined();
  });
});

describe('Vorgemerktes einer beendeten Kopplung (LLH-1331)', () => {
  const geraet = {
    kopplung_id: 3,
    einsatz_id: 7,
    ansicht: 'uhs-tablet' as const,
    stelle_id: 2,
    uhs_id: 2,
    stelle: 'UHS Nord',
    bezeichnung: 'Tablet 1',
    laeuft_ab_at: '2026-11-01 18:00:00',
  };
  const nachsichtung = {
    art: 'sichtung' as const,
    person_id: 10,
    bezeichnung: 'R-012',
    daten: {
      kategorie: 'sk2' as const,
      notiz: null,
      client_id: 'sichtung-alt-1',
      zeitpunkt_at: '2026-11-01 14:10:00',
    },
  };

  it('neuer Code für dieselbe UHS sendet die Nachsichtung des alten Kontos mit Erfassungszeit', async () => {
    vi.mocked(erfasseSichtung).mockResolvedValue({ id: 99 } as never);
    await confirmGeraetKonto(BENUTZER_A, geraet);
    await schreibaktionEinreihen(BENUTZER_A, 7, nachsichtung);
    // Kopplung abgelaufen, neuer Code: neues Gerätekonto derselben UHS.
    await confirmGeraetKonto(BENUTZER_B, { ...geraet, kopplung_id: 4 });

    renderHook(() => useOfflineSync(BENUTZER_B), { wrapper: wrapperFuer().Wrapper });

    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_B, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
    expect(erfasseSichtung).toHaveBeenCalledExactlyOnceWith(7, 10, nachsichtung.daten, {
      offlineQueueBenutzerId: BENUTZER_B,
    });
  });

  it('neue Kopplung an einer anderen UHS sendet nichts', async () => {
    await confirmGeraetKonto(BENUTZER_A, geraet);
    await schreibaktionEinreihen(BENUTZER_A, 7, nachsichtung);
    await confirmGeraetKonto(BENUTZER_B, { ...geraet, kopplung_id: 4, stelle_id: 5, uhs_id: 5 });

    renderHook(() => useOfflineSync(BENUTZER_B), { wrapper: wrapperFuer().Wrapper });

    await new Promise((r) => setTimeout(r, 50));
    expect(erfasseSichtung).not.toHaveBeenCalled();
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 1 });
  });
});

describe('am Spiegel wird aus der Vormerkung ein Antrag (LLH-1492, Spec `spiegel-antraege`)', () => {
  const angenommen = { antrag: { id: 3, zustand: 'ausstehend' } };

  it('nimmt Person, Meldung und Ausgabe als angenommen, ohne Ablehnung und ohne Cache-Eintrag', async () => {
    const { client, Wrapper } = wrapperFuer();
    client.setQueryData<Person[]>(einsatzKeys.personen(7), []);
    client.setQueryData<Verpflegung>(einsatzKeys.verpflegung(7), {
      zeitfenster: [{ id: 9, ausgegeben: { gesamt: 100 } } as unknown as VerpflegungZeitfenster],
      stellen: [],
      empfaenger: { einheiten: [], abschnitte: [], betreuungsstellen: [] },
    });
    vi.mocked(legePersonAn).mockResolvedValue(angenommen as never);
    vi.mocked(legeMeldungAn).mockResolvedValue(angenommen as never);
    vi.mocked(erfasseAusgabe).mockResolvedValue(angenommen as never);
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { status: 'erfasst', client_id: 'person-1' },
    });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'meldung',
      daten: {
        absender: 'Hub',
        meldeweg: 'funk',
        inhalt: 'Lage',
        ereigniszeit: '2026-11-10 08:00:00',
        client_id: 'meldung-1',
      },
    });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'ausgabe',
      zeitfenster_id: 9,
      bezeichnung: 'Mittag',
      daten: { menge: 10, client_id: 'ausgabe-1' },
    });

    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
        ausstehend: 0,
        abgelehnt: 0,
        nicht_zugeordnet: 0,
      }),
    );
    // Kein Antrag landet als Person in der Liste, das Zeitfenster bleibt der Stand des Servers.
    expect(client.getQueryData(einsatzKeys.personen(7))).toEqual([]);
    expect(
      client.getQueryData<Verpflegung>(einsatzKeys.verpflegung(7))?.zeitfenster[0].ausgegeben
        .gesamt,
    ).toBe(100);
  });
});

describe('Abgleich an die Instanz gebunden (LLH-2205)', () => {
  const EIGEN = 'a'.repeat(32);
  const FREMD = 'f'.repeat(32);

  it('sendet nur Zeilen dieser Instanz, mit Kopf; fremde bleiben „nicht zugeordnet“', async () => {
    await schreibaktionEinreihen(
      BENUTZER_A,
      7,
      { art: 'person', daten: { client_id: 'person-eigen' } },
      EIGEN,
    );
    await schreibaktionEinreihen(
      BENUTZER_A,
      7,
      { art: 'person', daten: { client_id: 'person-fremd' } },
      FREMD,
    );
    await queueEinreihen(
      BENUTZER_A,
      7,
      { typ: 'meldung', inhalt: 'Fremd', client_id: 'etb-fremd' },
      FREMD,
    );

    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A, EIGEN), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7, EIGEN)).toEqual({
        ausstehend: 0,
        abgelehnt: 0,
        nicht_zugeordnet: 2,
      }),
    );
    expect(legePersonAn).toHaveBeenCalledExactlyOnceWith(
      7,
      expect.objectContaining({ client_id: 'person-eigen' }),
      { offlineQueueBenutzerId: BENUTZER_A, offlineQueueInstanz: EIGEN },
    );
    expect(erfasseEtb).not.toHaveBeenCalled();
    unmount();
  });

  it('sendet Altbestand ohne Kennung erst nach der Übernahme, dann mit Kopf', async () => {
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { client_id: 'person-alt' },
    });
    await schreibaktionEinreihen(
      BENUTZER_A,
      7,
      { art: 'person', daten: { client_id: 'person-neu' } },
      EIGEN,
    );

    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A, EIGEN), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7, EIGEN)).toMatchObject({ ausstehend: 0 }),
    );
    expect(legePersonAn).toHaveBeenCalledExactlyOnceWith(
      7,
      expect.objectContaining({ client_id: 'person-neu' }),
      { offlineQueueBenutzerId: BENUTZER_A, offlineQueueInstanz: EIGEN },
    );

    expect(await queueAltbestandUebernehmen(BENUTZER_A, EIGEN)).toBe(1);
    await waitFor(() => expect(legePersonAn).toHaveBeenCalledTimes(2));
    expect(legePersonAn).toHaveBeenLastCalledWith(
      7,
      expect.objectContaining({ client_id: 'person-alt' }),
      { offlineQueueBenutzerId: BENUTZER_A, offlineQueueInstanz: EIGEN },
    );
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7, EIGEN)).toMatchObject({ ausstehend: 0 }),
    );
    unmount();
  });

  it('behält eine Zeile, die der Server einer anderen Instanz zuordnet (412)', async () => {
    vi.mocked(legePersonAn).mockRejectedValue(
      new ApiError(412, 'Offline-Eintrag gehört zu einer anderen Instanz'),
    );
    await schreibaktionEinreihen(
      BENUTZER_A,
      7,
      { art: 'person', daten: { client_id: 'person-412' } },
      EIGEN,
    );

    const { unmount } = renderHook(() => useOfflineSync(BENUTZER_A, EIGEN), {
      wrapper: wrapperFuer().Wrapper,
    });
    await waitFor(() => expect(legePersonAn).toHaveBeenCalledOnce());
    expect(await queueZaehlerLaden(BENUTZER_A, 7, EIGEN)).toEqual({
      ausstehend: 1,
      abgelehnt: 0,
      nicht_zugeordnet: 0,
    });
    unmount();
  });
});

describe('Anruf am Informationstelefon in der Offline-Queue (LLH-2494)', () => {
  const anruf = {
    art: 'anruf' as const,
    daten: {
      anliegen: 'hinweis' as const,
      notiz: 'Baum auf Straße',
      client_id: 'anruf-1',
      eingang_at: '2026-12-06 12:12:00',
    },
  };

  it('sendet mit dem Queue-Besitzer und lädt das Protokoll nach, bevor die Zeile verschwindet', async () => {
    const { client, Wrapper } = wrapperFuer();
    const keys = [einsatzKeys.infotelefonListe(7, 'alle'), einsatzKeys.infotelefonZaehler(7)];
    for (const key of keys) client.setQueryData(key, []);
    vi.mocked(erfasseAnruf).mockResolvedValue({ id: 9 } as never);
    await schreibaktionEinreihen(BENUTZER_A, 7, anruf);
    const beimEntfernen: (boolean | undefined)[] = [];
    const merke = () =>
      beimEntfernen.push(client.getQueryState(einsatzKeys.infotelefonZaehler(7))?.isInvalidated);
    window.addEventListener(OFFLINE_QUEUE_EVENT, merke);
    // Die Seite merkt sich die Kennung als eigene, BEVOR die Liste neu lädt (Zufluss-Schleuse).
    const gesendet: unknown[] = [];
    const hoere = (e: Event) =>
      gesendet.push({
        ...(e as CustomEvent).detail,
        listeSchonNeu: client.getQueryState(einsatzKeys.infotelefonListe(7, 'alle'))?.isInvalidated,
      });
    window.addEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, hoere);
    try {
      renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: Wrapper });
      await waitFor(async () =>
        expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({
          ausstehend: 0,
          abgelehnt: 0,
        }),
      );
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, merke);
      window.removeEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, hoere);
    }
    expect(gesendet).toEqual([
      { art: 'anruf', benutzerId: BENUTZER_A, einsatzId: 7, anrufId: 9, listeSchonNeu: false },
    ]);
    expect(erfasseAnruf).toHaveBeenCalledExactlyOnceWith(7, anruf.daten, {
      offlineQueueBenutzerId: BENUTZER_A,
    });
    expect(beimEntfernen[0]).toBe(true);
    for (const key of keys)
      expect(client.getQueryState(key)?.isInvalidated, String(key)).toBe(true);
  });

  it('am Spiegel ist die Zeile mit dem Antrag erledigt', async () => {
    vi.mocked(erfasseAnruf).mockResolvedValue({
      antrag: { id: 3, zustand: 'ausstehend' },
    } as never);
    await schreibaktionEinreihen(BENUTZER_A, 7, anruf);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 }),
    );
  });

  it.each([
    [409, 'Einsatz ist abgeschlossen'],
    [403, 'Keine Berechtigung'],
  ])('legt eine Ablehnung %i beim Nachsenden unter „abgelehnt“ ab', async (status, grund) => {
    vi.mocked(erfasseAnruf).mockRejectedValue(new ApiError(status, grund));
    await schreibaktionEinreihen(BENUTZER_A, 7, anruf);
    renderHook(() => useOfflineSync(BENUTZER_A), { wrapper: wrapperFuer().Wrapper });
    await waitFor(async () =>
      expect(await queueZaehlerLaden(BENUTZER_A, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 1 }),
    );
    expect(await schreibaktionenAbgelehntLaden(BENUTZER_A, 7)).toEqual([
      expect.objectContaining({ aktion: anruf, grund }),
    ]);
  });
});

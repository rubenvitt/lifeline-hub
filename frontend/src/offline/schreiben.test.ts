import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { meldeBelegung } from '../api/betreuung';
import { meldeStand } from '../api/evakuierung';
import { ApiError, NetzFehler } from '../api/client';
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
import { erfasseAusgabe } from '../api/verpflegung';
import { bucheEintreffen } from '../api/einsatzBereitstellungsraum';
import { legeSchadenAn } from '../api/einsatzSchaden';
import { erledigeErinnerung, quittiereErinnerung } from '../api/erinnerungen';
import { erfasseAnruf } from '../api/infotelefon';
import { sendAbmeldung, sendRegistrierung } from '../api/betreuungRegistrierung';
import {
  markiereBenachrichtigungenGelesen,
  quittiereBenachrichtigung,
} from '../api/benachrichtigungen';
import { OFFLINE_QUEUE_EVENT, queueLeerenFuerTests, schreibaktionenLaden } from './queue';
import { merkeServerzeit, serveruhrVergessenFuerTests } from './serveruhr';
import {
  erfasseAnrufOfflineFaehig,
  erfasseBelegungOfflineFaehig,
  erfasseEintreffenOfflineFaehig,
  erfasseMeldungOfflineFaehig,
  erfassePersonOfflineFaehig,
  erfasseSchadenOfflineFaehig,
  erfasseStandOfflineFaehig,
  erfasseVerpflegungsausgabeOfflineFaehig,
  merkeVerpflegungsausgabeVor,
  saveAbmeldungOfflineCapable,
  saveBenachrichtigungQuittiertOfflineCapable,
  saveEingaengeGelesenOfflineCapable,
  saveErinnerungAbschlussOfflineCapable,
  savePersonEintragOfflineCapable,
  saveRegistrierungOfflineCapable,
} from './schreiben';

vi.mock('../api/einsatzPerson', async (importOriginal) => {
  const original = await importOriginal<typeof import('../api/einsatzPerson')>();
  return {
    ...original,
    legePersonAn: vi.fn(),
    erfasseSichtung: vi.fn(),
    erfasseVerbleib: vi.fn(),
    legeNotizAn: vi.fn(),
    saveTransport: vi.fn(),
    saveAnlass: vi.fn(),
    createMassnahme: vi.fn(),
    createVerletzung: vi.fn(),
  };
});
vi.mock('../api/meldungen', () => ({ legeMeldungAn: vi.fn() }));
vi.mock('../api/betreuung', () => ({ meldeBelegung: vi.fn() }));
vi.mock('../api/evakuierung', () => ({ meldeStand: vi.fn() }));
vi.mock('../api/verpflegung', () => ({ erfasseAusgabe: vi.fn() }));
vi.mock('../api/einsatzBereitstellungsraum', () => ({ bucheEintreffen: vi.fn() }));
vi.mock('../api/einsatzSchaden', () => ({ legeSchadenAn: vi.fn() }));
vi.mock('../api/erinnerungen', () => ({
  erledigeErinnerung: vi.fn(),
  quittiereErinnerung: vi.fn(),
}));
vi.mock('../api/infotelefon', () => ({ erfasseAnruf: vi.fn() }));
vi.mock('../api/betreuungRegistrierung', () => ({
  sendRegistrierung: vi.fn(),
  sendAbmeldung: vi.fn(),
}));
vi.mock('../api/benachrichtigungen', () => ({
  markiereBenachrichtigungenGelesen: vi.fn(),
  quittiereBenachrichtigung: vi.fn(),
}));

function online(wert: boolean): void {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: wert });
}

beforeEach(async () => {
  vi.clearAllMocks();
  online(true);
  serveruhrVergessenFuerTests();
  await queueLeerenFuerTests();
});

describe('offlinefähige Fachschreibvorgänge (LFH-334)', () => {
  it('merkt eine vermisste Person offline atomar mit stabiler client_id vor', async () => {
    online(false);
    const ergebnis = await erfassePersonOfflineFaehig(11, 7, {
      name: 'Muster',
      status: 'vermisst',
      client_id: 'person-1',
    });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'person-1', grund: 'offline' });
    expect(legePersonAn).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(11, 7)).toEqual([
      expect.objectContaining({
        aktion: {
          art: 'person',
          daten: {
            name: 'Muster',
            status: 'vermisst',
            client_id: 'person-1',
            zeitpunkt_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/),
          },
        },
      }),
    ]);
  });

  it('reiht einen normalisierten Netzfehler ein, fachliche 4xx aber nicht', async () => {
    vi.mocked(legePersonAn).mockRejectedValueOnce(new NetzFehler());
    await expect(erfassePersonOfflineFaehig(11, 7, { client_id: 'person-2' })).resolves.toEqual({
      zustand: 'vorgemerkt',
      client_id: 'person-2',
      grund: 'offline',
    });

    vi.mocked(legePersonAn).mockRejectedValueOnce(new ApiError(422, 'Ungültig'));
    await expect(
      erfassePersonOfflineFaehig(11, 7, { client_id: 'person-3' }),
    ).rejects.toMatchObject({ status: 422 });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(1);
    expect(legePersonAn).toHaveBeenNthCalledWith(
      1,
      7,
      expect.objectContaining({ client_id: 'person-2' }),
      { offlineQueueBenutzerId: 11 },
    );
    expect(legePersonAn).toHaveBeenNthCalledWith(
      2,
      7,
      expect.objectContaining({ client_id: 'person-3' }),
      { offlineQueueBenutzerId: 11 },
    );
  });

  it('liefert online die serverseitig nummerierte Meldung zurück', async () => {
    const meldung = { id: 9, lfd_nr: 47 } as Awaited<ReturnType<typeof legeMeldungAn>>;
    vi.mocked(legeMeldungAn).mockResolvedValue(meldung);
    const ergebnis = await erfasseMeldungOfflineFaehig(11, 7, {
      absender: 'ELW',
      meldeweg: 'funk',
      inhalt: 'Lage',
      ereigniszeit: '2026-08-06 12:00:00',
      client_id: 'meldung-1',
    });
    expect(ergebnis).toEqual({ zustand: 'gesendet', daten: meldung });
    expect(legeMeldungAn).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ client_id: 'meldung-1' }),
      { offlineQueueBenutzerId: 11 },
    );
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });
});

describe('Grund des Vormerkens (LLH-1758)', () => {
  const meldung = {
    absender: 'ELW',
    meldeweg: 'funk' as const,
    inhalt: 'Lage',
    ereigniszeit: '2026-08-06 12:00:00',
  };

  it('ohne Netz heißt der Grund offline', async () => {
    online(false);
    await expect(
      erfasseMeldungOfflineFaehig(11, 7, { ...meldung, client_id: 'm-1' }),
    ).resolves.toEqual({ zustand: 'vorgemerkt', client_id: 'm-1', grund: 'offline' });
  });

  it('eine 500 des eigenen Servers heißt Serverfehler, nicht offline', async () => {
    vi.mocked(legeMeldungAn).mockRejectedValueOnce(
      new ApiError(500, 'Interner Fehler', { vomAnwendungsserver: true }),
    );
    await expect(
      erfasseMeldungOfflineFaehig(11, 7, { ...meldung, client_id: 'm-2' }),
    ).resolves.toEqual({ zustand: 'vorgemerkt', client_id: 'm-2', grund: 'serverfehler' });
  });

  it('ein Gateway-502 ohne Umschlag bleibt offline', async () => {
    vi.mocked(meldeStand).mockRejectedValueOnce(new ApiError(502, 'Bad Gateway'));
    const ergebnis = await erfasseStandOfflineFaehig(11, 7, { id: 3, bezeichnung: 'Nord' }, {
      client_id: 's-1',
    } as Parameters<typeof erfasseStandOfflineFaehig>[3]);
    expect(ergebnis).toMatchObject({ zustand: 'vorgemerkt', grund: 'offline' });
  });

  it('die Stand-Meldung nach einer 503 des eigenen Servers heißt Serverfehler', async () => {
    vi.mocked(meldeStand).mockRejectedValueOnce(
      new ApiError(503, 'Überlast', { vomAnwendungsserver: true }),
    );
    const ergebnis = await erfasseStandOfflineFaehig(11, 7, { id: 3, bezeichnung: 'Nord' }, {
      client_id: 's-2',
    } as Parameters<typeof erfasseStandOfflineFaehig>[3]);
    expect(ergebnis).toMatchObject({ zustand: 'vorgemerkt', grund: 'serverfehler' });
  });
});

describe('offlinefähige Stand- und Belegungsmeldungen (LFH-675)', () => {
  const bezirk = { id: 3, bezeichnung: 'Uferstraße 12–40' };
  const stelle = { id: 4, bezeichnung: 'Turnhalle Ost' };

  // Nur `Date` fälschen: IndexedDB (fake-indexeddb) hängt an echten Timern.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-24T08:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('merkt offline mit dem Erfassungszeitpunkt vor (D6)', async () => {
    online(false);
    const ergebnis = await erfasseStandOfflineFaehig(11, 7, bezirk, {
      evakuiert: 200,
      erhebung: 'gezaehlt',
      client_id: 'stand-1',
    });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'stand-1', grund: 'offline' });
    expect(meldeStand).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(11, 7)).toEqual([
      expect.objectContaining({
        aktion: {
          art: 'stand',
          bezirk_id: 3,
          bezeichnung: 'Uferstraße 12–40',
          daten: {
            evakuiert: 200,
            erhebung: 'gezaehlt',
            client_id: 'stand-1',
            zeitpunkt_at: '2026-09-24 08:00:00',
          },
        },
      }),
    ]);
  });

  it('lässt einen eingetragenen Zeitpunkt beim Vormerken stehen', async () => {
    online(false);
    await erfasseBelegungOfflineFaehig(11, 7, stelle, {
      belegt: 37,
      zeitpunkt_at: '2026-09-24 07:30:00',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion).toMatchObject({
      art: 'belegung',
      stelle_id: 4,
      bezeichnung: 'Turnhalle Ost',
      daten: { belegt: 37, zeitpunkt_at: '2026-09-24 07:30:00' },
    });
    expect(zeile.aktion.daten).toHaveProperty('client_id', expect.any(String));
  });

  it('sendet online ohne zugesetzten Zeitpunkt — der Server nimmt seine Uhr', async () => {
    const antwort = { meldung_id: 5 } as Awaited<ReturnType<typeof meldeBelegung>>;
    vi.mocked(meldeBelegung).mockResolvedValue(antwort);
    const ergebnis = await erfasseBelegungOfflineFaehig(11, 7, stelle, {
      belegt: 37,
      client_id: 'beleg-1',
    });
    expect(ergebnis).toEqual({ zustand: 'gesendet', daten: antwort });
    expect(meldeBelegung).toHaveBeenCalledWith(
      7,
      4,
      { belegt: 37, client_id: 'beleg-1' },
      { offlineQueueBenutzerId: 11 },
    );
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('merkt nach transientem Fehler mit DERSELBEN client_id vor, fachliche 4xx wirft', async () => {
    vi.mocked(meldeStand).mockRejectedValueOnce(new NetzFehler());
    const ergebnis = await erfasseStandOfflineFaehig(11, 7, bezirk, {
      evakuiert: 480,
      erhebung: 'geschaetzt',
    });
    expect(ergebnis.zustand).toBe('vorgemerkt');
    const gesendet = vi.mocked(meldeStand).mock.calls[0][2];
    expect(gesendet.client_id).toEqual(expect.any(String));
    expect(gesendet).not.toHaveProperty('zeitpunkt_at');
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ...gesendet, zeitpunkt_at: '2026-09-24 08:00:00' });
    expect(ergebnis).toEqual({
      zustand: 'vorgemerkt',
      client_id: gesendet.client_id,
      grund: 'offline',
    });

    vi.mocked(meldeStand).mockRejectedValueOnce(new ApiError(409, 'storniert'));
    await expect(
      erfasseStandOfflineFaehig(11, 7, bezirk, { evakuiert: 1, erhebung: 'gezaehlt' }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(1);
  });
});

describe('offlinefähige Verpflegungsausgaben (LFH-688)', () => {
  const mittag = { id: 9, bezeichnung: 'Mittag' };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-24T09:40:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('merkt offline mit dem Erfassungszeitpunkt vor und liest die Aktion unverändert zurück', async () => {
    online(false);
    const ergebnis = await erfasseVerpflegungsausgabeOfflineFaehig(11, 7, mittag, {
      menge: 120,
      ort: 'Verpflegungsstelle Deich',
      sonderkost: { vegan: 3 },
      client_id: 'ausgabe-1',
    });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'ausgabe-1', grund: 'offline' });
    expect(erfasseAusgabe).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(11, 7)).toEqual([
      expect.objectContaining({
        aktion: {
          art: 'ausgabe',
          zeitfenster_id: 9,
          bezeichnung: 'Mittag',
          daten: {
            menge: 120,
            ort: 'Verpflegungsstelle Deich',
            sonderkost: { vegan: 3 },
            client_id: 'ausgabe-1',
            zeitpunkt_at: '2026-09-24 09:40:00',
          },
        },
      }),
    ]);
  });

  it('lässt einen eingetragenen Zeitpunkt beim Vormerken stehen', async () => {
    online(false);
    await erfasseVerpflegungsausgabeOfflineFaehig(11, 7, mittag, {
      menge: 5,
      zeitpunkt_at: '2026-09-24 07:30:00',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toMatchObject({ menge: 5, zeitpunkt_at: '2026-09-24 07:30:00' });
    expect(zeile.aktion.daten).toHaveProperty('client_id', expect.any(String));
  });

  it('sendet online ohne zugesetzten Zeitpunkt — der Server nimmt seine Uhr', async () => {
    const antwort = { ausgabe_id: 5 } as Awaited<ReturnType<typeof erfasseAusgabe>>;
    vi.mocked(erfasseAusgabe).mockResolvedValue(antwort);
    const ergebnis = await erfasseVerpflegungsausgabeOfflineFaehig(11, 7, mittag, {
      menge: 120,
      client_id: 'ausgabe-2',
    });
    expect(ergebnis).toEqual({ zustand: 'gesendet', daten: antwort });
    expect(erfasseAusgabe).toHaveBeenCalledWith(
      7,
      9,
      { menge: 120, client_id: 'ausgabe-2' },
      { offlineQueueBenutzerId: 11 },
    );
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('merkt nach transientem Fehler mit DERSELBEN client_id vor, fachliche 4xx wirft', async () => {
    vi.mocked(erfasseAusgabe).mockRejectedValueOnce(new NetzFehler());
    const ergebnis = await erfasseVerpflegungsausgabeOfflineFaehig(11, 7, mittag, { menge: 120 });
    expect(ergebnis.zustand).toBe('vorgemerkt');
    const gesendet = vi.mocked(erfasseAusgabe).mock.calls[0][2];
    expect(gesendet.client_id).toEqual(expect.any(String));
    expect(gesendet).not.toHaveProperty('zeitpunkt_at');
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ...gesendet, zeitpunkt_at: '2026-09-24 09:40:00' });
    expect(ergebnis).toEqual({
      zustand: 'vorgemerkt',
      client_id: gesendet.client_id,
      grund: 'offline',
    });

    vi.mocked(erfasseAusgabe).mockRejectedValueOnce(new ApiError(404, 'Nicht gefunden'));
    await expect(
      erfasseVerpflegungsausgabeOfflineFaehig(11, 7, mittag, { menge: 1 }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(1);
  });
});

describe('Aufnahme einer Person ohne Netz mit Erfassungszeit (LLH-1330)', () => {
  const SERVER = Date.parse('2026-10-18T14:10:00Z');

  // Die Geräteuhr geht 5 min vor, der Server hat vor dem Ausfall einmal geantwortet.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SERVER + 5 * 60_000);
    merkeServerzeit(new Response(null, { headers: { Date: new Date(SERVER).toUTCString() } }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('die vorgemerkte Aufnahme trägt zeitpunkt_at nach der Serveruhr', async () => {
    online(false);
    const ergebnis = await erfassePersonOfflineFaehig(11, 7, {
      sichtung: 'sk2',
      uhs_id: 4,
      client_id: 'aufnahme-1',
    });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'aufnahme-1', grund: 'offline' });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion).toEqual({
      art: 'person',
      daten: {
        sichtung: 'sk2',
        uhs_id: 4,
        status: 'erfasst',
        client_id: 'aufnahme-1',
        zeitpunkt_at: '2026-10-18 14:10:00',
      },
    });
  });

  it('online ohne Zeitpunkt, nach Netzfehler vorgemerkt mit derselben client_id und Zeit', async () => {
    vi.mocked(legePersonAn).mockRejectedValueOnce(new NetzFehler());
    const ergebnis = await erfassePersonOfflineFaehig(11, 7, { sichtung: 'sk3' });
    expect(ergebnis.zustand).toBe('vorgemerkt');
    const gesendet = vi.mocked(legePersonAn).mock.calls[0][1];
    expect(gesendet).not.toHaveProperty('zeitpunkt_at');
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ...gesendet, zeitpunkt_at: '2026-10-18 14:10:00' });
  });

  it('ein eingetragener Zeitpunkt bleibt', async () => {
    online(false);
    await erfassePersonOfflineFaehig(11, 7, { zeitpunkt_at: '2026-10-18 14:02:00' });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toHaveProperty('zeitpunkt_at', '2026-10-18 14:02:00');
  });
});

describe('Erfassungszeitpunkt nach der Serveruhr (LFH-705)', () => {
  const bezirk = { id: 3, bezeichnung: 'Uferstraße 12–40' };
  const stelle = { id: 4, bezeichnung: 'Turnhalle Ost' };
  const SERVER = Date.parse('2026-10-01T10:00:00Z');
  const VORLAUF = 5 * 60_000;

  // Die Geräteuhr geht 5 min vor, der Server hat vor dem Ausfall einmal geantwortet.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SERVER + VORLAUF);
    merkeServerzeit(new Response(null, { headers: { Date: new Date(SERVER).toUTCString() } }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('merkt Stand- und Belegungsmeldung mit der Serverzeit vor, nicht der Geräteuhr', async () => {
    online(false);
    await erfasseStandOfflineFaehig(11, 7, bezirk, {
      evakuiert: 200,
      erhebung: 'gezaehlt',
      client_id: 'stand-uhr',
    });
    await erfasseBelegungOfflineFaehig(11, 7, stelle, { belegt: 37, client_id: 'beleg-uhr' });
    const zeilen = await schreibaktionenLaden(11, 7);
    expect(zeilen.map((z) => z.aktion.daten)).toEqual([
      expect.objectContaining({ client_id: 'stand-uhr', zeitpunkt_at: '2026-10-01 10:00:00' }),
      expect.objectContaining({ client_id: 'beleg-uhr', zeitpunkt_at: '2026-10-01 10:00:00' }),
    ]);
  });

  it('ohne Messung gilt die Geräteuhr', async () => {
    serveruhrVergessenFuerTests();
    online(false);
    await erfasseBelegungOfflineFaehig(11, 7, stelle, { belegt: 37 });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toHaveProperty('zeitpunkt_at', '2026-10-01 10:05:00');
  });

  it('lässt einen eingetragenen Zeitpunkt unverändert', async () => {
    online(false);
    await erfasseStandOfflineFaehig(11, 7, bezirk, {
      evakuiert: 200,
      erhebung: 'gezaehlt',
      zeitpunkt_at: '2026-10-01 09:30:00',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toHaveProperty('zeitpunkt_at', '2026-10-01 09:30:00');
  });

  it('der Online-Versuch trägt weiter keinen Zeitpunkt', async () => {
    vi.mocked(meldeStand).mockResolvedValue({} as Awaited<ReturnType<typeof meldeStand>>);
    await erfasseStandOfflineFaehig(11, 7, bezirk, { evakuiert: 480, erhebung: 'gezaehlt' });
    expect(vi.mocked(meldeStand).mock.calls[0][2]).not.toHaveProperty('zeitpunkt_at');
  });

  it('nimmt den Zeitpunkt vor dem Online-Versuch, nicht nach seinem Timeout', async () => {
    vi.mocked(meldeBelegung).mockImplementationOnce(async () => {
      vi.setSystemTime(Date.now() + 15_000);
      throw new NetzFehler();
    });
    await erfasseBelegungOfflineFaehig(11, 7, stelle, { belegt: 37 });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toHaveProperty('zeitpunkt_at', '2026-10-01 10:00:00');
  });

  it('stempelt auch eine vorgemerkte Verpflegungsausgabe nach der Serveruhr (LFH-688)', async () => {
    online(false);
    await erfasseVerpflegungsausgabeOfflineFaehig(
      11,
      7,
      { id: 9, bezeichnung: 'Mittag' },
      {
        menge: 120,
        client_id: 'ausgabe-uhr',
      },
    );
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toHaveProperty('zeitpunkt_at', '2026-10-01 10:00:00');
  });
});

describe('Sammlung direkt vormerken (LLH-1032, design.md D5)', () => {
  const mittag = { id: 9, bezeichnung: 'Mittag' };
  const SERVER = Date.parse('2026-10-01T10:00:00Z');

  // Die Geräteuhr geht 5 min vor; der Server hat einmal geantwortet.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SERVER + 5 * 60_000);
    merkeServerzeit(new Response(null, { headers: { Date: new Date(SERVER).toUTCString() } }));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('schreibt online ohne Sendeversuch in die Queue, mit client_id und Zeit nach der Serveruhr', async () => {
    const ereignisse: Event[] = [];
    const hoerer = (e: Event) => ereignisse.push(e);
    window.addEventListener(OFFLINE_QUEUE_EVENT, hoerer);
    try {
      const ergebnis = await merkeVerpflegungsausgabeVor(11, 7, mittag, {
        menge: 7,
        sonderkost: { vegetarisch: 2 },
      });
      expect(erfasseAusgabe).not.toHaveBeenCalled();
      const [zeile] = await schreibaktionenLaden(11, 7);
      expect(zeile.aktion).toEqual({
        art: 'ausgabe',
        zeitfenster_id: 9,
        bezeichnung: 'Mittag',
        daten: {
          menge: 7,
          sonderkost: { vegetarisch: 2 },
          client_id: expect.any(String),
          zeitpunkt_at: '2026-10-01 10:00:00',
        },
      });
      expect(ergebnis).toEqual({
        zustand: 'vorgemerkt',
        client_id: (zeile.aktion.daten as { client_id: string }).client_id,
        grund: 'offline',
      });
      expect(ereignisse.length).toBeGreaterThan(0);
    } finally {
      window.removeEventListener(OFFLINE_QUEUE_EVENT, hoerer);
    }
  });

  it('eine Sammlung an einer Stelle trägt die Stelle in die Queue (LLH-1040, D13 Punkt 8)', async () => {
    await merkeVerpflegungsausgabeVor(11, 7, mittag, { menge: 4, verpflegungsstelle_id: 21 });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion).toMatchObject({
      art: 'ausgabe',
      zeitfenster_id: 9,
      daten: { menge: 4, verpflegungsstelle_id: 21 },
    });
  });

  it('zwei Sammlungen tragen zwei verschiedene client_id', async () => {
    await merkeVerpflegungsausgabeVor(11, 7, mittag, { menge: 1 });
    await merkeVerpflegungsausgabeVor(11, 7, mittag, { menge: 2 });
    const zeilen = await schreibaktionenLaden(11, 7);
    const ids = zeilen.map((z) => (z.aktion.daten as { client_id: string }).client_id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('offlinefähiges Eintreffen am Bereitstellungsraum (LLH-1075 Teil III)', () => {
  const sportplatz = { id: 4, bezeichnung: 'BR Sportplatz' };
  const unangemeldet = { unangemeldet: { fahrzeuge: [{ funkrufname: 'FL-MUS 1-44-1' }] } };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-16T12:12:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('merkt offline mit client_id, Erfassungszeitpunkt, Raum und Kraft vor', async () => {
    online(false);
    const ergebnis = await erfasseEintreffenOfflineFaehig(11, 7, sportplatz, 'FL-MUS 1-44-1', {
      ...unangemeldet,
      client_id: 'e-1',
    });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'e-1', grund: 'offline' });
    expect(bucheEintreffen).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(11, 7)).toEqual([
      expect.objectContaining({
        aktion: {
          art: 'eintreffen',
          br_id: 4,
          bezeichnung: 'BR Sportplatz',
          name: 'FL-MUS 1-44-1',
          daten: { ...unangemeldet, client_id: 'e-1', zeitpunkt_at: '2026-10-16 12:12:00' },
        },
      }),
    ]);
  });

  it('sendet online mit client_id und Queue-Besitzer, ohne Zeitpunkt', async () => {
    const antwort = { einheit_id: 30 } as Awaited<ReturnType<typeof bucheEintreffen>>;
    vi.mocked(bucheEintreffen).mockResolvedValue(antwort);
    const kraft = { kraft: { objekt_typ: 'einheit' as const, objekt_id: 30 } };
    const ergebnis = await erfasseEintreffenOfflineFaehig(11, 7, sportplatz, 'HLF 20', kraft);
    expect(ergebnis).toEqual({ zustand: 'gesendet', daten: antwort });
    const [einsatz, br, gesendet, optionen] = vi.mocked(bucheEintreffen).mock.calls[0];
    expect([einsatz, br, optionen]).toEqual([7, 4, { offlineQueueBenutzerId: 11 }]);
    expect(gesendet).toEqual({ ...kraft, client_id: expect.any(String) });
    expect(gesendet).not.toHaveProperty('zeitpunkt_at');
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('abgerissene Antwort: merkt mit DERSELBEN client_id vor, damit der Server sie wiedererkennt', async () => {
    vi.mocked(bucheEintreffen).mockRejectedValueOnce(new NetzFehler());
    const ergebnis = await erfasseEintreffenOfflineFaehig(11, 7, sportplatz, 'FL', unangemeldet);
    const gesendet = vi.mocked(bucheEintreffen).mock.calls[0][2];
    expect(gesendet.client_id).toEqual(expect.any(String));
    expect(ergebnis).toEqual({
      zustand: 'vorgemerkt',
      client_id: gesendet.client_id,
      grund: 'offline',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ...gesendet, zeitpunkt_at: '2026-10-16 12:12:00' });
  });

  it('eine fachliche Ablehnung (Raum nicht in Betrieb) wirft und merkt nichts vor', async () => {
    vi.mocked(bucheEintreffen).mockRejectedValueOnce(new ApiError(422, 'BR nicht aktiv'));
    await expect(
      erfasseEintreffenOfflineFaehig(11, 7, sportplatz, 'FL', unangemeldet),
    ).rejects.toMatchObject({ status: 422 });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });
});

describe('Schaden ohne Netz anlegen (LLH-2495)', () => {
  const eingabe = { typ: 'sachschaden' as const, ausmass: 'mittel' as const, ort: 'Hauptstr. 3' };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T09:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('Schaden ohne Netz wird mit client_id und Erfassungszeit vorgemerkt', async () => {
    online(false);
    const ergebnis = await erfasseSchadenOfflineFaehig(11, 7, 'Sachschaden · Hauptstr. 3', eingabe);
    expect(ergebnis).toEqual({
      zustand: 'vorgemerkt',
      client_id: expect.any(String),
      grund: 'offline',
    });
    expect(legeSchadenAn).not.toHaveBeenCalled();
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion).toEqual({
      art: 'schaden',
      bezeichnung: 'Sachschaden · Hauptstr. 3',
      daten: { ...eingabe, client_id: expect.any(String), zeitpunkt_at: '2026-12-06 09:00:00' },
    });
  });

  it('sendet online mit client_id und Queue-Besitzer, ohne Zeitpunkt', async () => {
    const antwort = { id: 5 } as Awaited<ReturnType<typeof legeSchadenAn>>;
    vi.mocked(legeSchadenAn).mockResolvedValue(antwort);
    const ergebnis = await erfasseSchadenOfflineFaehig(11, 7, 'Sachschaden', eingabe);
    expect(ergebnis).toEqual({ zustand: 'gesendet', daten: antwort });
    const [einsatz, gesendet, optionen] = vi.mocked(legeSchadenAn).mock.calls[0];
    expect([einsatz, optionen]).toEqual([7, { offlineQueueBenutzerId: 11 }]);
    expect(gesendet).toEqual({ ...eingabe, client_id: expect.any(String) });
    expect(gesendet).not.toHaveProperty('zeitpunkt_at');
  });

  it('Abbruch nach dem Senden merkt dieselbe client_id vor', async () => {
    vi.mocked(legeSchadenAn).mockRejectedValueOnce(new NetzFehler());
    const ergebnis = await erfasseSchadenOfflineFaehig(11, 7, 'Sachschaden', eingabe);
    const gesendet = vi.mocked(legeSchadenAn).mock.calls[0][1];
    expect(ergebnis).toMatchObject({ zustand: 'vorgemerkt', client_id: gesendet.client_id });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ...gesendet, zeitpunkt_at: '2026-12-06 09:00:00' });
  });

  it('eine fachliche Ablehnung wirft und merkt nichts vor', async () => {
    vi.mocked(legeSchadenAn).mockRejectedValueOnce(new ApiError(422, 'Ort fehlt'));
    await expect(erfasseSchadenOfflineFaehig(11, 7, 'Sachschaden', eingabe)).rejects.toMatchObject({
      status: 422,
    });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });
});

describe('Erinnerung ohne Netz erledigen oder erübrigen (LLH-2495, ADR-0166)', () => {
  const erinnerung = { id: 42, titel: 'Lagemeldung S2' };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T09:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('Erinnerung erledigt ohne Netz', async () => {
    online(false);
    expect(await saveErinnerungAbschlussOfflineCapable(11, 7, erinnerung, 'erledigt')).toEqual({
      zustand: 'vorgemerkt',
      grund: 'offline',
    });
    expect(erledigeErinnerung).not.toHaveBeenCalled();
    expect((await schreibaktionenLaden(11, 7)).map((z) => z.aktion)).toEqual([
      {
        art: 'erinnerung_abschluss',
        erinnerung_id: 42,
        bezeichnung: 'Lagemeldung S2',
        daten: { ziel: 'erledigt', zeitpunkt_at: '2026-12-06 09:00:00' },
      },
    ]);
  });

  it('sendet online ohne Zeitpunkt mit dem erwarteten Benutzer', async () => {
    const antwort = { id: 42 } as Awaited<ReturnType<typeof quittiereErinnerung>>;
    vi.mocked(quittiereErinnerung).mockResolvedValue(antwort);
    expect(await saveErinnerungAbschlussOfflineCapable(11, 7, erinnerung, 'quittiert')).toEqual({
      zustand: 'gesendet',
      daten: antwort,
    });
    expect(quittiereErinnerung).toHaveBeenCalledExactlyOnceWith(7, 42, null, {
      offlineQueueBenutzerId: 11,
    });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('nimmt die Erfassungszeit vom Klick, nicht vom Ende des Sendeversuchs', async () => {
    vi.mocked(erledigeErinnerung).mockImplementationOnce(async () => {
      vi.setSystemTime(new Date('2026-12-06T09:05:00Z'));
      throw new NetzFehler();
    });
    expect(await saveErinnerungAbschlussOfflineCapable(11, 7, erinnerung, 'erledigt')).toEqual({
      zustand: 'vorgemerkt',
      grund: 'offline',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ziel: 'erledigt', zeitpunkt_at: '2026-12-06 09:00:00' });
  });

  it('eine fachliche Ablehnung wirft und merkt nichts vor', async () => {
    vi.mocked(erledigeErinnerung).mockRejectedValueOnce(new ApiError(422, 'nicht mehr offen'));
    await expect(
      saveErinnerungAbschlussOfflineCapable(11, 7, erinnerung, 'erledigt'),
    ).rejects.toMatchObject({ status: 422 });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });
});

describe('offlinefähige Einträge einer Person (LLH-1138, design.md D8)', () => {
  const r012 = { id: 10, bezeichnung: 'R-012' };
  const faelle = [
    {
      art: 'sichtung' as const,
      api: erfasseSichtung,
      eingabe: { kategorie: 'sk1' as const, notiz: null, bestaetigt_personal_id: 5 },
    },
    {
      art: 'verbleib' as const,
      api: erfasseVerbleib,
      eingabe: { art: 'transport' as const, ziel: 'KH Mitte', bestaetigt_personal_id: 5 },
    },
    { art: 'notiz' as const, api: legeNotizAn, eingabe: { text: 'Infusion läuft' } },
    {
      art: 'transport' as const,
      api: saveTransport,
      eingabe: {
        prioritaet: 'dringlich' as const,
        art: 'liegend' as const,
        fachrichtung: null,
        bestaetigt_personal_id: 5,
      },
    },
    {
      art: 'anlass' as const,
      api: saveAnlass,
      eingabe: { anlass: 'intoxikation' as const },
    },
    {
      art: 'massnahme' as const,
      api: createMassnahme,
      eingabe: { art: 'blutstillung' as const, bestaetigt_personal_id: 5 },
    },
    {
      art: 'verletzung' as const,
      api: createVerletzung,
      eingabe: {
        ansicht: 'vorn' as const,
        region: 'kopf' as const,
        art: 'wunde_blutung' as const,
        x: 0.5,
        y: 0.1,
        bestaetigt_personal_id: 5,
      },
    },
  ];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-18T14:10:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(faelle)(
    '$art: ohne Netz vorgemerkt mit client_id, Erfassungszeit, Person und „Bestätigt von“',
    async ({ art, api, eingabe }) => {
      online(false);
      const ergebnis = await savePersonEintragOfflineCapable(11, 7, r012, art, {
        ...eingabe,
        client_id: `${art}-1`,
      } as never);
      expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: `${art}-1`, grund: 'offline' });
      expect(api).not.toHaveBeenCalled();
      expect(await schreibaktionenLaden(11, 7)).toEqual([
        expect.objectContaining({
          aktion: {
            art,
            person_id: 10,
            bezeichnung: 'R-012',
            daten: { ...eingabe, client_id: `${art}-1`, zeitpunkt_at: '2026-10-18 14:10:00' },
          },
        }),
      ]);
    },
  );

  it.each(faelle)(
    '$art: online gesendet mit client_id und Queue-Besitzer, ohne Zeitpunkt',
    async ({ art, api, eingabe }) => {
      const antwort = { id: 99 };
      vi.mocked(api).mockResolvedValue(antwort as never);
      const ergebnis = await savePersonEintragOfflineCapable(11, 7, r012, art, eingabe as never);
      expect(ergebnis).toEqual({ zustand: 'gesendet', daten: antwort });
      const [einsatz, person, gesendet, optionen] = vi.mocked(api).mock.calls[0] as unknown[];
      expect([einsatz, person, optionen]).toEqual([7, 10, { offlineQueueBenutzerId: 11 }]);
      expect(gesendet).toEqual({ ...eingabe, client_id: expect.any(String) });
      expect(gesendet).not.toHaveProperty('zeitpunkt_at');
      expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
    },
  );

  it.each(faelle)(
    '$art: abgerissene Antwort merkt mit DERSELBEN client_id vor, eine fachliche 4xx wirft',
    async ({ art, api, eingabe }) => {
      vi.mocked(api).mockRejectedValueOnce(new NetzFehler());
      const ergebnis = await savePersonEintragOfflineCapable(11, 7, r012, art, eingabe as never);
      const gesendet = vi.mocked(api).mock.calls[0][2] as { client_id: string };
      expect(gesendet.client_id).toEqual(expect.any(String));
      expect(ergebnis).toEqual({
        zustand: 'vorgemerkt',
        client_id: gesendet.client_id,
        grund: 'offline',
      });
      const [zeile] = await schreibaktionenLaden(11, 7);
      expect(zeile.aktion).toMatchObject({ art, person_id: 10 });
      expect((zeile.aktion as { daten: unknown }).daten).toEqual({
        ...gesendet,
        zeitpunkt_at: '2026-10-18 14:10:00',
      });

      vi.mocked(api).mockRejectedValueOnce(new ApiError(422, 'Person ist nicht anwesend'));
      await expect(
        savePersonEintragOfflineCapable(11, 7, r012, art, eingabe as never),
      ).rejects.toMatchObject({ status: 422 });
      expect(await schreibaktionenLaden(11, 7)).toHaveLength(1);
    },
  );

  it('lässt die eingetragene Durchführung einer Maßnahme beim Vormerken stehen', async () => {
    online(false);
    await savePersonEintragOfflineCapable(11, 7, r012, 'massnahme', {
      art: 'zugang',
      zeitpunkt_at: '2026-10-18 13:55:00',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion).toMatchObject({
      art: 'massnahme',
      daten: { art: 'zugang', zeitpunkt_at: '2026-10-18 13:55:00' },
    });
  });
});

describe('„Alle gelesen“ der Eingänge ohne Netz (LLH-1422)', () => {
  it('merkt offline die jüngste Kennung vor, ohne zu senden', async () => {
    online(false);
    expect(await saveEingaengeGelesenOfflineCapable(11, 7, 42)).toBe('vorgemerkt');
    expect(markiereBenachrichtigungenGelesen).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(11, 7)).toEqual([
      expect.objectContaining({ aktion: { art: 'eingaenge_gelesen', daten: { bis_id: 42 } } }),
    ]);
  });

  it('sendet online und merkt nichts vor', async () => {
    vi.mocked(markiereBenachrichtigungenGelesen).mockResolvedValue(undefined);
    expect(await saveEingaengeGelesenOfflineCapable(11, 7, 42)).toBe('gesendet');
    expect(markiereBenachrichtigungenGelesen).toHaveBeenCalledExactlyOnceWith(7, 42, {
      offlineQueueBenutzerId: 11,
    });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('merkt nach einem Leitungsfehler vor, eine fachliche Ablehnung wirft', async () => {
    vi.mocked(markiereBenachrichtigungenGelesen).mockRejectedValueOnce(new NetzFehler());
    expect(await saveEingaengeGelesenOfflineCapable(11, 7, 42)).toBe('vorgemerkt');
    vi.mocked(markiereBenachrichtigungenGelesen).mockRejectedValueOnce(
      new ApiError(403, 'Keine Berechtigung'),
    );
    await expect(saveEingaengeGelesenOfflineCapable(11, 7, 43)).rejects.toMatchObject({
      status: 403,
    });
    expect((await schreibaktionenLaden(11, 7)).map((z) => z.aktion)).toEqual([
      { art: 'eingaenge_gelesen', daten: { bis_id: 42 } },
    ]);
  });
});

describe('Einzelnen Eingang ohne Netz quittieren (LLH-1477)', () => {
  const quittiert = { art: 'benachrichtigung_quittiert', daten: { benachrichtigung_id: 42 } };

  it('merkt offline die Kennung vor, ohne zu senden', async () => {
    online(false);
    expect(await saveBenachrichtigungQuittiertOfflineCapable(11, 7, 42)).toBe('vorgemerkt');
    expect(quittiereBenachrichtigung).not.toHaveBeenCalled();
    expect((await schreibaktionenLaden(11, 7)).map((z) => z.aktion)).toEqual([quittiert]);
  });

  it('sendet online mit dem erwarteten Benutzer und merkt nichts vor', async () => {
    vi.mocked(quittiereBenachrichtigung).mockResolvedValue(undefined);
    expect(await saveBenachrichtigungQuittiertOfflineCapable(11, 7, 42)).toBe('gesendet');
    expect(quittiereBenachrichtigung).toHaveBeenCalledExactlyOnceWith(42, {
      offlineQueueBenutzerId: 11,
    });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('merkt nach einem Leitungsfehler vor, eine fachliche Ablehnung wirft', async () => {
    vi.mocked(quittiereBenachrichtigung).mockRejectedValueOnce(new NetzFehler());
    expect(await saveBenachrichtigungQuittiertOfflineCapable(11, 7, 42)).toBe('vorgemerkt');
    vi.mocked(quittiereBenachrichtigung).mockRejectedValueOnce(new ApiError(404, 'Nicht gefunden'));
    await expect(saveBenachrichtigungQuittiertOfflineCapable(11, 7, 43)).rejects.toMatchObject({
      status: 404,
    });
    expect((await schreibaktionenLaden(11, 7)).map((z) => z.aktion)).toEqual([quittiert]);
  });
});

describe('Registrieren und Abmelden ohne Netz (LLH-1612, design.md D8)', () => {
  const turnhalle = { id: 8, bezeichnung: 'Turnhalle Ost' };
  const haushalt = {
    personen: [
      { name: 'Weber', vorname: 'Anna', kostform: 'vegetarisch' as const },
      { name: 'Weber', vorname: 'Lea', kostform: 'saeugling_kleinkind' as const },
    ],
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-09T09:15:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ohne Netz: der ganze Haushalt geht als EINE Aktion mit client_id und Erfassungszeit in die Queue', async () => {
    online(false);
    const ergebnis = await saveRegistrierungOfflineCapable(11, 7, turnhalle, {
      ...haushalt,
      client_id: 'reg-1',
    });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'reg-1', grund: 'offline' });
    expect(sendRegistrierung).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(11, 7)).toEqual([
      expect.objectContaining({
        aktion: {
          art: 'registrierung',
          stelle_id: 8,
          bezeichnung: 'Turnhalle Ost',
          daten: { ...haushalt, client_id: 'reg-1', zeitpunkt_at: '2026-11-09 09:15:00' },
        },
      }),
    ]);
  });

  it('online ohne Zeitpunkt, nach abgerissener Antwort vorgemerkt mit DERSELBEN client_id', async () => {
    vi.mocked(sendRegistrierung).mockRejectedValueOnce(new NetzFehler());
    const ergebnis = await saveRegistrierungOfflineCapable(11, 7, turnhalle, haushalt);
    const [einsatz, stelle, gesendet, optionen] = vi.mocked(sendRegistrierung).mock.calls[0];
    expect([einsatz, stelle, optionen]).toEqual([7, 8, { offlineQueueBenutzerId: 11 }]);
    expect(gesendet.client_id).toEqual(expect.any(String));
    expect(gesendet).not.toHaveProperty('zeitpunkt_at');
    expect(ergebnis).toEqual({
      zustand: 'vorgemerkt',
      client_id: gesendet.client_id,
      grund: 'offline',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ...gesendet, zeitpunkt_at: '2026-11-09 09:15:00' });
  });

  it('eine fachliche Ablehnung (Stelle geschlossen) wirft und merkt nichts vor', async () => {
    vi.mocked(sendRegistrierung).mockRejectedValueOnce(new ApiError(422, 'Stelle geschlossen'));
    await expect(saveRegistrierungOfflineCapable(11, 7, turnhalle, haushalt)).rejects.toMatchObject(
      { status: 422 },
    );
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('Abmelden eines Haushalts merkt ohne Netz mit Ziel, client_id und Erfassungszeit vor', async () => {
    online(false);
    const ergebnis = await saveAbmeldungOfflineCapable(11, 7, turnhalle, {
      haushalt_id: 3,
      ziel: 'zu Verwandten',
      client_id: 'ab-1',
    });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'ab-1', grund: 'offline' });
    expect(sendAbmeldung).not.toHaveBeenCalled();
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion).toEqual({
      art: 'abmeldung',
      stelle_id: 8,
      bezeichnung: 'Turnhalle Ost',
      daten: {
        haushalt_id: 3,
        ziel: 'zu Verwandten',
        client_id: 'ab-1',
        zeitpunkt_at: '2026-11-09 09:15:00',
      },
    });
  });

  it('Abmelden online sendet mit client_id und ohne Zeitpunkt', async () => {
    const antwort = { stelle_id: 8, person_ids: [21] };
    vi.mocked(sendAbmeldung).mockResolvedValue(antwort);
    const ergebnis = await saveAbmeldungOfflineCapable(11, 7, turnhalle, { person_ids: [21] });
    expect(ergebnis).toEqual({ zustand: 'gesendet', daten: antwort });
    const gesendet = vi.mocked(sendAbmeldung).mock.calls[0][2];
    expect(gesendet).toEqual({ person_ids: [21], client_id: expect.any(String) });
  });
});

describe('Antrag am Spiegel (LLH-1492, Spec `spiegel-antraege`)', () => {
  const angenommen = { antrag: { id: 41, zustand: 'ausstehend' } };

  it('liefert „beantragt“ statt „gesendet“, wenn der Server einen Antrag annimmt', async () => {
    vi.mocked(legeMeldungAn).mockResolvedValueOnce(angenommen as never);
    await expect(
      erfasseMeldungOfflineFaehig(11, 7, { inhalt: 'Lage ruhig' } as never),
    ).resolves.toEqual({ zustand: 'beantragt', antrag: { id: 41, zustand: 'ausstehend' } });
    // Ein Antrag ist angenommen: nichts bleibt in der Warteschlange.
    expect(await schreibaktionenLaden(11, 7)).toEqual([]);
  });

  it('gilt für die Erfassungen mit Erfassungszeit ebenso (Person, Stand, Eintrag an einer Person)', async () => {
    vi.mocked(legePersonAn).mockResolvedValueOnce(angenommen as never);
    vi.mocked(meldeStand).mockResolvedValueOnce(angenommen as never);
    vi.mocked(erfasseSichtung).mockResolvedValueOnce(angenommen as never);
    const erwartet = { zustand: 'beantragt', antrag: angenommen.antrag };
    await expect(erfassePersonOfflineFaehig(11, 7, { name: 'A' } as never)).resolves.toEqual(
      erwartet,
    );
    await expect(
      erfasseStandOfflineFaehig(11, 7, { id: 3, bezeichnung: 'Nord' }, { evakuiert: 1 } as never),
    ).resolves.toEqual(erwartet);
    await expect(
      savePersonEintragOfflineCapable(11, 7, { id: 10, bezeichnung: 'R-012' }, 'sichtung', {
        kategorie: 'sk1',
      } as never),
    ).resolves.toEqual(erwartet);
    expect(await schreibaktionenLaden(11, 7)).toEqual([]);
  });

  it('bleibt „gesendet“ bei einer gewöhnlichen Ressource', async () => {
    vi.mocked(legeMeldungAn).mockResolvedValueOnce({ id: 5 } as never);
    await expect(
      erfasseMeldungOfflineFaehig(11, 7, { inhalt: 'x' } as never),
    ).resolves.toMatchObject({ zustand: 'gesendet', daten: { id: 5 } });
  });
});

describe('Anruf am Informationstelefon ohne Netz (LLH-2494)', () => {
  const anruf = {
    anliegen: 'hinweis' as const,
    notiz: 'Baum auf Straße',
    anrufer_name: 'K. Meyer',
    rueckruf: '0171 000000',
    rueckruf_noetig: true,
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T12:12:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('merkt offline mit client_id und dem Eingang nach der Serveruhr vor', async () => {
    // Das Gerät geht 5 min vor; der Eingang gilt nach der Uhr des Servers.
    merkeServerzeit(
      new Response(null, { headers: { Date: new Date('2026-12-06T12:07:00Z').toUTCString() } }),
    );
    online(false);
    const ergebnis = await erfasseAnrufOfflineFaehig(11, 7, { ...anruf, client_id: 'a-1' });
    expect(ergebnis).toEqual({ zustand: 'vorgemerkt', client_id: 'a-1', grund: 'offline' });
    expect(erfasseAnruf).not.toHaveBeenCalled();
    expect(await schreibaktionenLaden(11, 7)).toEqual([
      expect.objectContaining({
        aktion: {
          art: 'anruf',
          daten: { ...anruf, client_id: 'a-1', eingang_at: '2026-12-06 12:07:00' },
        },
      }),
    ]);
  });

  it('lässt eine eingetragene Uhrzeit beim Vormerken stehen', async () => {
    online(false);
    await erfasseAnrufOfflineFaehig(11, 7, { ...anruf, eingang_at: '2026-12-06 11:00:00' });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toMatchObject({ eingang_at: '2026-12-06 11:00:00' });
  });

  it('sendet online mit client_id und Queue-Besitzer, ohne Eingang', async () => {
    const antwort = { id: 9 } as Awaited<ReturnType<typeof erfasseAnruf>>;
    vi.mocked(erfasseAnruf).mockResolvedValue(antwort);
    const ergebnis = await erfasseAnrufOfflineFaehig(11, 7, anruf);
    expect(ergebnis).toEqual({ zustand: 'gesendet', daten: antwort });
    const [einsatz, gesendet, optionen] = vi.mocked(erfasseAnruf).mock.calls[0];
    expect([einsatz, optionen]).toEqual([7, { offlineQueueBenutzerId: 11 }]);
    expect(gesendet).toEqual({ ...anruf, client_id: expect.any(String) });
    expect(gesendet).not.toHaveProperty('eingang_at');
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('abgerissene Antwort: merkt mit DERSELBEN client_id vor', async () => {
    vi.mocked(erfasseAnruf).mockRejectedValueOnce(new NetzFehler());
    const ergebnis = await erfasseAnrufOfflineFaehig(11, 7, anruf);
    const gesendet = vi.mocked(erfasseAnruf).mock.calls[0][1];
    expect(ergebnis).toEqual({
      zustand: 'vorgemerkt',
      client_id: gesendet.client_id,
      grund: 'offline',
    });
    const [zeile] = await schreibaktionenLaden(11, 7);
    expect(zeile.aktion.daten).toEqual({ ...gesendet, eingang_at: '2026-12-06 12:12:00' });
  });

  it('eine fachliche Ablehnung (Rückrufnummer fehlt) wirft und merkt nichts vor', async () => {
    vi.mocked(erfasseAnruf).mockRejectedValueOnce(new ApiError(422, 'Rückrufnummer fehlt'));
    await expect(erfasseAnrufOfflineFaehig(11, 7, anruf)).rejects.toMatchObject({ status: 422 });
    expect(await schreibaktionenLaden(11, 7)).toHaveLength(0);
  });

  it('liefert am Spiegel „beantragt“', async () => {
    vi.mocked(erfasseAnruf).mockResolvedValueOnce({
      antrag: { id: 41, zustand: 'ausstehend' },
    } as never);
    await expect(erfasseAnrufOfflineFaehig(11, 7, anruf)).resolves.toEqual({
      zustand: 'beantragt',
      antrag: { id: 41, zustand: 'ausstehend' },
    });
  });
});

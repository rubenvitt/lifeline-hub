import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { BENUTZER_PRUEFEN } from '../auth/sitzungsEvent';
import { serverJetzt, serveruhrVergessenFuerTests } from '../offline/serveruhr';
import { installiereXhrAttrappe } from '../test/xhrAttrappe';
import { ANTRAG_EREIGNIS } from './antragEreignis';
import { setzeOnline } from '../test/utils';
import {
  ApiError,
  AUSGANG_UNBEKANNT_TEXT,
  AUSGANG_WIEDERHOLBAR_TEXT,
  AusgangUnbekannt,
  ERWARTETER_BENUTZER_HEADER,
  NetzFehler,
  OFFLINE_QUEUE_BENUTZER_HEADER,
  OFFLINE_QUEUE_INSTANZ_HEADER,
  apiDatei,
  apiGet,
  apiSend,
  apiUpload,
  apiUploadMitFortschritt,
  fehlerText,
  type UploadFortschritt,
  istKonflikt,
  setzeErwartetenBenutzer,
  GRUND_NICHT_IN_LISTE,
  UPLOAD_STALL_TIMEOUT_MS,
  DOWNLOAD_STALL_TIMEOUT_MS,
  ladeBlob,
} from './client';
import { UPLOAD_MAX_GROESSE, UPLOAD_TIMEOUT_MS } from './upload';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setzeErwartetenBenutzer(null);
});

describe('istKonflikt', () => {
  it('erkennt einen 409-ApiError als optimistischen Sperrkonflikt', () => {
    expect(istKonflikt(new ApiError(409, 'geändert'))).toBe(true);
  });
  it('ist false für andere Status und Nicht-ApiError', () => {
    expect(istKonflikt(new ApiError(404, 'weg'))).toBe(false);
    expect(istKonflikt(new ApiError(422, 'ungültig'))).toBe(false);
    expect(istKonflikt(new Error('boom'))).toBe(false);
    expect(istKonflikt(null)).toBe(false);
  });
});

describe('apiGet', () => {
  it('liefert geparstes JSON bei 200', async () => {
    server.use(http.get('/api/ding', () => HttpResponse.json({ wert: 42 })));
    await expect(apiGet<{ wert: number }>('/api/ding')).resolves.toEqual({ wert: 42 });
  });

  it('wirft ApiError mit Server-Meldung bei Fehlerstatus', async () => {
    server.use(
      http.get('/api/ding', () => HttpResponse.json({ error: 'Nicht gefunden' }, { status: 404 })),
    );
    await expect(apiGet('/api/ding')).rejects.toMatchObject({
      name: 'ApiError',
      status: 404,
      message: 'Nicht gefunden',
    });
  });

  it('bricht einen hängenden Fetch nach dem 15-s-Signal als NetzFehler ab', async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((millisekunden) => {
      expect(millisekunden).toBe(15_000);
      return controller.signal;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      const signal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    });

    const anfrage = apiGet('/api/haengt');
    controller.abort(new DOMException('Zeitüberschreitung', 'TimeoutError'));

    await expect(anfrage).rejects.toBeInstanceOf(NetzFehler);
  });

  it('ordnet auch einen expliziten AbortError als NetzFehler ein', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(
      new DOMException('Verbindung abgebrochen', 'AbortError'),
    );
    await expect(apiGet('/api/abgebrochen')).rejects.toBeInstanceOf(NetzFehler);
  });
});

/** Antwort, deren Rumpf der Test Portion für Portion liefert. */
function stromAntwort(typ = 'application/octet-stream', status = 200) {
  let strom!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      strom = c;
    },
  });
  return {
    res: new Response(body, { status, headers: { 'Content-Type': typ } }),
    schick: (bytes: number) => strom.enqueue(new Uint8Array(bytes)),
    ende: () => strom.close(),
  };
}

/** `fetch`, dessen Antwort nie kommt; merkt sich das Signal und bricht mit ihm ab. */
function haengendeAntwort() {
  let gesehen: AbortSignal | undefined;
  vi.spyOn(globalThis, 'fetch').mockImplementation(
    (_pfad, init) =>
      new Promise<Response>((_ok, fehler) => {
        gesehen = init?.signal ?? undefined;
        gesehen?.addEventListener('abort', () => fehler(gesehen!.reason));
      }),
  );
  return { signal: () => gesehen };
}

function beobachte(p: Promise<unknown>): () => 'offen' | 'erfuellt' | 'abgelehnt' {
  let stand: 'offen' | 'erfuellt' | 'abgelehnt' = 'offen';
  p.then(
    () => (stand = 'erfuellt'),
    () => (stand = 'abgelehnt'),
  );
  return () => stand;
}

describe('apiDatei', () => {
  it('liefert den Rumpf als Blob mit dem Inhaltstyp des Servers', async () => {
    server.use(
      http.get(
        '/api/export',
        () =>
          new HttpResponse('a;b\n1;2\n', {
            headers: { 'Content-Type': 'text/csv; charset=utf-8' },
          }),
      ),
    );
    const datei = await apiDatei('/api/export');
    expect(await datei.text()).toBe('a;b\n1;2\n');
    expect(datei.type).toMatch(/^text\/csv/);
  });

  it('wirft ApiError mit Server-Meldung, statt die Fehlerantwort als Datei zu liefern', async () => {
    server.use(
      http.get('/api/export', () => HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 })),
    );
    await expect(apiDatei('/api/export')).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      message: 'Kein Zugriff',
    });
  });

  it('fragt am HTTP-Cache vorbei', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('x', { status: 200 }));
    await apiDatei('/api/export');
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });

  it('gibt `timeoutMs` bis zur Antwort, danach eine Minute je Portion (LLH-2342)', async () => {
    vi.useFakeTimers();
    try {
      const kopfLos = haengendeAntwort();
      const ohneKopf = apiDatei('/api/export', { timeoutMs: 120_000 });
      const ohneKopfStand = beobachte(ohneKopf);
      await vi.advanceTimersByTimeAsync(119_999);
      expect(ohneKopfStand()).toBe('offen');
      await vi.advanceTimersByTimeAsync(1);
      await expect(ohneKopf).rejects.toBeInstanceOf(NetzFehler);
      expect(kopfLos.signal()?.aborted).toBe(true);

      const strom = stromAntwort('text/csv');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(strom.res);
      const stockt = apiDatei('/api/export', { timeoutMs: 120_000 });
      const stocktStand = beobachte(stockt);
      await vi.advanceTimersByTimeAsync(0);
      strom.schick(10);
      await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_TIMEOUT_MS - 1);
      expect(stocktStand()).toBe('offen');
      await vi.advanceTimersByTimeAsync(1);
      await expect(stockt).rejects.toBeInstanceOf(NetzFehler);
    } finally {
      vi.useRealTimers();
    }
  });

  it('ordnet einen Leitungsfehler als NetzFehler ein', async () => {
    server.use(http.get('/api/export', () => HttpResponse.error()));
    await expect(apiDatei('/api/export')).rejects.toBeInstanceOf(NetzFehler);
  });
});

describe('apiSend', () => {
  it('serialisiert den Body und liefert die Antwort', async () => {
    server.use(
      http.post('/api/ding', async ({ request }) => {
        const body = (await request.json()) as { name: string };
        return HttpResponse.json({ gruss: `Hallo ${body.name}` }, { status: 201 });
      }),
    );
    await expect(apiSend('/api/ding', 'POST', { name: 'Welt' })).resolves.toEqual({
      gruss: 'Hallo Welt',
    });
  });

  it('sendet die optionale erwartete Queue-Eigentümer-ID als eigenen Header', async () => {
    let header: string | null = null;
    server.use(
      http.post('/api/offline-ding', ({ request }) => {
        header = request.headers.get(OFFLINE_QUEUE_BENUTZER_HEADER);
        return HttpResponse.json({ gespeichert: true }, { status: 201 });
      }),
    );

    await apiSend(
      '/api/offline-ding',
      'POST',
      { name: 'Welt' },
      {
        offlineQueueBenutzerId: 17,
      },
    );

    expect(header).toBe('17');
  });

  it('sendet die Speicherkennung einer Queue-Zeile nur, wenn sie da ist (LLH-2205)', async () => {
    const koepfe: (string | null)[] = [];
    server.use(
      http.post('/api/offline-ding', ({ request }) => {
        koepfe.push(request.headers.get(OFFLINE_QUEUE_INSTANZ_HEADER));
        return HttpResponse.json({ gespeichert: true }, { status: 201 });
      }),
    );

    await apiSend(
      '/api/offline-ding',
      'POST',
      {},
      { offlineQueueBenutzerId: 17, offlineQueueInstanz: 'k1' },
    );
    await apiSend('/api/offline-ding', 'POST', {}, { offlineQueueBenutzerId: 17 });

    expect(koepfe).toEqual(['k1', null]);
  });

  it('liefert undefined bei 204 ohne Body', async () => {
    server.use(http.post('/api/logout', () => new HttpResponse(null, { status: 204 })));
    await expect(apiSend('/api/logout', 'POST')).resolves.toBeUndefined();
  });

  it('liefert undefined bei 201 ohne Body (z.B. WebAuthn-Finish-Endpunkte, LFH-275)', async () => {
    server.use(http.post('/api/ding', () => new HttpResponse(null, { status: 201 })));
    await expect(apiSend('/api/ding', 'POST', {})).resolves.toBeUndefined();
  });

  /**
   * LLH-2696: Der Browser trennt nicht, ob eine Anfrage nie hinausging oder nur die Antwort verloren
   * ging. „NICHT abgeschickt“ steht nur fest, wenn das Gerät beim Absenden ohne Netz war.
   */
  describe('Leitungsfehler eines Schreibwegs (LLH-2696)', () => {
    it('Gerät ohne Netz beim Absenden: „NICHT abgeschickt“', async () => {
      server.use(http.post('/api/ding', () => HttpResponse.error()));
      setzeOnline(false);
      const fehler = await apiSend('/api/ding', 'POST', {}).catch((e) => e);
      expect(fehler).toBeInstanceOf(NetzFehler);
      expect(fehler).not.toBeInstanceOf(AusgangUnbekannt);
      expect(fehlerText(fehler)).toBe('Keine Verbindung — die Aktion wurde NICHT abgeschickt');
    });

    it('Abbruch mit Netz: Ausgang unklar, nie „NICHT abgeschickt“', async () => {
      server.use(http.post('/api/ding', () => HttpResponse.error()));
      const fehler = await apiSend('/api/ding', 'POST', {}).catch((e) => e);
      // Bleibt ein NetzFehler: Warteschlange und „offline“-Kennzeichnung greifen wie bisher.
      expect(fehler).toBeInstanceOf(NetzFehler);
      expect(fehler).toBeInstanceOf(AusgangUnbekannt);
      expect(fehlerText(fehler)).toBe(AUSGANG_UNBEKANNT_TEXT);
      expect(fehlerText(fehler)).not.toMatch(/NICHT abgeschickt/);
    });

    it('Zeitlimit mit Netz: Ausgang unklar', async () => {
      const controller = new AbortController();
      vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
      vi.spyOn(globalThis, 'fetch').mockImplementation(
        (_input, init) =>
          new Promise<Response>((_ok, fehler) =>
            init?.signal?.addEventListener('abort', () => fehler(init.signal?.reason), {
              once: true,
            }),
          ),
      );
      const anfrage = apiSend('/api/ding', 'PATCH', { name: 'x' }).catch((e) => e);
      controller.abort(new DOMException('Zeitüberschreitung', 'TimeoutError'));
      const fehler = await anfrage;
      expect(fehler).toBeInstanceOf(AusgangUnbekannt);
      expect(fehlerText(fehler)).toBe(AUSGANG_UNBEKANNT_TEXT);
    });

    it('mit client_id: wiederholbar, kein Prüfauftrag', async () => {
      server.use(http.post('/api/ding', () => HttpResponse.error()));
      const fehler = await apiSend('/api/ding', 'POST', { client_id: 'k-1' }).catch((e) => e);
      expect(fehler).toBeInstanceOf(AusgangUnbekannt);
      expect((fehler as AusgangUnbekannt).wiederholbar).toBe(true);
      expect(fehlerText(fehler)).toBe(AUSGANG_WIEDERHOLBAR_TEXT);
    });

    it('leere client_id zählt nicht als Kennung', async () => {
      server.use(http.post('/api/ding', () => HttpResponse.error()));
      const fehler = await apiSend('/api/ding', 'POST', { client_id: '' }).catch((e) => e);
      expect((fehler as AusgangUnbekannt).wiederholbar).toBe(false);
    });

    it('mit client_id, aber ohne Netz: „NICHT abgeschickt“', async () => {
      server.use(http.post('/api/ding', () => HttpResponse.error()));
      setzeOnline(false);
      const fehler = await apiSend('/api/ding', 'POST', { client_id: 'k-1' }).catch((e) => e);
      expect(fehler).not.toBeInstanceOf(AusgangUnbekannt);
      expect(fehlerText(fehler)).toMatch(/NICHT abgeschickt/);
    });

    it('GET über apiSend bleibt ein gewöhnlicher NetzFehler', async () => {
      server.use(http.get('/api/ding', () => HttpResponse.error()));
      const fehler = await apiSend('/api/ding', 'GET').catch((e) => e);
      expect(fehler).toBeInstanceOf(NetzFehler);
      expect(fehler).not.toBeInstanceOf(AusgangUnbekannt);
    });

    it('apiUpload: mit Netz unklar, ohne Netz „NICHT abgeschickt“', async () => {
      server.use(http.post('/api/logo', () => HttpResponse.error()));
      const mitNetz = await apiUpload('/api/logo', new FormData()).catch((e) => e);
      expect(mitNetz).toBeInstanceOf(AusgangUnbekannt);
      setzeOnline(false);
      const ohneNetz = await apiUpload('/api/logo', new FormData()).catch((e) => e);
      expect(ohneNetz).not.toBeInstanceOf(AusgangUnbekannt);
      expect(fehlerText(ohneNetz)).toMatch(/NICHT abgeschickt/);
    });
  });

  it('lässt eine 409-Antwort unverändert als optimistischen Sperrkonflikt erkennen', async () => {
    server.use(
      http.post('/api/ding', () =>
        HttpResponse.json({ error: 'Zwischenzeitlich geändert' }, { status: 409 }),
      ),
    );
    const fehler = await apiSend('/api/ding', 'POST', {}).catch((e) => e);
    expect(istKonflikt(fehler)).toBe(true);
  });
});

describe('apiSend — Antrag am Spiegel (LLH-1492)', () => {
  it('meldet eine 202 mit Antrag als Fensterereignis mit der Einsatz-Kennung', async () => {
    server.use(
      http.post('/api/incidents/7/etb', () =>
        HttpResponse.json({ antrag: { id: 3, zustand: 'ausstehend' } }, { status: 202 }),
      ),
    );
    const gemeldet: unknown[] = [];
    const hoerer = (e: Event) => gemeldet.push((e as CustomEvent).detail);
    window.addEventListener(ANTRAG_EREIGNIS, hoerer);
    try {
      await expect(apiSend('/api/incidents/7/etb', 'POST', {})).resolves.toEqual({
        antrag: { id: 3, zustand: 'ausstehend' },
      });
    } finally {
      window.removeEventListener(ANTRAG_EREIGNIS, hoerer);
    }
    expect(gemeldet).toEqual([{ einsatzId: 7 }]);
  });

  it('meldet keine andere 202 und keine 201', async () => {
    server.use(
      http.post('/api/incidents/7/map', () => HttpResponse.json({ id: 1 }, { status: 202 })),
      http.post('/api/incidents/7/etb', () =>
        HttpResponse.json({ antrag: { id: 3, zustand: 'x' } }, { status: 201 }),
      ),
    );
    const hoerer = vi.fn();
    window.addEventListener(ANTRAG_EREIGNIS, hoerer);
    try {
      await apiSend('/api/incidents/7/map', 'POST', {});
      await apiSend('/api/incidents/7/etb', 'POST', {});
    } finally {
      window.removeEventListener(ANTRAG_EREIGNIS, hoerer);
    }
    expect(hoerer).not.toHaveBeenCalled();
  });
});

describe('apiUpload', () => {
  it('nutzt ohne Option das 15-s-Standard-Timeout', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(new AbortController().signal);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    await apiUpload('/api/upload', new FormData());
    expect(timeout).toHaveBeenCalledWith(15_000);
  });

  it('übergibt ein explizites Timeout unverändert', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(new AbortController().signal);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    await apiUpload('/api/upload', new FormData(), { timeoutMs: 120_000 });
    expect(timeout).toHaveBeenCalledWith(120_000);
  });
});

/** LFH-387: der Tab nennt bei jeder schreibenden Anfrage den Benutzer, den er anzeigt; der
 *  Server lehnt mit 412 ab, wenn die originweite Sitzung inzwischen jemand anderem gehört. */
describe('erwarteter Benutzer (LFH-387)', () => {
  function kopfMitschneiden(methode: 'get' | 'post' | 'put' | 'patch' | 'delete') {
    const gesehen: { wert: string | null | undefined } = { wert: undefined };
    server.use(
      http[methode]('/api/ding', ({ request }) => {
        gesehen.wert = request.headers.get(ERWARTETER_BENUTZER_HEADER);
        return HttpResponse.json({ ok: true });
      }),
    );
    return gesehen;
  }

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'setzt den Kopf an %s, sobald ein Benutzer gesetzt ist',
    async (methode) => {
      const gesehen = kopfMitschneiden(methode.toLowerCase() as 'post');
      setzeErwartetenBenutzer(7);
      await apiSend('/api/ding', methode, { a: 1 });
      expect(gesehen.wert).toBe('7');
    },
  );

  it('setzt keinen Kopf ohne gesetzten Benutzer', async () => {
    const gesehen = kopfMitschneiden('post');
    await apiSend('/api/ding', 'POST', { a: 1 });
    expect(gesehen.wert).toBeNull();
  });

  it('setzt keinen Kopf mehr, nachdem der Benutzer entfernt wurde', async () => {
    const gesehen = kopfMitschneiden('post');
    setzeErwartetenBenutzer(7);
    setzeErwartetenBenutzer(null);
    await apiSend('/api/ding', 'POST', { a: 1 });
    expect(gesehen.wert).toBeNull();
  });

  it('bindet lesende Anfragen nicht (apiGet und apiSend mit GET)', async () => {
    const gesehen = kopfMitschneiden('get');
    setzeErwartetenBenutzer(7);
    await apiGet('/api/ding');
    expect(gesehen.wert).toBeNull();
    await apiSend('/api/ding', 'GET');
    expect(gesehen.wert).toBeNull();
  });

  it('setzt den Kopf auch am Upload', async () => {
    let wert: string | null = null;
    server.use(
      http.post('/api/upload', ({ request }) => {
        wert = request.headers.get(ERWARTETER_BENUTZER_HEADER);
        return HttpResponse.json({ ok: true });
      }),
    );
    setzeErwartetenBenutzer(7);
    await apiUpload('/api/upload', new FormData());
    expect(wert).toBe('7');
  });

  it('löst bei 412 eine Benutzerprüfung aus und wirft den ApiError unverändert', async () => {
    server.use(
      http.post('/api/ding', () =>
        HttpResponse.json(
          { error: 'Die Sitzung gehört inzwischen einem anderen Benutzer' },
          {
            status: 412,
          },
        ),
      ),
    );
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      setzeErwartetenBenutzer(7);
      await expect(apiSend('/api/ding', 'POST', {})).rejects.toMatchObject({ status: 412 });
      expect(pruefen).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });

  // LLH-1360: Leseanfragen tragen den Kopf nicht und laufen nach einem Wechsel im anderen Tab
  // unter der fremden Sitzung. Fehlt der neuen Person das Recht, ist die 403 das einzige Zeichen.
  it('löst bei 403 einer Leseanfrage eine Benutzerprüfung aus und wirft den ApiError unverändert', async () => {
    server.use(
      http.get('/api/ding', () =>
        HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 }),
      ),
    );
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      setzeErwartetenBenutzer(7);
      await expect(apiGet('/api/ding')).rejects.toMatchObject({
        status: 403,
        message: 'Keine Berechtigung',
      });
      expect(pruefen).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });

  it('löst bei 403 auf die Sitzungsprüfung selbst keine weitere aus (keine Schleife)', async () => {
    server.use(http.get('/api/auth/me', () => HttpResponse.json({ error: 'x' }, { status: 403 })));
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      setzeErwartetenBenutzer(7);
      await expect(apiGet('/api/auth/me')).rejects.toMatchObject({ status: 403 });
      expect(pruefen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });

  it('löst bei 403 einer GET-Anfrage über apiSend eine Benutzerprüfung aus', async () => {
    server.use(http.get('/api/ding', () => HttpResponse.json({ error: 'x' }, { status: 403 })));
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      setzeErwartetenBenutzer(7);
      await expect(apiSend('/api/ding', 'GET')).rejects.toMatchObject({ status: 403 });
      expect(pruefen).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });

  // Eine Leseanfrage, die erst nach dem Abmelden mit 403 zurückkommt, darf über `/me` nicht die
  // (bei gescheiterter Server-Abmeldung noch gültige) Sitzung wieder übernehmen.
  it('löst bei 403 einer Leseanfrage ohne angezeigten Benutzer keine Prüfung aus', async () => {
    let antworten: () => void = () => {};
    const freigegeben = new Promise<void>((r) => (antworten = r));
    server.use(
      http.get('/api/ding', async () => {
        await freigegeben;
        return HttpResponse.json({ error: 'x' }, { status: 403 });
      }),
    );
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      setzeErwartetenBenutzer(7);
      const anfrage = apiGet('/api/ding');
      // Abgemeldet, während die Anfrage noch läuft.
      setzeErwartetenBenutzer(null);
      antworten();
      await expect(anfrage).rejects.toMatchObject({ status: 403 });
      expect(pruefen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });

  // Schreibende Anfragen tragen den Kopf und bekämen nach einem Wechsel 412. Ihre 403 ist ein
  // echtes Rechteproblem; eine abgelehnte Server-Abmeldung darf keine Prüfung anstoßen, deren
  // Nachlauf die lokale Abmeldung wieder aufhöbe.
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    'löst bei 403 auf %s keine Benutzerprüfung aus',
    async (methode) => {
      server.use(
        http[methode.toLowerCase() as 'post']('/api/ding', () =>
          HttpResponse.json({ error: 'x' }, { status: 403 }),
        ),
      );
      const pruefen = vi.fn();
      window.addEventListener(BENUTZER_PRUEFEN, pruefen);
      try {
        setzeErwartetenBenutzer(7);
        await expect(apiSend('/api/ding', methode, {})).rejects.toMatchObject({ status: 403 });
        expect(pruefen).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
      }
    },
  );

  it('löst bei 403 einer abgelehnten Abmeldung keine Benutzerprüfung aus', async () => {
    server.use(
      http.post('/api/auth/logout', () => HttpResponse.json({ error: 'x' }, { status: 403 })),
    );
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      await expect(apiSend('/api/auth/logout', 'POST')).rejects.toMatchObject({ status: 403 });
      expect(pruefen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });

  it.each([401, 404, 409, 422])('löst bei %i keine Benutzerprüfung aus', async (status) => {
    server.use(http.post('/api/ding', () => HttpResponse.json({ error: 'x' }, { status })));
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      await expect(apiSend('/api/ding', 'POST', {})).rejects.toMatchObject({ status });
      expect(pruefen).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });
});

describe('ApiError — wer hat geantwortet? (LFH-723, Review Befund 4)', () => {
  it('kennzeichnet eine Antwort mit dem {error}-Umschlag des eigenen Servers', async () => {
    server.use(
      http.get('/api/umschlag', () =>
        HttpResponse.json({ error: 'Dienst vorübergehend ausgelastet' }, { status: 503 }),
      ),
      http.get('/api/gateway', () => new HttpResponse('<html>Bad Gateway</html>', { status: 502 })),
    );
    const eigen = await apiGet('/api/umschlag').catch((e: unknown) => e);
    expect(eigen).toBeInstanceOf(ApiError);
    expect((eigen as ApiError).vomAnwendungsserver).toBe(true);
    const gateway = await apiGet('/api/gateway').catch((e: unknown) => e);
    expect((gateway as ApiError).vomAnwendungsserver).toBe(false);
  });
});

describe('ApiError.zeilen — Gründe je Zeile (LLH-1100)', () => {
  it('übernimmt die Zeilen einer 422-Antwort mit Grund je Kraft', async () => {
    server.use(
      http.post('/api/sammel', () =>
        HttpResponse.json(
          {
            error: 'Nicht alle Kräfte lassen sich disponieren',
            zeilen: [
              { art: 'personal', id: 7, grund: 'außer Dienst' },
              { art: 'material', id: 8, grund: 'schon im Einsatz' },
            ],
          },
          { status: 422 },
        ),
      ),
    );
    const e = await apiSend('/api/sammel', 'POST', {}).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect((e as ApiError).status).toBe(422);
    expect((e as ApiError).message).toBe('Nicht alle Kräfte lassen sich disponieren');
    // LLH-1261: auch eine Material-Position der Einheiten-Vorlage trägt einen Grund.
    expect((e as ApiError).zeilen).toEqual([
      { art: 'personal', id: 7, grund: 'außer Dienst' },
      { art: 'material', id: 8, grund: 'schon im Einsatz' },
    ]);
  });

  it('lässt zeilen ohne Feld leer und verwirft unbrauchbare Einträge', async () => {
    server.use(
      http.post('/api/ohne', () => HttpResponse.json({ error: 'kaputt' }, { status: 422 })),
      http.post('/api/schief', () =>
        HttpResponse.json(
          { error: 'schief', zeilen: [{ art: 'personal', id: '7', grund: 1 }, null, 'x'] },
          { status: 422 },
        ),
      ),
    );
    const ohne = (await apiSend('/api/ohne', 'POST', {}).catch((x: unknown) => x)) as ApiError;
    expect(ohne.zeilen).toEqual([]);
    const schief = (await apiSend('/api/schief', 'POST', {}).catch((x: unknown) => x)) as ApiError;
    expect(schief.zeilen).toEqual([]);
  });
});

// LLH-1682: Der 404 der Zeilen-Route trägt `grund`, der einer unbekannten Route nicht.
describe('ApiError.grund', () => {
  it('übernimmt den Grund eines 404 und lässt ihn ohne Feld leer', async () => {
    server.use(
      http.get('/api/zeile', () =>
        HttpResponse.json({ error: 'Nicht gefunden', grund: 'nicht_in_liste' }, { status: 404 }),
      ),
      http.get('/api/unbekannt', () =>
        HttpResponse.json({ error: 'Nicht gefunden' }, { status: 404 }),
      ),
    );
    const zeile = (await apiGet('/api/zeile').catch((x: unknown) => x)) as ApiError;
    expect(zeile.grund).toBe(GRUND_NICHT_IN_LISTE);
    const unbekannt = (await apiGet('/api/unbekannt').catch((x: unknown) => x)) as ApiError;
    expect(unbekannt.grund).toBeNull();
  });

  it('liest den englischen `reason` neuer Routen als Grund und hält die übrigen Felder (Helfer-App)', async () => {
    server.use(
      http.post('/api/belegt', () =>
        HttpResponse.json(
          { error: 'Belegt', reason: 'tracker_taken', holder: 12 },
          { status: 409 },
        ),
      ),
    );
    const e = (await apiSend('/api/belegt', 'POST', {}).catch((x: unknown) => x)) as ApiError;
    expect(e.grund).toBe('tracker_taken');
    expect(e.details.holder).toBe(12);
  });
});

describe('Versatz zur Serveruhr aus dem Date-Header (LFH-705)', () => {
  const SERVER = Date.parse('2026-10-01T10:00:00Z');
  const VORLAUF = 5 * 60_000;
  const datum = { Date: new Date(SERVER).toUTCString() };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SERVER + VORLAUF);
    serveruhrVergessenFuerTests();
  });
  afterEach(() => {
    vi.useRealTimers();
    serveruhrVergessenFuerTests();
  });

  function korrigiert(): boolean {
    return Math.abs(serverJetzt().valueOf() - SERVER) <= 1_000;
  }

  it('misst an einer 200 aus apiGet', async () => {
    server.use(http.get('/api/ding', () => HttpResponse.json({}, { headers: datum })));
    await apiGet('/api/ding');
    expect(korrigiert()).toBe(true);
  });

  it('misst auch an einer fachlichen Ablehnung aus apiSend', async () => {
    server.use(
      http.post('/api/ding', () =>
        HttpResponse.json({ error: 'ungültig' }, { status: 422, headers: datum }),
      ),
    );
    await expect(apiSend('/api/ding', 'POST', {})).rejects.toMatchObject({ status: 422 });
    expect(korrigiert()).toBe(true);
  });

  it('misst an einer Antwort aus apiUpload', async () => {
    server.use(http.post('/api/upload', () => HttpResponse.json({}, { headers: datum })));
    await apiUpload('/api/upload', new FormData());
    expect(korrigiert()).toBe(true);
  });

  it('misst auch an einer Ablehnung aus apiGet', async () => {
    server.use(
      http.get('/api/ding', () =>
        HttpResponse.json({ error: 'x' }, { status: 401, headers: datum }),
      ),
    );
    await expect(apiGet('/api/ding')).rejects.toMatchObject({ status: 401 });
    expect(korrigiert()).toBe(true);
  });

  it('misst auch an einer Ablehnung aus apiUpload', async () => {
    server.use(
      http.post('/api/upload', () =>
        HttpResponse.json({ error: 'zu groß' }, { status: 413, headers: datum }),
      ),
    );
    await expect(apiUpload('/api/upload', new FormData())).rejects.toMatchObject({ status: 413 });
    expect(korrigiert()).toBe(true);
  });

  it('ein Netzfehler misst nichts', async () => {
    server.use(http.get('/api/ding', () => HttpResponse.error()));
    await expect(apiGet('/api/ding')).rejects.toBeInstanceOf(NetzFehler);
    expect(serverJetzt().valueOf()).toBe(SERVER + VORLAUF);
  });
});

/** LFH-654: Upload mit Byte-Fortschritt über `XMLHttpRequest`, Fehlerformat wie `apiUpload`. */
describe('apiUploadMitFortschritt (LFH-654)', () => {
  function starte(optionen: { methode?: 'POST' | 'PUT' } = {}) {
    const anfragen = installiereXhrAttrappe();
    const meldungen: UploadFortschritt[] = [];
    const fd = new FormData();
    fd.append('titel', 'Plan');
    const ergebnis = apiUploadMitFortschritt<{ id: number }>('/api/upload', fd, {
      ...optionen,
      onFortschritt: (f) => meldungen.push(f),
    });
    // Ein abgelehntes Versprechen darf vor dem `expect` nicht als unbehandelt gelten.
    ergebnis.catch(() => undefined);
    const xhr = anfragen[0];
    return { xhr, fd, meldungen, ergebnis };
  }

  it('sendet POST mit Formular und Cookie, ohne feste Gesamtdauer (LLH-2221)', () => {
    const { xhr, fd } = starte();
    expect(xhr.methode).toBe('POST');
    expect(xhr.url).toBe('/api/upload');
    expect(xhr.body).toBe(fd);
    expect(xhr.withCredentials).toBe(true);
    expect(xhr.timeout).toBe(0);
  });

  it('sendet mit `methode: PUT` ein Ersetzen (LFH-999, UHS-Plan)', () => {
    expect(starte({ methode: 'PUT' }).xhr.methode).toBe('PUT');
  });

  it('setzt den Kopf des erwarteten Benutzers (LFH-387)', () => {
    setzeErwartetenBenutzer(7);
    expect(starte().xhr.koepfe[ERWARTETER_BENUTZER_HEADER]).toBe('7');
  });

  it('meldet den Anteil aus den Bytes, dann die Prüfphase, und liefert das JSON', async () => {
    const { xhr, meldungen, ergebnis } = starte();
    xhr.fortschritt(5, 20);
    xhr.fortschritt(20, 20);
    xhr.uebertragen();
    xhr.antworten(201, { id: 4 });
    await expect(ergebnis).resolves.toEqual({ id: 4 });
    expect(meldungen).toEqual([
      { phase: 'senden', anteil: 0.25 },
      { phase: 'senden', anteil: 1 },
      { phase: 'pruefen' },
    ]);
  });

  it('meldet anteil null, wenn der Browser die Gesamtgröße nicht kennt', () => {
    const { xhr, meldungen } = starte();
    xhr.fortschritt(5, 0, false);
    expect(meldungen).toEqual([{ phase: 'senden', anteil: null }]);
  });

  it('wirft ApiError mit der Servermeldung und kennzeichnet den eigenen Server', async () => {
    const { xhr, ergebnis } = starte();
    xhr.uebertragen();
    xhr.antworten(400, { error: 'Dateityp nicht erlaubt' });
    const e = await ergebnis.catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 400, message: 'Dateityp nicht erlaubt' });
    expect((e as ApiError).vomAnwendungsserver).toBe(true);
  });

  it('löst bei 412 die Benutzerprüfung aus wie jeder Schreibweg', async () => {
    const pruefen = vi.fn();
    window.addEventListener(BENUTZER_PRUEFEN, pruefen);
    try {
      const { xhr, ergebnis } = starte();
      xhr.antworten(412, { error: 'fremde Sitzung' });
      await expect(ergebnis).rejects.toMatchObject({ status: 412 });
      expect(pruefen).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(BENUTZER_PRUEFEN, pruefen);
    }
  });

  it('nennt eine Gateway-Seite ohne Umschlag nicht den eigenen Server', async () => {
    const { xhr, ergebnis } = starte();
    xhr.antworten(502, '<html>Bad Gateway</html>');
    const e = (await ergebnis.catch((x: unknown) => x)) as ApiError;
    expect(e.status).toBe(502);
    expect(e.vomAnwendungsserver).toBe(false);
  });

  it('wirft NetzFehler, wenn die Leitung VOR dem letzten Byte abreißt', async () => {
    const { xhr, ergebnis } = starte();
    xhr.fortschritt(12, 20);
    xhr.netzfehler();
    const e = await ergebnis.catch((x: unknown) => x);
    expect(e).toBeInstanceOf(NetzFehler);
    expect(e).not.toBeInstanceOf(AusgangUnbekannt);
  });

  it('wirft NetzFehler bei Zeitlimit VOR dem letzten Byte', async () => {
    const { xhr, ergebnis } = starte();
    xhr.zeitlimit();
    const e = await ergebnis.catch((x: unknown) => x);
    expect(e).toBeInstanceOf(NetzFehler);
    expect(e).not.toBeInstanceOf(AusgangUnbekannt);
  });

  it.each(['zeitlimit', 'netzfehler'] as const)(
    'wirft AusgangUnbekannt bei %s NACH dem letzten Byte',
    async (art) => {
      const { xhr, ergebnis } = starte();
      xhr.uebertragen();
      xhr[art]();
      await expect(ergebnis).rejects.toBeInstanceOf(AusgangUnbekannt);
    },
  );
});

/**
 * LLH-2221: Der Client bricht einen Upload nicht nach fester Gesamtdauer ab, sondern beim
 * Senden erst nach {@link UPLOAD_STALL_TIMEOUT_MS} ohne neues Byte (wie das Durchsatzfenster
 * des Servers, `crates/lifeline-fachmodule/src/transfer.rs`) und nach dem letzten Byte nach `timeoutMs` ohne Antwort.
 */
describe('apiUploadMitFortschritt: Fristen nach Fortschritt (LLH-2221)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function starte(timeoutMs?: number) {
    const anfragen = installiereXhrAttrappe();
    const ergebnis = apiUploadMitFortschritt<{ id: number }>('/api/upload', new FormData(), {
      timeoutMs,
    });
    let stand: 'offen' | 'erfuellt' | 'abgelehnt' = 'offen';
    let fehler: unknown;
    ergebnis.then(
      () => (stand = 'erfuellt'),
      (e: unknown) => {
        stand = 'abgelehnt';
        fehler = e;
      },
    );
    return {
      xhr: anfragen[0],
      ergebnis,
      stand: () => stand,
      fehler: () => fehler,
    };
  }

  it('wartet beim Senden eine Minute ohne Fortschritt, wie das Fenster des Servers', () => {
    expect(UPLOAD_STALL_TIMEOUT_MS).toBe(60_000);
  });

  it('läuft 25 MiB mit stetig 200 kbit/s (gut 17 min) ohne Abbruch durch', async () => {
    const lauf = starte(UPLOAD_TIMEOUT_MS);
    const gesamt = UPLOAD_MAX_GROESSE;
    const jeSekunde = 200_000 / 8;
    for (let gesendet = jeSekunde; gesendet < gesamt; gesendet += jeSekunde) {
      await vi.advanceTimersByTimeAsync(1_000);
      lauf.xhr.fortschritt(gesendet, gesamt);
    }
    lauf.xhr.fortschritt(gesamt, gesamt);
    expect(Date.now()).toBeGreaterThan(17 * 60_000);
    expect(lauf.stand()).toBe('offen');
    expect(lauf.xhr.abgebrochen).toBe(false);

    lauf.xhr.uebertragen();
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS - 1_000);
    lauf.xhr.antworten(201, { id: 9 });
    await expect(lauf.ergebnis).resolves.toEqual({ id: 9 });
  });

  it('bricht nach einer Minute ohne neues Byte als „NICHT abgeschickt“ ab', async () => {
    const lauf = starte(UPLOAD_TIMEOUT_MS);
    lauf.xhr.fortschritt(1_000, 20_000);
    await vi.advanceTimersByTimeAsync(UPLOAD_STALL_TIMEOUT_MS - 1);
    expect(lauf.stand()).toBe('offen');

    await vi.advanceTimersByTimeAsync(1);
    expect(lauf.xhr.abgebrochen).toBe(true);
    expect(lauf.stand()).toBe('abgelehnt');
    expect(lauf.fehler()).toBeInstanceOf(NetzFehler);
    expect(lauf.fehler()).not.toBeInstanceOf(AusgangUnbekannt);
    expect(fehlerText(lauf.fehler())).toBe('Keine Verbindung — die Aktion wurde NICHT abgeschickt');
  });

  it('bricht ab, wenn schon das erste Byte eine Minute ausbleibt', async () => {
    const lauf = starte(UPLOAD_TIMEOUT_MS);
    await vi.advanceTimersByTimeAsync(UPLOAD_STALL_TIMEOUT_MS);
    expect(lauf.fehler()).toBeInstanceOf(NetzFehler);
  });

  it('zählt eine Meldung ohne neue Bytes nicht als Fortschritt', async () => {
    const lauf = starte(UPLOAD_TIMEOUT_MS);
    lauf.xhr.fortschritt(1_000, 20_000);
    await vi.advanceTimersByTimeAsync(30_000);
    lauf.xhr.fortschritt(1_000, 20_000);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(lauf.stand()).toBe('abgelehnt');
  });

  it('gibt nach dem letzten Byte `timeoutMs` für die Antwort, dann AusgangUnbekannt', async () => {
    const lauf = starte(UPLOAD_TIMEOUT_MS);
    lauf.xhr.fortschritt(20_000, 20_000);
    lauf.xhr.uebertragen();
    // Der Stillstandswächter gilt nach dem letzten Byte nicht mehr.
    await vi.advanceTimersByTimeAsync(UPLOAD_TIMEOUT_MS - 1);
    expect(lauf.stand()).toBe('offen');

    await vi.advanceTimersByTimeAsync(1);
    expect(lauf.xhr.abgebrochen).toBe(true);
    expect(lauf.fehler()).toBeInstanceOf(AusgangUnbekannt);
  });

  it('nimmt ohne `timeoutMs` 15 s für die Antwort', async () => {
    const lauf = starte();
    lauf.xhr.uebertragen();
    await vi.advanceTimersByTimeAsync(15_000 - 1);
    expect(lauf.stand()).toBe('offen');
    await vi.advanceTimersByTimeAsync(1);
    expect(lauf.fehler()).toBeInstanceOf(AusgangUnbekannt);
  });

  it('bricht nach der Antwort nichts mehr ab', async () => {
    const lauf = starte(UPLOAD_TIMEOUT_MS);
    lauf.xhr.uebertragen();
    lauf.xhr.antworten(201, { id: 1 });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(lauf.xhr.abgebrochen).toBe(false);
    expect(lauf.stand()).toBe('erfuellt');
  });
});

describe('AusgangUnbekannt (LFH-654)', () => {
  it('bleibt ein NetzFehler, trägt aber einen eigenen Text', () => {
    const e = new AusgangUnbekannt();
    expect(e).toBeInstanceOf(NetzFehler);
    expect(fehlerText(e)).toMatch(/unklar/);
    expect(fehlerText(e)).not.toMatch(/NICHT abgeschickt/);
  });

  it('lässt den Text des gewöhnlichen NetzFehlers unverändert', () => {
    expect(fehlerText(new NetzFehler())).toBe(
      'Keine Verbindung — die Aktion wurde NICHT abgeschickt',
    );
  });
});

/**
 * LLH-2342: Ein Download hat keine feste Gesamtdauer. Bis zur Antwort gilt `kopfFristMs`, danach
 * bricht er erst nach {@link DOWNLOAD_STALL_TIMEOUT_MS} ohne neue Portion ab — wie die
 * Leerlauf-Frist des Servers (`LEERLAUF_FRIST` in `crates/lifeline-fachmodule/src/transfer.rs`).
 */
describe('ladeBlob: Frist nach Fortschritt (LLH-2342)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('wartet eine Minute ohne neue Portion, wie die Leerlauf-Frist des Servers', () => {
    expect(DOWNLOAD_STALL_TIMEOUT_MS).toBe(60_000);
  });

  it('lädt 25 MiB mit stetig 200 kbit/s (gut 17 min) ohne Abbruch', async () => {
    const strom = stromAntwort('image/png');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(strom.res);
    const laden = ladeBlob('/api/bild', { kopfFristMs: 15_000 });
    const stand = beobachte(laden);
    await vi.advanceTimersByTimeAsync(0);

    const jeSekunde = 200_000 / 8;
    let geliefert = 0;
    while (geliefert < UPLOAD_MAX_GROESSE) {
      await vi.advanceTimersByTimeAsync(1_000);
      const portion = Math.min(jeSekunde, UPLOAD_MAX_GROESSE - geliefert);
      strom.schick(portion);
      geliefert += portion;
    }
    expect(Date.now()).toBeGreaterThan(17 * 60_000);
    expect(stand()).toBe('offen');
    strom.ende();

    const { datei, res } = await laden;
    expect(datei.size).toBe(UPLOAD_MAX_GROESSE);
    expect(datei.type).toBe('image/png');
    expect(res.status).toBe(200);
    // Die Frist wirkt nach dem Ende nicht nach.
    await vi.advanceTimersByTimeAsync(2 * DOWNLOAD_STALL_TIMEOUT_MS);
    expect(fetchSpy.mock.calls[0][1]?.signal?.aborted).toBe(false);
  });

  it('bricht nach einer Minute ohne neue Portion mit TimeoutError ab', async () => {
    const strom = stromAntwort();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(strom.res);
    const laden = ladeBlob('/api/bild');
    const stand = beobachte(laden);
    await vi.advanceTimersByTimeAsync(0);
    strom.schick(1_000);
    await vi.advanceTimersByTimeAsync(DOWNLOAD_STALL_TIMEOUT_MS - 1);
    expect(stand()).toBe('offen');

    await vi.advanceTimersByTimeAsync(1);
    await expect(laden).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(fetchSpy.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('zählt eine leere Portion nicht als Fortschritt', async () => {
    const strom = stromAntwort();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(strom.res);
    const laden = ladeBlob('/api/bild');
    const stand = beobachte(laden);
    await vi.advanceTimersByTimeAsync(30_000);
    strom.schick(0);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(stand()).toBe('abgelehnt');
  });

  it('bricht ab, wenn die Antwort nicht binnen `kopfFristMs` kommt', async () => {
    const haengt = haengendeAntwort();
    const laden = ladeBlob('/api/bild', { kopfFristMs: 15_000 });
    const stand = beobachte(laden);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(stand()).toBe('offen');
    await vi.advanceTimersByTimeAsync(1);
    await expect(laden).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(haengt.signal()?.aborted).toBe(true);
  });

  it('bricht mit dem Signal des Aufrufers jederzeit ab, auch mitten im Rumpf', async () => {
    const strom = stromAntwort();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(strom.res);
    const query = new AbortController();
    const laden = ladeBlob('/api/bild', { signal: query.signal });
    await vi.advanceTimersByTimeAsync(0);
    strom.schick(10);
    query.abort();
    await expect(laden).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('ein schon abgebrochenes Signal ruft gar nicht erst ab', async () => {
    const strom = stromAntwort();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(strom.res);
    const query = new AbortController();
    query.abort();
    await expect(ladeBlob('/api/bild', { signal: query.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect((fetchSpy.mock.calls[0]?.[1]?.signal as AbortSignal | undefined)?.aborted ?? true).toBe(
      true,
    );
  });

  it('`pruefe` wirft vor dem Lesen des Rumpfs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('nein', { status: 404 }));
    await expect(
      ladeBlob('/api/bild', {
        pruefe: (res) => {
          if (!res.ok) throw new Error(`weg (${res.status})`);
        },
      }),
    ).rejects.toThrow('weg (404)');
  });
});

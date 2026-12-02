import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest';
import { installiereXhrAttrappe, messeAntwortfrist } from '../test/xhrAttrappe';
import { AusgangUnbekannt, type UploadFortschritt } from './client';
import {
  bildDownloadPfad,
  ladeBildBlobUrl,
  ladeHintergrundbildHoch,
  listeHintergrundbilder,
  type Ecken,
} from './kartenbilder';

const ECKEN: Ecken = [
  [9, 50],
  [9.1, 50],
  [9.1, 49.9],
  [9, 49.9],
];

describe('kartenbilder API', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('liste ruft den richtigen Pfad', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('[]', { status: 200 }));
    await listeHintergrundbilder(7);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/incidents/7/map/background-images',
      expect.anything(),
    );
  });

  it('download-pfad ist stabil', () => {
    expect(bildDownloadPfad(7, 3)).toBe('/api/incidents/7/map/background-images/3/download');
  });

  it('wartet 15 s auf die Antwort, danach eine Minute je Portion (LLH-2342)', async () => {
    vi.useFakeTimers();
    try {
      let gesehen: AbortSignal | undefined;
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((_pfad, init) => {
        gesehen = init?.signal ?? undefined;
        return new Promise((_ok, fehler) =>
          gesehen!.addEventListener('abort', () => fehler(gesehen!.reason)),
        );
      });
      const laden = ladeBildBlobUrl(7, 3);
      const abgelehnt = expect(laden).rejects.toMatchObject({ name: 'TimeoutError' });
      await vi.advanceTimersByTimeAsync(14_999);
      expect(gesehen?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await abgelehnt;
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/incidents/7/map/background-images/3/download',
        expect.objectContaining({ credentials: 'same-origin' }),
      );

      // Ein großes Bild über eine schwache Strecke: weit über 15 s, solange Bytes fließen.
      let strom!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (c) => void (strom = c) });
      fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
      const gross = ladeBildBlobUrl(7, 3);
      for (let i = 0; i < 10; i++) {
        await vi.advanceTimersByTimeAsync(50_000);
        strom.enqueue(new Uint8Array(25_000));
      }
      strom.close();
      await expect(gross).resolves.toBe('blob:test');
    } finally {
      vi.useRealTimers();
    }
  });

  it('bricht mit dem Signal des Aufrufers ab (LFH-943)', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(new Blob(['bild']), { status: 200 }));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    const aufrufer = new AbortController();

    await ladeBildBlobUrl(7, 3, aufrufer.signal);
    const signal = fetchMock.mock.calls[0][1]?.signal as AbortSignal;
    expect(signal.aborted).toBe(false);

    const zweiter = new AbortController();
    fetchMock.mockImplementation(
      (_pfad, init) =>
        new Promise((_ok, fehler) =>
          init!.signal!.addEventListener('abort', () => fehler(init!.signal!.reason)),
        ),
    );
    const laden = ladeBildBlobUrl(7, 3, zweiter.signal);
    zweiter.abort();
    await expect(laden).rejects.toMatchObject({ name: 'AbortError' });
    expect((fetchMock.mock.calls[1][1]?.signal as AbortSignal).aborted).toBe(true);
  });

  it('ohne AbortSignal.any: Abbruch wirkt, und nach dem Download hängt kein Hörer mehr am Signal', async () => {
    const original = AbortSignal.any;
    Object.defineProperty(AbortSignal, 'any', { value: undefined, configurable: true });
    try {
      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async () => new Response(new Blob(['bild']), { status: 200 }));
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
      const aufrufer = new AbortController();
      const an = vi.spyOn(aufrufer.signal, 'addEventListener');
      const ab = vi.spyOn(aufrufer.signal, 'removeEventListener');

      for (let i = 0; i < 3; i += 1) await ladeBildBlobUrl(7, 3, aufrufer.signal);
      expect(an).toHaveBeenCalledTimes(3);
      expect(ab.mock.calls.map((c) => c[1])).toEqual(an.mock.calls.map((c) => c[1]));

      // Läuft der Download noch, schlägt der Abbruch des Aufrufers durch.
      let signal: AbortSignal | undefined;
      fetchMock.mockImplementation(
        (_pfad, init) =>
          new Promise((_ok, fehler) => {
            signal = init?.signal ?? undefined;
            signal?.addEventListener('abort', () => fehler(signal?.reason));
          }),
      );
      const laeuft = ladeBildBlobUrl(7, 3, aufrufer.signal);
      aufrufer.abort();
      await expect(laeuft).rejects.toBeDefined();
      expect(signal?.aborted).toBe(true);
    } finally {
      Object.defineProperty(AbortSignal, 'any', { value: original, configurable: true });
    }
  });

  it('upload hängt datei + ecken als FormData an', async () => {
    const anfragen = installiereXhrAttrappe();
    const datei = new File([new Uint8Array([0x89])], 'plan.png', { type: 'image/png' });
    const ergebnis = ladeHintergrundbildHoch(7, datei, ECKEN, 4);
    const [xhr] = anfragen;
    expect(xhr.methode).toBe('POST');
    expect(xhr.url).toBe('/api/incidents/7/map/background-images');
    const fd = xhr.body as FormData;
    expect(fd.get('datei')).toBe(datei);
    expect(fd.get('ecken')).toBe('[[9,50],[9.1,50],[9.1,49.9],[9,49.9]]');
    // Den Namen leitet der Server aus dem Dateinamen ab und kürzt ihn (LLH-2188); ein
    // mitgeschickter `name` gälte als getippt und wäre über der Grenze 400.
    expect(fd.get('name')).toBeNull();
    expect(fd.get('ansicht_id')).toBe('4');
    xhr.antworten(201, { id: 1 });
    await expect(ergebnis).resolves.toEqual({ id: 1 });
  });

  it('upload wartet nach dem letzten Byte 120 s auf die Antwort (LFH-1021, LLH-2221)', async () => {
    const frist = await messeAntwortfrist(() =>
      ladeHintergrundbildHoch(7, new File(['x'], 'plan.png'), ECKEN),
    );
    expect(frist).toBe(120_000);
  });

  it('upload meldet den Fortschritt an den Aufrufer (LFH-1021)', () => {
    const anfragen = installiereXhrAttrappe();
    const meldungen: UploadFortschritt[] = [];
    void ladeHintergrundbildHoch(7, new File(['x'], 'plan.png'), ECKEN, null, (f) =>
      meldungen.push(f),
    );
    anfragen[0].fortschritt(1, 4);
    anfragen[0].uebertragen();
    expect(meldungen).toEqual([{ phase: 'senden', anteil: 0.25 }, { phase: 'pruefen' }]);
  });

  it('Zeitlimit nach dem letzten Byte: Ausgang unklar, nicht „nicht abgeschickt“ (LFH-1021)', async () => {
    const anfragen = installiereXhrAttrappe();
    const ergebnis = ladeHintergrundbildHoch(7, new File(['x'], 'plan.png'), ECKEN);
    anfragen[0].uebertragen();
    anfragen[0].zeitlimit();
    await expect(ergebnis).rejects.toBeInstanceOf(AusgangUnbekannt);
  });
});

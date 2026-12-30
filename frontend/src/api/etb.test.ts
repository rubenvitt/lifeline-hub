import { afterEach, describe, expect, it, vi } from 'vitest';
import { installiereXhrAttrappe, messeAntwortfrist } from '../test/xhrAttrappe';
import { AusgangUnbekannt, NetzFehler, type UploadFortschritt } from './client';
import {
  loadEtbTimeline,
  etbAnhangPfad,
  ladeEtbAnhangHoch,
  ladeEtbZaehler,
  listeEtb,
  zaehleEtb,
} from './etb';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('ETB-Anhänge (LFH-117)', () => {
  it('lädt EINE Datei über den ETB-Upload hoch und liefert ihre Anzeige', async () => {
    const anfragen = installiereXhrAttrappe();
    const anzeige = { id: 5, dateiname: 'foto.jpg', mime: 'image/jpeg', groesse: 1 };
    const datei = new File(['x'], 'foto.jpg', { type: 'image/jpeg' });

    const ergebnis = ladeEtbAnhangHoch(7, datei);
    const [xhr] = anfragen;
    expect(xhr.methode).toBe('POST');
    expect(xhr.url).toBe('/api/incidents/7/etb/attachments');
    const fd = xhr.body as FormData;
    expect(fd.getAll('datei')).toEqual([datei]);
    xhr.antworten(201, [anzeige]);
    await expect(ergebnis).resolves.toEqual(anzeige);
  });

  it('wartet nach dem letzten Byte 120 s auf die Antwort, nicht die Standard-15-s', async () => {
    expect(await messeAntwortfrist(() => ladeEtbAnhangHoch(7, new File(['x'], 'a.jpg')))).toBe(
      120_000,
    );
  });

  it('reicht den Fortschritt an den Aufrufer durch (LFH-878)', () => {
    const anfragen = installiereXhrAttrappe();
    const meldungen: UploadFortschritt[] = [];
    void ladeEtbAnhangHoch(7, new File(['x'], 'a.jpg'), (f) => meldungen.push(f));
    anfragen[0].fortschritt(3, 4);
    anfragen[0].uebertragen();
    expect(meldungen).toEqual([{ phase: 'senden', anteil: 0.75 }, { phase: 'pruefen' }]);
  });

  it('Zeitlimit vor dem letzten Byte: NetzFehler, danach AusgangUnbekannt', async () => {
    const anfragen = installiereXhrAttrappe();
    const vorher = ladeEtbAnhangHoch(7, new File(['x'], 'a.jpg'));
    anfragen[0].zeitlimit();
    await expect(vorher).rejects.toBeInstanceOf(NetzFehler);
    await expect(vorher).rejects.not.toBeInstanceOf(AusgangUnbekannt);

    const danach = ladeEtbAnhangHoch(7, new File(['x'], 'a.jpg'));
    anfragen[1].uebertragen();
    anfragen[1].zeitlimit();
    await expect(danach).rejects.toBeInstanceOf(AusgangUnbekannt);
  });

  it('baut den Download-Pfad unter dem ETB-Präfix — nie den generischen', () => {
    expect(etbAnhangPfad(7, 42, 9)).toBe('/api/incidents/7/etb/42/attachments/9');
    expect(etbAnhangPfad(7, 42, 9)).not.toMatch(/^\/api\/incidents\/7\/attachments/);
  });
});

describe('Zeitverlauf (`etb/timeline`)', () => {
  it('schickt `from` und `to` kodiert', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ from: '', step_minutes: 5, counts: [] }), { status: 200 }),
      );
    await loadEtbTimeline(7, '2026-05-23T20:00:00+02:00', '2026-05-23T19:00:00Z');
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      '/api/incidents/7/etb/timeline?from=2026-05-23T20%3A00%3A00%2B02%3A00&to=2026-05-23T19%3A00%3A00Z',
    );
  });
});

describe('Ausschluss der Systemeinträge (LFH-958)', () => {
  function antwort(body: unknown) {
    return vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify(body), { status: 200 }));
  }

  it('Liste und beide Zählungen schicken `ohne_system=true` über denselben Filter', async () => {
    const fetchMock = antwort([]);
    await listeEtb(7, { ohne_system: true, before_lfd_nr: 40 });
    await ladeEtbZaehler(7, { ohne_system: true });
    await zaehleEtb(7, { ohne_system: true });
    const pfade = fetchMock.mock.calls.map(([p]) => String(p));
    expect(pfade[0]).toBe('/api/incidents/7/etb?ohne_system=true&before_lfd_nr=40&limit=100');
    expect(pfade[1]).toBe('/api/incidents/7/etb/counts?ohne_system=true');
    expect(pfade[2]).toBe('/api/incidents/7/etb/count?ohne_system=true');
  });

  it('ohne den Schalter fehlt der Parameter ganz', async () => {
    const fetchMock = antwort([]);
    await listeEtb(7, {});
    expect(String(fetchMock.mock.calls[0][0])).toBe('/api/incidents/7/etb?limit=100');
  });
});

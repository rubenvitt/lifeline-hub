import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, ERWARTETER_BENUTZER_HEADER, setzeErwartetenBenutzer } from './client';
import { installiereXhrAttrappe } from '../test/xhrAttrappe';
import { pruefeEingangCode, sendeAnEingang } from './dokumentEingang';
import { dokumentEingangAdresse } from '../routing/deeplinks';

const CODE = 'llh_de_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';

afterEach(() => {
  vi.unstubAllGlobals();
  setzeErwartetenBenutzer(null);
});

describe('sendeAnEingang (LLH-2292)', () => {
  function starte() {
    const anfragen = installiereXhrAttrappe();
    const ergebnis = sendeAnEingang(CODE, {
      datei: new File(['x'], 'foto.jpg', { type: 'image/jpeg' }),
      senderName: ' Max Polizist ',
      senderUnit: 'PI Musterstadt',
      note: '  ',
    });
    ergebnis.catch(() => undefined);
    return { xhr: anfragen[0], ergebnis };
  }

  it('setzt Bearer und lässt Cookies und Sitzungsköpfe weg', () => {
    setzeErwartetenBenutzer(7);
    const { xhr } = starte();
    expect(xhr.url).toBe('/api/external/v1/document-inbox');
    expect(xhr.withCredentials).toBe(false);
    expect(xhr.koepfe.Authorization).toBe(`Bearer ${CODE}`);
    expect(xhr.koepfe[ERWARTETER_BENUTZER_HEADER]).toBeUndefined();
    const fd = xhr.body as FormData;
    expect(fd.get('sender_name')).toBe('Max Polizist');
    expect(fd.get('sender_unit')).toBe('PI Musterstadt');
    expect(fd.has('note')).toBe(false);
    expect((fd.get('file') as File).name).toBe('foto.jpg');
  });

  it('eine 401 meldet keine abgelaufene Anmeldung', async () => {
    const { xhr, ergebnis } = starte();
    xhr.uebertragen();
    xhr.antworten(401, { error: 'Nicht angemeldet' });
    const e = (await ergebnis.catch((x: unknown) => x)) as ApiError;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.status).toBe(401);
    expect(e.ohneSitzung).toBe(true);
  });
});

describe('pruefeEingangCode (LLH-2292)', () => {
  it('204 ist true, 401 ist false, ohne Cookie', async () => {
    const abruf = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal('fetch', abruf);
    await expect(pruefeEingangCode(CODE)).resolves.toBe(true);
    await expect(pruefeEingangCode(CODE)).resolves.toBe(false);
    const [pfad, init] = abruf.mock.calls[0] as [string, RequestInit];
    expect(pfad).toBe('/api/external/v1/document-inbox');
    expect(init.credentials).toBe('omit');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${CODE}`);
  });

  it('wirft bei anderen Antworten mit ohneSitzung', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: 'Nur über HTTPS' }), { status: 403 }),
        ),
    );
    await expect(pruefeEingangCode(CODE)).rejects.toMatchObject({
      status: 403,
      message: 'Nur über HTTPS',
      ohneSitzung: true,
    });
  });
});

describe('dokumentEingangAdresse (LLH-2292)', () => {
  it('legt den Code ins Fragment, nie in den Pfad', () => {
    expect(dokumentEingangAdresse('https://hub.example', CODE)).toBe(
      `https://hub.example/eingang#${CODE}`,
    );
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StyleSpecification } from 'maplibre-gl';
import {
  absolutiereSprite,
  ladeOnlineStil,
  onlineStilAdresse,
  stilUrlAus,
} from './onlineStilProtokoll';

const STIL_URL = 'https://hub.example/api/map/proxy/1/style.json';

function stil(sprite?: StyleSpecification['sprite']): StyleSpecification {
  return { version: 8, sources: {}, layers: [], ...(sprite === undefined ? {} : { sprite }) };
}

describe('onlineStilProtokoll (LLH-2248)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('Adresse trägt die absolute Stil-URL hinter dem eigenen Protokoll und kommt zurück', () => {
    const adresse = onlineStilAdresse(STIL_URL);
    expect(adresse).toBe(`lfh-stil://${STIL_URL}`);
    expect(stilUrlAus(adresse)).toBe(STIL_URL);
  });

  it('root-relatives Sprite (Proxy-Umschreibung) wird gegen die Stil-URL absolut', () => {
    expect(absolutiereSprite(stil('/api/map/proxy/1/sprite/3'), STIL_URL).sprite).toBe(
      'https://hub.example/api/map/proxy/1/sprite/3',
    );
  });

  it('Array-Form: jeder Eintrag wird absolut, die Kennungen bleiben', () => {
    const s = absolutiereSprite(
      stil([
        { id: 'default', url: '/api/map/proxy/1/sprite/3' },
        { id: 'extra', url: 'https://cdn.example/sprite' },
      ]),
      STIL_URL,
    );
    expect(s.sprite).toEqual([
      { id: 'default', url: 'https://hub.example/api/map/proxy/1/sprite/3' },
      { id: 'extra', url: 'https://cdn.example/sprite' },
    ]);
  });

  it('absolutes Sprite und Stil ohne Sprite bleiben unverändert', () => {
    expect(absolutiereSprite(stil('https://cdn.example/sprite'), STIL_URL).sprite).toBe(
      'https://cdn.example/sprite',
    );
    expect(absolutiereSprite(stil(), STIL_URL)).not.toHaveProperty('sprite');
  });

  it('Sprite mit Abfrage behält sie (Schlüssel am Upstream)', () => {
    expect(absolutiereSprite(stil('/x/sprite?key=K'), STIL_URL).sprite).toBe(
      'https://hub.example/x/sprite?key=K',
    );
  });

  it('der Handler holt den Stil same-origin und liefert ihn mit absolutem Sprite', async () => {
    const abruf = vi.fn<typeof fetch>(async () => Response.json(stil('/api/map/proxy/1/sprite/3')));
    vi.stubGlobal('fetch', abruf);
    const abbruch = new AbortController();

    const antwort = await ladeOnlineStil(
      { url: onlineStilAdresse(STIL_URL), type: 'json' },
      abbruch,
    );

    expect(abruf).toHaveBeenCalledTimes(1);
    const [ziel, optionen] = abruf.mock.calls[0];
    expect(ziel).toBe(STIL_URL);
    expect(optionen?.signal).toBe(abbruch.signal);
    expect(optionen?.credentials).toBe('same-origin');
    expect((antwort.data as StyleSpecification).sprite).toBe(
      'https://hub.example/api/map/proxy/1/sprite/3',
    );
  });

  it('ein Fehlstatus wirft: MapLibre meldet ihn als Stil-Ladefehler, die Abstufung greift', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response('weg', { status: 404 })),
    );
    await expect(
      ladeOnlineStil({ url: onlineStilAdresse(STIL_URL), type: 'json' }, new AbortController()),
    ).rejects.toThrow(/404/);
  });
});

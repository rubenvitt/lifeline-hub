import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { antworteAndroidHuelle, beendeHuelle, starteAndroidHuelle } from '../test/huelle';
import { EINGANG_ARTEN, setzeStumm, vergesseStummStand } from './eingaengeStumm';
import { androidPushKanal, androidPushMerker } from './androidPush';
import { iosPushKanal } from './iosPush';
import { pushKanal } from './pushKanal';

const KENNUNG = '7a2d3b75-4c2f-4b66-8d2e-1e4c6b8f0a21';
const GEHEIMNIS = 'AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA';
const BENUTZER = 7;

type Freigabe = 'granted' | 'denied' | 'undetermined';

/** Android-Hülle mit Dauerdienst; die Brücke antwortet mit dem Stand des Geräts. */
function huelle(opts: { permission?: Freigabe; ablehnen?: string; akku?: boolean } = {}) {
  const geraet = { permission: opts.permission ?? 'undetermined', aktiv: false, kennung: false };
  const befehle: string[] = [];
  const bruecke = {
    postMessage: (text: string) => {
      const n = JSON.parse(text) as { cmd: string; id?: number };
      befehle.push(n.cmd);
      queueMicrotask(() => {
        const id = n.id!;
        switch (n.cmd) {
          case 'background_register':
            if (opts.ablehnen) return antworteAndroidHuelle(id, opts.ablehnen);
            geraet.permission = 'granted';
            geraet.kennung = true;
            return antworteAndroidHuelle(id, null, { registration_id: KENNUNG, secret: GEHEIMNIS });
          case 'background_start':
            geraet.aktiv = true;
            return antworteAndroidHuelle(id, null);
          case 'background_unregister':
            geraet.aktiv = false;
            geraet.kennung = false;
            return antworteAndroidHuelle(id, null);
          case 'background_state':
            return antworteAndroidHuelle(id, null, {
              permission: geraet.permission,
              ...(geraet.kennung ? { registration_id: KENNUNG } : {}),
              active: geraet.aktiv,
              battery_optimized: opts.akku ?? false,
            });
          default:
            return antworteAndroidHuelle(id, null);
        }
      });
    },
  };
  starteAndroidHuelle({ bruecke });
  return { geraet, befehle };
}

type Stand = { angemeldet: boolean; an_dieser_sitzung: boolean; inhalt: boolean; stumm: string[] };

function server_(stand: Partial<Stand> = {}) {
  const anmeldungen: Record<string, unknown>[] = [];
  const abmeldungen: unknown[] = [];
  server.use(
    http.get('/api/android-push', () =>
      HttpResponse.json({
        angemeldet: false,
        an_dieser_sitzung: false,
        inhalt: false,
        stumm: [],
        ...stand,
      }),
    ),
    http.put('/api/android-push/registration', async ({ request }) => {
      anmeldungen.push((await request.json()) as Record<string, unknown>);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('/api/android-push/registration', async ({ request }) => {
      abmeldungen.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { anmeldungen, abmeldungen };
}

beforeEach(() => {
  localStorage.clear();
  vergesseStummStand();
});

afterEach(() => {
  beendeHuelle();
  localStorage.clear();
  vergesseStummStand();
  vi.restoreAllMocks();
});

describe('Meldungen bei geschlossener App in der Android-Hülle (LLH-2633)', () => {
  it('pushKanal wählt den Dauerdienst nur in der Android-Hülle', () => {
    expect(pushKanal()).not.toBe(androidPushKanal);
    huelle();
    expect(pushKanal()).toBe(androidPushKanal);
    expect(pushKanal()).not.toBe(iosPushKanal);
  });

  it('einschalten meldet Kennung, Geheimnis und Stumm an und startet erst danach den Dienst', async () => {
    setzeStumm(EINGANG_ARTEN[0]!, true);
    const h = huelle();
    const s = server_();
    await expect(androidPushKanal.einschalten(BENUTZER)).resolves.toBe('an');
    expect(s.anmeldungen).toEqual([
      { kennung: KENNUNG, geheimnis: GEHEIMNIS, inhalt: false, stumm: [EINGANG_ARTEN[0]] },
    ]);
    expect(h.befehle).toEqual(['background_register', 'background_start']);
    expect(localStorage.getItem(androidPushMerker(BENUTZER))).toBe('1');
    // Das Geheimnis landet in keinem Speicher.
    expect(JSON.stringify({ ...localStorage })).not.toContain(GEHEIMNIS);
  });

  it('verweigerte Freigabe heißt blockiert, ohne Anmeldung am Server', async () => {
    huelle({ ablehnen: 'denied' });
    const s = server_();
    await expect(androidPushKanal.einschalten(BENUTZER)).resolves.toBe('blockiert');
    expect(s.anmeldungen).toEqual([]);
  });

  it('ladeStand: an nur mit Anmeldung am Server und laufendem Dienst, samt Akku-Hinweis', async () => {
    const h = huelle({ permission: 'granted', akku: true });
    server_({ angemeldet: true, an_dieser_sitzung: true });
    await expect(androidPushKanal.ladeStand()).resolves.toEqual({ zustand: 'aus', inhalt: false });
    h.geraet.aktiv = true;
    await expect(androidPushKanal.ladeStand()).resolves.toEqual({
      zustand: 'an',
      inhalt: false,
      akkuOptimiert: true,
    });
  });

  it('ladeStand: ein Server ohne die Routen zeigt keinen Schalter', async () => {
    huelle();
    server.use(http.get('/api/android-push', () => new HttpResponse(null, { status: 404 })));
    await expect(androidPushKanal.ladeStand()).resolves.toEqual({
      zustand: 'fehlt',
      inhalt: false,
    });
  });

  it('ausschalten meldet am Server ab und schaltet den Dienst aus', async () => {
    const h = huelle();
    const s = server_();
    await androidPushKanal.einschalten(BENUTZER);
    await expect(androidPushKanal.ausschalten(BENUTZER)).resolves.toBe('aus');
    expect(s.abmeldungen).toEqual([{ kennung: KENNUNG }]);
    expect(h.befehle[h.befehle.length - 1]).toBe('background_unregister');
    expect(localStorage.getItem(androidPushMerker(BENUTZER))).toBeNull();
  });

  it('abgleichen meldet nach einem Logout still wieder an, steht alles, bleibt es', async () => {
    const h = huelle({ permission: 'granted' });
    localStorage.setItem(androidPushMerker(BENUTZER), '1');
    const s = server_();
    await androidPushKanal.abgleichen(BENUTZER, { nurBeiBedarf: true });
    expect(s.anmeldungen).toHaveLength(1);
    expect(h.geraet.aktiv).toBe(true);

    const t = server_({ angemeldet: true, an_dieser_sitzung: true });
    await androidPushKanal.abgleichen(BENUTZER, { nurBeiBedarf: true });
    expect(t.anmeldungen).toHaveLength(0);
  });

  it('abgleichen fragt nie nach der Freigabe', async () => {
    const h = huelle({ permission: 'undetermined' });
    localStorage.setItem(androidPushMerker(BENUTZER), '1');
    const s = server_();
    await androidPushKanal.abgleichen(BENUTZER);
    expect(s.anmeldungen).toHaveLength(0);
    expect(h.befehle).toEqual(['background_state']);
  });
});

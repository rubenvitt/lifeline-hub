import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider, QueryObserver, useQuery } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRAME_QUERY } from '../../api/frameQuery';
import { ladeModulFreigaben } from '../../api/einsaetze';
import { einsatzKeys } from '../../api/queryKeys';
import type { ModulFreigaben, OpenAlarm, OpenAlarms, UebernahmeAnzeige } from '../../api/types';
import { drawNummer } from '../../alarm/reihenfolge';
import {
  useAlarmZone,
  zoneSetzen,
  zoneZuruecksetzenFuerTests,
  type ZonenEintrag,
} from '../../alarm/alarmZoneSpeicher';
import { useAlarmBetrieb } from '../../alarm/useAlarmBetrieb';
import { useQuittiereNachNutzer } from '../../alarm/useBenachrichtigungen';
import { useUngeleseneEingaenge } from '../../alarm/useBenachrichtigungVerlauf';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { AuthProvider, useAuth } from '../../auth/AuthContext';
import { LIVE_SAMMELFENSTER_MS } from '../../live/liveInvalidierung';
import { setzeLiveStatusFuerTest } from '../../live/liveStatusStore';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../../offline/queue';
import { serverJetzt } from '../../offline/serveruhr';
import { benutzerFixture, freigabenFixture } from '../../test/fixtures';
import { meHandler, server } from '../../test/server';
import { neuerQueryClient, setzeOnline } from '../../test/utils';
import { speichereGedaechtnis } from '../../wetter/unwetterGedaechtnis';
import { useUnwetterHinweis } from '../../wetter/useUnwetterHinweis';
import { useAlarme, useAlarmHandlungen } from './useAlarme';

vi.mock('../../alarm/webPush', async (original) => ({
  ...(await original<typeof import('../../alarm/webPush')>()),
  schliessePushMeldungen: vi.fn(async () => undefined),
}));

const zeit = (minuten: number) => alsBackendZeit(serverJetzt().add(minuten, 'minute'));

function alarm(id: number, n: Partial<OpenAlarm['notification']> = {}, rest = {}): OpenAlarm {
  return {
    notification: {
      id,
      einsatz_id: 7,
      art: 'sofortmeldung',
      stufe: 'alarm',
      bezug_typ: 'meldung',
      bezug_id: id * 10,
      erstellt_at: zeit(-id),
      titel: 'Sofortmeldung',
      detail: `Meldung #${id}`,
      pfad: `/einsaetze/7/meldungen/${id}`,
      ...n,
    },
    older_unseen_ids: [],
    takeover_references: [{ reference_type: 'meldung', reference_id: id * 10 }],
    ends_when_seen: false,
    ...rest,
  };
}

const uebernahme = (rest: Partial<UebernahmeAnzeige> = {}): UebernahmeAnzeige => ({
  id: 5,
  reference_type: 'meldung',
  reference_id: 10,
  role: 'S3',
  user_name: 'Kim',
  since: zeit(-2),
  until: zeit(13),
  mine: false,
  ...rest,
});

const zonenEintrag = (rest: Partial<ZonenEintrag>): ZonenEintrag => ({
  schluessel: 'x',
  stufe: 'alarm',
  titel: 'Unwetterwarnung',
  name: 'Unwetterwarnung',
  pfad: '/einsaetze/7/wetter-pegel',
  einsatzId: 7,
  nummer: drawNummer(),
  seit: zeit(0),
  oeffnen: vi.fn(),
  ausblenden: vi.fn(),
  ...rest,
});

let alarme: OpenAlarm[];
let uebernahmen: UebernahmeAnzeige[];
let quittiert: number[];

const antwort = (entries: OpenAlarm[], total = entries.length): OpenAlarms => ({
  entries,
  total,
  unseen: entries.filter((a) => !a.notification.quittiert_at).length,
});

beforeEach(async () => {
  await queueLeerenFuerTests();
  localStorage.clear();
  zoneZuruecksetzenFuerTests();
  quittiert = [];
  uebernahmen = [];
  alarme = [];
  server.use(
    meHandler(benutzerFixture({ id: 31 })),
    http.get('/api/incidents/7/alarms', () => HttpResponse.json(antwort(alarme))),
    http.get('/api/incidents/7/takeovers', () => HttpResponse.json(uebernahmen)),
    http.post('/api/notifications/:id/acknowledge', ({ params }) => {
      const id = Number(params.id);
      quittiert.push(id);
      const offen = alarme.filter((a) => !a.ends_when_seen || a.notification.id !== id);
      alarme = offen.map((a) => ({
        ...a,
        notification:
          a.notification.id === id ? { ...a.notification, quittiert_at: zeit(0) } : a.notification,
        older_unseen_ids: a.older_unseen_ids.filter((alt) => alt !== id),
      }));
      return new HttpResponse(null, { status: 204 });
    }),
  );
});
afterEach(() => setzeOnline(true));

const ohneWetter = freigabenFixture({ 'wetter-pegel': { sichtbar: false, zugriff: false } });

/** `abruf` lädt die Freigaben wie der Rahmen, statt sie vorzugeben. */
async function render(vorgabe: ModulFreigaben | 'abruf' = ohneWetter) {
  const isAbruf = vorgabe === 'abruf';
  const verlauf: string[] = [];
  const client = neuerQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MemoryRouter>{children}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
  const { result, rerender, unmount } = renderHook(
    ({ id }) => {
      const abruf = useQuery({
        ...FRAME_QUERY,
        queryKey: einsatzKeys.modulFreigaben(id),
        queryFn: () => ladeModulFreigaben(id),
        enabled: isAbruf,
      });
      const freigaben = isAbruf ? abruf.data : vorgabe;
      const alarme = useAlarme(id, freigaben);
      verlauf.push(alarme.zustand);
      return {
        ...alarme,
        hinweis: useUnwetterHinweis({ einsatzId: id, benutzer: useAuth().benutzer, freigaben }),
        ...useAlarmHandlungen(id),
        benutzer: useAuth().benutzer,
      };
    },
    { wrapper, initialProps: { id: 7 } },
  );
  await waitFor(() => expect(result.current.benutzer).not.toBeNull());
  return { result, client, unmount, verlauf, wechsle: (id: number) => rerender({ id }) };
}

describe('useAlarme', () => {
  it('ein gesehener Alarm bleibt offen und zählt weiter, ungesehen ist nur der andere', async () => {
    alarme = [alarm(1), alarm(2, { quittiert_at: zeit(0) })];
    const { result } = await render();
    await waitFor(() => expect(result.current.offen).toHaveLength(2));
    expect(result.current.zahl).toBe(2);
    expect(result.current.ungesehen.map((a) => a.pfad)).toEqual(['/einsaetze/7/meldungen/1']);
    expect(result.current.zustand).toBe('aktuell');
  });

  it('nennt über der Obergrenze der Abfrage die ganze Zahl', async () => {
    alarme = [alarm(1)];
    server.use(http.get('/api/incidents/7/alarms', () => HttpResponse.json(antwort(alarme, 130))));
    const { result } = await render();
    await waitFor(() => expect(result.current.zahl).toBe(130));
  });

  it('„Gesehen“ quittiert auch die frühere Zeile derselben Sache', async () => {
    alarme = [alarm(3, {}, { older_unseen_ids: [2] })];
    const { result } = await render();
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(1));
    act(() => result.current.see(result.current.ungesehen[0]));
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(0));
    expect(result.current.offen).toHaveLength(1);
    await waitFor(() => expect(quittiert.sort()).toEqual([2, 3]));
  });

  it('lehnt der Server „Gesehen“ ab, steht der Alarm wieder ungesehen da', async () => {
    alarme = [alarm(1)];
    let refuse = () => {};
    const abgelehnt = new Promise<void>((ja) => (refuse = ja));
    server.use(
      http.post('/api/notifications/:id/acknowledge', async () => {
        await abgelehnt;
        return HttpResponse.json({ error: 'nein' }, { status: 403 });
      }),
    );
    const { result } = await render();
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(1));
    act(() => result.current.see(result.current.ungesehen[0]));
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(0));
    refuse();
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(1));
  });

  it('ohne Netz wird „Gesehen“ vorgemerkt und gilt auch nach dem nächsten Abruf', async () => {
    alarme = [alarm(1), alarm(2)];
    const { result, client } = await render();
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(2));
    act(() => setzeOnline(false));
    act(() => result.current.see(result.current.ungesehen.find((a) => a.pfad.endsWith('/1'))!));
    await waitFor(async () => expect(await schreibaktionenLaden(31, 7)).toHaveLength(1));
    expect(quittiert).toEqual([]);
    act(() => setzeOnline(true));
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.alarme(7) }));
    expect(result.current.ungesehen.map((a) => a.pfad)).toEqual(['/einsaetze/7/meldungen/2']);
    expect(result.current.zahl).toBe(2);
  });

  it('nennt Stelle und Zeit einer Übernahme; läuft sie ab, hat der Alarm niemanden mehr', async () => {
    alarme = [alarm(1), alarm(2), alarm(3)];
    uebernahmen = [
      uebernahme(),
      uebernahme({ id: 6, reference_id: 20, until: zeit(-1) }),
      uebernahme({ id: 7, reference_id: 30, mine: true }),
    ];
    const { result } = await render();
    await waitFor(() => expect(result.current.offen.filter((a) => a.uebernahme)).toHaveLength(2));
    const von = (id: number) => result.current.offen.find((a) => a.pfad.endsWith(`/${id}`))!;
    expect(von(1).uebernahme).toMatchObject({ stelle: 'S3', meine: false });
    expect(von(2).uebernahme).toBeUndefined();
    expect(von(3).uebernahme).toMatchObject({ meine: true });
    // Was niemand hat, steht vorn.
    expect(result.current.offen[0]).toBe(von(2));
  });

  it('ein gebündelter Alarm gilt erst als übernommen, wenn jede Schicht jemanden hat', async () => {
    const refs = [40, 41].map((id) => ({ reference_type: 'abloesung', reference_id: id }));
    alarme = [alarm(4, { bezug_typ: 'schichtplan_wechsel' }, { takeover_references: refs })];
    uebernahmen = [uebernahme({ reference_type: 'abloesung', reference_id: 40 })];
    const { result, client } = await render();
    await waitFor(() => expect(result.current.offen[0]?.frei).toEqual([refs[1]]));
    expect(result.current.offen[0].uebernahme).toBeUndefined();
    uebernahmen = [uebernahmen[0], { ...uebernahmen[0], id: 9, reference_id: 41, role: 'S1' }];
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.uebernahmen(7) }));
    await waitFor(() => expect(result.current.offen[0].uebernahme?.stelle).toBe('S3, S1'));
  });

  it('Übernehmen gilt auch als gesehen; hat es schon jemand, kommt dessen Stelle nach', async () => {
    alarme = [alarm(1), alarm(2)];
    server.use(
      http.post('/api/incidents/7/takeovers', async ({ request }) => {
        const { reference_id } = (await request.json()) as { reference_id: number };
        const neu = uebernahme({ reference_id, mine: reference_id === 20 });
        uebernahmen = [...uebernahmen, neu];
        return reference_id === 20
          ? HttpResponse.json(neu, { status: 201 })
          : HttpResponse.json({ error: 'S3 hat das schon übernommen, seit 1902' }, { status: 409 });
      }),
    );
    const { result } = await render();
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(2));
    const von = (id: number) => result.current.offen.find((a) => a.pfad.endsWith(`/${id}`))!;
    await act(() => result.current.take(von(2)));
    await waitFor(() => expect(von(2)).toMatchObject({ uebernahme: { meine: true } }));
    expect(quittiert).toEqual([2]);
    let fehler: unknown;
    await act(() => result.current.take(von(1)).catch((e) => (fehler = e)));
    expect(String(fehler)).toContain('S3 hat das schon übernommen');
    await waitFor(() =>
      expect(von(1)).toMatchObject({ uebernahme: { stelle: 'S3', meine: false } }),
    );
    expect(quittiert).toEqual([2]);
  });

  it('lädt, nicht geladen und alt sind je eigene Zustände, nie „keine“', async () => {
    let status = 500;
    alarme = [alarm(1)];
    server.use(
      http.get('/api/incidents/7/alarms', () =>
        status === 200
          ? HttpResponse.json(antwort(alarme))
          : HttpResponse.json({ error: 'x' }, { status }),
      ),
    );
    const { result, client } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('nichtGeladen'));
    status = 200;
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.alarme(7) }));
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    act(() => setzeOnline(false));
    act(() => void client.invalidateQueries({ queryKey: einsatzKeys.alarme(7) }));
    await waitFor(() => expect(result.current.zustand).toBe('alt'));
    expect(result.current.offen).toHaveLength(1);
  });

  it('ohne Netz ist auch ein eben geladener Stand alt: „Kein Alarm“ weiß dann niemand', async () => {
    const { result } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    act(() => setzeOnline(false));
    expect(result.current.zustand).toBe('alt');
    // Wieder da, aber noch der Stand von vorher: Erst die Antwort macht ihn aktuell.
    act(() => setzeOnline(true));
    expect(result.current.zustand).toBe('alt');
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    // Ohne Live-Strom kommt kein neuer Alarm an, auch wenn der Server antwortet.
    act(() => setzeLiveStatusFuerTest('lost'));
    expect(result.current.zustand).toBe('alt');
    act(() => setzeLiveStatusFuerTest('idle'));
  });

  it('nach einer Unterbrechung bleibt der leere Stand alt, solange die Antwort scheitert', async () => {
    let isKaputt = false;
    server.use(
      http.get('/api/incidents/7/alarms', () =>
        isKaputt ? HttpResponse.error() : HttpResponse.json(antwort(alarme)),
      ),
    );
    const { result, client } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    act(() => setzeLiveStatusFuerTest('lost'));
    isKaputt = true;
    act(() => setzeLiveStatusFuerTest('open'));
    await waitFor(() => expect(client.getQueryState(einsatzKeys.alarme(7))?.status).toBe('error'));
    expect(result.current.zustand).toBe('alt');
    isKaputt = false;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    act(() => setzeLiveStatusFuerTest('idle'));
  });

  it.each([
    ['kommt ihre Antwort noch, gilt sie nicht', true],
    ['hängt sie, geht trotzdem eine neue hinaus', false],
  ])('eine Frage von vor der Rückkehr zählt nicht: %s', async (_, kommtNoch) => {
    let antworte = () => {};
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/7/alarms', async () => {
        abrufe += 1;
        const entries = alarme;
        // Der zweite hängt an der stummen Leitung.
        if (abrufe === 2) await new Promise<void>((ja) => (antworte = ja));
        return HttpResponse.json(antwort(entries));
      }),
    );
    const { result, client } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    act(() => setzeLiveStatusFuerTest('lost'));
    act(() => void client.invalidateQueries({ queryKey: einsatzKeys.alarme(7) }));
    await waitFor(() => expect(abrufe).toBe(2));
    // Währenddessen kommt einer dazu, von dem hier niemand erfuhr.
    alarme = [alarm(1)];
    act(() => setzeLiveStatusFuerTest('open'));
    if (kommtNoch) antworte();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    expect(result.current.offen).toHaveLength(1);
    expect(abrufe).toBe(3);
    act(() => setzeLiveStatusFuerTest('idle'));
  });

  it('was im selben Bereich hing und abgebrochen wurde, fragt er auch ohne den Strom neu', async () => {
    const { result, client } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    let abrufe = 0;
    const queryKey = einsatzKeys.erinnerungKennzahlen(7);
    const beobachter = new QueryObserver(client, {
      queryKey,
      queryFn: () => (++abrufe === 2 ? new Promise<never>(() => {}) : Promise.resolve(abrufe)),
    });
    const weg = beobachter.subscribe(() => {});
    await waitFor(() => expect(client.getQueryData(queryKey)).toBe(1));
    act(() => setzeLiveStatusFuerTest('lost'));
    act(() => void client.invalidateQueries({ queryKey }));
    expect(abrufe).toBe(2);
    act(() => setzeLiveStatusFuerTest('open'));
    await waitFor(() => expect(client.getQueryData(queryKey)).toBe(3));
    weg();
    act(() => setzeLiveStatusFuerTest('idle'));
  });

  it('„Gesehen“ an A macht die Liste nicht jünger: Ein Alarm B, den sie nicht kennt, bleibt', async () => {
    alarme = [alarm(1)];
    let isLangsam = false;
    server.use(
      http.get('/api/incidents/7/alarms', async () => {
        const entries = alarme;
        if (isLangsam) await new Promise(() => {});
        return HttpResponse.json(antwort(entries));
      }),
      // Auch die Quittung hängt: Bis sie da ist, kommt keine neue Liste.
      http.post('/api/notifications/:id/acknowledge', () => new Promise<never>(() => {})),
    );
    const { result, client } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    const stand = result.current.standUm;
    isLangsam = true;
    act(() => zoneSetzen(Symbol('t'), [zonenEintrag({ benachrichtigungId: 9, titel: 'B' })]));
    await waitFor(() => expect(client.isFetching()).toBe(1));
    await act(() => new Promise((r) => setTimeout(r, 5)));
    act(() => result.current.see(result.current.offen.find((a) => a.pfad.endsWith('/1'))!));
    await waitFor(() => expect(result.current.ungesehen.map((a) => a.text)).toEqual(['B']));
    expect(result.current.zahl).toBe(2);
    expect(result.current.standUm).toBe(stand);
  });

  it('eine Antwort auf eine Frage von vorher erklärt B nicht für erledigt', async () => {
    let antworte = () => {};
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/7/alarms', async () => {
        abrufe += 1;
        if (abrufe === 1) await new Promise<void>((ja) => (antworte = ja));
        else await new Promise(() => {});
        return HttpResponse.json(antwort([]));
      }),
    );
    const { result } = await render();
    await waitFor(() => expect(abrufe).toBe(1));
    act(() => zoneSetzen(Symbol('t'), [zonenEintrag({ benachrichtigungId: 9, titel: 'B' })]));
    await act(() => new Promise((r) => setTimeout(r, 5)));
    antworte();
    // Die erste Antwort kennt ihn nicht; gefragt wird noch einmal, bis dahin steht er da.
    await waitFor(() => expect(abrufe).toBe(2));
    expect(result.current.ungesehen.map((a) => a.text)).toEqual(['B']);
  });

  it('„Gesehen“ an einem Alarm, den die Liste noch nicht kennt, lässt ihn offen', async () => {
    let isLangsam = false;
    server.use(
      http.get('/api/incidents/7/alarms', async () => {
        if (isLangsam) await new Promise(() => {});
        return HttpResponse.json(antwort(alarme));
      }),
    );
    const { result } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    isLangsam = true;
    const zone = Symbol('t');
    const b = zonenEintrag({
      benachrichtigungId: 9,
      titel: 'B',
      gelesen: () => zoneSetzen(zone, []),
    });
    act(() => zoneSetzen(zone, [b]));
    act(() => result.current.see(result.current.offen[0]));
    expect(result.current.ungesehen).toHaveLength(0);
    expect(result.current.zahl).toBe(1);
    expect(result.current.offen[0]).toMatchObject({ text: 'B', gesehenAt: expect.any(String) });
  });

  it('ohne Netz bleibt nach „Gesehen“ der alte Stand mit seiner Zeit und seinem Fehler', async () => {
    alarme = [alarm(1)];
    let isKaputt = false;
    server.use(
      http.get('/api/incidents/7/alarms', () =>
        isKaputt ? HttpResponse.error() : HttpResponse.json(antwort(alarme)),
      ),
      http.post('/api/notifications/:id/acknowledge', () => new Promise<never>(() => {})),
    );
    const { result, client } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    const stand = result.current.standUm;
    isKaputt = true;
    await act(() => client.refetchQueries({ queryKey: einsatzKeys.alarme(7) }));
    await waitFor(() => expect(result.current.zustand).toBe('alt'));
    act(() => result.current.see(result.current.offen[0]));
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(0));
    expect(result.current.zustand).toBe('alt');
    expect(result.current.standUm).toBe(stand);
  });

  it('sind die Übernahmen nicht abrufbar, hat kein Alarm jemanden, und es heißt so', async () => {
    alarme = [alarm(1), alarm(2, {}, { takeover_references: [] })];
    uebernahmen = [uebernahme()];
    let status = 500;
    server.use(
      http.get('/api/incidents/7/takeovers', () =>
        status === 200
          ? HttpResponse.json(uebernahmen)
          : status === 0
            ? HttpResponse.error()
            : HttpResponse.json({ error: 'x' }, { status }),
      ),
    );
    const { result, client } = await render();
    const von = (id: number) => result.current.offen.find((a) => a.pfad.endsWith(`/${id}`))!;
    await waitFor(() => expect(von(1)?.isBearbeiterUnbekannt).toBe(true));
    expect(von(1).uebernahme ?? von(1).zuletzt).toBeUndefined();
    // Den hat ohnehin niemand: Daran ist nichts unbekannt.
    expect(von(2).isBearbeiterUnbekannt).toBe(false);
    const laden = () => act(() => client.refetchQueries({ queryKey: einsatzKeys.uebernahmen(7) }));
    status = 200;
    await laden();
    expect(von(1)).toMatchObject({ uebernahme: { stelle: 'S3' }, isBearbeiterUnbekannt: false });
    // Der alte Stand trägt nicht mehr, steht aber als „zuletzt“ da.
    for (status of [0, 500]) {
      await laden();
      await waitFor(() => expect(von(1).isBearbeiterUnbekannt).toBe(true));
      expect(von(1).uebernahme).toBeUndefined();
      expect(von(1).zuletzt?.stelle).toBe('S3');
    }
  });

  it('was niemand übernehmen kann, bleibt nach „Gesehen“ offen; nur „endet mit Gesehen“ geht', async () => {
    alarme = [
      alarm(1, {}, { takeover_references: [] }),
      alarm(2, { art: 'fuehrung_ungueltig' }, { takeover_references: [], ends_when_seen: true }),
    ];
    const { result } = await render();
    await waitFor(() => expect(result.current.ungesehen).toHaveLength(2));
    act(() => result.current.see(result.current.offen[0]));
    act(() => result.current.see(result.current.offen[1]));
    await waitFor(() => expect(result.current.offen).toHaveLength(1));
    expect(result.current.ungesehen).toHaveLength(0);
    expect(result.current.offen.map((a) => a.pfad)).toEqual(['/einsaetze/7/meldungen/1']);
    expect(result.current.zahl).toBe(1);
  });

  it('was gerade gerufen hat, steht da, bevor die Liste es kennt; Erledigtes ruft nicht mehr', async () => {
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/7/alarms', () => {
        abrufe += 1;
        return HttpResponse.json(antwort(alarme));
      }),
    );
    const { result } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    const vorher = abrufe;
    act(() =>
      zoneSetzen(Symbol('t'), [zonenEintrag({ benachrichtigungId: 9, titel: 'Sofortmeldung' })]),
    );
    expect(result.current.ungesehen.map((a) => a.text)).toEqual(['Sofortmeldung']);
    // Die Liste wird einmal nachgeladen und kennt ihn nicht: Er ist erledigt.
    await waitFor(() => expect(result.current.offen).toHaveLength(0));
    expect(abrufe).toBe(vorher + 1);
  });

  it('dieselbe Sache aus Liste und Ruf ist ein Alarm; „Gesehen“ räumt auch den Ruf', async () => {
    alarme = [alarm(1)];
    const gelesen = vi.fn();
    zoneSetzen(Symbol('t'), [zonenEintrag({ benachrichtigungId: 1, gelesen })]);
    const { result } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    expect(result.current.offen).toHaveLength(1);
    act(() => result.current.see(result.current.offen[0]));
    expect(gelesen).toHaveBeenCalledOnce();
  });
});

const um = (ms: number) => new Date(Date.now() + ms).toISOString();
const STUNDE = 3_600_000;
const orkan = (rest = {}) => ({
  stufe: 'extrem',
  ereignis: 'ORKANBÖEN',
  ueberschrift: 'Amtliche UNWETTERWARNUNG',
  beginn: um(-60_000),
  ende: um(STUNDE),
  ...rest,
});
const bekannt = (...daten: object[]) => ({ zustand: 'ok', abgerufen_at: um(-60_000), daten });
const AUSFALL = { zustand: 'ausfall' };
/** Das Wetter je Einsatz; ein fehlender scheitert. */
function setWetter(jeEinsatz: Record<number, object>) {
  server.use(
    http.get('/api/incidents/:id/settings', () => HttpResponse.json({})),
    http.get('/api/incidents/:id/weather', ({ params }) => {
      const warnungen = jeEinsatz[Number(params.id)];
      return warnungen
        ? HttpResponse.json({ ort: { name: 'Ort' }, warnungen, vorhersage: AUSFALL })
        : HttpResponse.json({ error: 'x' }, { status: 502 });
    }),
  );
}
const texte = (alle: readonly { text: string }[]) => alle.map((a) => a.text);

it.each([
  ['auch bis die neue Antwort da ist', false],
  ['auch wenn sie scheitert', true],
])(
  'ein ohne Netz gelesener Eingang zählt nach der Rückkehr nicht wieder: %s',
  async (_, isKaputt) => {
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/7/notifications', async () => {
        abrufe += 1;
        if (abrufe > 1) await new Promise((r) => setTimeout(r, 50));
        if (abrufe > 1 && isKaputt) return HttpResponse.json({ error: 'x' }, { status: 500 });
        const { notification } = alarm(3, { stufe: 'hinweis' });
        return HttpResponse.json({ eintraege: [notification], ungelesen: 1 });
      }),
    );
    const client = neuerQueryClient();
    const zahlen: number[] = [];
    const { result } = renderHook(
      () => {
        useAlarme(7, ohneWetter);
        const zahl = useUngeleseneEingaenge(7);
        if (zahlen[zahlen.length - 1] !== zahl) zahlen.push(zahl);
        return { quittiere: useQuittiereNachNutzer(7), benutzer: useAuth().benutzer };
      },
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>
            <AuthProvider>{children}</AuthProvider>
          </QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current.benutzer).not.toBeNull());
    await waitFor(() => expect(zahlen).toEqual([0, 1]));
    // Der Verlauf wird gerade gefragt und hält ohne Netz an.
    act(() => setzeOnline(false));
    const queryKey = einsatzKeys.benachrichtigungVerlauf(7);
    act(() => void client.invalidateQueries({ queryKey }));
    expect(client.getQueryState(queryKey)?.fetchStatus).toBe('paused');
    act(() => result.current.quittiere(3));
    await waitFor(() => expect(zahlen).toEqual([0, 1, 0]));
    const vorher = abrufe;
    act(() => setzeOnline(true));
    await waitFor(() => expect(abrufe).toBeGreaterThan(vorher));
    await act(() => new Promise((r) => setTimeout(r, 3 * LIVE_SAMMELFENSTER_MS)));
    expect(client.isFetching({ queryKey })).toBe(0);
    expect(client.getQueryState(queryKey)?.status).toBe(isKaputt ? 'error' : 'success');
    expect(zahlen).toEqual([0, 1, 0]);
  },
);

describe('Wechsel 7 → 8 → 7', () => {
  beforeEach(() =>
    server.use(
      http.get('/api/incidents/8/alarms', () => HttpResponse.json({ error: 'x' }, { status: 500 })),
      http.get('/api/incidents/8/takeovers', () => HttpResponse.json([])),
    ),
  );

  it('eine Sofortmeldung aus 7 steht nie in 8, auch wenn dessen Liste scheitert', async () => {
    // Die Liste antwortet nicht: Der Ruf ist alles, was dieser Tab hat.
    server.use(http.get('/api/incidents/7/alarms', () => new Promise<never>(() => {})));
    zoneSetzen(Symbol('t'), [
      zonenEintrag({ benachrichtigungId: 9, titel: 'Sofortmeldung' }),
      zonenEintrag({ schluessel: 'w', titel: 'Unwetter' }),
    ]);
    const { result, wechsle } = await render();
    await waitFor(() => expect(texte(result.current.offen)).toHaveLength(2));
    wechsle(8);
    expect(result.current.offen).toEqual([]);
    await waitFor(() => expect(result.current.zustand).toBe('nichtGeladen'));
    expect(result.current.zahl).toBe(0);
    wechsle(7);
    expect(texte(result.current.offen).sort()).toEqual(['Sofortmeldung', 'Unwetter']);
  });

  it('ein Unwetter aus 7 steht nie in 8, dessen Warnstand unbekannt ist', async () => {
    server.use(http.get('/api/incidents/8/alarms', () => HttpResponse.json(antwort([]))));
    setWetter({ 7: bekannt(orkan()), 8: AUSFALL });
    const { result, wechsle } = await render(freigabenFixture());
    await waitFor(() => expect(result.current.zahl).toBe(1));
    wechsle(8);
    expect(result.current.offen).toEqual([]);
    await waitFor(() => expect(result.current.zustand).toBe('warnstandUnbekannt'));
    expect(result.current.zahl).toBe(0);
    wechsle(7);
    await waitFor(() => expect(texte(result.current.offen)[0]).toContain('Orkanböen'));
  });
});

describe('Der Warnstand', () => {
  it.each([
    ['die Quelle ist ausgefallen', AUSFALL],
    ['der Stand ist zu alt', { ...bekannt(), abgerufen_at: um(-7 * STUNDE) }],
  ])('%s: Das ist keine Ruhe', async (_, warnungen) => {
    setWetter({ 7: warnungen });
    const { result } = await render(freigabenFixture());
    await waitFor(() => expect(result.current.zustand).toBe('warnstandUnbekannt'));
    expect(result.current.offen).toEqual([]);
  });

  it('solange er lädt, ist eine leere Liste noch keine Ruhe', async () => {
    let antworte = () => {};
    server.use(
      http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
      http.get('/api/incidents/7/weather', async () => {
        await new Promise<void>((ja) => (antworte = ja));
        return HttpResponse.json({ ort: null, warnungen: bekannt(), vorhersage: AUSFALL });
      }),
    );
    const { result, client } = await render(freigabenFixture());
    await waitFor(() => expect(client.getQueryData(einsatzKeys.alarme(7))).toBeDefined());
    expect(result.current.zustand).toBe('laedt');
    antworte();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
  });

  it('ohne Einsatzort gibt es keine Warnungen: Das ist kein Ausfall', async () => {
    setWetter({ 7: { zustand: 'kein_ort' } });
    const { result } = await render(freigabenFixture());
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
  });

  it('nach dem Neuladen bei Ausfall gilt das gemerkte Unwetter weiter und sagt, dass es alt ist', async () => {
    setWetter({ 7: bekannt(orkan()) });
    const vorher = await render(freigabenFixture());
    await waitFor(() => expect(vorher.result.current.ungesehen).toHaveLength(1));
    expect(vorher.result.current.offen[0].isWarnstandAlt).toBe(false);
    vorher.unmount();
    zoneZuruecksetzenFuerTests();
    setWetter({ 7: AUSFALL });
    const { result } = await render(freigabenFixture());
    await waitFor(() => expect(result.current.zustand).toBe('warnstandUnbekannt'));
    expect(result.current.ungesehen).toHaveLength(1);
    expect(result.current.offen[0]).toMatchObject({
      isWarnstandAlt: true,
      ende: 'endet mit der Warnung',
    });
  });

  it('herabgestuft, bevor es jemand sah, bleibt es nach dem Neuladen ungesehen', async () => {
    setWetter({ 7: bekannt(orkan()) });
    const vorher = await render(freigabenFixture());
    await waitFor(() => expect(vorher.result.current.ungesehen).toHaveLength(1));
    setWetter({ 7: bekannt(orkan({ stufe: 'schwer', ereignis: 'SCHWERE STURMBÖEN' })) });
    await act(() => vorher.client.refetchQueries({ queryKey: einsatzKeys.wetter(7) }));
    await waitFor(() => expect(texte(vorher.result.current.offen)[0]).toContain('Sturmböen'));
    vorher.unmount();
    const { result } = await render(freigabenFixture());
    await waitFor(() => expect(texte(result.current.ungesehen)).toHaveLength(1));
    act(() => result.current.see(result.current.offen[0]));
    expect(result.current.ungesehen).toEqual([]);
    expect(result.current.zahl).toBe(1);
  });
});

/**
 * Jede Lage des Warnstands mal jede Lage der Alarme. Was offen ist, ändert am Zustand nichts: Ein
 * offener Alarm macht einen unbekannten Warnstand nicht aktuell.
 */
describe('Warnstand mal Alarme', () => {
  type Antwort = object | number | 'haengt';
  let wetter: Antwort;
  let module: Antwort;
  const antworte = (a: Antwort, body = a) =>
    a === 'haengt'
      ? new Promise<never>(() => {})
      : typeof a === 'number'
        ? HttpResponse.json({ error: 'x' }, { status: a })
        : HttpResponse.json(body as object);
  beforeEach(() => {
    module = freigabenFixture();
    server.use(
      http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
      http.get('/api/incidents/7/module-access', () => antworte(module)),
      http.get('/api/incidents/7/weather', () =>
        antworte(wetter, { ort: { name: 'Ort' }, warnungen: wetter, vorhersage: AUSFALL }),
      ),
    );
  });

  type Schritt = { wetter?: Antwort; module?: Antwort };
  const FRISCH = bekannt();
  const KEIN_ORT = { zustand: 'kein_ort' };
  const LAGEN: [lage: string, zustand: string, schritte: Schritt[]][] = [
    ['nie geladen, lädt', 'laedt', [{ wetter: 'haengt' }]],
    ['nie geladen, einmal gescheitert', 'laedt', [{ wetter: 502 }]],
    ['nie geladen, zweimal gescheitert', 'warnstandUnbekannt', [{ wetter: 502 }, {}]],
    [
      'nie geladen, erneute Nachfrage',
      'warnstandUnbekannt',
      [{ wetter: 502 }, {}, { wetter: 'haengt' }],
    ],
    ['geladen, frisch', 'aktuell', [{ wetter: FRISCH }]],
    ['geladen, dann ein Fehlversuch', 'aktuell', [{ wetter: FRISCH }, { wetter: 502 }]],
    [
      'geladen, dann zwei Fehlversuche und erneute Nachfrage',
      'warnstandUnbekannt',
      [{ wetter: FRISCH }, { wetter: 502 }, {}, { wetter: 'haengt' }],
    ],
    [
      'geladen, alt',
      'warnstandUnbekannt',
      [{ wetter: { ...bekannt(), abgerufen_at: um(-7 * STUNDE) } }],
    ],
    ['Quelle ausgefallen', 'warnstandUnbekannt', [{ wetter: AUSFALL }]],
    ['Freigaben laden', 'laedt', [{ module: 'haengt' }]],
    ['Freigaben gescheitert', 'warnstandUnbekannt', [{ module: 500 }]],
    [
      'Freigaben gescheitert, erneute Nachfrage',
      'warnstandUnbekannt',
      [{ module: 500 }, { module: 'haengt' }],
    ],
    ['kein Einsatzort', 'aktuell', [{ wetter: KEIN_ORT }]],
    // Inzwischen kann einer gesetzt sein, nach dessen Wetter nie jemand gefragt hat.
    [
      'kein Einsatzort, dann zwei Fehlversuche',
      'warnstandUnbekannt',
      [{ wetter: KEIN_ORT }, { wetter: 502 }, {}],
    ],
    ['Modul gesperrt', 'aktuell', [{ module: ohneWetter }]],
  ];
  const ALARME = ['kein Alarm', 'Alarm offen', 'gemerktes Unwetter'];

  it.each(LAGEN.flatMap((l) => ALARME.map((alarmlage) => [l[0], alarmlage, l[1], l[2]] as const)))(
    '%s, %s: %s',
    async (_, alarmlage, zustand, [erster, ...weitere]) => {
      wetter = bekannt();
      const setze = (s: Schritt) => {
        wetter = s.wetter ?? wetter;
        module = s.module ?? module;
      };
      if (alarmlage === 'Alarm offen') alarme = [alarm(1)];
      if (alarmlage === 'gemerktes Unwetter')
        speichereGedaechtnis(31, 7, {
          'extrem|ORKANBÖEN': {
            stufe: 'extrem',
            gesehenAt: Date.now(),
            gerufenUm: Date.now(),
            warnungen: [{ ereignis: 'ORKANBÖEN', ende: um(STUNDE) }],
          },
        });
      setze(erster);
      const { result, client } = await render('abruf');
      const ruhe = () => act(() => new Promise((r) => setTimeout(r, 30)));
      await waitFor(() => expect(client.getQueryData(einsatzKeys.alarme(7))).toBeDefined());
      await ruhe();
      for (const s of weitere) {
        setze(s);
        const queryKey = s.module ? einsatzKeys.modulFreigaben(7) : einsatzKeys.wetter(7);
        act(() => void client.refetchQueries({ queryKey }));
        await ruhe();
      }
      expect(result.current.zustand).toBe(zustand);
      // Eine Antwort ohne Warnung beendet das Gemerkte, ein unbekannter Stand nicht.
      const isBeendet =
        zustand === 'aktuell' || erster.wetter === FRISCH || erster.wetter === KEIN_ORT;
      const isOffen =
        alarmlage === 'Alarm offen' || (alarmlage === 'gemerktes Unwetter' && !isBeendet);
      expect(result.current.zahl).toBe(isOffen ? 1 : 0);
      if (alarmlage === 'gemerktes Unwetter' && isOffen)
        expect(result.current.offen[0].isWarnstandAlt).toBe(true);
    },
  );

  it('„Erneut abrufen“ lädt auch gescheiterte Freigaben, sonst käme das Wetter nie', async () => {
    wetter = FRISCH;
    module = 500;
    const { result } = await render('abruf');
    await waitFor(() => expect(result.current.zustand).toBe('warnstandUnbekannt'));
    module = freigabenFixture();
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
  });

  it('einmal unbekannt, bleibt er es über jede weitere Nachfrage, bis eine Antwort kommt', async () => {
    alarme = [alarm(1)];
    wetter = 502;
    const { result, client, verlauf } = await render('abruf');
    const laden = () => act(() => client.refetchQueries({ queryKey: einsatzKeys.wetter(7) }));
    await waitFor(() => expect(result.current.zahl).toBe(1));
    for (let i = 0; i < 4; i++) await laden();
    await waitFor(() => expect(result.current.zustand).toBe('warnstandUnbekannt'));
    // Nie „1“ ohne Fragezeichen, solange keine Antwort da ist.
    expect(verlauf).not.toContain('aktuell');
    expect(new Set(verlauf.slice(verlauf.indexOf('warnstandUnbekannt')))).toEqual(
      new Set(['warnstandUnbekannt']),
    );
    wetter = bekannt();
    await laden();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
  });
});

/** Mit dem echten Betrieb der Alarme: Der Ruf steht in der Zone, wie im Rahmen. */
describe('Der Einsatzort wird verlegt, der Ruf ist noch ungesehen', () => {
  const [FRUEHER, SPAETER] = ['2026-12-25 08:00:00', '2026-12-25 09:30:00'];
  let ortSeit: string;
  let warnungen: object;
  beforeEach(() => {
    ortSeit = FRUEHER;
    warnungen = bekannt(orkan());
    server.use(
      http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
      http.get('/api/incidents/7/weather', () =>
        HttpResponse.json({ ort_seit: ortSeit, warnungen, vorhersage: AUSFALL }),
      ),
    );
  });

  async function renderBetrieb() {
    const client = neuerQueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <AuthProvider>
          <MemoryRouter>{children}</MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>
    );
    const freigaben = freigabenFixture();
    const { result } = renderHook(
      () => {
        useAlarmBetrieb(7, { darfSichten: false });
        useUnwetterHinweis({ einsatzId: 7, benutzer: useAuth().benutzer, freigaben });
        return { ...useAlarme(7, freigaben), zone: useAlarmZone().eintraege };
      },
      { wrapper },
    );
    await waitFor(() => expect(result.current.zone).toHaveLength(1));
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    expect(result.current.ungesehen).toHaveLength(1);
    return {
      result,
      laden: () => act(() => client.refetchQueries({ queryKey: ['einsatz-wetter'] })),
    };
  }

  it('fällt die Quelle für den neuen aus, zählt er nicht weiter', async () => {
    const { result, laden } = await renderBetrieb();
    warnungen = AUSFALL;
    await laden();
    await waitFor(() => expect(result.current.zustand).toBe('warnstandUnbekannt'));
    // Am selben Ort gilt er weiter.
    expect(result.current.zahl).toBe(1);
    ortSeit = SPAETER;
    await laden();
    await waitFor(() => expect(result.current.zahl).toBe(0));
    expect(result.current.zone).toEqual([]);
    expect(result.current.zustand).toBe('warnstandUnbekannt');
    // Gilt die Warnung doch auch am neuen Ort, hat sie dort noch niemand gesehen: Sie ruft.
    warnungen = bekannt(orkan());
    await laden();
    await waitFor(() => expect(result.current.zone).toHaveLength(1));
    expect(result.current.ungesehen).toHaveLength(1);
  });

  it('gilt am neuen keine Warnung, endet er', async () => {
    const { result, laden } = await renderBetrieb();
    ortSeit = SPAETER;
    warnungen = bekannt();
    await laden();
    await waitFor(() => expect(result.current.zone).toEqual([]));
    expect(result.current.zahl).toBe(0);
    expect(result.current.zustand).toBe('aktuell');
  });

  it('gilt dieselbe auch am neuen, bleibt er stehen und ruft nicht noch einmal', async () => {
    const { result, laden } = await renderBetrieb();
    const [ruf] = result.current.zone;
    ortSeit = SPAETER;
    await laden();
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(result.current.zone).toEqual([ruf]);
    expect(result.current.ungesehen).toHaveLength(1);
  });

  it('ohne Verlegung bleibt ein Ruf, dessen Warnung aufgehoben ist, bis ihn jemand sieht', async () => {
    const { result, laden } = await renderBetrieb();
    warnungen = bekannt();
    await laden();
    await waitFor(() => expect(result.current.offen[0]?.ende).toBe('endet mit „Gesehen“'));
    expect(result.current.zone).toHaveLength(1);
    // Erst die Verlegung danach beendet ihn.
    ortSeit = SPAETER;
    await laden();
    await waitFor(() => expect(result.current.zone).toEqual([]));
    expect(result.current.zahl).toBe(0);
  });
});

describe('Die Uhr des Geräts wird verstellt', () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ['zurück', -STUNDE],
    ['vor', STUNDE],
  ])('%s: ein Ruf fragt einmal nach und nicht ohne Ende', async (_, versatz) => {
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/7/alarms', () => {
        abrufe += 1;
        return HttpResponse.json(antwort([]));
      }),
    );
    const { result } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    const vorher = abrufe;
    act(() => zoneSetzen(Symbol('t'), [zonenEintrag({ benachrichtigungId: 9, titel: 'B' })]));
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + versatz });
    // Die Frage geht mit dem Sammelfenster hinaus; in dreien käme eine zweite.
    await act(() => new Promise((r) => setTimeout(r, 3 * LIVE_SAMMELFENSTER_MS)));
    expect(abrufe).toBe(vorher + 1);
    expect(result.current.offen).toEqual([]);
  });

  it('auch nach einer Unterbrechung wird der neue Stand aktuell', async () => {
    const { result } = await render();
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    act(() => setzeLiveStatusFuerTest('lost'));
    act(() => setzeLiveStatusFuerTest('open'));
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() - STUNDE });
    expect(result.current.zustand).toBe('alt');
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
    act(() => setzeLiveStatusFuerTest('idle'));
  });
});

it('eine Liste von der Platte kennt keinen Ruf dieses Ladens: Es wird gefragt', async () => {
  const { result, client } = await render();
  await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
  let antworte = () => {};
  server.use(
    http.get('/api/incidents/7/alarms', async () => {
      await new Promise<void>((ja) => (antworte = ja));
      return HttpResponse.json(antwort([]));
    }),
  );
  act(() =>
    client.setQueryData(einsatzKeys.alarme(7), {
      ...antwort([]),
      frage: { laden: -1, nr: Number.MAX_SAFE_INTEGER },
    }),
  );
  act(() => zoneSetzen(Symbol('t'), [zonenEintrag({ benachrichtigungId: 9, titel: 'B' })]));
  expect(texte(result.current.offen)).toEqual(['B']);
  await waitFor(() => expect(client.isFetching()).toBe(1));
  antworte();
  await waitFor(() => expect(result.current.offen).toEqual([]));
});

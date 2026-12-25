import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import type { OpenAlarm, OpenAlarms, UebernahmeAnzeige } from '../../api/types';
import { zoneSetzen, type ZonenEintrag } from '../../alarm/alarmZoneSpeicher';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { AuthProvider, useAuth } from '../../auth/AuthContext';
import { setzeLiveStatusFuerTest } from '../../live/liveStatusStore';
import { queueLeerenFuerTests, schreibaktionenLaden } from '../../offline/queue';
import { serverJetzt } from '../../offline/serveruhr';
import { benutzerFixture } from '../../test/fixtures';
import { meHandler, server } from '../../test/server';
import { neuerQueryClient, setzeOnline } from '../../test/utils';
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
  gemeldetUm: Date.now(),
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

async function render() {
  const client = neuerQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MemoryRouter>{children}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({ ...useAlarme(7), ...useAlarmHandlungen(7), benutzer: useAuth().benutzer }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.benutzer).not.toBeNull());
  return { result, client };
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
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(result.current.zustand).toBe('alt');
    isKaputt = false;
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.zustand).toBe('aktuell'));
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
    act(() =>
      zoneSetzen(Symbol('t'), [
        zonenEintrag({ benachrichtigungId: 9, titel: 'B', gemeldetUm: Date.now() + 1 }),
      ]),
    );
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
    act(() =>
      zoneSetzen(Symbol('t'), [
        zonenEintrag({ benachrichtigungId: 9, titel: 'B', gemeldetUm: Date.now() + 1 }),
      ]),
    );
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
      gemeldetUm: Date.now() + 1000,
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
      zoneSetzen(Symbol('t'), [
        zonenEintrag({ benachrichtigungId: 9, titel: 'Sofortmeldung', gemeldetUm: Date.now() + 1 }),
      ]),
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

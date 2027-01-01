import { http, HttpResponse } from 'msw';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { spieleAlarmTon } from '../alarm/alarmTon';
import { QueryClient, QueryClientProvider, QueryObserver, useQuery } from '@tanstack/react-query';
import { apiGet, NetzFehler } from '../api/client';
import { EINSATZ_KEYS, einsatzKeys, MANUAL_ONLY_KEYS } from '../api/queryKeys';
import { server } from '../test/server';
import { neuerQueryClient } from '../test/utils';
import { useEinsatzLiveStream } from './useEinsatzLiveStream';
import { praesenzStand } from './praesenz';
import { LIVE_SAMMELFENSTER_MS, ZAEHLER_SAMMELFENSTER_MS } from './liveInvalidierung';
import { WIEDERAUFBAU_SCHONFRIST_MS } from './liveVerbindung';
import { SITZUNG_ABGELAUFEN, sitzungsMeldungZuruecksetzen } from '../auth/sitzungsEvent';
import {
  BENACHRICHTIGUNG_WINDOW_EVENT,
  NACHREICHEN_WINDOW_EVENT,
} from './benachrichtigungListener';

vi.mock('../alarm/alarmTon', async (original) => ({
  ...(await original<typeof import('../alarm/alarmTon')>()),
  spieleAlarmTon: vi.fn(),
}));
const ton = vi.mocked(spieleAlarmTon);

class FakeEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instanzen: FakeEventSource[] = [];
  static get letzte(): FakeEventSource | null {
    const arr = FakeEventSource.instanzen;
    return arr.length > 0 ? arr[arr.length - 1] : null;
  }
  url: string;
  closed = false;
  readyState = FakeEventSource.OPEN;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private listeners: Record<string, ((e: MessageEvent) => void)[]> = {};
  constructor(url: string) {
    this.url = url;
    FakeEventSource.instanzen.push(this);
  }
  addEventListener(typ: string, cb: (e: MessageEvent) => void) {
    (this.listeners[typ] ??= []).push(cb);
  }
  removeEventListener(typ: string, cb: (e: MessageEvent) => void) {
    this.listeners[typ] = (this.listeners[typ] ?? []).filter((l) => l !== cb);
  }
  close() {
    this.closed = true;
    this.readyState = FakeEventSource.CLOSED;
  }
  emit(typ: string, data = '') {
    if (typ === 'open') {
      this.readyState = FakeEventSource.OPEN;
      this.onopen?.();
      return;
    }
    (this.listeners[typ] ?? []).forEach((cb) => cb(new MessageEvent(typ, { data })));
  }
  /** Simuliert einen Verbindungsfehler mit gegebenem readyState (CONNECTING=Auto-Reconnect,
   *  CLOSED=Browser gibt auf). */
  emitError(readyState: number) {
    this.readyState = readyState;
    this.onerror?.();
  }
}

afterEach(() => {
  // Dieser Haken läuft vor dem aus `test/setup.ts`: Steht die Seite noch, baut ihr Timer den Strom ohne
  // `EventSource` neu auf.
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  ton.mockClear();
  vi.unstubAllGlobals();
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  FakeEventSource.instanzen = [];
  // Die Melde-Sperre ist modulweit — ohne Reset bliebe der zweite 401-Test stumm.
  sitzungsMeldungZuruecksetzen();
});

/** Die Argumente, mit denen der Sammler einen Key abgleicht (LFH-922, liveInvalidierung.ts). */
function abgleich(queryKey: unknown[], refetchType: 'active' | 'none' = 'active') {
  return [{ queryKey, refetchType }, { cancelRefetch: false }] as const;
}

/** Alle invalidierten Keys, in der Reihenfolge der Aufrufe. */
function keysVon(spy: { mock: { calls: unknown[][] } }): unknown[][] {
  return spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
}

/**
 * Zieht den Timer mit dieser Wartezeit vor: erst löschen, dann ausführen. Bliebe er stehen, feuerte er
 * nach dem Abbau ein zweites Mal, denn die Leitung kennt nur ihren jüngsten Timer. Nach dem letzten
 * Fall gibt es dann kein `EventSource` mehr, und Vitest bricht trotz grüner Fälle ab (LLH-2771).
 */
function timerVorziehen(
  spy: { mock: { calls: unknown[][]; results: { value?: unknown }[] } },
  wartezeit: number,
) {
  const i = spy.mock.calls.findIndex(([, d]) => d === wartezeit);
  clearTimeout(spy.mock.results[i].value as ReturnType<typeof setTimeout>);
  (spy.mock.calls[i][0] as () => void)();
}

function Probe({ id }: { id: number }) {
  useEinsatzLiveStream(id);
  return <div>aktiv</div>;
}

describe('useEinsatzLiveStream', () => {
  it('übernimmt die Präsenz des Einsatzes und leert sie beim Abbau (LLH-1946)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    const stand = {
      einsatz_id: 1,
      eintraege: [
        { objekt: 'einsatz', felder: ['stichwort'], benutzer_id: 2, von: 'Anna', fenster: 'f' },
      ],
    };
    FakeEventSource.letzte?.emit('praesenz', JSON.stringify(stand));
    await waitFor(() => expect(praesenzStand(1)?.eintraege).toHaveLength(1));
    expect(spy).not.toHaveBeenCalled();
    unmount();
    expect(praesenzStand(1)).toBeUndefined();
  });

  it('leert die Präsenz bei jedem Öffnen der Verbindung: der Server schickt danach den Stand (LLH-1946)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    quelle.emit('open');
    quelle.emit(
      'praesenz',
      JSON.stringify({
        einsatz_id: 1,
        eintraege: [
          { objekt: 'einsatz', felder: ['stichwort'], benutzer_id: 2, von: 'Anna', fenster: 'f' },
        ],
      }),
    );
    expect(praesenzStand(1)?.eintraege).toHaveLength(1);
    // Neuaufbau derselben Quelle: ein leerer Stand kommt nicht, also leert das Öffnen.
    quelle.emitError(FakeEventSource.CONNECTING);
    quelle.emit('open');
    expect(praesenzStand(1)).toBeUndefined();
  });

  it('invalidiert einsatz-personal, einsatz-fahrzeuge & einsatz-material bei einheit-Event', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('einheit');
    await waitFor(() => {
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0]);
      expect(keys).toContain('einsatz-personal');
      expect(keys).toContain('einsatz-fahrzeuge');
      expect(keys).toContain('einsatz-material');
    });
  });

  // LLH-1055 D4: die Empfängerliste ist eine Projektion in `GET …/catering`; der Server
  // verteilt Einheiten- und Abschnittsänderungen deshalb auch an Leser der Verpflegung.
  it.each(['einheit', 'abschnitt'])(
    'Ereignis `%s` lädt die Verpflegung neu (LLH-1055)',
    async (ereignis) => {
      vi.stubGlobal('EventSource', FakeEventSource);
      const client = neuerQueryClient();
      const spy = vi.spyOn(client, 'invalidateQueries');
      render(
        <QueryClientProvider client={client}>
          <Probe id={1} />
        </QueryClientProvider>,
      );
      FakeEventSource.letzte?.emit(ereignis);
      await waitFor(() => {
        expect(keysVon(spy)).toContainEqual(['einsatz-verpflegung', 1]);
      });
    },
  );

  it('invalidiert einsatz-material bei material-Event', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('material');
    await waitFor(() => {
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0]);
      expect(keys).toContain('einsatz-material');
    });
  });

  it('invalidiert einsatz-personal bei personal-Event (nicht bei person)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    // `personal` (Dispositionen) und `person` (betroffene Personen) sind getrennte Wire-Events,
    // damit das Backend die Module getrennt gaten kann.
    FakeEventSource.letzte?.emit('personal');
    await waitFor(() => {
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0]);
      expect(keys).toContain('einsatz-personal');
    });
    expect(spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0])).not.toContain(
      'einsatz-personen',
    );
  });

  it('invalidiert gefahrenmatrix bei gefahr-Event', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('gefahr');
    await waitFor(() => {
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0]);
      expect(keys).toContain('gefahrenmatrix');
    });
  });

  it('invalidiert einsatz-chat-kanaele und einsatz-chat-nachrichten bei chat-Event', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={42} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('chat');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-chat-kanaele', 42]);
      expect(calls).toContainEqual(['einsatz-chat-nachrichten', 42]);
    });
  });

  it('sofortmeldung frischt nur die Meldungen auf: kein Ton, kein Toast (LLH-1209)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const zentrale = vi.fn();
    window.addEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, zentrale);
    render(
      <QueryClientProvider client={client}>
        <Probe id={7} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('sofortmeldung', JSON.stringify({ einsatz_id: 7, meldung_id: 3 }));
    await waitFor(() => {
      const keys = spy.mock.calls.map((c) => (c[0] as { queryKey: string[] }).queryKey[0]);
      expect(keys).toContain('einsatz-meldungen');
      // LLH-1743 D7: Modulzähler und Verdichtung des Lagemonitors frischen mit auf.
      expect(keys).toContain('einsatz-modul-zaehler');
      expect(keys).toContain(einsatzKeys.lagemonitor(7)[0]);
    });
    // Den Alarm trägt die Benachrichtigung; das Highlight allein meldet nichts an die Zentrale.
    expect(zentrale).not.toHaveBeenCalled();
    expect(ton).not.toHaveBeenCalled();
    window.removeEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, zentrale);
  });

  it('invalidiert einsatz-tiere bei tier-Event (LFH-75)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('tier');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-tiere', 3]);
    });
  });

  it('invalidiert einsatz-tiere und einsatz-schaeden im lagged-Fallback (LFH-75/206)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('lagged');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      // Reconnect/Overflow ist die einzige Absicherung dieser Keys ohne eigenes Event.
      expect(calls).toContainEqual(['einsatz-tiere', 3]);
      expect(calls).toContainEqual(['einsatz-schaeden', 3]);
    });
  });

  // LLH-1111: der Termin liegt im Modul Lagebesprechung, nicht mehr in der Stab-Anzeige.
  it('invalidiert Einsatzkopf und Lagebesprechung bei einsatz-Event, den Stab nicht (LFH-555)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('einsatz', JSON.stringify({ einsatz_id: 3 }));
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz', 3]);
      expect(calls).toContainEqual(['einsatz-lagebesprechung', 3]);
    });
    const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(calls).not.toContainEqual(['einsatz-stab', 3]);
  });

  it('invalidiert Stand und Verlauf der Lagebesprechung bei lagebesprechung-Event (LLH-1111)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('lagebesprechung', JSON.stringify({ einsatz_id: 3 }));
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      // Der Prefix `['einsatz-lagebesprechung', 3]` trifft auch den Verlauf (`…, 'verlauf'`).
      expect(calls).toContainEqual(['einsatz-lagebesprechung', 3]);
    });
    const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(calls).not.toContainEqual(['einsatz-stab', 3]);
  });

  // LLH-1180: Kommunikationsplan und Skizze gehören dem Fernmeldewesen, nicht dem Stab.
  it('invalidiert Kommunikationsplan und Skizze bei fernmeldewesen-Event, den Stab nicht (LLH-1180)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('fernmeldewesen', JSON.stringify({ einsatz_id: 3 }));
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      // Der Prefix trifft Kommunikationsplan und Skizze (`…, 'kommunikationsplan'|'skizze'`).
      expect(calls).toContainEqual(['einsatz-fernmeldewesen', 3]);
    });
    const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(calls).not.toContainEqual(['einsatz-stab', 3]);
    expect(calls).not.toContainEqual(['einsatz-modul-zaehler', 3]);
  });

  // i6k6mzed (design.md D2): Aus der Mitgliedschaft lösen Aufträge und Erinnerungen S1–S6 auf.
  it('invalidiert Mitglieder, Aufträge, Erinnerungen und Modulzähler bei mitglieder-Event', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('mitglieder', JSON.stringify({ einsatz_id: 3 }));
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-mitglieder', 3]);
      expect(calls).toContainEqual(['einsatz-auftraege', 3]);
      expect(calls).toContainEqual(['einsatz-erinnerungen', 3]);
      expect(calls).toContainEqual(['einsatz-modul-zaehler', 3]);
    });
    const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
    expect(calls).not.toContainEqual(['einsatz-stab', 3]);
  });

  it('nimmt den Einsatzkopf in den lagged-Vollabgleich auf (LFH-555)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('lagged');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz', 3]);
    });
  });

  it('invalidiert einsatz-schaeden bei schaden-Event (LFH-206)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('schaden');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-schaeden', 3]);
    });
  });

  // LFH-931: ein Entwurfs-PATCH nur an Abschnitten lädt das Detail, nicht die Kopfliste.
  it('gleicht bei einem Entwurfs-PATCH nur das Detail ab, nie die Liste (LFH-931)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit(
      'lagebericht',
      JSON.stringify({ einsatz_id: 3, lagebericht_id: 8, nur_inhalt: true }),
    );
    await waitFor(() => expect(keysVon(spy)).toEqual([['einsatz-lagebericht', 3, 8]]));
    expect(keysVon(spy)).not.toContainEqual(['einsatz-lageberichte', 3]);
  });

  // LFH-931: ein Schaden-Ereignis mit Kennung lädt nur diese Zeile und sortiert sie ein.
  it('lädt bei einem Schaden-Ereignis nur die Zeile, nicht die Liste (LFH-931)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const abrufe: string[] = [];
    server.use(
      http.get('/api/incidents/3/damages/:sid', ({ params }) => {
        abrufe.push(String(params.sid));
        return HttpResponse.json({
          id: 9,
          registrier_nr: 2,
          status: 'offen',
          typ: 'sachschaden',
          ausmass: 'gering',
          storniert_at: null,
        });
      }),
    );
    // Ohne gcTime 0: die Liste liegt ohne Beobachter im Cache wie hinter einer offenen Seite.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['einsatz-schaeden', 3], [{ id: 1, registrier_nr: 1, storniert_at: null }]);
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('schaden', JSON.stringify({ einsatz_id: 3, schaden_id: 9 }));
    await waitFor(() =>
      expect(
        client.getQueryData<{ id: number }[]>(['einsatz-schaeden', 3])?.map((s) => s.id),
      ).toEqual([9, 1]),
    );
    expect(abrufe).toEqual(['9']);
    expect(keysVon(spy)).not.toContainEqual(['einsatz-schaeden', 3]);
  });

  // LLH-1682: ein Personen-Ereignis mit Kennung lädt nur diese Zeile über die Zeilen-Route, nie
  // die Personenliste und nie das protokollierende Detail.
  it('lädt bei einem Personen-Ereignis nur die Zeile, nicht die Liste (LLH-1682)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const abrufe: string[] = [];
    server.use(
      http.get('/api/incidents/3/persons/:pid/row', ({ params }) => {
        abrufe.push(String(params.pid));
        return HttpResponse.json({
          id: 9,
          registrier_nr: 2,
          status: 'betroffen',
          name: 'Neu',
          storniert_at: null,
        });
      }),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['einsatz-personen', 3], [{ id: 1, registrier_nr: 1, storniert_at: null }]);
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('person', JSON.stringify({ einsatz_id: 3, person_id: 9 }));
    await waitFor(() =>
      expect(
        client.getQueryData<{ id: number }[]>(['einsatz-personen', 3])?.map((p) => p.id),
      ).toEqual([1, 9]),
    );
    expect(abrufe).toEqual(['9']);
    expect(keysVon(spy)).not.toContainEqual(['einsatz-personen', 3]);
    expect(keysVon(spy)).not.toContainEqual(['einsatz-personen-auswahl', 3]);
  });

  // Der lagged-Vollabgleich invalidiert breit (Union aller Event-Keys), löst aber BEWUSST keinen
  // Sofort-Alarm aus — sonst Fehlalarm ohne neue Sofortmeldung.
  it('invalidiert breit und spielt KEINEN Ton bei lagged-Event (LFH-122)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={5} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('lagged');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-uhs', 5]);
      expect(calls).toContainEqual(['einsatz-br', 5]);
      expect(calls).toContainEqual(['einsatz-kartenbilder', 5]);
      expect(calls).toContainEqual(['einsatz-meldungen', 5]);
    });
    expect(ton).not.toHaveBeenCalled();
  });

  it('weder der Vollabgleich noch die Erholung rufen ab, was nur die Person auslöst', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const abrufe = new Map<string, number>();
    const abmelden = [...MANUAL_ONLY_KEYS, EINSATZ_KEYS.tiere].flatMap((prefix) =>
      // Einmal geladen, einmal am Verbindungsfehler gescheitert.
      [7, 8].map((objekt) =>
        new QueryObserver(client, {
          queryKey: [prefix, 1, objekt],
          queryFn: () => {
            abrufe.set(prefix, (abrufe.get(prefix) ?? 0) + 1);
            return objekt === 7 ? Promise.resolve([]) : Promise.reject(new NetzFehler());
          },
        }).subscribe(() => {}),
      ),
    );
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    await act(() => vi.advanceTimersByTimeAsync(0));
    const quelle = FakeEventSource.letzte!;
    for (let i = 0; i < 3; i += 1) {
      quelle.emit('open');
      quelle.emit('lagged');
      quelle.emit('person', JSON.stringify({ einsatz_id: 1, person_id: 7 }));
      await act(() => vi.advanceTimersByTimeAsync(60_000));
    }
    expect(abrufe.get(EINSATZ_KEYS.tiere)).toBeGreaterThan(2);
    for (const prefix of MANUAL_ONLY_KEYS) expect(abrufe.get(prefix), prefix).toBe(2);
    unmount();
    abmelden.forEach((ab) => ab());
  });

  it('invalidiert einsatz-uhs bei uhs-Event (LFH-207: ersetzt useUhsStream)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={8} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('uhs');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-uhs', 8]);
    });
  });

  it('invalidiert einsatz-personen bei person-Event (LFH-207: ersetzt usePersonenStream/useUhsStream)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={8} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('person');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-personen', 8]);
    });
  });

  it('invalidiert etb bei etb-Event (LFH-207-C: ersetzt useEtbStream)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={8} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('etb');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['etb', 8]);
    });
  });

  it('invalidiert etb auch im lagged-Fallback (LFH-207-C)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={8} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('lagged');
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['etb', 8]);
    });
  });

  // Erinnerung und Ablösung alarmieren seit LLH-1209 als Benachrichtigung; ihre Ereignisse
  // frischen nur noch Listen auf.
  it('erinnerung-Event: Erinnerungen auffrischen, ohne Ton', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={9} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit(
      'erinnerung',
      JSON.stringify({ einsatz_id: 9, erinnerung_id: 5, bezug_typ: null, bezug_id: null }),
    );
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-erinnerungen', 9]);
    });
    expect(ton).not.toHaveBeenCalled();
  });

  it.each([
    ['Quittierfrist', 'auftrag'],
    ['Erledigungsfrist', 'auftrag_erledigung'],
  ])(
    'fällige %s (bezug_typ=%s) frischt zusätzlich die Aufträge auf, ohne Ton',
    async (_, bezug_typ) => {
      vi.stubGlobal('EventSource', FakeEventSource);
      const client = neuerQueryClient();
      const spy = vi.spyOn(client, 'invalidateQueries');
      render(
        <QueryClientProvider client={client}>
          <Probe id={9} />
        </QueryClientProvider>,
      );
      FakeEventSource.letzte?.emit(
        'erinnerung',
        JSON.stringify({ einsatz_id: 9, erinnerung_id: 6, bezug_typ, bezug_id: 12 }),
      );
      await waitFor(() => {
        const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
        expect(calls).toContainEqual(['einsatz-auftraege', 9]);
      });
      expect(ton).not.toHaveBeenCalled();
    },
  );

  it('abloesung-Event, auch mit `art` vom Scheduler: nur Refresh, kein Ton (LFH-635, LLH-1209)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={9} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit(
      'abloesung',
      JSON.stringify({ einsatz_id: 9, abloesung_id: 4, art: 'faellig', titel: 'x' }),
    );
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-abloesungen', 9]);
    });
    expect(ton).not.toHaveBeenCalled();
  });

  it('CRUD-Refresh ohne erinnerung_id frischt die Aufträge nicht auf (routes/erinnerung.rs sse())', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={9} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit(
      'erinnerung',
      JSON.stringify({ einsatz_id: 9, bezug_typ: 'auftrag', bezug_id: 12 }),
    );
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz-erinnerungen', 9]);
    });
    const auftraegeKeys = spy.mock.calls
      .map((c) => (c[0] as { queryKey: unknown[] }).queryKey)
      .filter((k) => k[0] === 'einsatz-auftraege');
    expect(auftraegeKeys).toHaveLength(0);
  });

  // Reconnect-Resync + sichtbarer Fehlerpfad.
  it('invalidiert beim ersten open keinen Einsatz-Key und meldet Status open (skip-first, F14)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = new QueryClient();
    // Stand aus der Zeit des Org-Stroms, vor dem Verbindungsaufbau (LLH-1839).
    client.setQueryData(['einsaetze'], []);
    client.setQueryData(['fahrzeuge', 'alle'], []);
    vi.advanceTimersByTime(50);
    const spy = vi.spyOn(client, 'invalidateQueries');
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('open');
    expect(status).toContain('open');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    // Erstes open: KEIN Einsatz-Vollabgleich (die Abfragen laden beim Mount ohnehin) …
    const keys = keysVon(spy);
    expect(keys.filter((k) => typeof k[1] === 'number')).toEqual([]);
    // … aber die Org-Keys (LFH-734): beim Wechsel aus dem Org-Strom kann ein Org-Ereignis
    // zwischen beiden Verbindungen verloren gehen.
    expect(keys).toContainEqual(['einsaetze']);
    expect(keys).toContainEqual(['fahrzeuge']);
    window.removeEventListener('lfh:live-status', onStatus);
  });

  it('lädt beim ersten open keinen Org-Key nach, der erst nach dem Verbindungsaufbau lud (Kaltaufruf, LLH-1839)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = new QueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    vi.advanceTimersByTime(50);
    client.setQueryData(['einsaetze'], []);
    client.setQueryData(['etb-bausteine'], []);
    FakeEventSource.letzte?.emit('open');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(keysVon(spy)).toEqual([]);
  });

  // Kaltstart ohne Server: Die Abrufe der Seite scheiterten wie die Leitung, unter dem
  // vorgehaltenen Stand. Mit dem ersten `open` muss alles nachladen, sonst bliebe er alt.
  it('gleicht beim ersten open nach einem Fehlversuch voll ab, samt Freigaben und Einstellungen', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={5} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    quelle.emitError(FakeEventSource.CONNECTING);
    quelle.emit('open');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    const keys = keysVon(spy);
    for (const key of [
      ['einsatz', 5],
      ['etb', 5],
      ['einsatz-modul-freigaben', 5],
      ['einsatz-einstellungen', 5],
      ['einsaetze'],
    ]) {
      expect(keys).toContainEqual(key);
    }
  });

  // LFH-922, design.md D3: verbindet der Browser dieselbe EventSource neu, liefert der Server per
  // `Last-Event-ID` nach (oder meldet `lagged`). Dann gleichen nur die Org-Keys ab, die keinen
  // Nachlieferweg haben.
  it('gleicht beim Neuaufbau durch den Browser nur die Org-Keys ab (Nachlieferung, LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    quelle.emit('open'); // erstes open
    quelle.emit('position', '{}'); // der Server hat seine Position genannt
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    spy.mockClear();
    quelle.emitError(FakeEventSource.CONNECTING);
    quelle.emit('open'); // der Browser hat dieselbe Quelle neu verbunden
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    const keys = keysVon(spy);
    expect(keys.filter((k) => typeof k[1] === 'number')).toEqual([]);
    expect(keys).toContainEqual(['einsaetze']);
    expect(keys).toContainEqual(['fahrzeuge']);
    expect(FakeEventSource.instanzen).toHaveLength(1);
  });

  // Riss die Leitung vor der Position, kennt der Browser keine `Last-Event-ID`: der Server
  // liefert dann nichts nach, also gleicht der Tab ab wie bei einer neuen Verbindung.
  it('gleicht beim Neuaufbau ohne erhaltene Position voll ab (LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    quelle.emit('open');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    spy.mockClear();
    quelle.emitError(FakeEventSource.CONNECTING);
    quelle.emit('open');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['etb', 3]));
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-uhs', 3]));
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsaetze']));
  });

  it('gleicht nach einem Neuaufbau mit neuer Verbindung alle Registry-Keys ab (F14)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 3 }, { status: 200 })),
      http.get('/api/incidents/3', () => HttpResponse.json({ id: 3 }, { status: 200 })),
    );
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    const erste = FakeEventSource.letzte!;
    erste.emit('open');
    erste.emitError(FakeEventSource.CLOSED);
    await waitFor(() => expect(setTimeoutSpy.mock.calls.some(([, d]) => d === 1000)).toBe(true));
    timerVorziehen(setTimeoutSpy, 1000);
    const zweite = FakeEventSource.letzte!;
    expect(zweite).not.toBe(erste);
    spy.mockClear();
    zweite.emit('open'); // neue Verbindung ohne Last-Event-ID → Vollabgleich
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-uhs', 3]));
      expect(spy).toHaveBeenCalledWith(...abgleich(['etb', 3]));
      expect(spy).toHaveBeenCalledWith(...abgleich(['einsaetze']));
    });
  });

  it('bündelt einen Burst zu je einem Abgleich je Key, ohne laufende Abrufe abzubrechen (LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    for (let i = 0; i < 50; i += 1) quelle.emit(i % 2 === 0 ? 'etb' : 'einheit');
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    const keys = keysVon(spy).map((k) => JSON.stringify(k));
    expect(new Set(keys).size).toBe(keys.length);
    expect(spy).toHaveBeenCalledWith(...abgleich(['etb', 3]));
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-personal', 3]));
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-fahrzeuge', 3]));
  });

  it('ruft die Modulzähler je Burst einmal ab, die Listen im eigenen Fenster (LFH-935)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    const zaehler = (k: unknown[]) =>
      JSON.stringify(k) === JSON.stringify(['einsatz-modul-zaehler', 3]);
    // Zehn Ereignisse in 500 ms.
    for (let i = 0; i < 10; i += 1) {
      quelle.emit('meldung');
      vi.advanceTimersByTime(50);
    }
    // Die Liste kam schon im 300-ms-Fenster, der Zähler noch nicht.
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-meldungen', 3]));
    expect(keysVon(spy).filter(zaehler)).toHaveLength(0);
    vi.advanceTimersByTime(ZAEHLER_SAMMELFENSTER_MS);
    expect(keysVon(spy).filter(zaehler)).toHaveLength(1);
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-modul-zaehler', 3]));
  });

  it('merkt die Modulzähler auch bei lagged im eigenen Fenster vor (LFH-935)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte!.emit('lagged');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['etb', 3]));
    expect(spy).not.toHaveBeenCalledWith(...abgleich(['einsatz-modul-zaehler', 3]));
    vi.advanceTimersByTime(ZAEHLER_SAMMELFENSTER_MS - LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-modul-zaehler', 3]));
  });

  it('markiert vorgemerkte Modulzähler beim Verlassen nur (LFH-935)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte!.emit('etb');
    unmount();
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-modul-zaehler', 3], 'none'));
    vi.advanceTimersByTime(ZAEHLER_SAMMELFENSTER_MS);
    expect(spy).not.toHaveBeenCalledWith(...abgleich(['einsatz-modul-zaehler', 3]));
  });

  it('ruft in einem verdeckten Tab nicht ab, sondern markiert nur (LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={3} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte!.emit('etb');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['etb', 3], 'none'));
    expect(spy).not.toHaveBeenCalledWith(...abgleich(['etb', 3]));
  });

  it('benachrichtigung geht sofort an die Zentrale, der Abgleich einer sofortmeldung folgt im Fenster (LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const zentrale = vi.fn();
    window.addEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, zentrale);
    render(
      <QueryClientProvider client={client}>
        <Probe id={7} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte!.emit('sofortmeldung', JSON.stringify({ einsatz_id: 7, meldung_id: 3 }));
    FakeEventSource.letzte!.emit(
      'benachrichtigung',
      JSON.stringify({
        einsatz_id: 7,
        benachrichtigung_id: 50,
        art: 'sofortmeldung',
        stufe: 'alarm',
        bezug_typ: 'meldung',
        bezug_id: 3,
        quittiert: false,
      }),
    );
    expect(zentrale).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-meldungen', 7]));
    window.removeEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, zentrale);
  });

  it('macht aus lagged direkt nach einem Vollabgleich nur eine Abrufwelle (LFH-922)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 1 }, { status: 200 })),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
      ),
    );
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    // Endzustand, dann Wiedergewähren: die neue Verbindung gleicht beim Erst-Open voll ab.
    FakeEventSource.letzte!.emitError(FakeEventSource.CLOSED);
    await waitFor(() => expect(keysVon(spy)).toContainEqual(['einsatz', 1]));
    await client.fetchQuery({ queryKey: ['einsatz', 1], queryFn: () => ({ id: 1 }) });
    const neue = FakeEventSource.letzte!;
    vi.useFakeTimers();
    spy.mockClear();
    neue.emit('open');
    neue.emit('lagged', 'resync');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    const keys = keysVon(spy).map((k) => JSON.stringify(k));
    expect(keys).toContain(JSON.stringify(['einsatz-material', 1]));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('meldet connecting erst nach der Schonfrist (readyState CONNECTING, F14, LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    expect(WIEDERAUFBAU_SCHONFRIST_MS).toBe(8000);
    const quelle = FakeEventSource.letzte!;
    quelle.emit('open');
    quelle.emitError(FakeEventSource.CONNECTING);
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS - 1);
    expect(status).not.toContain('connecting');
    // Ein weiterer Fehlversuch des Browsers verlängert die Frist nicht.
    quelle.emitError(FakeEventSource.CONNECTING);
    vi.advanceTimersByTime(1);
    expect(status[status.length - 1]).toBe('connecting');
    window.removeEventListener('lfh:live-status', onStatus);
  });

  it('zeigt einen kurzen Abriss mit open in der Schonfrist gar nicht an (LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    render(
      <QueryClientProvider client={neuerQueryClient()}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    quelle.emit('open');
    quelle.emitError(FakeEventSource.CONNECTING);
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS - 1);
    quelle.emit('open');
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS * 2);
    expect(status).not.toContain('connecting');
    expect(status[status.length - 1]).toBe('open');
    window.removeEventListener('lfh:live-status', onStatus);
  });

  it('meldet lost sofort, wenn der Browser aufgibt, auch in der Schonfrist (LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    render(
      <QueryClientProvider client={neuerQueryClient()}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    quelle.emit('open');
    quelle.emitError(FakeEventSource.CONNECTING);
    quelle.emitError(FakeEventSource.CLOSED);
    expect(status[status.length - 1]).toBe('lost');
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS);
    expect(status[status.length - 1]).toBe('lost');
    window.removeEventListener('lfh:live-status', onStatus);
  });

  it('meldet beim Unmount idle, damit der globale Hinweis nicht auf anderen Routen stehenbleibt', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    const { unmount } = render(
      <QueryClientProvider client={neuerQueryClient()}>
        <Probe id={1} />
      </QueryClientProvider>,
    );

    FakeEventSource.letzte?.emitError(FakeEventSource.CONNECTING);
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS);
    expect(status).toContain('connecting');
    unmount();
    expect(status[status.length - 1]).toBe('idle');
    // Auch eine laufende Schonfrist meldet nach dem Unmount nichts mehr.
    FakeEventSource.letzte?.emitError(FakeEventSource.CONNECTING);
    vi.advanceTimersByTime(WIEDERAUFBAU_SCHONFRIST_MS);
    expect(status[status.length - 1]).toBe('idle');
    window.removeEventListener('lfh:live-status', onStatus);
  });

  it('leitet bei CLOSED-Fehler mit 401 in den Login-Flow (F14)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    let einsatzProben = 0;
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ error: 'x' }, { status: 401 })),
      http.get('/api/incidents/1', () => {
        einsatzProben += 1;
        return HttpResponse.json({ error: 'x' }, { status: 401 });
      }),
    );
    const authVerloren = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    const client = neuerQueryClient();
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emitError(FakeEventSource.CLOSED);
    await waitFor(() => expect(authVerloren).toHaveBeenCalled());
    expect(status).toContain('lost');
    // LFH-732: der 401-Pfad bleibt unverändert — die Einsatzprobe läuft erst bei gültiger Sitzung.
    expect(einsatzProben).toBe(0);
    window.removeEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    window.removeEventListener('lfh:live-status', onStatus);
  });

  it('reconnectet nach CLOSED-Fehler bei gültiger Session statt Login (F14)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 1 }, { status: 200 })),
      http.get('/api/incidents/1', () => HttpResponse.json({ id: 1 }, { status: 200 })),
    );
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const authVerloren = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    const client = neuerQueryClient();
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte;
    setTimeoutSpy.mockClear();
    quelle?.emitError(FakeEventSource.CLOSED);
    await waitFor(() => expect(setTimeoutSpy.mock.calls.some(([, d]) => d === 1000)).toBe(true));
    expect(timeoutSpy).toHaveBeenCalledWith(15_000);
    expect(authVerloren).not.toHaveBeenCalled();
    expect(quelle?.closed).toBe(true); // tote Quelle vor Reconnect geschlossen
    window.removeEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    setTimeoutSpy.mockRestore();
    timeoutSpy.mockRestore();
  });

  it('beendet die Wiederverbindung, wenn der Einsatz nicht mehr existiert (404, LFH-732)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 1 }, { status: 200 })),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ error: 'Nicht gefunden' }, { status: 404 }),
      ),
    );
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const authVerloren = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte;
    setTimeoutSpy.mockClear();
    quelle?.emitError(FakeEventSource.CLOSED);

    // Der Einsatzkopf wird neu geholt: sein 404 führt den Rahmen in die vorhandene Sackgasse.
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz', 1]);
    });
    // Kein weiterer Verbindungsversuch: kein Backoff-Timer, keine zweite Quelle.
    expect(setTimeoutSpy.mock.calls.some(([, d]) => d === 1000)).toBe(false);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(quelle?.closed).toBe(true);
    // Die Sackgasse sagt den Fehler; die Betriebszeile meldet keine unterbrochene Leitung dazu.
    expect(status[status.length - 1]).toBe('idle');
    expect(authVerloren).not.toHaveBeenCalled();
    window.removeEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    window.removeEventListener('lfh:live-status', onStatus);
    setTimeoutSpy.mockRestore();
  });

  it('beendet die Wiederverbindung, wenn der Zugriff auf den Einsatz entzogen ist (403, LFH-910)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 1 }, { status: 200 })),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
      ),
    );
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const authVerloren = vi.fn();
    window.addEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte;
    setTimeoutSpy.mockClear();
    quelle?.emitError(FakeEventSource.CLOSED);

    // Der Einsatzkopf wird neu geholt: sein 403 führt den Rahmen in die vorhandene Sackgasse.
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz', 1]);
    });
    expect(setTimeoutSpy.mock.calls.some(([, d]) => d === 1000)).toBe(false);
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(quelle?.closed).toBe(true);
    expect(status[status.length - 1]).toBe('idle');
    expect(authVerloren).not.toHaveBeenCalled();
    window.removeEventListener(SITZUNG_ABGELAUFEN, authVerloren);
    window.removeEventListener('lfh:live-status', onStatus);
    setTimeoutSpy.mockRestore();
  });

  it('verbindet nach einem Endzustand neu, sobald der Einsatzkopf wieder lädt (Wiedergewähren, LFH-910)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 1 }, { status: 200 })),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
      ),
    );
    const status: string[] = [];
    const onStatus = (e: Event) =>
      status.push((e as CustomEvent<{ status: string }>).detail.status);
    window.addEventListener('lfh:live-status', onStatus);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emitError(FakeEventSource.CLOSED);
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz', 1]);
    });
    expect(FakeEventSource.instanzen).toHaveLength(1);

    // Ein von Hand gesetzter Kopf belegt keinen Zugriff, ein anderer Key und ein anderer
    // Einsatz auch nicht.
    client.setQueryData(['einsatz', 1], { id: 1 });
    await client.fetchQuery({ queryKey: ['einsatz-material', 1], queryFn: () => [] });
    await client.fetchQuery({ queryKey: ['einsatz', 2], queryFn: () => ({ id: 2 }) });
    expect(FakeEventSource.instanzen).toHaveLength(1);

    // „Wiederholen" in der Sackgasse lädt den Kopf jetzt erfolgreich: Zugriff wieder gewährt.
    await client.fetchQuery({ queryKey: ['einsatz', 1], queryFn: () => ({ id: 1 }) });
    expect(FakeEventSource.instanzen).toHaveLength(2);
    const neue = FakeEventSource.letzte!;
    expect(neue.url).toBe('/api/incidents/1/live');
    // Verpasste Ereignisse: der Erst-Open der neuen Verbindung gleicht voll ab.
    spy.mockClear();
    neue.emit('open');
    expect(status[status.length - 1]).toBe('open');
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-material', 1]));
      expect(spy).toHaveBeenCalledWith(...abgleich(['einsaetze']));
    });

    // Ein weiterer Erfolg baut keine zweite Verbindung daneben.
    await client.fetchQuery({ queryKey: ['einsatz', 1], queryFn: () => ({ id: 1 }), staleTime: 0 });
    expect(FakeEventSource.instanzen).toHaveLength(2);

    unmount();
    expect(neue.closed).toBe(true);
    expect(status[status.length - 1]).toBe('idle');
    window.removeEventListener('lfh:live-status', onStatus);
  });

  it('baut bei gesunder Verbindung auf einen geladenen Einsatzkopf keine zweite auf (LFH-910)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte!.emit('open');
    await client.fetchQuery({ queryKey: ['einsatz', 1], queryFn: () => ({ id: 1 }) });
    expect(FakeEventSource.instanzen).toHaveLength(1);
    expect(FakeEventSource.letzte!.closed).toBe(false);
  });

  it('nimmt nach dem Unmount im Endzustand keinen Neustart mehr vor (LFH-910)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 1 }, { status: 200 })),
      http.get('/api/incidents/1', () =>
        HttpResponse.json({ error: 'Kein Zugriff' }, { status: 403 }),
      ),
    );
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <Probe id={1} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emitError(FakeEventSource.CLOSED);
    await waitFor(() => {
      const calls = spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey);
      expect(calls).toContainEqual(['einsatz', 1]);
    });
    unmount();
    await client.fetchQuery({ queryKey: ['einsatz', 1], queryFn: () => ({ id: 1 }) });
    expect(FakeEventSource.instanzen).toHaveLength(1);
  });

  it('baut nach dem Backoff neu auf, steigert ihn und setzt ihn nach open zurück (F14)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 1 }, { status: 200 })),
      http.get('/api/incidents/4', () => HttpResponse.json({ id: 4 }, { status: 200 })),
    );
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={4} />
      </QueryClientProvider>,
    );
    const erste = FakeEventSource.letzte!;
    erste.emit('open');

    /** Löst einen CLOSED-Fehler aus, wartet auf den Backoff-Timer und feuert ihn sofort. */
    const fehlerUndBackoff = async (quelle: FakeEventSource, erwartet: number) => {
      setTimeoutSpy.mockClear();
      const vorher = FakeEventSource.instanzen.length;
      quelle.emitError(FakeEventSource.CLOSED);
      await waitFor(() =>
        expect(setTimeoutSpy.mock.calls.some(([, d]) => d === erwartet)).toBe(true),
      );
      timerVorziehen(setTimeoutSpy, erwartet);
      expect(FakeEventSource.instanzen.length).toBe(vorher + 1);
      return FakeEventSource.letzte!;
    };

    const zweite = await fehlerUndBackoff(erste, 1000);
    expect(zweite.url).toBe('/api/incidents/4/live');
    const dritte = await fehlerUndBackoff(zweite, 3000);
    spy.mockClear();
    dritte.emit('open');
    // Neue Verbindung → Vollabgleich
    await waitFor(() => expect(spy).toHaveBeenCalledWith(...abgleich(['einsatz-material', 4])));
    await fehlerUndBackoff(dritte, 1000); // nach open wieder ab der ersten Stufe
    setTimeoutSpy.mockRestore();
  });

  it('streut den manuellen Neuaufbau um bis zu 50 Prozent (LFH-922)', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    server.use(
      http.get('/api/auth/me', () => HttpResponse.json({ id: 4 }, { status: 200 })),
      http.get('/api/incidents/4', () => HttpResponse.json({ id: 4 }, { status: 200 })),
    );
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    render(
      <QueryClientProvider client={neuerQueryClient()}>
        <Probe id={4} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte!.emitError(FakeEventSource.CLOSED);
    // 1000 ms Grundwert, Aufschlag 0,5 × 50 % = 25 %.
    await waitFor(() => expect(setTimeoutSpy.mock.calls.some(([, d]) => d === 1250)).toBe(true));
    expect(setTimeoutSpy.mock.calls.some(([, d]) => d === 1000)).toBe(false);
  });

  // LFH-734: der Einsatz-Strom trägt die Org-Ereignisse mit. Literale, nicht die Registry.
  it('invalidiert bei einsatzliste die Einsatzliste und die Admin-Listen (LFH-734)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={7} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('einsatzliste', '{}');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsaetze']));
    expect(spy).toHaveBeenCalledWith(...abgleich(['demo-daten']));
    expect(spy).toHaveBeenCalledWith(...abgleich(['aufbewahrung']));
    expect(keysVon(spy)).not.toContainEqual(['einsatz', 7]);
  });

  it('invalidiert bei stammdaten die Kataloge samt Filter-Fächern (LFH-734)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = new QueryClient();
    client.setQueryData(['personal', 'alle'], []);
    client.setQueryData(['fahrzeuge', 'im-dienst'], []);
    client.setQueryData(['einsatz-personal', 7], []);
    render(
      <QueryClientProvider client={client}>
        <Probe id={7} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte?.emit('stammdaten', '{}');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(client.getQueryState(['personal', 'alle'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['fahrzeuge', 'im-dienst'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['einsatz-personal', 7])?.isInvalidated).toBe(false);
  });

  it('nimmt die Org-Keys in lagged und Wiederaufbau auf (LFH-734)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <Probe id={7} />
      </QueryClientProvider>,
    );
    const quelle = FakeEventSource.letzte!;
    quelle.emit('lagged');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsaetze']));
    expect(spy).toHaveBeenCalledWith(...abgleich(['fahrzeuge']));
    quelle.emit('open'); // Erst-Open
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    spy.mockClear();
    quelle.emit('open');
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).toHaveBeenCalledWith(...abgleich(['einsaetze']));
    expect(spy).toHaveBeenCalledWith(...abgleich(['organisation']));
  });

  it('markiert beim Unmount Vorgemerktes nur, statt nach dem Abbau abzurufen (LFH-922)', () => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    const client = neuerQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries');
    const { unmount } = render(
      <QueryClientProvider client={client}>
        <Probe id={7} />
      </QueryClientProvider>,
    );
    FakeEventSource.letzte!.emit('etb');
    unmount();
    expect(spy).toHaveBeenCalledWith(...abgleich(['etb', 7], 'none'));
    vi.advanceTimersByTime(LIVE_SAMMELFENSTER_MS);
    expect(spy).not.toHaveBeenCalledWith(...abgleich(['etb', 7]));
  });

  /**
   * Erholung (`live/erholung.ts`): Was am Verbindungsfehler steht, lädt niemand nach, solange kein
   * Ereignis es trifft. Der Strom belegt, dass der Server wieder antwortet.
   */
  describe('Erholung gescheiterter Abrufe', () => {
    const PERSONEN = '/api/incidents/3/persons';
    const FREIGABEN = '/api/incidents/3/module-access';
    const KONFIG = '/api/incidents/3/settings';

    function Seite() {
      useEinsatzLiveStream(3);
      useQuery({ queryKey: einsatzKeys.personen(3), queryFn: () => apiGet(PERSONEN) });
      useQuery({ queryKey: einsatzKeys.modulFreigaben(3), queryFn: () => apiGet(FREIGABEN) });
      useQuery({ queryKey: einsatzKeys.einstellungen(3), queryFn: () => apiGet(KONFIG) });
      return null;
    }

    /** Antwortet je Pfad, was `antwort` gerade sagt, und zählt die Anfragen. */
    async function geladen(antwort: Record<string, () => Response>) {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.stubGlobal('EventSource', FakeEventSource);
      const abrufe: Record<string, number> = {};
      server.use(
        ...[PERSONEN, FREIGABEN, KONFIG].map((pfad) =>
          http.get(pfad, () => {
            abrufe[pfad] = (abrufe[pfad] ?? 0) + 1;
            return (antwort[pfad] ?? (() => HttpResponse.json([])))();
          }),
        ),
      );
      const client = neuerQueryClient();
      render(
        <QueryClientProvider client={client}>
          <Seite />
        </QueryClientProvider>,
      );
      const quelle = FakeEventSource.letzte!;
      quelle.emit('open');
      quelle.emit('position', '{}');
      const status = (key: readonly unknown[]) => client.getQueryState(key)?.status;
      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(abrufe).toEqual({ [PERSONEN]: 1, [FREIGABEN]: 1, [KONFIG]: 1 });
      const laden = async () => {
        await client.refetchQueries();
      };
      return { client, quelle, abrufe, status, laden };
    }

    it('lädt nach der Nachlieferung, was während des Ausfalls scheiterte, samt Freigaben und Einstellungen', async () => {
      const antwort: Record<string, () => Response> = {};
      const { client, quelle, abrufe, status, laden } = await geladen(antwort);
      quelle.emitError(FakeEventSource.CONNECTING);
      for (const pfad of [PERSONEN, FREIGABEN, KONFIG]) antwort[pfad] = () => HttpResponse.error();
      await laden();
      expect(status(einsatzKeys.personen(3))).toBe('error');
      for (const pfad of [PERSONEN, FREIGABEN, KONFIG]) {
        antwort[pfad] = () => HttpResponse.json([{ id: 9 }]);
      }
      quelle.emit('open'); // der Browser hat dieselbe Quelle neu verbunden
      await vi.advanceTimersByTimeAsync(1500);
      await waitFor(() => expect(status(einsatzKeys.personen(3))).toBe('success'));
      expect(client.getQueryData(einsatzKeys.personen(3))).toEqual([{ id: 9 }]);
      expect(status(einsatzKeys.modulFreigaben(3))).toBe('success');
      expect(status(einsatzKeys.einstellungen(3))).toBe('success');
      // Erstabruf, gescheiterter Abruf, genau ein Nachladen.
      expect(abrufe).toEqual({ [PERSONEN]: 3, [FREIGABEN]: 3, [KONFIG]: 3 });
    });

    it('ein einzelnes 502 des Gateways heilt bei laufendem Strom mit dem nächsten Lebenszeichen', async () => {
      const antwort: Record<string, () => Response> = {};
      const { client, quelle, abrufe, status } = await geladen(antwort);
      antwort[PERSONEN] = () => new HttpResponse('<html>', { status: 502 });
      await client.refetchQueries({ queryKey: einsatzKeys.personen(3) });
      expect(status(einsatzKeys.personen(3))).toBe('error');
      antwort[PERSONEN] = () => HttpResponse.json([{ id: 9 }]);
      quelle.emit('heartbeat');
      await vi.advanceTimersByTimeAsync(1500);
      await waitFor(() => expect(status(einsatzKeys.personen(3))).toBe('success'));
      // Nur die gescheiterte Abfrage lädt, die anderen bleiben in Ruhe.
      expect(abrufe).toEqual({ [PERSONEN]: 3, [FREIGABEN]: 1, [KONFIG]: 1 });
    });

    it('eine Ablehnung des Servers lädt weder `open` noch Lebenszeichen neu', async () => {
      const antwort: Record<string, () => Response> = {};
      const { quelle, abrufe, laden } = await geladen(antwort);
      antwort[PERSONEN] = () => HttpResponse.json({ error: 'nein' }, { status: 403 });
      antwort[FREIGABEN] = () => HttpResponse.json({ error: 'weg' }, { status: 404 });
      antwort[KONFIG] = () => HttpResponse.json({ error: 'kaputt' }, { status: 500 });
      await laden();
      const danach = { ...abrufe };
      quelle.emitError(FakeEventSource.CONNECTING);
      quelle.emit('open');
      quelle.emit('heartbeat');
      await vi.advanceTimersByTimeAsync(5000);
      quelle.emit('heartbeat');
      await vi.advanceTimersByTimeAsync(5000);
      expect(abrufe).toEqual(danach);
    });
  });

  describe('Benachrichtigungen (kcjecn9e D5)', () => {
    const ereignis = {
      einsatz_id: 4,
      benachrichtigung_id: 40,
      art: 'auftrag_erteilt',
      stufe: 'hinweis',
      bezug_typ: 'auftrag',
      bezug_id: 12,
      quittiert: false,
    };

    it('reicht `benachrichtigung` und `org_benachrichtigung` an die Zentrale weiter, ohne Cache-Abgleich', () => {
      vi.useFakeTimers();
      vi.stubGlobal('EventSource', FakeEventSource);
      const client = neuerQueryClient();
      const spy = vi.spyOn(client, 'invalidateQueries');
      const empfangen = vi.fn();
      window.addEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, empfangen);
      render(
        <QueryClientProvider client={client}>
          <Probe id={4} />
        </QueryClientProvider>,
      );
      FakeEventSource.letzte!.emit('benachrichtigung', JSON.stringify(ereignis));
      const org = {
        ...ereignis,
        benachrichtigung_id: 41,
        art: 'einsatz_neu',
        bezug_typ: 'einsatz',
      };
      FakeEventSource.letzte!.emit('org_benachrichtigung', JSON.stringify(org));
      vi.advanceTimersByTime(ZAEHLER_SAMMELFENSTER_MS);
      window.removeEventListener(BENACHRICHTIGUNG_WINDOW_EVENT, empfangen);

      expect(empfangen.mock.calls.map((c) => (c[0] as CustomEvent).detail)).toEqual([
        ereignis,
        org,
      ]);
      expect(spy).not.toHaveBeenCalled();
    });

    it('bittet nach `lagged` um das Nachreichen, ein gewöhnliches Ereignis nicht', () => {
      vi.stubGlobal('EventSource', FakeEventSource);
      const nachreichen = vi.fn();
      window.addEventListener(NACHREICHEN_WINDOW_EVENT, nachreichen);
      render(
        <QueryClientProvider client={neuerQueryClient()}>
          <Probe id={4} />
        </QueryClientProvider>,
      );
      FakeEventSource.letzte!.emit('etb');
      expect(nachreichen).not.toHaveBeenCalled();
      FakeEventSource.letzte!.emit('lagged');
      window.removeEventListener(NACHREICHEN_WINDOW_EVENT, nachreichen);
      expect(nachreichen).toHaveBeenCalledOnce();
    });
  });
});

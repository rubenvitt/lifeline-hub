import { onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { server } from '../test/server';
import { freigabenFixture } from '../test/fixtures';
import { neuerQueryClient, setzeOnline } from '../test/utils';
import { setzeLiveStatusFuerTest } from '../live/liveStatusStore';
import { useAlarmZeile, ZAEHLER_TAKT_MS } from './useAlarmZeile';

dayjs.extend(utc);

const BASIS = '/api/incidents/1';
const JETZT = dayjs.utc('2026-11-16 14:00:00');

const zaehler = {
  meldungen: {
    offen: 1,
    ungesehen: 1,
    bestaetigung_ueberfaellig: 0,
    sofort_offen: 0,
    dringend_offen: 0,
  },
  auftraege: { offen: 0, in_arbeit: 0, ueberfaellig: 0 },
  erinnerungen: { faellig: 0 },
  nachforderungen: { offen: 0, angefordert: 0, zugesagt: 0, unterwegs: 0, ueberfaellig: 0 },
};

const einheit = (id: number, name: string) => ({
  id,
  name,
  abschnitt_id: null,
  ueber_einheit_id: null,
  soll: null,
  status: null,
});

/** Rückmeldung der Einheit 10, fällig um `faellig`. */
const rueckmeldung = (faellig: string) => ({
  einheiten: [
    {
      bezug_id: 10,
      meldung_id: 1,
      lfd_nr: 1,
      ereigniszeit: '2026-11-16 12:00:00',
      inhalt: 'x',
      meldeweg: 'funk',
      faellig_at: faellig,
    },
  ],
  abschnitte: [],
});

function handler(over: { rueckmeldungen?: () => Response; personen?: unknown[] } = {}) {
  server.use(
    http.get(`${BASIS}/module-access`, () => HttpResponse.json(freigabenFixture())),
    http.get(`${BASIS}/module-counts`, () => HttpResponse.json(zaehler)),
    http.get(`${BASIS}/persons`, () => HttpResponse.json(over.personen ?? [])),
    http.get(`${BASIS}/sectors`, () =>
      HttpResponse.json([
        {
          id: 5,
          einsatz_id: 1,
          name: 'UHS Turnhalle',
          sortier: 1,
          sprechgruppen: [],
          ueber_abschnitt_id: null,
          lagezustand: 'kritisch',
        },
      ]),
    ),
    http.get(`${BASIS}/units`, () => HttpResponse.json([einheit(10, 'Logistiktrupp')])),
    http.get(`${BASIS}/personnel`, () => HttpResponse.json([])),
    http.get(`${BASIS}/vehicles`, () => HttpResponse.json([])),
    http.get(`${BASIS}/material`, () => HttpResponse.json([])),
    http.get(
      `${BASIS}/reports/check-ins`,
      over.rueckmeldungen ?? (() => HttpResponse.json(rueckmeldung('2026-11-16 13:13:00'))),
    ),
  );
}

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={neuerQueryClient()}>{children}</QueryClientProvider>;
}

describe('useAlarmZeile (LLH-1743)', () => {
  it('liest alle Quellen und urteilt Rückmeldungen gegen die Seitenuhr', async () => {
    handler({ personen: [{ id: 1, status: 'vermisst', aktuelle_sichtung: null }] });
    const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
    await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    expect(result.current.eintraege.map((e) => e.text)).toEqual([
      '1 vermisst',
      'kritisch: UHS Turnhalle',
      'Rückmeldung überfällig: Logistiktrupp · längste 47 min',
    ]);
    expect(result.current.eintraege[1].bezug).toEqual([5]);
  });

  it('beim Laden kein „vollständig“', () => {
    handler();
    const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
    expect(result.current.stand).toBe('laedt');
    expect(result.current.eintraege).toEqual([]);
  });

  it('gescheiterte Rückmeldungen: unvollständig, kein Rückmeldungseintrag', async () => {
    handler({ rueckmeldungen: () => HttpResponse.json({}, { status: 500 }) });
    const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
    await waitFor(() => expect(result.current.stand).toBe('unvollstaendig'));
    expect(result.current.fehlend).toEqual(['Rückmeldungen']);
    expect(result.current.eintraege.map((e) => e.art)).toEqual(['kritisch']);
  });

  it('eine Frist läuft ohne neue Daten ab: der nächste Tick bringt den Eintrag', async () => {
    handler({ rueckmeldungen: () => HttpResponse.json(rueckmeldung('2026-11-16 14:00:30')) });
    const { result, rerender } = renderHook(({ jetzt }) => useAlarmZeile(1, jetzt), {
      wrapper,
      initialProps: { jetzt: JETZT },
    });
    await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    expect(result.current.eintraege.map((e) => e.art)).toEqual(['kritisch']);
    rerender({ jetzt: JETZT.add(1, 'minute') });
    expect(result.current.eintraege.map((e) => e.art)).toEqual(['kritisch', 'rueckmeldung']);
  });

  it('ohne Modul Meldungen: keine Rückmeldung, kein unvollständiger Stand', async () => {
    handler();
    server.use(
      http.get(`${BASIS}/module-access`, () =>
        HttpResponse.json(freigabenFixture({ meldungen: { sichtbar: true, zugriff: false } })),
      ),
    );
    const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
    await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    expect(result.current.eintraege.map((e) => e.art)).toEqual(['kritisch']);
  });

  it('gesperrtes Material: Ausfall aus Personal und Fahrzeugen bleibt, wie im Meldebild (Review)', async () => {
    handler();
    server.use(
      http.get(`${BASIS}/module-access`, () =>
        HttpResponse.json(freigabenFixture({ material: { sichtbar: true, zugriff: false } })),
      ),
      http.get(`${BASIS}/units`, () =>
        HttpResponse.json([{ ...einheit(10, 'Logistiktrupp'), status: null }]),
      ),
      http.get(`${BASIS}/vehicles`, () =>
        HttpResponse.json([
          { id: 1, funkrufname: 'Florian 1', einheit_id: 10, status_kategorie: 'nicht_verfuegbar' },
          { id: 2, funkrufname: 'Florian 2', einheit_id: 10, status_kategorie: 'verfuegbar' },
        ]),
      ),
    );
    const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
    await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    expect(result.current.eintraege.map((e) => e.text)).toContain('Ausfall: Logistiktrupp');
  });

  it('Ausfall in der Folge der Einheitenliste, nicht in der Baumfolge (LLH-1929)', async () => {
    handler();
    server.use(
      http.get(`${BASIS}/units`, () =>
        HttpResponse.json([
          { ...einheit(20, 'Sanitätszug'), sortier: 2 },
          { ...einheit(21, 'Betreuungsgruppe'), ueber_einheit_id: 20, sortier: 1 },
        ]),
      ),
      http.get(`${BASIS}/vehicles`, () =>
        HttpResponse.json([
          { id: 1, funkrufname: 'Florian 1', einheit_id: 20, status_kategorie: 'nicht_verfuegbar' },
          { id: 2, funkrufname: 'Florian 2', einheit_id: 21, status_kategorie: 'nicht_verfuegbar' },
        ]),
      ),
    );
    const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
    await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    const ausfall = result.current.eintraege.find((e) => e.art === 'ausfall');
    expect(ausfall?.text).toBe('Ausfall: Betreuungsgruppe, Sanitätszug');
    expect(ausfall?.bezug).toEqual([21, 20]);
  });

  it('gesperrte Einheiten: kein Ausfall, kein unvollständiger Stand', async () => {
    handler();
    server.use(
      http.get(`${BASIS}/module-access`, () =>
        HttpResponse.json(freigabenFixture({ einheiten: { sichtbar: true, zugriff: false } })),
      ),
    );
    const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
    await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    expect(result.current.eintraege.map((e) => e.art)).not.toContain('ausfall');
  });

  it('holt den Modulzähler auch ohne neue Daten jede Minute (überfällige Nachforderung)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      handler();
      let abrufe = 0;
      server.use(
        http.get(`${BASIS}/module-counts`, () => {
          abrufe += 1;
          return HttpResponse.json({
            ...zaehler,
            nachforderungen: { ...zaehler.nachforderungen, ueberfaellig: abrufe > 1 ? 1 : 0 },
          });
        }),
      );
      const { result } = renderHook(() => useAlarmZeile(1, JETZT), { wrapper });
      await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
      expect(result.current.eintraege.map((e) => e.art)).not.toContain('nachforderung');
      await vi.advanceTimersByTimeAsync(ZAEHLER_TAKT_MS);
      await waitFor(() =>
        expect(result.current.eintraege.map((e) => e.art)).toContain('nachforderung'),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  describe('vorgehaltener Stand, dessen Abruf nicht durchkommt', () => {
    /** Eigener Client, damit der Test die Abrufe selbst anstößt; geladen, ohne Handlungsbedarf. */
    async function ruhigGeladen(personen: unknown[] = []) {
      handler({ personen, rueckmeldungen: () => HttpResponse.json(rueckmeldung(SPAETER)) });
      server.use(http.get(`${BASIS}/sectors`, () => HttpResponse.json([])));
      const client = neuerQueryClient();
      const { result } = renderHook(() => useAlarmZeile(1, JETZT), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
      await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
      return { client, result };
    }
    const SPAETER = '2026-11-16 18:00:00';
    const ALLE = [
      'Meldungen',
      'Aufträge',
      'Erinnerungen',
      'Nachforderungen',
      'Betroffene',
      'Einsatzabschnitte',
      'Rückmeldungen',
      'Ausfall',
      'Dienstzeiten',
    ];

    it('scheitern alle Abrufe an der Leitung, meldet die Zeile keine Ruhe und nennt jede Quelle', async () => {
      const { client, result } = await ruhigGeladen();
      expect(result.current.eintraege).toEqual([]);
      server.use(http.get(`${BASIS}/*`, () => HttpResponse.error()));
      await act(() => client.refetchQueries());
      await waitFor(() => expect(result.current.fehlend).toEqual(ALLE));
      expect(result.current.stand).toBe('unvollstaendig');
    });

    it.each(['lost', 'connecting'] as const)(
      'steht der Live-Strom auf `%s`, fehlt die Live-Verbindung, auch wenn jeder Abruf glückt',
      async (status) => {
        const { result } = await ruhigGeladen([
          { id: 1, status: 'vermisst', aktuelle_sichtung: null },
        ]);
        try {
          act(() => setzeLiveStatusFuerTest('open'));
          expect(result.current.stand).toBe('vollstaendig');
          act(() => setzeLiveStatusFuerTest(status));
          expect(result.current.stand).toBe('unvollstaendig');
          expect(result.current.fehlend).toEqual(['Live-Verbindung']);
          expect(result.current.eintraege.map((e) => e.text)).toEqual(['1 vermisst']);
          act(() => setzeLiveStatusFuerTest('open'));
          expect(result.current.stand).toBe('vollstaendig');
        } finally {
          act(() => setzeLiveStatusFuerTest('idle'));
        }
      },
    );

    it('meldet der Browser „offline“, fehlt die Live-Verbindung schon vor dem ersten Abruf', async () => {
      const { result } = await ruhigGeladen();
      try {
        act(() => setzeOnline(false));
        expect(result.current.fehlend).toContain('Live-Verbindung');
      } finally {
        act(() => setzeOnline(true));
      }
      await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    });

    it('die Einträge des alten Stands bleiben stehen, nur die gescheiterte Quelle fehlt', async () => {
      const { client, result } = await ruhigGeladen([
        { id: 1, status: 'vermisst', aktuelle_sichtung: null },
      ]);
      server.use(http.get(`${BASIS}/persons`, () => new HttpResponse('<html>', { status: 502 })));
      await act(() => client.refetchQueries());
      await waitFor(() => expect(result.current.fehlend).toEqual(['Betroffene']));
      expect(result.current.eintraege.map((e) => e.text)).toEqual(['1 vermisst']);
      expect(result.current.stand).toBe('unvollstaendig');
    });

    it('eine gescheiterte Mittelliste trifft den Ausfall, eine gescheiterte Einheitenliste auch Rückmeldung und Dienst', async () => {
      const { client, result } = await ruhigGeladen();
      server.use(http.get(`${BASIS}/material`, () => HttpResponse.error()));
      await act(() => client.refetchQueries());
      await waitFor(() => expect(result.current.fehlend).toEqual(['Ausfall']));
      server.use(
        http.get(`${BASIS}/material`, () => HttpResponse.json([])),
        http.get(`${BASIS}/units`, () => HttpResponse.error()),
      );
      await act(() => client.refetchQueries());
      await waitFor(() =>
        expect(result.current.fehlend).toEqual(['Rückmeldungen', 'Ausfall', 'Dienstzeiten']),
      );
    });

    it('ohne Netz angehalten zählt wie gescheitert; mit dem Netz ist der Stand wieder vollständig', async () => {
      const { client, result } = await ruhigGeladen();
      try {
        act(() => onlineManager.setOnline(false));
        act(() => void client.refetchQueries());
        await waitFor(() => expect(result.current.fehlend).toEqual(ALLE));
        expect(result.current.stand).toBe('unvollstaendig');
      } finally {
        act(() => onlineManager.setOnline(true));
      }
      await waitFor(() => expect(result.current.stand).toBe('vollstaendig'));
    });
  });
});

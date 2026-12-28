import { QueryClientProvider, focusManager } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PEGEL_ABRUF_MS } from '../api/pegel';
import { einsatzKeys } from '../api/queryKeys';
import { erzeugeQueryClient } from '../api/queryClient';
import { benutzerFixture, freigabenFixture } from '../test/fixtures';
import { server } from '../test/server';
import { neuerQueryClient } from '../test/utils';
import { UNWETTER_NACHFRAGE_MS } from './unwetterTakt';
import { useUnwetterHinweis } from './useUnwetterHinweis';

const ton = vi.hoisted(() => vi.fn());
vi.mock('../alarm/alarmTon', async (original) => ({
  ...(await original<typeof import('../alarm/alarmTon')>()),
  spieleAlarmTon: ton,
}));

/**
 * Die Erkennung „neu" am Draht (LFH-663, design.md D4–D6): EIN Ereignis beim ersten Stand, keins
 * nach einem Neuladen mit demselben Gedächtnis, keins bei unbekanntem Stand, keine Anfrage bei
 * ausgeblendetem Modul.
 */

const benutzer = benutzerFixture({ anzeigename: 'E' });
const PFAD = '/api/incidents/7/weather';
const STUNDE = 3_600_000;

function antwort(alterMs: number) {
  const jetzt = Date.now();
  const um = (ms: number) => new Date(jetzt + ms).toISOString();
  return {
    ort: { name: 'Hann. Münden' },
    warnungen: {
      zustand: 'ok',
      abgerufen_at: um(-alterMs),
      daten: [
        {
          stufe: 'schwer',
          ereignis: 'SCHWERES GEWITTER',
          ueberschrift: 'Amtliche UNWETTERWARNUNG vor SCHWEREM GEWITTER',
          beginn: um(-STUNDE),
          ende: um(2 * STUNDE),
        },
        {
          stufe: 'maessig',
          ereignis: 'STURMBÖEN',
          ueberschrift: 'Amtliche WARNUNG vor STURMBÖEN',
          beginn: um(-STUNDE),
          ende: um(2 * STUNDE),
        },
      ],
    },
    vorhersage: { zustand: 'ausfall' },
  };
}

function liefere(alterMs = 60_000): { anzahl: number } {
  const zaehler = { anzahl: 0 };
  server.use(
    http.get(PFAD, () => {
      zaehler.anzahl += 1;
      return HttpResponse.json(antwort(alterMs));
    }),
  );
  return zaehler;
}

let client = neuerQueryClient();
function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  client = neuerQueryClient();
});

const ausgeblendet = freigabenFixture({ 'wetter-pegel': { sichtbar: false, zugriff: false } });

const ereignisse: CustomEvent[] = [];
const merke = (ev: Event) => ereignisse.push(ev as CustomEvent);

beforeEach(() => window.addEventListener('lfh:unwetter-alarm', merke));
afterEach(() => {
  window.removeEventListener('lfh:unwetter-alarm', merke);
  ereignisse.length = 0;
  ton.mockReset();
  localStorage.clear();
});

const warteTakt = () => new Promise((r) => setTimeout(r, 30));

describe('useUnwetterHinweis', () => {
  it('meldet eine neue Unwetterwarnung genau einmal als Alarm mit lautem Ton, ohne „mäßig"', async () => {
    const abrufe = liefere();
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    expect(ereignisse[0].detail).toMatchObject({
      schluessel: 'schwer|SCHWERES GEWITTER',
      titel: 'Unwetterwarnung',
    });
    expect(ereignisse[0].detail.beschreibung).toMatch(/^Schweres Gewitter, seit /);
    // Warnstufe rot ist ein Alarm (LLH-1425, Katalog LLH-1142 E1): lauter Ton, nicht dezent.
    expect(ton).toHaveBeenCalledWith('alarm', expect.any(String));
    expect(ton.mock.calls.map(([stufe]) => stufe)).not.toContain('dezent');
    expect(abrufe.anzahl).toBe(1);
  });

  it('nach einem Neuladen mit demselben Gedächtnis: kein weiterer Hinweis', async () => {
    liefere();
    const erster = renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      {
        wrapper,
      },
    );
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    erster.unmount();
    const abrufe = liefere();
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(abrufe.anzahl).toBe(1));
    await warteTakt();
    expect(ereignisse).toHaveLength(1);
  });

  it('eine andere Person am selben Browser bekommt den Hinweis', async () => {
    liefere();
    const erster = renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      {
        wrapper,
      },
    );
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    erster.unmount();
    const andere = benutzerFixture({ id: benutzer.id + 1, anzeigename: 'F' });
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer: andere, freigaben: freigabenFixture() }),
      {
        wrapper,
      },
    );
    await waitFor(() => expect(ereignisse).toHaveLength(2));
  });

  it('bei „Stand unbekannt" kein Hinweis', async () => {
    const abrufe = liefere(7 * STUNDE);
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(abrufe.anzahl).toBe(1));
    await warteTakt();
    expect(ereignisse).toHaveLength(0);
    expect(ton).not.toHaveBeenCalled();
  });

  it('Modul ausgeblendet: keine Anfrage, kein Hinweis', async () => {
    const abrufe = liefere();
    renderHook(() => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: ausgeblendet }), {
      wrapper,
    });
    await warteTakt();
    expect(abrufe.anzahl).toBe(0);
    expect(ereignisse).toHaveLength(0);
  });

  it('solange die Modulfreigaben laden: keine Anfrage (kein 403 bei ausgeblendetem Modul)', async () => {
    const abrufe = liefere();
    renderHook(() => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: undefined }), {
      wrapper,
    });
    await warteTakt();
    expect(abrufe.anzahl).toBe(0);
  });

  it('ein gespeichertes „Unwetterwarnung aus“ hält den Alarm nicht auf (Alarme sind nicht abschaltbar)', async () => {
    liefere();
    server.use(
      http.get('/api/user-settings', () =>
        HttpResponse.json({
          eintraege: { benachrichtigungen_aus: JSON.stringify(['unwetter', 'gefahr']) },
        }),
      ),
    );
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    expect(ton).toHaveBeenCalledWith('alarm', expect.any(String));
  });

  it('nur „mäßig“: kein Alarm, kein Ton (nur Warnstufe rot und darüber)', async () => {
    const jetzt = Date.now();
    const um = (ms: number) => new Date(jetzt + ms).toISOString();
    const abrufe = { anzahl: 0 };
    server.use(
      http.get(PFAD, () => {
        abrufe.anzahl += 1;
        const a = antwort(60_000);
        return HttpResponse.json({
          ...a,
          warnungen: {
            ...a.warnungen,
            daten: [
              {
                stufe: 'maessig',
                ereignis: 'STURMBÖEN',
                ueberschrift: 'Amtliche WARNUNG vor STURMBÖEN',
                beginn: um(-STUNDE),
                ende: um(2 * STUNDE),
              },
            ],
          },
        });
      }),
    );
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(abrufe.anzahl).toBe(1));
    await warteTakt();
    expect(ereignisse).toHaveLength(0);
    expect(ton).not.toHaveBeenCalled();
  });

  it('fragt auch im Hintergrund-Tab nach — sonst griffe die Desktop-Meldung nie', async () => {
    liefere();
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    const query = client.getQueryCache().find({ queryKey: einsatzKeys.wetter(7) });
    expect(query?.observers.some((o) => o.options.refetchIntervalInBackground === true)).toBe(true);
  });
});

/**
 * LLH-2683: Im verdeckten Tab hält TanStack einen Wiederholversuch an, bis der Tab wieder sichtbar
 * ist, und der Takt hängt sich an ihn. Hier mit den Vorgaben der App (Wiederholung bei
 * Leitungsfehler), nicht mit dem Testclient ohne Wiederholung.
 */
describe('useUnwetterHinweis im verdeckten Tab nach einem Leitungsfehler (LLH-2683)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    client = erzeugeQueryClient();
    focusManager.setFocused(false);
  });
  afterEach(() => {
    focusManager.setFocused(undefined);
    vi.useRealTimers();
    client.clear();
  });

  /** Erst eine ruhige Lage, dann scheitert ein Abruf an der Leitung, danach steht ein Unwetter an. */
  function ablauf(): { anzahl: number; leitungWeg: boolean } {
    const zustand = { anzahl: 0, leitungWeg: false };
    let unwetter = false;
    server.use(
      http.get(PFAD, () => {
        zustand.anzahl += 1;
        if (zustand.leitungWeg) return HttpResponse.error();
        const a = antwort(60_000);
        const daten = unwetter ? a.warnungen.daten : [];
        unwetter = true;
        return HttpResponse.json({ ...a, warnungen: { ...a.warnungen, daten } });
      }),
    );
    return zustand;
  }

  it('ein einzelner Leitungsfehler hält den Takt nicht an: der nächste Takt ruft', async () => {
    const zustand = ablauf();
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(zustand.anzahl).toBe(1));
    expect(ereignisse).toHaveLength(0);

    zustand.leitungWeg = true;
    await vi.advanceTimersByTimeAsync(PEGEL_ABRUF_MS + 5_000);
    await waitFor(() => expect(zustand.anzahl).toBe(2));
    zustand.leitungWeg = false;

    // Der Takt beginnt nach dem Abbruch des angehaltenen Versuchs (Wiederholung nach 1 s) neu.
    await vi.advanceTimersByTimeAsync(PEGEL_ABRUF_MS + 5_000);
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    expect(zustand.anzahl).toBe(3);
    expect(ton).toHaveBeenCalledWith('alarm', expect.any(String));
  });

  it('Dauerausfall: höchstens ein Abruf je Takt, kein Dauerfeuer', async () => {
    const zustand = ablauf();
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(zustand.anzahl).toBe(1));
    zustand.leitungWeg = true;
    for (let takt = 1; takt <= 4; takt += 1) {
      await vi.advanceTimersByTimeAsync(PEGEL_ABRUF_MS + 5_000);
      await waitFor(() => expect(zustand.anzahl).toBe(1 + takt));
    }
    await vi.advanceTimersByTimeAsync(4 * 60_000);
    expect(zustand.anzahl).toBe(5);
  });

  it('nach einem alten Warnstand fragt er einmal nach 15 s nach, danach im Takt', async () => {
    const abrufe = liefere(10 * 60_000);
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(abrufe.anzahl).toBe(1));
    await vi.advanceTimersByTimeAsync(UNWETTER_NACHFRAGE_MS + 1_000);
    await waitFor(() => expect(abrufe.anzahl).toBe(2));
    await vi.advanceTimersByTimeAsync(PEGEL_ABRUF_MS - 30_000);
    expect(abrufe.anzahl).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    await waitFor(() => expect(abrufe.anzahl).toBe(3));
  });

  it('nach „ausfall“ fragt er einmal nach 15 s nach; die neue Warnung ruft dann', async () => {
    let anzahl = 0;
    server.use(
      http.get(PFAD, () => {
        anzahl += 1;
        const a = antwort(60_000);
        if (anzahl === 1) return HttpResponse.json({ ...a, warnungen: { zustand: 'ausfall' } });
        return HttpResponse.json(a);
      }),
    );
    renderHook(
      () => useUnwetterHinweis({ einsatzId: 7, benutzer, freigaben: freigabenFixture() }),
      { wrapper },
    );
    await waitFor(() => expect(anzahl).toBe(1));
    await vi.advanceTimersByTimeAsync(UNWETTER_NACHFRAGE_MS + 1_000);
    await waitFor(() => expect(ereignisse).toHaveLength(1));
    expect(anzahl).toBe(2);
  });
});

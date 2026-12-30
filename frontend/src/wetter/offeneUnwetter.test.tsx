import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { einsatzKeys } from '../api/queryKeys';
import { AuthProvider, useAuth } from '../auth/AuthContext';
import { benutzerFixture, freigabenFixture } from '../test/fixtures';
import { meHandler, server } from '../test/server';
import { neuerQueryClient } from '../test/utils';
import { useOffenesUnwetter } from './offeneUnwetter';
import { useUnwetterHinweis } from './useUnwetterHinweis';
import { ladeGedaechtnis, markUnwetterGesehen, speichereGedaechtnis } from './unwetterGedaechtnis';

const STUNDE = 3_600_000;
const um = (ms: number) => new Date(Date.now() + ms).toISOString();
const gewitter = (rest = {}) => ({
  stufe: 'schwer',
  ereignis: 'SCHWERES GEWITTER',
  ueberschrift: 'Amtliche UNWETTERWARNUNG',
  beginn: um(-STUNDE),
  ende: um(2 * STUNDE),
  ...rest,
});
const PAAR = 'schwer|SCHWERES GEWITTER';

let warnungen: object;
let status: number;
let ortSeit: string;
let abrufe: number;
/** Die Route antwortet nicht. */
let isHaengend: boolean;
const [FRUEHER, SPAETER] = ['2026-12-25 08:00:00', '2026-12-25 09:30:00'];
/** Der Einsatzkopf, wie ihn der Rahmen im Cache hält. */
const kopf = (verlegtAt?: string) => ({
  angelegt_at: FRUEHER,
  vermerke: verlegtAt ? { einsatzort_koordinate: { at: verlegtAt } } : {},
});
const lage = (...daten: object[]) => ({ zustand: 'ok', abgerufen_at: um(-60_000), daten });

beforeEach(() => {
  localStorage.clear();
  status = 200;
  ortSeit = FRUEHER;
  abrufe = 0;
  isHaengend = false;
  server.use(
    meHandler(benutzerFixture({ id: 31 })),
    http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
    http.get('/api/incidents/7/weather', () => {
      abrufe += 1;
      if (isHaengend) return new Promise<never>(() => {});
      return status === 200
        ? HttpResponse.json({
            ort: { name: 'Hann. Münden' },
            ort_seit: ortSeit,
            warnungen,
            vorhersage: { zustand: 'ausfall' },
          })
        : HttpResponse.json({ error: 'x' }, { status });
    }),
  );
});

const ruhe = () => act(() => new Promise((r) => setTimeout(r, 60)));

async function render(freigaben = freigabenFixture()) {
  const client = neuerQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <AuthProvider>
        <MemoryRouter>{children}</MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
  const { result, rerender, unmount } = renderHook(
    ({ jetzt }) => ({
      ...useOffenesUnwetter(7, freigaben, jetzt),
      hinweis: useUnwetterHinweis({ einsatzId: 7, benutzer: useAuth().benutzer, freigaben }),
      benutzer: useAuth().benutzer,
    }),
    { wrapper, initialProps: { jetzt: Date.now() } },
  );
  await waitFor(() => expect(result.current.benutzer).not.toBeNull());
  const laden = () => act(() => client.refetchQueries({ queryKey: einsatzKeys.wetter(7) }));
  const verlege = (at: string) =>
    act(() => void client.setQueryData(einsatzKeys.einsatz(7), kopf(at)));
  return { result, rerender, unmount, laden, verlege };
}

describe('Das offene Unwetter', () => {
  it('steht mit der Warnung da und endet erst mit ihr, nicht mit „Gesehen“', async () => {
    warnungen = lage(gewitter(), gewitter({ stufe: 'maessig', ereignis: 'STURMBÖEN' }));
    speichereGedaechtnis(31, 7, {
      [PAAR]: { stufe: 'schwer', gesehenAt: Date.now(), gerufenUm: 1000 },
    });
    const { result, rerender, laden } = await render();
    await waitFor(() => expect(result.current.unwetter?.text).toContain('Schweres Gewitter'));
    expect(result.current.unwetter).toMatchObject({ isGesehen: false, seitUm: 1000 });
    expect(result.current.unwetter?.text).not.toContain('weitere');

    act(() => markUnwetterGesehen(31, 7));
    expect(result.current.unwetter).toMatchObject({ isGesehen: true, seitUm: 1000 });
    expect(result.current.unwetter?.gesehenUm).toBeGreaterThan(1000);

    // Ihr Ende ist verstrichen.
    rerender({ jetzt: Date.now() + 3 * STUNDE });
    expect(result.current.unwetter).toBeNull();
    rerender({ jetzt: Date.now() });
    expect(result.current.unwetter).not.toBeNull();
    // Der Dienst hat sie vorzeitig aufgehoben.
    warnungen = lage();
    await laden();
    await waitFor(() => expect(result.current.unwetter).toBeNull());
  });

  it('ein unbekannter Stand beendet nichts, ein fehlender Ort schon', async () => {
    warnungen = lage(gewitter());
    const { result, laden } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    expect(result.current.unwetter).not.toBeNull();
    for (warnungen of [{ zustand: 'ausfall' }, { ...lage(), abgerufen_at: um(-7 * STUNDE) }]) {
      await laden();
      await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
      expect(result.current.unwetter?.text).toContain('Schweres Gewitter');
    }
    warnungen = { zustand: 'kein_ort' };
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    expect(result.current.unwetter).toBeNull();
    // Auch der nächste Ausfall holt die Warnung des alten Orts nicht zurück.
    warnungen = { zustand: 'ausfall' };
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    expect(result.current.unwetter).toBeNull();
  });

  it('nach dem Neuladen bei Ausfall gilt das Gemerkte bis zu seinem Ende', async () => {
    warnungen = lage(gewitter());
    const vorher = await render();
    await waitFor(() => expect(vorher.result.current.unwetter?.isGesehen).toBe(false));
    vorher.unmount();
    warnungen = { zustand: 'ausfall' };
    const { result, rerender } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    expect(result.current.unwetter).toMatchObject({
      text: vorher.result.current.unwetter!.text,
      isGesehen: false,
    });
    rerender({ jetzt: Date.now() + 3 * STUNDE });
    expect(result.current.unwetter).toBeNull();
    expect(result.current.warnstand).toBe('unbekannt');
  });

  it('Einsatzort verlegt und Quelle fällt aus: Die Warnungen des alten Orts zählen nicht mehr', async () => {
    warnungen = lage(gewitter());
    const vorher = await render();
    await waitFor(() => expect(vorher.result.current.unwetter).not.toBeNull());
    warnungen = { zustand: 'ausfall' };
    await vorher.laden();
    await waitFor(() => expect(vorher.result.current.warnstand).toBe('unbekannt'));
    // Am selben Ort gilt das Gemerkte weiter.
    expect(vorher.result.current.unwetter).not.toBeNull();
    ortSeit = SPAETER;
    await vorher.laden();
    await waitFor(() => expect(vorher.result.current.unwetter).toBeNull());
    expect(vorher.result.current.warnstand).toBe('unbekannt');
    vorher.unmount();
    // Auch nach einem Neuladen, bei dem gar nichts mehr antwortet.
    status = 502;
    const { result, laden } = await render();
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    expect(result.current.unwetter).toBeNull();
  });

  it('Einsatzort gesetzt: Die Antwort „kein Ort“ gilt nicht mehr, sofort wird neu gefragt', async () => {
    warnungen = { zustand: 'kein_ort' };
    const { result, laden, verlege } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    await ruhe();
    abrufe = 0;
    isHaengend = true;
    await verlege(SPAETER);
    await waitFor(() => expect(result.current.warnstand).toBe('laedt'));
    await waitFor(() => expect(abrufe).toBe(1));
    // Die Route scheitert: Für den neuen Ort hat nie jemand geantwortet.
    isHaengend = false;
    status = 502;
    await laden();
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    status = 200;
    ortSeit = SPAETER;
    warnungen = lage(gewitter());
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    expect(result.current.unwetter).not.toBeNull();
  });

  it('Einsatzort verlegt: Bis zur Antwort lädt der Stand, das Gemerkte steht noch da', async () => {
    warnungen = lage(gewitter());
    const { result, verlege } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    isHaengend = true;
    await verlege(SPAETER);
    await waitFor(() => expect(result.current.warnstand).toBe('laedt'));
    expect(result.current.unwetter).not.toBeNull();
  });

  it('Einsatzort verlegt, die Route scheitert: Die Warnungen des alten Orts zählen nicht mehr', async () => {
    warnungen = lage(gewitter());
    const { result, laden, verlege } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    status = 502;
    await verlege(SPAETER);
    await laden();
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    expect(result.current.unwetter).toBeNull();
  });

  it('eine Antwort von vor der Verlegung fragt einmal nach, nicht ohne Ende', async () => {
    warnungen = lage();
    const { result, verlege } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    await ruhe();
    abrufe = 0;
    // Der Server hinkt hinter dem Einsatzkopf her.
    await verlege(SPAETER);
    await ruhe();
    expect(abrufe).toBe(1);
    expect(result.current.warnstand).toBe('laedt');
  });

  it('ein Einsatzkopf von vor der Verlegung macht die jüngere Antwort nicht alt', async () => {
    warnungen = lage(gewitter());
    ortSeit = SPAETER;
    const { result, verlege } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    await ruhe();
    abrufe = 0;
    await verlege(FRUEHER);
    await ruhe();
    expect(result.current.warnstand).toBe('bekannt');
    expect(result.current.unwetter).not.toBeNull();
    expect(abrufe).toBe(0);
  });

  it('eine Ortsmarke von früher im Browser stört nicht und ist nach dem Laden weg', async () => {
    warnungen = lage(gewitter());
    localStorage.setItem(
      'lifeline-unwetter-gemeldet:31:7',
      JSON.stringify({
        [PAAR]: {
          stufe: 'schwer',
          gesehenAt: Date.now(),
          gerufenUm: 1000,
          quittiertUm: 2000,
          warnungen: [{ ereignis: 'SCHWERES GEWITTER', ende: um(STUNDE), ort: 'marke-7986' }],
        },
      }),
    );
    const { result } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    expect(result.current.unwetter).toMatchObject({ isGesehen: true, gesehenUm: 2000 });
    // Mit Buchstaben: Die Ziffern allein stehen am 30.12.2026 auch in `Date.now()` (1798 6…).
    expect(JSON.stringify({ ...localStorage })).not.toContain('marke-7986');
  });

  it('nie geladen: Der erste Fehlversuch heißt „lädt“, erst der zweite „unbekannt“', async () => {
    let scheitere = () => {};
    const isAngemeldet = new Promise<void>((ja) => (scheitere = ja));
    let abrufe = 0;
    server.use(
      http.get('/api/incidents/7/weather', async () => {
        abrufe += 1;
        // Erst mit der Anmeldung: Sie fragt sonst nach dem Fehlschlag gleich noch einmal.
        await isAngemeldet;
        return HttpResponse.json({ error: 'x' }, { status: 502 });
      }),
    );
    const { result, laden } = await render();
    scheitere();
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(abrufe).toBe(1);
    expect(result.current.warnstand).toBe('laedt');
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
  });

  it('vorzeitig aufgehoben kommt sie auch bei einem späteren Ausfall nicht wieder', async () => {
    warnungen = lage(gewitter());
    const { result, laden } = await render();
    await waitFor(() => expect(result.current.unwetter).not.toBeNull());
    warnungen = lage();
    await laden();
    await waitFor(() => expect(result.current.unwetter).toBeNull());
    warnungen = { zustand: 'ausfall' };
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    expect(result.current.unwetter).toBeNull();
  });

  it('ein Gerät ohne Gemerktes sagt bei Ausfall „unbekannt“, nie „keines“', async () => {
    warnungen = { zustand: 'ausfall' };
    const { result } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    expect(result.current.unwetter).toBeNull();
  });

  it('ein einzelner Fehlversuch blitzt nicht auf, der zweite zählt, ein Erfolg hebt ihn auf', async () => {
    warnungen = lage(gewitter());
    const { result, laden } = await render();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
    status = 502;
    await laden();
    await act(() => new Promise((r) => setTimeout(r)));
    expect(result.current.warnstand).toBe('bekannt');
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('unbekannt'));
    expect(result.current.unwetter).not.toBeNull();
    status = 200;
    await laden();
    await waitFor(() => expect(result.current.warnstand).toBe('bekannt'));
  });

  it('was nie gerufen hat, gilt nicht als ungesehen und nennt keine Zeit dafür', async () => {
    warnungen = lage(gewitter());
    speichereGedaechtnis(31, 7, { [PAAR]: { stufe: 'schwer', gesehenAt: Date.now() } });
    const { result } = await render();
    await waitFor(() => expect(result.current.unwetter?.isGesehen).toBe(true));
    expect(result.current.unwetter?.gesehenUm).toBeUndefined();
  });

  it('wird das Modul entzogen, geht das Gemerkte, „gesehen“ bleibt', async () => {
    const gemerkt = {
      stufe: 'schwer' as const,
      gesehenAt: Date.now(),
      gerufenUm: 1,
      quittiertUm: 2,
    };
    const warnung = { ereignis: 'SCHWERES GEWITTER', ende: um(STUNDE) };
    speichereGedaechtnis(31, 7, {
      [PAAR]: { ...gemerkt, ortSeit: FRUEHER, warnungen: [warnung] },
    });
    await render(freigabenFixture({ 'wetter-pegel': { sichtbar: false, zugriff: false } }));
    await waitFor(() => expect(ladeGedaechtnis(31, 7)).toEqual({ [PAAR]: gemerkt }));
  });

  it('ohne Freigabe des Moduls fragt und zeigt es nichts', async () => {
    warnungen = lage(gewitter());
    const { result } = await render(
      freigabenFixture({ 'wetter-pegel': { sichtbar: false, zugriff: false } }),
    );
    expect(result.current.unwetter).toBeNull();
    // Für dieses Konto gibt es keine Warnungen; daran ist nichts unbekannt.
    expect(result.current.warnstand).toBe('bekannt');
  });
});

describe('„Gesehen“ im Gedächtnis', () => {
  it('ein neuer Ruf ist wieder ungesehen, der alte Eintrag behält seine Zeiten', () => {
    speichereGedaechtnis(31, 7, { [PAAR]: { stufe: 'schwer', gesehenAt: 1, gerufenUm: 1000 } });
    markUnwetterGesehen(31, 7);
    expect(ladeGedaechtnis(31, 7)[PAAR]).toMatchObject({
      gerufenUm: 1000,
      quittiertUm: expect.any(Number),
    });
    expect(ladeGedaechtnis(32, 7)).toEqual({});
  });
});

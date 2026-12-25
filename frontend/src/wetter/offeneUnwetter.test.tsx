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
let ortMarke: string;
const lage = (...daten: object[]) => ({ zustand: 'ok', abgerufen_at: um(-60_000), daten });

beforeEach(() => {
  localStorage.clear();
  status = 200;
  ortMarke = 'a1b2';
  server.use(
    meHandler(benutzerFixture({ id: 31 })),
    http.get('/api/incidents/7/settings', () => HttpResponse.json({})),
    http.get('/api/incidents/7/weather', () =>
      status === 200
        ? HttpResponse.json({
            ort: { name: 'Hann. Münden' },
            ort_marke: ortMarke,
            warnungen,
            vorhersage: { zustand: 'ausfall' },
          })
        : HttpResponse.json({ error: 'x' }, { status }),
    ),
  );
});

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
  return { result, rerender, unmount, laden };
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
    ortMarke = 'c3d4';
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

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
const lage = (...daten: object[]) => ({ zustand: 'ok', abgerufen_at: um(-60_000), daten });

beforeEach(() => {
  localStorage.clear();
  server.use(
    meHandler(benutzerFixture({ id: 31 })),
    http.get('/api/incidents/7/weather', () =>
      HttpResponse.json({
        ort: { name: 'Hann. Münden' },
        warnungen,
        vorhersage: { zustand: 'ausfall' },
      }),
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
  const { result, rerender } = renderHook(
    ({ jetzt }) => ({
      unwetter: useOffenesUnwetter(7, freigaben, jetzt),
      benutzer: useAuth().benutzer,
    }),
    { wrapper, initialProps: { jetzt: Date.now() } },
  );
  await waitFor(() => expect(result.current.benutzer).not.toBeNull());
  const laden = () => act(() => client.refetchQueries({ queryKey: einsatzKeys.wetter(7) }));
  return { result, rerender, laden };
}

describe('Das offene Unwetter', () => {
  it('steht mit der Warnung da und endet erst mit ihr, nicht mit „Gesehen“', async () => {
    warnungen = lage(gewitter(), gewitter({ stufe: 'maessig', ereignis: 'STURMBÖEN' }));
    speichereGedaechtnis(31, 7, { [PAAR]: { stufe: 'schwer', gesehenAt: 1, gerufenUm: 1000 } });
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
    await waitFor(() => expect(result.current.unwetter).not.toBeNull());
    for (warnungen of [{ zustand: 'ausfall' }, { ...lage(), abgerufen_at: um(-7 * STUNDE) }]) {
      await laden();
      await act(() => new Promise((r) => setTimeout(r)));
      expect(result.current.unwetter?.text).toContain('Schweres Gewitter');
    }
    warnungen = { zustand: 'kein_ort' };
    await laden();
    await waitFor(() => expect(result.current.unwetter).toBeNull());
  });

  it('was nie gerufen hat, gilt nicht als ungesehen und nennt keine Zeit dafür', async () => {
    warnungen = lage(gewitter());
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

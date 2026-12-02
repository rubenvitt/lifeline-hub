import { describe, expect, it } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { server } from '../../test/server';
import { freigabenFixture } from '../../test/fixtures';
import { neuerQueryClient } from '../../test/utils';
import { einsatzKeys } from '../../api/queryKeys';
import { useUhsPersonen } from './useUhsPersonen';

/**
 * Die Personen der UHS-Seiten (LLH-2247): nur mit Freigabe des Moduls Personen. Ohne sie fragt
 * keine Stelle `/persons` ab — sonst stünde ein 403 in der Konsole.
 */
function personenServer(freigaben = freigabenFixture()) {
  const abrufe: string[] = [];
  server.use(
    http.get('/api/incidents/1/module-access', () => HttpResponse.json(freigaben)),
    http.get('/api/incidents/1/persons', () => {
      abrufe.push('persons');
      return HttpResponse.json([{ id: 10, registrier_nr: 7, name: 'Müller' }]);
    }),
  );
  return abrufe;
}

function rendere(einsatzId = 1) {
  const client = neuerQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, ...renderHook(() => useUhsPersonen(einsatzId), { wrapper }) };
}

describe('useUhsPersonen (LLH-2247)', () => {
  it('mit Freigabe Personen: lädt die Personen', async () => {
    const abrufe = personenServer();
    const { result } = rendere();
    await waitFor(() => expect(result.current.zustand).toBe('daten'));
    expect(result.current.personen.map((p) => p.id)).toEqual([10]);
    expect(abrufe).toEqual(['persons']);
  });

  it('ohne Freigabe Personen: kein Abruf, Zustand „gesperrt“, keine Personen', async () => {
    const abrufe = personenServer(freigabenFixture({ personen: { zugriff: false } }));
    const { result, client } = rendere();
    await waitFor(() => expect(result.current.zustand).toBe('gesperrt'));
    // Ein Tick nach den Freigaben: ein Abruf, den nur die Freigabe aufhält, hätte begonnen.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(client.getQueryState(einsatzKeys.personen(1))?.fetchStatus ?? 'idle').toBe('idle');
    expect(abrufe).toEqual([]);
    expect(result.current.personen).toEqual([]);
  });

  it('solange die Freigaben laden: kein Abruf, Zustand „laden“', async () => {
    const abrufe: string[] = [];
    server.use(
      http.get('/api/incidents/1/module-access', async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
      http.get('/api/incidents/1/persons', () => {
        abrufe.push('persons');
        return HttpResponse.json([]);
      }),
    );
    const { result } = rendere();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(result.current.zustand).toBe('laden');
    expect(abrufe).toEqual([]);
  });

  it('gescheiterte Freigaben: Zustand „fehler“ statt ewigem Laden', async () => {
    server.use(
      http.get('/api/incidents/1/module-access', () =>
        HttpResponse.json({ error: 'x' }, { status: 500 }),
      ),
    );
    const { result } = rendere();
    await waitFor(() => expect(result.current.zustand).toBe('fehler'));
  });
});

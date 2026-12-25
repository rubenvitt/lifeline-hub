import { useQuery } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { apiGet } from '../api/client';
import { einsatzKeys } from '../api/queryKeys';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import EinsatzSeite from './EinsatzSeite';
import { SeitenStandVeraltet, StandVeraltetHinweis } from './SeitenZustand';

const PFAD = '/api/incidents/7/persons';
const VERALTET = /Stand womöglich veraltet/;

const DECKT = [einsatzKeys.personen(7)];

/** Eine Seite ohne eigenen Hinweis; `eigener` ist der Hinweis, den eine Seite selbst zeigt. */
function Seite({ eigener }: { eigener?: ReactNode }) {
  const q = useQuery({ queryKey: einsatzKeys.personen(7), queryFn: () => apiGet<string[]>(PFAD) });
  return (
    <EinsatzSeite titel="Probe">
      {q.isError && eigener}
      <p>{q.data?.join(', ') ?? 'ohne Stand'}</p>
    </EinsatzSeite>
  );
}

async function geladen(eigener?: ReactNode) {
  server.use(http.get(PFAD, () => HttpResponse.json(['alter Stand'])));
  const { client } = renderMitProviders(<Seite eigener={eigener} />);
  await screen.findByText('alter Stand');
  const abrufen = (antwort: () => Response) => {
    server.use(http.get(PFAD, antwort));
    return act(() => client.refetchQueries({ queryKey: einsatzKeys.personen(7) }));
  };
  return { abrufen };
}

describe('Hinweis über altem Stand', () => {
  it.each([
    ['ohne Verbindung', () => HttpResponse.error()],
    ['am Gateway', () => new HttpResponse('<html>', { status: 502 })],
  ])(
    'scheitert ein Abruf der Seite %s, sagt der Seitenkopf es über dem alten Stand',
    async (_fall, antwort) => {
      const { abrufen } = await geladen();
      expect(screen.queryByText(VERALTET)).toBeNull();
      await abrufen(antwort);
      expect(await screen.findByText(VERALTET)).toBeVisible();
      expect(screen.getByText('alter Stand')).toBeVisible();

      server.use(http.get(PFAD, () => HttpResponse.json(['neuer Stand'])));
      await userEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
      expect(await screen.findByText('neuer Stand')).toBeVisible();
      await waitFor(() => expect(screen.queryByText(VERALTET)).toBeNull());
    },
  );

  it.each([
    ['Balken', <SeitenStandVeraltet key="b" deckt={DECKT} onWiederholen={() => {}} />],
    ['Standzeile', <StandVeraltetHinweis key="s" deckt={DECKT} onWiederholen={() => {}} />],
  ])('zeigt die Seite selbst einen Hinweis (%s), steht er nur einmal da', async (_f, eigener) => {
    const { abrufen } = await geladen(eigener);
    await abrufen(() => HttpResponse.error());
    expect(await screen.findAllByText(VERALTET)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Erneut abrufen' })).toHaveLength(1);
  });

  it('deckt der eigene Hinweis eine andere Abfrage, spricht der Kopf für die übrige', async () => {
    const { abrufen } = await geladen(
      <SeitenStandVeraltet deckt={[einsatzKeys.tiere(7)]} onWiederholen={() => {}} />,
    );
    await abrufen(() => HttpResponse.error());
    expect(await screen.findAllByText(VERALTET)).toHaveLength(2);

    // Der Knopf im Kopf holt, was der eigene Hinweis nicht deckt.
    server.use(http.get(PFAD, () => HttpResponse.json(['neuer Stand'])));
    await userEvent.click(screen.getAllByRole('button', { name: 'Erneut abrufen' })[0]);
    expect(await screen.findByText('neuer Stand')).toBeVisible();
  });

  it('nach einer Ablehnung des Servers steht kein „Stand veraltet“', async () => {
    const { abrufen } = await geladen();
    await abrufen(() => HttpResponse.json({ error: 'kaputt' }, { status: 500 }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(VERALTET)).toBeNull();
  });
});

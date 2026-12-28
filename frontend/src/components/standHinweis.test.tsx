import { useQuery, type QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { apiGet } from '../api/client';
import { erzeugeQueryClient } from '../api/queryClient';
import { einsatzKeys } from '../api/queryKeys';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { FRAME_QUERY } from '../api/frameQuery';
import EinsatzSeite from './EinsatzSeite';
import { SeitenStandVeraltet, StandVeraltetHinweis } from './SeitenZustand';

const PFAD = '/api/incidents/7/persons';
const VERALTET = /Stand womöglich veraltet/;
const SERVER = /Server antwortet nicht richtig/;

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
  return { abrufen, client };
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
    await abrufen(() => HttpResponse.json({ error: 'nein' }, { status: 403 }));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText(VERALTET)).toBeNull();
    expect(screen.queryByText(SERVER)).toBeNull();
  });

  // LLH-2673: Der Server antwortet, aber nicht mit den Daten. Der Stand bleibt, der Kopf sagt es
  // und nennt ihn, denn der Datenstand sagt hier nicht „offline“.
  it.each([
    ['500', () => HttpResponse.json({ error: 'kaputt' }, { status: 500 })],
    ['eigene 503 bei Überlast', () => HttpResponse.json({ error: 'überlastet' }, { status: 503 })],
  ])('nach %s steht „Server antwortet nicht richtig“ mit dem Stand', async (_fall, antwort) => {
    const { abrufen, client } = await geladen();
    const stand = client.getQueryState(einsatzKeys.personen(7))?.dataUpdatedAt;
    await abrufen(antwort);
    const hinweis = await screen.findByText(SERVER);
    expect(screen.getByText('alter Stand')).toBeVisible();
    expect(screen.queryByText(VERALTET)).toBeNull();
    const zeit = hinweis.closest('[data-lfh="stand-server"]')?.querySelector('[data-stand]');
    expect(zeit?.getAttribute('data-stand')).toBe(String(stand));
    expect(zeit?.textContent).toMatch(/^Stand \d{4}$/);

    server.use(http.get(PFAD, () => HttpResponse.json(['neuer Stand'])));
    await userEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
    expect(await screen.findByText('neuer Stand')).toBeVisible();
    await waitFor(() => expect(screen.queryByText(SERVER)).toBeNull());
  });
});

// Rahmenabfragen laden auf jeder Seite, auch im Takt (Wetter): Ein einzelner Fehlversuch sagt über
// die gezeigte Seite nichts und ließe überall einen Balken aufblitzen.
describe('Abfrage, die nur der Rahmen hält', () => {
  const RAHMEN_PFAD = '/api/incidents/7/weather';
  const abfrage = {
    queryKey: einsatzKeys.wetter(7),
    queryFn: () => apiGet<string[]>(RAHMEN_PFAD),
  };
  function Rahmen({ children }: { children: ReactNode }) {
    const q = useQuery({ ...abfrage, ...FRAME_QUERY });
    return (
      <>
        <p>{q.data?.join(', ') ?? 'ohne Stand'}</p>
        {children}
      </>
    );
  }
  function EigeneSeite() {
    useQuery(abfrage);
    return <EinsatzSeite titel="Wetter">Inhalt</EinsatzSeite>;
  }
  const antworte = (antwort: () => Response) => server.use(http.get(RAHMEN_PFAD, antwort));
  const amGateway = () => new HttpResponse('<html>', { status: 502 });

  async function imRahmen(seite: ReactNode, client?: QueryClient) {
    antworte(() => HttpResponse.json(['Stand']));
    const ergebnis = renderMitProviders(<Rahmen>{seite}</Rahmen>, { client });
    await screen.findByText('Stand');
    return () => act(() => ergebnis.client.refetchQueries({ queryKey: abfrage.queryKey }));
  }

  it('der erste Fehlversuch zeigt nichts, der zweite in Folge den Hinweis', async () => {
    const abrufen = await imRahmen(<EinsatzSeite titel="Probe">Inhalt</EinsatzSeite>);
    antworte(amGateway);
    await abrufen();
    expect(screen.queryByText(VERALTET)).toBeNull();
    // Ein Erfolg dazwischen beginnt die Zählung neu.
    antworte(() => HttpResponse.json(['Stand']));
    await abrufen();
    antworte(amGateway);
    await abrufen();
    expect(screen.queryByText(VERALTET)).toBeNull();

    await abrufen();
    expect(await screen.findByText(VERALTET)).toBeVisible();
  });

  it('auf der eigenen Seite der Abfrage steht der Hinweis sofort', async () => {
    const abrufen = await imRahmen(<EigeneSeite />);
    antworte(amGateway);
    await abrufen();
    expect(await screen.findByText(VERALTET)).toBeVisible();
  });

  it('Wiederholungen desselben Abrufs zählen als Versuche', async () => {
    const client = erzeugeQueryClient({ queries: { retry: 1, retryDelay: 0 } });
    const abrufen = await imRahmen(<EinsatzSeite titel="Probe">Inhalt</EinsatzSeite>, client);
    antworte(() => HttpResponse.error());
    await abrufen();
    expect(await screen.findByText(VERALTET)).toBeVisible();
  });
});

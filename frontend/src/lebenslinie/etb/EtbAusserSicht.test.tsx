import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NeuerEintrag } from '../../api/etb';
import { erzeugeQueryClient } from '../../api/queryClient';
import { setzeEtbOrdnung } from '../../etb/ordnungStore';
import {
  queueAblehnen,
  queueEinreihen,
  queueLaden,
  queueLeerenFuerTests,
} from '../../offline/queue';
import { rollGedaechtnisRaeumen } from '../../routing/rollGedaechtnis';
import { server } from '../../test/server';
import { setzeViewportBreite } from '../../test/viewport';
import { eintrag } from './etbFixture';
import { offene, ort, renderSeite, resetStand, stand, texte } from './etbUmgebung';

const user = userEvent.setup();
const quittung = () => screen.getByRole('status', { name: 'Quittung' });
/** Der Weg des eigenen Eintrags auf die Seite: etwas Abgelehntes, erneut gesendet. */
const sende = async (inhalt: string, teil: Partial<NeuerEintrag> = {}) => {
  await queueEinreihen(1, 7, { typ: 'meldung', inhalt, client_id: 'alt', ...teil });
  const [eingereiht] = await queueLaden(1, 7);
  await act(() => queueAblehnen(1, eingereiht, 'Zu früh'));
  await user.click(await screen.findByRole('button', { name: 'Erneut senden' }));
};
const langesBuch = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    eintrag(i + 1, {
      inhalt: `Nr ${i + 1}`,
      ereigniszeit: new Date(Date.UTC(2026, 0, 1, 0, i))
        .toISOString()
        .slice(0, 19)
        .replace('T', ' '),
    }),
  );

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  rollGedaechtnisRaeumen();
  await queueLeerenFuerTests();
  setzeEtbOrdnung('nr');
  setzeViewportBreite(390);
  resetStand();
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  window.scrollBy = vi.fn() as typeof window.scrollBy;
  Element.prototype.scrollIntoView = vi.fn();
});

describe('Der eigene Eintrag, wo man ihn nicht sieht', () => {
  it('außerhalb des Filters nennt ihn die Quittung, „Ansehen“ führt hin', async () => {
    renderSeite('etb?typ=anordnung');
    await screen.findByText('Deich sichern');
    await sende('Pumpe läuft');
    await waitFor(() =>
      expect(quittung()).toHaveTextContent(/^Nr\. 5 eingetragen, .+, außerhalb des Filters$/),
    );
    expect(texte()).not.toContain('Pumpe läuft');
    await user.click(screen.getByRole('button', { name: 'Ansehen' }));
    await waitFor(() => expect(offene()).toEqual(['Pumpe läuft']));
    // Der Sprung räumt sich nach dem Öffnen aus der Adresse.
    await waitFor(() => expect(ort()).toBe('etb'));
    expect(screen.getByRole('button', { name: 'Filter wieder setzen' })).toBeInTheDocument();
  });

  it('„Ansehen“ behauptet nichts, wenn die ungefilterte Liste von vorher noch gehalten ist', async () => {
    const client = erzeugeQueryClient({
      queries: { retry: false, gcTime: 300_000, staleTime: 10_000 },
    });
    renderSeite('etb', { client });
    await screen.findByText('Deich gesichert');
    act(() => stand.geh('/einsaetze/7/etb?typ=anordnung'));
    await waitFor(() => expect(texte()).toEqual(['Deich sichern']));
    await sende('Pumpe läuft');
    await user.click(await screen.findByRole('button', { name: 'Ansehen' }));
    await waitFor(() => expect(offene()).toEqual(['Pumpe läuft']));
    await waitFor(() => expect(ort()).toBe('etb'));
    expect(quittung()).not.toHaveTextContent('Systemeinträge');
  });

  it('gilt auch, wenn die Antwort kommt, bevor der gewählte Filter gezeichnet ist', async () => {
    renderSeite();
    await screen.findByText('Deich gesichert');
    let antworte = () => {};
    stand.haltSenden = new Promise((r) => (antworte = r));
    await sende('Pumpe läuft');
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: /^Filter(:|$)/ }));
    // Solange `act` offen ist, zeichnet React nichts.
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: /^Anordnung/ }));
      antworte();
      await vi.waitFor(() =>
        expect(stand.abrufe).toContainEqual(expect.stringMatching(/typ=anordnung.*limit=1(&|$)/)),
      );
      expect(texte()).toContain('Deich gesichert');
    });
    await waitFor(() => expect(quittung()).toHaveTextContent(/außerhalb des Filters$/));
  });

  it('passt er zum Filter, steht nur die Nummer da', async () => {
    renderSeite('etb?typ=meldung');
    await screen.findByText('Deich gesichert');
    await sende('Pumpe läuft');
    await waitFor(() => expect(quittung()).toHaveTextContent(/^Nr\. 5 eingetragen, [^,]+$/));
    await waitFor(() => expect(screen.queryByText('Erneut senden')).toBeNull());
    expect(texte()).toContain('Pumpe läuft');
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(screen.queryByRole('button', { name: 'Ansehen' })).toBeNull();
  });

  it('antwortet der Server darauf nicht, behauptet sie nichts', async () => {
    renderSeite('etb?typ=anordnung');
    await screen.findByText('Deich sichern');
    let gefragt = false;
    server.use(
      http.get('/api/incidents/7/etb', ({ request }) => {
        if (new URL(request.url).searchParams.get('limit') !== '1') return undefined;
        gefragt = true;
        return HttpResponse.json({ error: 'kaputt' }, { status: 500 });
      }),
    );
    await sende('Pumpe läuft');
    await waitFor(() => expect(gefragt).toBe(true));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(quittung()).toHaveTextContent(/^Nr\. 5 eingetragen, [^,]+$/);
  });

  it('nach Zeit vor dem Geladenen nennt sie ihn auch', async () => {
    setzeEtbOrdnung('zeit');
    stand.buch = langesBuch(500);
    renderSeite();
    await waitFor(() => expect(texte()).toContain('Nr 500'));
    await sende('Nachtrag', { ereigniszeit: '2026-01-01 00:02:30' });
    await waitFor(() =>
      expect(quittung()).toHaveTextContent(/^Nr\. 501 eingetragen, .+, weiter oben$/),
    );
    await user.click(screen.getByRole('button', { name: 'Ansehen' }));
    await waitFor(() => expect(offene()).toEqual(['Nachtrag']), { timeout: 5000 });
  }, 20_000);

  it('liegt das Ende nicht im Fenster, holt die Seite es', async () => {
    stand.buch = langesBuch(700);
    renderSeite('etb?eintrag=20');
    await waitFor(() => expect(offene()).toEqual(['Nr 20']), { timeout: 8000 });
    expect(texte()).not.toContain('Nr 700');
    await sende('Von mir');
    await waitFor(() => expect(screen.queryByText('Erneut senden')).toBeNull());
    await waitFor(() => expect(texte()).toContain('Von mir'), { timeout: 5000 });
    expect(within(quittung()).queryByText(/außerhalb|weiter/)).toBeNull();
  }, 20_000);

  it('steht er nicht in der Ansicht, reißt sie niemanden von seiner Stelle', async () => {
    stand.buch = langesBuch(700).map((e) => ({ ...e, typ: 'anordnung' as const }));
    renderSeite('etb?typ=anordnung&eintrag=20');
    await waitFor(() => expect(offene()).toEqual(['Nr 20']), { timeout: 8000 });
    await sende('Von mir');
    await waitFor(() => expect(quittung()).toHaveTextContent(/außerhalb des Filters$/));
    expect(offene()).toEqual(['Nr 20']);
    expect(texte()).not.toContain('Nr 700');
  }, 20_000);
});

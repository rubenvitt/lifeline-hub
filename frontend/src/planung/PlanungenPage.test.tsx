import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { globalKeys } from '../api/queryKeys';
import type { PlanungListeneintrag } from '../api/types';
import { meHandler, server } from '../test/server';
import { renderMitProviders, setzeOnline } from '../test/utils';
import { adminFixture } from '../test/fixtures';
import PlanungenPage, { loeschHinweisTag } from './PlanungenPage';

/** Liste der Planungen (LLH-1586, Spec `vorplanung`). */

const JETZT = new Date('2027-06-01T10:00:00Z');

const eintrag = (
  e: Partial<PlanungListeneintrag> & { id: number; bezeichnung: string },
): PlanungListeneintrag => ({
  einsatzart: 'sanitaetsdienst',
  von: '2027-06-12 06:00:00',
  bis: '2027-06-12 20:00:00',
  posten_anzahl: 2,
  bloecke_anzahl: 3,
  loeschung_at: '2027-09-10 20:00:00',
  ...e,
});

const LISTE: PlanungListeneintrag[] = [
  eintrag({
    id: 5,
    bezeichnung: 'Stadtfest',
    ort: 'Marktplatz',
    kennzahlen: { soll: 12, ist: 9, offen: 3, konflikte: 1 },
  }),
  // Alt und bald gelöscht: ohne Kennzahlen, mit Löschtag.
  eintrag({
    id: 6,
    bezeichnung: 'Frühjahrsmarkt',
    von: '2027-03-01 08:00:00',
    bis: '2027-03-01 18:00:00',
    loeschung_at: '2027-06-08 18:00:00',
  }),
];

function setup(liste = LISTE) {
  server.use(
    meHandler(adminFixture()),
    http.get('/api/plans', () => HttpResponse.json(liste)),
  );
  return renderMitProviders(
    <Routes>
      <Route path="/planungen" element={<PlanungenPage />} />
      <Route path="/planungen/:planungId" element={<div>Planung geöffnet</div>} />
    </Routes>,
    { route: '/planungen', datenRouter: true },
  );
}

const zeile = (text: string) => screen.getByText(text).closest('tr')!;

describe('PlanungenPage (LLH-1586)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(JETZT);
  });
  afterEach(() => vi.useRealTimers());

  it('listet Planungen mit Ort und Kennzahlen; ältere ohne Kennzahlen mit Strich', async () => {
    setup();
    await screen.findByText('Stadtfest');
    const stadtfest = within(zeile('Stadtfest'));
    expect(stadtfest.getByText('Marktplatz')).toBeInTheDocument();
    for (const zahl of ['12', '9', '3', '1']) expect(stadtfest.getByText(zahl)).toBeInTheDocument();
    expect(within(zeile('Frühjahrsmarkt')).getAllByText('—').length).toBeGreaterThanOrEqual(4);
  });

  it('Zeitraum: Beginn immer mit Monat und Jahr, das Ende über die Monatsgrenze auch (LLH-2425, LLH-2470)', async () => {
    setup([
      ...LISTE,
      eintrag({
        id: 7,
        bezeichnung: 'Gartenschau',
        von: '2027-06-01 06:00:00',
        bis: '2027-07-01 06:00:00',
      }),
    ]);
    await screen.findByText('Gartenschau');
    // Ohne Monat stünde die Gartenschau als „010800–010800“ da.
    expect(within(zeile('Gartenschau')).getByText(/^01\d{4}jun27–01\d{4}jul27$/)).toBeVisible();
    expect(within(zeile('Stadtfest')).getByText(/^12\d{4}jun27–12\d{4}$/)).toBeVisible();
  });

  it('nennt 14 Tage vor dem Löschen den Tag, sonst nicht', async () => {
    setup();
    await screen.findByText('Stadtfest');
    expect(within(zeile('Frühjahrsmarkt')).getByText(/^wird am .* gelöscht$/)).toBeInTheDocument();
    expect(within(zeile('Stadtfest')).queryByText(/gelöscht/)).toBeNull();
    const jetzt = JETZT.valueOf();
    expect(loeschHinweisTag('2027-06-15 10:00:00', jetzt)).not.toBeNull();
    expect(loeschHinweisTag('2027-06-15 10:05:00', jetzt)).toBeNull();
  });

  it('Anlegen schickt Bezeichnung und Zeitraum und öffnet die neue Planung', async () => {
    let body: unknown;
    server.use(
      http.post('/api/plans', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(
          {
            kopf: { id: 7 },
            posten: [],
            bloecke: [],
            helfer: [],
            kennzahlen: { soll: 0, ist: 0, offen: 0, konflikte: 0 },
          },
          { status: 201 },
        );
      }),
    );
    setup([]);
    expect(await screen.findByText('Noch keine Planungen')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Planung anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Planung anlegen' });
    expect(within(dialog).getByText('Sanitätsdienst (Vorgabe)')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), ' Stadtfest ');
    await userEvent.type(within(dialog).getByPlaceholderText('Beginn'), '12.06.27 08:00');
    await userEvent.type(within(dialog).getByPlaceholderText('Ende'), '13.06.27 02:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(body).toEqual({
        bezeichnung: 'Stadtfest',
        von: '2027-06-12 06:00:00',
        bis: '2027-06-13 00:00:00',
      }),
    );
    expect(await screen.findByText('Planung geöffnet')).toBeInTheDocument();
  });

  it('ein Zeitraum über 14 Tage fragt einmal nach und legt beim zweiten Druck an (LLH-2425)', async () => {
    let body: unknown;
    const post = vi.fn();
    server.use(
      http.post('/api/plans', async ({ request }) => {
        post();
        body = await request.json();
        return HttpResponse.json(
          {
            kopf: { id: 7 },
            posten: [],
            bloecke: [],
            helfer: [],
            kennzahlen: { soll: 0, ist: 0, offen: 0, konflikte: 0 },
          },
          { status: 201 },
        );
      }),
    );
    setup([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Planung anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Planung anlegen' });
    await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), 'Zeltlager');
    await userEvent.type(within(dialog).getByPlaceholderText('Beginn'), '01.06.27 08:00');
    await userEvent.type(within(dialog).getByPlaceholderText('Ende'), '20.06.27 08:00');
    // Die Zeiteingabe meldet ihren Wert beim Verlassen des Felds; dann steht der Grund da.
    await userEvent.tab();
    const hinweis = await waitFor(() => {
      const h = dialog.querySelector('[data-ungewoehnlich]');
      expect(h).toHaveTextContent('umfasst 19 Tage, üblich sind höchstens 14');
      return h as HTMLElement;
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    const trotzdem = await within(dialog).findByRole('button', { name: 'Trotzdem anlegen' });
    expect(post).not.toHaveBeenCalled();
    expect(trotzdem.getAttribute('aria-describedby')).toContain(hinweis.id);
    await userEvent.click(trotzdem);
    await waitFor(() =>
      expect(body).toEqual({
        bezeichnung: 'Zeltlager',
        von: '2027-06-01 06:00:00',
        bis: '2027-06-20 06:00:00',
      }),
    );
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('ein Zeitraum über 366 Tage wird abgewiesen, bevor er hinausgeht (LLH-2425)', async () => {
    const post = vi.fn();
    server.use(
      http.post('/api/plans', () => {
        post();
        return HttpResponse.json({}, { status: 500 });
      }),
    );
    setup([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Planung anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Planung anlegen' });
    await userEvent.type(within(dialog).getByLabelText('Bezeichnung'), 'Zu lang');
    await userEvent.type(within(dialog).getByPlaceholderText('Beginn'), '01.06.27 08:00');
    await userEvent.type(within(dialog).getByPlaceholderText('Ende'), '05.06.28 08:00');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    expect((await within(dialog).findAllByText('Höchstens 366 Tage')).length).toBeGreaterThan(0);
    expect(dialog.querySelector('[data-ungewoehnlich]')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Trotzdem anlegen' })).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('PlanungenPage — ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  afterEach(() => setzeOnline(true));

  it('Kaltstart ohne Netz: Ladefehler mit erneutem Abruf statt „Noch keine Planungen“', async () => {
    setzeOnline(false);
    setup([]);
    expect(await screen.findByText('Planungen konnten nicht geladen werden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.queryByText('Noch keine Planungen')).toBeNull();
  });

  it('alter Stand nach gescheitertem Nachladen: Liste bleibt, darüber der Hinweis', async () => {
    const { client } = setup();
    await screen.findByText('Stadtfest');
    server.use(http.get('/api/plans', () => HttpResponse.error()));
    await client.invalidateQueries({ queryKey: globalKeys.planungen() });
    expect(await screen.findByText(/Stand womöglich veraltet/)).toBeInTheDocument();
    expect(screen.getByText('Stadtfest')).toBeInTheDocument();

    server.use(http.get('/api/plans', () => HttpResponse.json(LISTE)));
    await userEvent.click(screen.getByRole('button', { name: 'Erneut abrufen' }));
    await waitFor(() => expect(screen.queryByText(/Stand womöglich veraltet/)).toBeNull());
  });
});

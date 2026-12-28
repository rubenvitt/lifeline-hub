import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { checkSchreibweg } from './akteFaelle';
import {
  akte,
  API,
  clearStand,
  druecke,
  knopf,
  note,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './akteUmgebung';

/** Eine unangemeldet eingetroffene Einheit übernehmen oder abweisen. */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

beforeEach(() => {
  localStorage.clear();
  resetStand();
  server.use(
    http.post(`${API}/units/:eid/take-over`, async ({ request, params }) => {
      await note(request);
      const eid = Number(params.eid);
      stand.einheiten = stand.einheiten.map((e) =>
        e.id === eid ? { ...e, nicht_uebernommen_seit: null } : e,
      );
      return HttpResponse.json(stand.einheiten.find((e) => e.id === eid));
    }),
    http.post(`${API}/units/:eid/reject`, async ({ request, params }) => {
      await note(request);
      const weg = stand.einheiten.find((e) => e.id === Number(params.eid))!;
      stand.einheiten = stand.einheiten.filter((e) => e !== weg);
      stand.aufgeloeste = [{ ...weg, aufgeloest_at: '2026-01-01 18:22:00' }];
      return new HttpResponse(null, { status: 204 });
    }),
  );
});
afterEach(clearStand);

const vorher = () => {
  stand.einheiten = stand.einheiten.map((e) =>
    e.id === 1 ? { ...e, nicht_uebernommen_seit: '2026-01-01 14:00:00' } : e,
  );
};
const weiseAb = async (a: HTMLElement) => {
  // Nach einer Ablehnung steht die Frage noch da.
  if (!within(a).queryByText('San-Zug abweisen?')) await druecke('San-Zug abweisen', a);
  await within(a).findByText('San-Zug abweisen?');
  await userEvent.click(within(a).getByRole('button', { name: 'San-Zug abweisen' }));
};

checkSchreibweg('Übernehmen', {
  vorher,
  taste: 'Übernehmen',
  sendeTaste: 'Übernehmen',
  tu: (a) => druecke('Übernehmen', a),
  sendet: ['POST units/1/take-over', {}],
  imRahmen: 'San-Zug nicht übernommen',
  fokus: 'Verschieben',
  gelungen: async () => {
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug übernommen'));
    await waitFor(async () => expect(await akte()).not.toHaveTextContent('noch nicht übernommen'));
  },
});

checkSchreibweg('Abweisen', {
  vorher,
  taste: 'San-Zug abweisen',
  sendeTaste: 'San-Zug abweisen',
  tu: weiseAb,
  sendet: ['POST units/1/reject', null],
  imRahmen: 'San-Zug nicht abgewiesen',
  gelungen: async () => {
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug abgewiesen'));
    await within(await akte()).findByText(/^Aufgelöst um/);
  },
});

describe('Eine nicht übernommene Einheit', () => {
  it('hat „Übernehmen“ als einzige Haupttaste, „Rückmeldung eintragen“ steht ruhig daneben', async () => {
    vorher();
    renderSeite();
    await knopf('Übernehmen');
    expect([...document.querySelectorAll('.ll-taste-haupt')].map((e) => e.textContent)).toEqual([
      'Übernehmen',
    ]);
    expect(await knopf('Rückmeldung eintragen')).toBeVisible();
    expect(await akte()).toHaveTextContent('noch nicht übernommen');
  });

  it('sagt vor dem Übernehmen, dass es nicht zurückgeht', async () => {
    vorher();
    renderSeite();
    const fuss = (await knopf('Übernehmen')).closest('.ll-akte-fuss');
    expect(fuss).toHaveTextContent('Übernehmen: Lässt sich nicht zurücknehmen.');
    await druecke('Übernehmen');
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug übernommen'));
    await waitFor(async () =>
      expect(await akte()).not.toHaveTextContent('Lässt sich nicht zurücknehmen.'),
    );
  });

  it('nennt vor dem Abweisen, wer entlassen wird, und dass es nicht zurückgeht', async () => {
    vorher();
    renderSeite();
    await druecke('San-Zug abweisen');
    expect(await within(await akte()).findByRole('alert')).toHaveTextContent(
      'San-Zug abweisen? Verlässt den Bereitstellungsraum und wird aufgelöst. ' +
        'Entlassen werden Musterstadt 83-1, Musterstadt 83-2. Lässt sich nicht zurücknehmen.',
    );
  });

  it('lässt sich ohne Schreibrecht für Fahrzeuge nicht abweisen, wohl aber übernehmen', async () => {
    vorher();
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: stand.einsatz.meine_rechte!.filter((r) => r !== 'module:fahrzeuge:write'),
    };
    renderSeite();
    await knopf('Übernehmen');
    expect(within(await akte()).queryByRole('button', { name: /abweisen/ })).toBeNull();
  });

  it('hat ein anderer sie schon übernommen, steht das da und kein Fehler', async () => {
    vorher();
    renderSeite();
    await knopf('Übernehmen');
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1 ? { ...e, nicht_uebernommen_seit: null } : e,
    );
    server.use(
      http.post(`${API}/units/1/take-over`, () =>
        HttpResponse.json({ error: 'Einheit wartet nicht auf Übernahme' }, { status: 422 }),
      ),
    );
    await druecke('Übernehmen');
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug war schon übernommen'));
    expect(within(await akte()).queryByRole('button', { name: 'Übernehmen' })).toBeNull();
    expect(within(await akte()).queryByRole('alert')).toBeNull();
  });
});

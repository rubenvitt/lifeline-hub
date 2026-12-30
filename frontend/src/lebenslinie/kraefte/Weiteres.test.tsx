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
  fahrzeug,
  klappe,
  knopf,
  note,
  posten,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './akteUmgebung';
import { person } from './kraefteFixture';

/** Was die Akte nicht selbst kann, und wie eine Einheit endet. */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const LEER = () => new HttpResponse(null, { status: 204 });
const aendere = (teil: object) => {
  stand.einheiten = stand.einheiten.map((e) => (e.id === 1 ? { ...e, ...teil } : e));
};

beforeEach(() => {
  localStorage.clear();
  resetStand();
  server.use(
    http.delete(`${API}/units/:eid`, async ({ request, params }) => {
      await note(request);
      const weg = stand.einheiten.find((e) => e.id === Number(params.eid))!;
      stand.einheiten = stand.einheiten.filter((e) => e !== weg);
      stand.aufgeloeste = [{ ...weg, aufgeloest_at: '2026-01-01 18:22:00' }];
      return LEER();
    }),
    http.post(`${API}/units/:eid/annul`, async ({ request, params }) => {
      await note(request);
      stand.einheiten = stand.einheiten.filter((e) => e.id !== Number(params.eid));
      return LEER();
    }),
    http.post(`${API}/units/:eid/annul-takeover`, async ({ request }) => {
      await note(request);
      aendere({ nachforderung_id: null });
      return HttpResponse.json({ id: 12 });
    }),
  );
});
afterEach(clearStand);

const weiteres = async (a: HTMLElement) => {
  await klappe('Weiteres', a);
};
const bestaetige = (taste: string, frage: string) => async (a: HTMLElement) => {
  // Nach einer Ablehnung steht die Frage noch da.
  if (!within(a).queryByText(frage)) await druecke(taste, a);
  await within(a).findByText(frage);
  await userEvent.click(within(a).getByRole('button', { name: taste }));
};

checkSchreibweg('Auflösen', {
  open: weiteres,
  taste: 'San-Zug auflösen',
  sendeTaste: 'San-Zug auflösen',
  tu: bestaetige('San-Zug auflösen', 'San-Zug auflösen?'),
  sendet: ['DELETE units/1', null],
  imRahmen: 'San-Zug nicht aufgelöst',
  gelungen: async () => {
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug aufgelöst'));
    await within(await akte()).findByText(/^Aufgelöst um/);
  },
});

checkSchreibweg('Stornieren', {
  open: weiteres,
  taste: 'San-Zug stornieren',
  sendeTaste: 'San-Zug stornieren',
  tu: bestaetige('San-Zug stornieren', 'San-Zug stornieren?'),
  sendet: ['POST units/1/annul', null],
  imRahmen: 'San-Zug nicht storniert',
  gelungen: async () => {
    await waitFor(() => expect(quittung()).toHaveTextContent('San-Zug storniert'));
    await waitFor(() =>
      expect(document.body).toHaveTextContent('Diese Einheit gibt es nicht mehr.'),
    );
  },
});

checkSchreibweg('Übernahme stornieren', {
  vorher: () => aendere({ nachforderung_id: 12 }),
  open: weiteres,
  taste: 'Übernahme stornieren',
  sendeTaste: 'Übernahme stornieren',
  tu: bestaetige('Übernahme stornieren', 'Übernahme aus Nachforderung 12 stornieren?'),
  sendet: ['POST units/1/annul-takeover', null],
  imRahmen: 'Übernahme von San-Zug nicht storniert',
  fokus: 'Untereinheit bilden',
  gelungen: async () => {
    await waitFor(() => expect(quittung()).toHaveTextContent('Übernahme von San-Zug storniert'));
    await waitFor(async () =>
      expect(
        within(await akte()).queryByRole('button', { name: 'Übernahme stornieren' }),
      ).toBeNull(),
    );
  },
});

describe('Weiteres', () => {
  const offen = async () => {
    renderSeite();
    const a = await akte();
    await weiteres(a);
    return a;
  };
  const ziel = (a: HTMLElement, name: string) =>
    within(a).queryByRole('link', { name })?.getAttribute('href');

  it('führt auf die alten Seiten', async () => {
    const a = await offen();
    await waitFor(() => expect(ziel(a, 'Ablösung planen')).toMatch(/ansicht=ohne-schicht/));
    expect(ziel(a, 'Personal')).toBe('/einsaetze/7/kraefteuebersicht?ansicht=personen');
    expect(ziel(a, 'Verlauf der Kräfte')).toBe('/einsaetze/7/kraefteuebersicht?ansicht=verlauf');
    expect(ziel(a, 'Aufträge der Einheit')).toMatch(/empf=einheit(:|%3A)1/);
    expect(ziel(a, 'Helfer alarmieren')).toBe('/einsaetze/7/einstellungen/geraete#helfer');
    expect(ziel(a, 'Gerät koppeln')).toBe('/einsaetze/7/einstellungen/geraete?einheit=1');
    expect(within(a).queryByRole('link', { name: 'Einheit öffnen' })).toBeNull();
  });

  it('führt zu jeder Person, jedem Fahrzeug und jedem Posten der Einheit', async () => {
    stand.fahrzeuge = [fahrzeug(5, 'Musterstadt 83-1', 1, 4)];
    aendere({
      personal_mitglieder: [{ ep_id: 31, name: 'Muster, Kim' }],
      material_mitglieder: [{ em_id: 41, bezeichnung: 'Trage 1' }],
    });
    stand.material = [posten(41, 'Trage 1', { einheit_id: 1 })];
    const a = await offen();
    expect(ziel(a, 'Muster, Kim')).toMatch(/31/);
    expect(ziel(a, 'Musterstadt 83-1')).toMatch(/fahrzeug=5/);
    expect(ziel(a, 'Trage 1')).toMatch(/material=41/);
  });

  it('zeigt keinen Weg zu einer Seite, die nicht freigegeben ist', async () => {
    aendere({ personal_mitglieder: [{ ep_id: 31, name: 'Muster, Kim' }] });
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: stand.einsatz.meine_rechte!.filter(
        (r) => !/personal|auftraege|abloesung|incident:(helpers|devices)/.test(r),
      ),
    };
    stand.freigaben = {
      personal: { zugriff: false },
      auftraege: { zugriff: false },
      abloesung: { zugriff: false },
    };
    const a = await offen();
    expect(ziel(a, 'Verlauf der Kräfte')).toBeTruthy();
    for (const name of [
      'Personal',
      'Aufträge der Einheit',
      'Ablösung planen',
      'Helfer alarmieren',
      'Gerät koppeln',
      'Muster, Kim',
    ])
      expect(ziel(a, name), name).toBeUndefined();
  });

  it('nennt vor dem Auflösen, wer frei wird, wer hochrückt und dass es nicht zurückgeht', async () => {
    stand.fahrzeuge = [fahrzeug(5, 'Rettungsdienst Musterstadt 83-1', 1, 4)];
    stand.personal = [person(31, 1)];
    aendere({ personal_mitglieder: [{ ep_id: 31, name: 'Muster, Kim' }] });
    const a = await offen();
    await druecke('San-Zug auflösen', a);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'San-Zug auflösen? Frei werden 1 Person, Rettungsdienst Musterstadt 83-1. ' +
        '1 Untereinheit rückt eine Ebene hoch. Gekoppelte Geräte enden. ' +
        'Lässt sich nicht zurücknehmen.',
    );
  });

  it('nennt die Zahl der Fahrzeuge, wo deren Liste fehlt', async () => {
    server.use(
      http.get(`${API}/vehicles`, () => HttpResponse.json({ error: 'kaputt' }, { status: 500 })),
    );
    aendere({
      fahrzeug_mitglieder: [
        { ef_id: 5, funkrufname: 'Musterstadt 83-1' },
        { ef_id: 6, funkrufname: 'Musterstadt 83-2' },
      ],
    });
    const a = await offen();
    await druecke('San-Zug auflösen', a);
    expect(await within(a).findByRole('alert')).toHaveTextContent('Frei werden 2 Fahrzeuge.');
  });

  it('behält auf „Behalten“ alles und gibt den Fokus zurück', async () => {
    const a = await offen();
    (await knopf('San-Zug auflösen', a)).focus();
    await userEvent.keyboard('{Enter}');
    await within(a).findByText('San-Zug auflösen?');
    await userEvent.keyboard('{Escape}');
    expect(within(a).queryByText('San-Zug auflösen?')).toBeNull();
    expect(await knopf('San-Zug auflösen', a)).toHaveFocus();
    expect(stand.gesendet).toEqual([]);
  });

  it('bietet das Stornieren der Übernahme nur mit dem Recht dazu an', async () => {
    aendere({ nachforderung_id: 12, storno_bucht_aus_raum: true });
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: stand.einsatz.meine_rechte!.filter(
        (r) => r !== 'module:bereitstellungsraeume:write',
      ),
    };
    const a = await offen();
    await knopf('San-Zug auflösen', a);
    expect(within(a).queryByRole('button', { name: 'Übernahme stornieren' })).toBeNull();
  });

  it('bildet eine Untereinheit unter dieser Einheit', async () => {
    const a = await offen();
    await druecke('Untereinheit bilden', a);
    expect(await akte('Untereinheit bilden')).toHaveTextContent('unter San-Zug');
  });
});

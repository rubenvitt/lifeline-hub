import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Einheit } from '../../api/types';
import { server } from '../../test/server';
import {
  akte,
  API,
  clearStand,
  druecke,
  fahrzeug,
  klappe,
  knopf,
  quittung,
  renderSeite,
  resetStand,
  spalte,
  stand,
} from './akteUmgebung';
import { person } from './kraefteFixture';

/*
 * Was von der Akte dasteht und geht, wenn eine Liste fehlt: ohne Freigabe, solange sie lädt und wenn
 * sie scheitert. Jede Liste entscheidet für sich, und nichts verschwindet ohne Grund.
 */

// Das Druckblatt steht hier nicht zur Prüfung; es nennte jede Einheit ein zweites Mal.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const FREI = 'Musterstadt 99-9';
beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.personal = [
    person(1, 1),
    { ...person(2, 1), fahrzeug_id: 20 },
    person(3, null),
    { ...person(5, null), fahrzeug_id: 31 },
  ];
  stand.fahrzeuge = [...stand.fahrzeuge, fahrzeug(31, FREI, null, 2)];
});
afterEach(clearStand);

const ohne = (...module: string[]) => {
  stand.freigaben = Object.fromEntries(module.map((m) => [m, { zugriff: false }]));
};
const block = (a: HTMLElement) =>
  within(a).findByRole('region', { name: 'Fahrzeuge und Besatzung' });
const personJetzt = (id: number) => {
  const p = stand.personal.find((x) => x.id === id)!;
  return [p.einheit_id ?? null, p.fahrzeug_id ?? null];
};
const fahrzeugJetzt = (id: number) => stand.fahrzeuge.find((f) => f.id === id)!.einheit_id ?? null;
const suche = async (a: HTMLElement, name: string, text: string, treffer: RegExp) => {
  await druecke('Zuordnen', a);
  await userEvent.type(within(a).getByRole('textbox', { name }), text);
  await druecke(treffer, a);
};
/** So antwortet eine Liste, die scheitert, und so eine, die nie kommt. */
const SCHEITERT = () => HttpResponse.json({ error: 'weg' }, { status: 500 });
const NIE = () => new Promise<never>(() => {});

describe('Wer ausgefallen ist', () => {
  const faelltAus = () => {
    stand.personal = [
      person(1, 1),
      { ...person(2, 1), status_kategorie: 'nicht_verfuegbar', status_label: 'Verletzt' } as never,
    ];
  };

  it('steht mit Namen im Hinweis der Akte und mit seinem Status an seiner Zeile', async () => {
    faelltAus();
    renderSeite();
    const a = await akte();
    expect(await within(a).findByText('Person 2 ausgefallen')).toBeVisible();
    const zeile = (await knopf(/^Person 2/, a)).closest('li')!;
    expect(zeile).toHaveTextContent('Verletzt');
    expect((await knopf(/^Person 1/, a)).closest('li')).not.toHaveTextContent('Verletzt');
  });

  it('steht auf der Tafel nur als Zahl', async () => {
    faelltAus();
    renderSeite('');
    const tafel = await screen.findByRole('region', { name: 'Sanitätsdienst' });
    await waitFor(() => expect(tafel).toHaveTextContent('1 Person ausgefallen'));
    expect(spalte('Sanitätsdienst')).not.toHaveTextContent('Person 2');
  });

  it('ist jemand in Pause nicht', async () => {
    faelltAus();
    stand.personal = stand.personal.map((p) => ({ ...p, status_pause: true }) as never);
    renderSeite();
    const a = await akte();
    expect((await knopf(/^Person 2/, a)).closest('li')).not.toHaveTextContent('Verletzt');
    expect(a).not.toHaveTextContent('ausgefallen');
  });
});

describe('Ohne Freigabe der Fahrzeuge', () => {
  beforeEach(() => ohne('fahrzeuge'));

  it('lässt sich eine Person zuordnen und wieder herausnehmen', async () => {
    renderSeite();
    const a = await akte();
    await suche(a, 'Person oder Qualifikation suchen', 'Person 3', /^Person 3/);
    await druecke('Person 3 zuordnen', a);
    await waitFor(() => expect(personJetzt(3)).toEqual([1, null]));
    await druecke(/^Person 3/, a);
    await userEvent.click(await within(a).findByRole('radio', { name: 'aus der Einheit' }));
    await waitFor(() => expect(personJetzt(3)).toEqual([null, null]));
  });

  it('bleibt gesperrt, wer auf einem Fahrzeug sitzt, mit Grund und ohne dessen Nummer', async () => {
    renderSeite();
    const a = await akte();
    await druecke(/^Person 2/, a);
    expect(await within(a).findByRole('radio', { name: /^aus der Einheit/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(a).not.toHaveTextContent('Fahrzeug 20');
    await druecke(/^Person 2/, a).catch(() => {});
    await suche(a, 'Person oder Qualifikation suchen', 'Person 5', /^Person 5/);
    expect(await knopf('Person 5 zuordnen', a)).toHaveAttribute('aria-disabled', 'true');
    expect(a).not.toHaveTextContent('Fahrzeug 31');
  });
});

describe('Ohne Freigabe des Personals', () => {
  beforeEach(() => ohne('personal'));

  it('lässt sich ein Fahrzeug holen; dass es nicht zurückgeht, steht vorher da', async () => {
    renderSeite();
    const a = await akte();
    await suche(a, 'Fahrzeug suchen', '99-9', RegExp(`^${FREI}`));
    expect(a).toHaveTextContent('Wer darauf sitzt, kommt mit. Lässt sich nicht zurücknehmen.');
    await druecke(`${FREI} zuordnen`, a);
    await waitFor(() => expect(fahrzeugJetzt(31)).toBe(1));
    await waitFor(() => expect(quittung()).toHaveTextContent(`${FREI} → San-Zug`));
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  });

  it('steht am Einheitsführer weder ein Name noch eine Wahl', async () => {
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1
        ? ({
            ...e,
            fuehrer_id: 1,
            fuehrer_name: 'Muster, Max',
            personal_mitglieder: [
              { ep_id: 1, name: 'Muster, Max', ist_fuehrer: true },
              { ep_id: 2, name: 'Platz, Nora', ist_fuehrer: false },
            ],
          } as unknown as Einheit)
        : e,
    );
    renderSeite();
    const a = await akte();
    await klappe('Angaben', a);
    expect(await knopf(/^Bemerkung/, a)).toBeVisible();
    expect(a).toHaveTextContent('Einheitsführerkeine Freigabe');
    expect(within(a).queryByRole('button', { name: /^Einheitsführer/ })).toBeNull();
    for (const zu of [...a.querySelectorAll('details:not([open]) > summary')])
      await userEvent.click(zu);
    expect(a.textContent).not.toMatch(/Muster, Max|Platz, Nora/);
  });
});

describe('Lädt eine Liste nicht', () => {
  it.each([
    ['personnel', 'Personal', 'nicht geladen', SCHEITERT],
    ['vehicles', 'Fahrzeuge', 'nicht geladen', SCHEITERT],
    ['personnel', 'Personal', 'lädt', NIE],
    ['vehicles', 'Fahrzeuge', 'lädt', NIE],
  ])('%s: „Zuordnen“ steht gesperrt mit Grund da (%s %s)', async (pfad, was, wort, antwort) => {
    server.use(http.get(`${API}/${pfad}`, antwort as never));
    renderSeite();
    const b = await block(await akte());
    const taste = await within(b).findByRole('button', { name: /^Zuordnen/ });
    await waitFor(() => expect(taste).toHaveAccessibleDescription(`${was}: ${wort}`));
    expect(taste).toHaveAttribute('aria-disabled', 'true');
  });

  it('fehlt „Zuordnen“ nur, wo keine der beiden Listen zu lesen ist', async () => {
    ohne('personal', 'fahrzeuge');
    renderSeite();
    const b = await block(await akte());
    await within(b).findByText('Personal: keine Freigabe');
    expect(within(b).queryByRole('button', { name: /^Zuordnen/ })).toBeNull();
  });

  it.each([
    ['keine Freigabe', null],
    ['nicht geladen', SCHEITERT],
    ['lädt', NIE],
  ])('sagt das Material „%s“, statt zu verschwinden', async (wort, antwort) => {
    if (antwort) server.use(http.get(`${API}/material`, antwort as never));
    else ohne('material');
    renderSeite();
    const a = await akte();
    await klappe('Material', a);
    expect(await within(a).findByText(`Material: ${wort}`)).toBeVisible();
    expect(a).not.toHaveTextContent('Kein Material');
  });

  it.each([
    ['nicht geladen', SCHEITERT],
    ['lädt', NIE],
  ])('steht „Ablösung planen“ mit Grund da (%s)', async (wort, antwort) => {
    server.use(http.get(`${API}/reliefs`, antwort as never));
    renderSeite();
    const a = await akte();
    await klappe('Weiteres', a);
    expect(await within(a).findByText(`Ablösung planen: ${wort}`)).toBeVisible();
    expect(within(a).queryByRole('link', { name: 'Ablösung planen' })).toBeNull();
  });
});

it('Eine aufgelöste Einheit nennt ihre Posten auch ohne Freigabe Material, wie die lebende', async () => {
  ohne('material');
  const weg = stand.einheiten.find((e) => e.id === 3)!;
  stand.einheiten = stand.einheiten.filter((e) => e !== weg);
  stand.aufgeloeste = [
    {
      ...weg,
      aufgeloest_at: '2026-01-01 18:22:00',
      letzte_besetzung: {
        fahrzeuge: [],
        personal: [],
        material: [{ em_id: 4, bezeichnung: 'Rucksack', menge: 2 }],
      },
    },
  ] as never;
  renderSeite('?einheit=3');
  const a = await akte('Logistiktrupp');
  expect(await within(a).findByText('Rucksack, 2')).toBeVisible();
  expect(a).not.toHaveTextContent('keine Freigabe');
});

it('Ein Verweis auf eine Person öffnet auch die Klappe, in der sie steht', async () => {
  stand.personal = Array.from({ length: 20 }, (_, i) => ({ ...person(i + 1, 1), fahrzeug_id: 20 }));
  renderSeite('?einheit=1&mittel=ep-7');
  const a = await akte();
  await waitFor(() => expect(a.querySelector('[data-person="7"]')).not.toBeNull());
  const zeile = a.querySelector<HTMLElement>('[data-person="7"]')!;
  await waitFor(() => expect(zeile.closest('details')).toHaveAttribute('open'));
  await waitFor(() => expect(zeile).toContainElement(document.activeElement as HTMLElement));
  expect(within(zeile).getByRole('button')).toHaveAccessibleName(/Person 7/);
});

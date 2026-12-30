import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auftrag, EinheitPerioden, EinsatzFahrzeug } from '../../api/types';
import { rechteFuer } from '../../test/rechte';
import { akte, clearStand, druecke, knopf, renderSeite, resetStand, stand } from './akteUmgebung';
import { einheit, EINSATZ, person } from './kraefteFixture';

/** Was in der Akte einer Einheit steht und in welcher Folge. */

vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(clearStand);

const DIENST = [
  {
    einheit_id: 1,
    perioden: [
      {
        anker: 'eintreffen',
        beginn_at: '2020-01-01 12:00:00',
        eintreffen_at: '2020-01-01 12:00:00',
        ende_at: null,
      },
    ],
  },
] as unknown as EinheitPerioden[];

const teil = async (name: string) => within(await akte()).findByRole('region', { name });
/** Die Überschriften der Akte von oben nach unten. */
const folge = async () => {
  const a = await akte();
  return [...a.querySelectorAll('.ll-akte-inhalt dt, .ll-akte-inhalt h3, .ll-klappe-kopf')].map(
    (e) => e.textContent,
  );
};

describe('Die Akte einer Einheit', () => {
  it('nennt zuerst, was die Lage ist, dann wer dabei ist', async () => {
    stand.perioden = DIENST;
    stand.auftraege = [
      {
        id: 5,
        lfd_nr: 5,
        auftrag_text: 'Erkundung Turnhalle',
        status: 'erteilt',
        empfaenger: [{ id: 1, einheit_id: 1 }],
      } as unknown as Auftrag,
    ];
    stand.fahrzeuge = [
      {
        ...stand.fahrzeuge[0],
        status_id: null,
        status_label: null,
        status_kategorie: 'nicht_verfuegbar',
      },
      stand.fahrzeuge[1],
    ];
    renderSeite();
    await within(await akte()).findByText(/Dienst zu lang/);
    expect((await folge()).slice(0, 6)).toEqual([
      'Rückmeldung',
      'Auftrag',
      'Hinweis',
      'Dienst',
      'Fahrzeuge und Besatzung',
      'Untereinheiten',
    ]);
    expect(await akte()).toHaveTextContent('Musterstadt 83-1 nicht einsatzbereit');
  });

  it('hat eine Haupttaste, „Rückmeldung eintragen“, und auf der Seite daneben keine zweite', async () => {
    renderSeite();
    await knopf('Rückmeldung eintragen');
    const gefuellt = [...document.querySelectorAll('.ll-taste-haupt')].map((e) => e.textContent);
    expect(gefuellt).toEqual(['Rückmeldung eintragen']);
  });

  it('nennt Abschnitt, Stärke, davon eigene, Soll und den Stand im Kopf', async () => {
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1 ? { ...e, soll: { fuehrer: 1, unterfuehrer: 3, mannschaft: 18 } } : e,
    );
    stand.personal = [person(1, 1), person(2, 1), person(3, 4)];
    renderSeite();
    await waitFor(async () =>
      expect((await akte()).querySelector('.ll-akte-name')).toHaveTextContent(
        /San-ZugSanitätsdienst, Stärke 0\/0\/3\/\/3, davon eigene 2, Soll 1\/3\/18\/\/22/,
      ),
    );
  });

  it('zeigt je Fahrzeug, wer darauf sitzt, und wie viele es von wie vielen sind', async () => {
    stand.fahrzeuge = [
      {
        ...stand.fahrzeuge[0],
        fahrzeugtyp: 'ELW 1',
        soll_besatzung: { fuehrer: 1, unterfuehrer: 0, mannschaft: 2 },
      } as EinsatzFahrzeug,
    ];
    stand.personal = [
      { ...person(1, 1), fahrzeug_id: 20, staerke_position: 'fuehrer', funktion: 'Zugführer' },
      { ...person(2, 1), fahrzeug_id: 20 },
      person(3, 1),
      { ...person(5, 2), fahrzeug_id: 20 },
    ];
    stand.einheiten = stand.einheiten.map((e) => (e.id === 1 ? { ...e, fuehrer_id: 1 } : e));
    renderSeite();
    const block = await teil('Fahrzeuge und Besatzung');
    const elw = await within(block).findByRole('group', { name: 'Musterstadt 83-1' });
    expect(elw).toHaveTextContent('ELW 1, 3 von 3, davon 1 aus Betreuungsgruppe');
    expect(
      within(elw).getByRole('button', { name: 'Person 1 Zugführer, führt die Einheit' }),
    ).toBeInTheDocument();
    const ohne = within(block).getByRole('group', { name: 'ohne Fahrzeug' });
    expect(ohne).toHaveTextContent('Person 3');
    expect(ohne).not.toHaveTextContent('Person 1');
    // Zu wenige sind kein Alarm: Die Zahl steht ruhig da.
    expect(block.querySelector('.ll-stand')).toBeNull();
  });

  it('klappt eine große Besatzung zu, damit der Rest erreichbar bleibt', async () => {
    stand.personal = Array.from({ length: 20 }, (_, i) => ({
      ...person(i + 1, 1),
      fahrzeug_id: 20,
    }));
    renderSeite();
    const block = await teil('Fahrzeuge und Besatzung');
    const klappe = (await within(block).findByText(/^Besatzung/)).closest('details')!;
    expect(klappe).not.toHaveAttribute('open');
    expect(klappe).toHaveTextContent('Besatzung 20');
  });

  it('nennt ohne Leserecht am Personal keine Namen und sagt warum', async () => {
    stand.freigaben = { personal: { zugriff: false } };
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1
        ? { ...e, personal_mitglieder: [{ ep_id: 1, name: 'Muster, Max', ist_fuehrer: true }] }
        : e,
    );
    renderSeite();
    const block = await teil('Fahrzeuge und Besatzung');
    await within(block).findByText('Personal: keine Freigabe');
    expect(await akte()).not.toHaveTextContent('Muster, Max');
  });

  it('sagt es, wenn noch niemand dabei ist', async () => {
    stand.fahrzeuge = [];
    stand.personal = [];
    renderSeite();
    expect(await teil('Fahrzeuge und Besatzung')).toHaveTextContent('Noch keine Kräfte');
  });

  it('öffnet eine Untereinheit in derselben Akte', async () => {
    renderSeite();
    await druecke('Trupp Süd', await teil('Untereinheiten'));
    expect(await akte('Trupp Süd')).toBeInTheDocument();
    expect(screen.getByTestId('adresse')).toHaveTextContent('?einheit=4');
  });

  it('zeigt den eigenen Stand nur ohne Fahrzeuge', async () => {
    renderSeite('?einheit=3');
    const ohne = await akte('Logistiktrupp');
    await within(ohne).findByRole('button', { name: /^Stand/ });
    stand.geh('/einsaetze/7/kraefteuebersicht?einheit=1');
    const mit = await akte();
    await within(mit).findByRole('button', { name: /^Musterstadt 83-1/ });
    expect(within(mit).queryByRole('button', { name: /^Stand/ })).toBeNull();
  });

  it('nennt ohne Schreibrecht alles, aber keine Taste, die etwas ändert', async () => {
    stand.einsatz = {
      ...EINSATZ,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    };
    renderSeite();
    const a = await akte();
    await within(a).findByText('Person 1');
    expect(a).toHaveTextContent('Frei auf Wache');
    const tasten = within(a)
      .getAllByRole('button')
      .map((b) => b.textContent);
    expect(tasten).toEqual(['Schließen', expect.stringMatching(/Trupp Süd$/)]);
  });
});

describe('Die Akte einer aufgelösten Einheit', () => {
  const aufgeloest = (teile = {}) => ({
    ...einheit(8, 'Vorauskommando', 10),
    aufgeloest_at: '2026-01-01 18:22:00',
    bemerkung: 'war zuerst da',
    ...teile,
  });
  const besetzung = {
    fahrzeuge: [{ ef_id: 30, funkrufname: 'Musterstadt 11-1', fahrzeugtyp: 'ELW 1' }],
    personal: [
      { ep_id: 1, name: 'Muster, Max', auf_fahrzeug_id: 30, ist_fuehrer: true },
      { ep_id: 2, name: 'Platz, Nora', ist_fuehrer: false, funktion: 'Sanitäter' },
    ],
    material: [{ em_id: 4, bezeichnung: 'Sanitätsrucksack', menge: 2 }],
  };

  it('sagt „Aufgelöst um 1822“ und zeigt, wer zuletzt dabei war, ohne jede Taste', async () => {
    stand.aufgeloeste = [aufgeloest({ letzte_besetzung: besetzung })] as never;
    renderSeite('?einheit=8');
    const a = await akte('Vorauskommando');
    expect(await within(a).findByText(/^Aufgelöst um/)).toHaveTextContent(
      /^Aufgelöst um (\d{2})?\d{4}$/,
    );
    expect(within(a).getByRole('group', { name: 'Musterstadt 11-1' })).toHaveTextContent(
      'Muster, Max, führte die Einheit',
    );
    expect(within(a).getByRole('group', { name: 'ohne Fahrzeug' })).toHaveTextContent(
      'Platz, Nora, Sanitäter',
    );
    expect(a).toHaveTextContent('Sanitätsrucksack, 2');
    expect(a).toHaveTextContent('war zuerst da');
    expect(
      within(a)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Schließen']);
  });

  it('nennt ohne Leserecht am Personal niemanden', async () => {
    stand.freigaben = { personal: { zugriff: false } };
    stand.aufgeloeste = [aufgeloest({ letzte_besetzung: besetzung })] as never;
    renderSeite('?einheit=8');
    const a = await akte('Vorauskommando');
    await within(a).findByText('Personal: keine Freigabe');
    expect(a).not.toHaveTextContent('Muster, Max');
  });

  it('sagt es, wenn niemand die letzte Besatzung festhielt', async () => {
    stand.aufgeloeste = [aufgeloest()] as never;
    renderSeite('?einheit=8');
    expect(await akte('Vorauskommando')).toHaveTextContent('Letzte Besatzung nicht festgehalten');
  });
});

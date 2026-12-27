import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Einheit } from '../../api/types';
import {
  akte,
  clearStand,
  druecke,
  fahrzeug,
  gruppe as sprechgruppe,
  imRahmen,
  klappe,
  knopf,
  lehneAb,
  neuLaden,
  posten,
  quittung,
  renderSeite,
  resetStand,
  stand,
  stop,
  verliereAntwort,
} from './akteUmgebung';
import { person } from './kraefteFixture';

/*
 * Was mehrere Schreibwege der Akte gemeinsam betrifft: was nach einer verlorenen Antwort geschieht,
 * wann eine Ablehnung überholt ist, ob ein Zurücknehmen den alten Stand ganz herstellt, und was
 * gesperrt ist, solange an derselben Sache etwas läuft.
 */

// Das Druckblatt steht hier nicht zur Prüfung; es nennte jede Einheit ein zweites Mal.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const EINS = 'Musterstadt 83-1';
const FREMD = 'Musterstadt 41-1';
const FREI = 'Musterstadt 99-9';
const setze = (teil: object, id = 1) => {
  stand.einheiten = stand.einheiten.map((e) => (e.id === id ? ({ ...e, ...teil } as Einheit) : e));
};
beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.personal = [
    person(1, 1),
    person(2, 1),
    { ...person(5, null), fahrzeug_id: 31 },
    { ...person(6, 2), fahrzeug_id: 30 },
  ];
  stand.fahrzeuge = [
    ...stand.fahrzeuge,
    fahrzeug(30, FREMD, 2, 2),
    { ...fahrzeug(31, FREI, null, 2), aktueller_br_id: null },
  ];
  stand.material = [
    posten(40, 'Trage', { einheit_id: 1 }),
    posten(41, 'Wolldecke', { art: 'verbrauchsgut', menge: 50, einheit_id: 1 }),
    posten(43, 'Zelt'),
    posten(44, 'Feldbett', { einheit_id: 2 }),
  ];
});
afterEach(clearStand);

const region = (name: string, a: HTMLElement) => within(a).findByRole('region', { name });
const alarme = (in_: HTMLElement = document.body) =>
  within(in_)
    .queryAllByRole('alert')
    .map((e) => e.textContent);
const gesendet = (was: RegExp) => stand.gesendet.filter(([w]) => was.test(w));
const personJetzt = (id: number) => {
  const p = stand.personal.find((x) => x.id === id)!;
  return [p.einheit_id ?? null, p.fahrzeug_id ?? null];
};
const steht = (wer: string, wo: string) =>
  waitFor(async () =>
    expect(await screen.findByRole('group', { name: wo })).toHaveTextContent(wer),
  );
const geh = (einheit: number, name: string) => {
  stand.geh(`/einsaetze/7/kraefteuebersicht?einheit=${einheit}`);
  return akte(name);
};

const waehle = async (a: HTMLElement, zeile: string, option: string) => {
  if (!within(a).queryByRole('radiogroup', { name: zeile })) await druecke(RegExp(`^${zeile} `), a);
  const wahl = await within(a).findByRole('radiogroup', { name: zeile });
  await userEvent.click(within(wahl).getByRole('radio', { name: option }));
};
/** Bis zur gewählten Kraft; ausgeführt ist damit nichts. */
const sucheKraft = async (a: HTMLElement, text: string, treffer: RegExp) => {
  const zurueck = within(a).queryByRole('button', { name: 'Zurück zur Suche' });
  if (zurueck) await userEvent.click(zurueck);
  if (!within(a).queryByRole('button', { name: 'Fertig' })) await druecke('Zuordnen', a);
  const feld = within(a).getByRole('textbox', { name: /^Person, Fahrzeug/ });
  await userEvent.clear(feld);
  await userEvent.type(feld, text);
  await druecke(treffer, a);
};
const alleAuf = async (a: HTMLElement) => {
  if (!within(a).queryByRole('button', { name: 'Fertig' })) await druecke('Zuordnen', a);
  await userEvent.click(
    within(await within(a).findByRole('radiogroup', { name: /^Alle \d+ ohne/ })).getByRole(
      'radio',
      { name: `auf ${EINS}` },
    ),
  );
};
const ohne = async (a: HTMLElement) =>
  userEvent.click(await within(a).findByRole('radio', { name: 'ohne Fahrzeug' }));
const satz = (a: HTMLElement) => a.querySelector('.ll-zuordnen')!.textContent;

describe('Geht nur die Antwort verloren', () => {
  const gibAus = async (a: HTMLElement) => {
    await klappe('Material', a);
    await druecke(/^Wolldecke ausgeben/, a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
  };
  const kennungen = () =>
    gesendet(/movements$/).map(([, body]) => (body as { client_id: string }).client_id);

  it('schickt der zweite Druck dieselbe Ausgabe, erst die nächste ist eine neue', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliereAntwort('material/41/movements', 'post');
    await druecke('Übernehmen', a);
    await within(a).findByRole('alert');
    await druecke('Übernehmen', a);
    await knopf(/^Wolldecke ausgeben/, a);
    await gibAus(a);
    await druecke('Übernehmen', a);
    await waitFor(() => expect(kennungen()).toHaveLength(3));
    const [erste, zweite, dritte] = kennungen();
    expect(zweite).toBe(erste);
    expect(dritte).not.toBe(erste);
  });

  it('ist sie dieselbe Ausgabe, auch wenn das Feld dazwischen zuging', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliereAntwort('material/41/movements', 'post');
    await druecke('Übernehmen', a);
    await within(a).findByRole('alert');
    await userEvent.keyboard('{Escape}');
    await gibAus(a);
    await druecke('Übernehmen', a);
    await waitFor(() => expect(kennungen()).toHaveLength(2));
    expect(kennungen()[1]).toBe(kennungen()[0]);
  });

  it('ist eine andere Menge eine andere Ausgabe', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliereAntwort('material/41/movements', 'post');
    await druecke('Übernehmen', a);
    await within(a).findByRole('alert');
    await userEvent.type(
      within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }),
      '{Backspace}',
    );
    await druecke('Übernehmen', a);
    await waitFor(() => expect(kennungen()).toHaveLength(2));
    expect(kennungen()[1]).not.toBe(kennungen()[0]);
  });

  it('nimmt „Zurücknehmen“ dieselbe Ausgabe kein zweites Mal zurück', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    await druecke('Übernehmen', a);
    await knopf('Zurücknehmen', a);
    verliereAntwort('material/41/movements', 'post');
    await druecke('Zurücknehmen', a);
    await within(a).findByRole('alert');
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(kennungen()).toHaveLength(3));
    const [aus, erste, zweite] = kennungen();
    expect(zweite).toBe(erste);
    expect(erste).not.toBe(aus);
  });
});

describe('Legt die Akte jemanden an', () => {
  it('legt sie auch die zweite Person gleichen Namens an', async () => {
    renderSeite();
    const a = await akte();
    for (const id of [92, 93]) {
      await sucheKraft(a, 'Helfer', /als Person anlegen$/);
      await ohne(a);
      await waitFor(() => expect(personJetzt(id)).toEqual([1, null]));
      await within(a).findByRole('textbox', { name: /^Person, Fahrzeug/ });
    }
    expect(gesendet(/^POST personnel$/)).toHaveLength(2);
    expect(quittung()).toHaveTextContent('Helfer → San-Zug');
  });

  it('nennt sie nach einem halben Versuch nicht mehr neu und lässt den Fokus stehen', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'Meier', /als Person anlegen$/);
    lehneAb('personnel/92/placement', 'Einheit ist voll', 'put');
    await ohne(a);
    await within(a).findByRole('alert');
    expect(satz(a)).not.toContain('wird für diesen Einsatz angelegt');
    expect(within(a).getByRole('radio', { name: 'ohne Fahrzeug' })).toHaveFocus();
  });
});

describe('Eine Ablehnung ist überholt, sobald an derselben Sache etwas gelingt', () => {
  it('auch wenn die angelegte Person danach aus der Suche kommt', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'Meier', /als Person anlegen$/);
    lehneAb('personnel/92/placement', 'Einheit ist voll', 'put');
    await ohne(a);
    await within(a).findByRole('alert');
    await sucheKraft(a, 'Meier', /^Meier/);
    await ohne(a);
    await steht('Meier', 'ohne Fahrzeug');
    await waitFor(() => expect(alarme()).toEqual([]));
  });

  it('auch wenn die angelegte Sprechgruppe danach aus der Suche kommt', async () => {
    renderSeite();
    const a = await akte();
    await klappe('Funk', a);
    await druecke('Sprechgruppe zuordnen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Sprechgruppe suchen' }), '777');
    lehneAb('units/1/talk-groups/900', 'Dienst nicht erreichbar', 'put');
    await druecke('„TMO 777“ anlegen', a);
    await within(a).findByRole('alert');
    await druecke(/^TMO 777/, a);
    await knopf('777 lösen', a);
    await waitFor(() => expect(alarme()).toEqual([]));
  });

  it('auch wenn es an der Akte einer anderen Einheit gelingt', async () => {
    renderSeite();
    lehneAb('units/1/vehicles/20', 'Dienst nicht erreichbar', 'delete');
    const eins = await screen.findByRole('group', { name: EINS });
    await druecke('Fahrzeug aus der Einheit', eins);
    await within(await akte()).findByRole('alert');
    const a = await geh(2, 'Betreuungsgruppe');
    await waitFor(() => expect(imRahmen()).toContain(`${EINS} nicht gelöst`));
    await sucheKraft(a, '83-1', /^Musterstadt 83-1/);
    await druecke(`${EINS} zuordnen`, a);
    await within(a).findByRole('group', { name: EINS });
    await waitFor(() => expect(imRahmen()).toBe(''));
    // Und auch die Akte, an der es scheiterte, sagt es nicht mehr.
    await geh(1, 'San-Zug');
    await waitFor(() => expect(alarme()).toEqual([]));
  });

  it('wenn alle zusammen gehen, auch die der einzelnen Person', async () => {
    renderSeite();
    const a = await akte();
    lehneAb('personnel/1/placement', 'Dienst nicht erreichbar', 'put');
    await waehle(a, 'Person 1', `auf ${EINS}`);
    await within(a).findByRole('alert');
    await alleAuf(a);
    await steht('Person 1', EINS);
    await waitFor(() => expect(alarme()).toEqual([]));
  });

  it('„Alle auf eines“ erst, wenn jede Person dort ankam', async () => {
    renderSeite();
    const a = await akte();
    lehneAb('vehicles/20/crew', 'Dienst nicht erreichbar', 'post');
    await alleAuf(a);
    await within(a).findByRole('alert');
    await waehle(a, 'Person 1', `auf ${EINS}`);
    await steht('Person 1', EINS);
    expect(alarme(a)).toEqual([expect.stringContaining('Dienst nicht erreichbar')]);
    await waehle(a, 'Person 2', `auf ${EINS}`);
    await steht('Person 2', EINS);
    await waitFor(() => expect(alarme()).toEqual([]));
  });

  it('wenn ein Zurücknehmen gelingt', async () => {
    renderSeite();
    const a = await akte();
    await waehle(a, 'Person 1', `auf ${EINS}`);
    await steht('Person 1', EINS);
    lehneAb('personnel/1/placement', 'Dienst nicht erreichbar', 'put');
    await waehle(a, 'Person 1', 'aus der Einheit');
    await within(a).findByRole('alert');
    await druecke('Zurücknehmen', a);
    await steht('Person 1', 'ohne Fahrzeug');
    await waitFor(() => expect(alarme()).toEqual([]));
  });

  it('bleibt aber, wenn etwas anderes gelingt', async () => {
    renderSeite();
    const a = await akte();
    await klappe('Material', a);
    lehneAb('material/40', 'Dienst nicht erreichbar');
    await waehle(a, 'Trage', 'aus der Einheit');
    await within(a).findByRole('alert');
    await waehle(a, 'Trage', 'defekt');
    await knopf('Trage defekt', a);
    expect(alarme(a)).toEqual(['Trage nicht gelöst: Dienst nicht erreichbar']);
  });
});

describe('Das Zurücknehmen stellt den alten Stand ganz her', () => {
  const nimmFahrzeug = async (a: HTMLElement, name: string) => {
    await sucheKraft(a, name.slice(-4), RegExp(`^${name}`));
    await druecke(`${name} zuordnen`, a);
    await screen.findByRole('group', { name });
  };

  it('ein freies Fahrzeug gibt auch die mitgekommene Besatzung wieder frei', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, '99-9', RegExp(`^${FREI}`));
    expect(satz(a)).toContain('Mit Person 5.');
    await druecke(`${FREI} zuordnen`, a);
    await steht('Person 5', FREI);
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent(`Zurückgenommen: ${FREI}`));
    expect(personJetzt(5)).toEqual([null, 31]);
    expect(stand.fahrzeuge.find((f) => f.id === 31)!.einheit_id).toBeNull();
    expect(screen.queryByRole('group', { name: FREI })).toBeNull();
  });

  it('sagt, wer nicht zurückkam und warum', async () => {
    renderSeite();
    const a = await akte();
    await nimmFahrzeug(a, FREI);
    lehneAb('units/1/personnel/5', 'Dienst nicht erreichbar', 'delete');
    await druecke('Zurücknehmen', a);
    await waitFor(() =>
      expect(quittung()).toHaveTextContent(
        `${FREI} zurück, außer Person 5: Dienst nicht erreichbar`,
      ),
    );
  });

  it('gibt am Fahrzeug einer anderen Einheit jeder Person ihre Einheit zurück', async () => {
    stand.personal = [
      ...stand.personal,
      { ...person(7, null), fahrzeug_id: 30 },
      { ...person(8, 1), fahrzeug_id: 30 },
    ];
    renderSeite();
    const a = await akte();
    await nimmFahrzeug(a, FREMD);
    await waitFor(() => expect(personJetzt(7)).toEqual([1, 30]));
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent(`Zurückgenommen: ${FREMD}`));
    expect([6, 7, 8].map(personJetzt)).toEqual([
      [2, 30],
      [null, 30],
      [1, 30],
    ]);
  });

  it('setzt eine Person wieder auf ein Fahrzeug, das zu keiner Einheit gehört', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'person 5', /^Person 5/);
    expect(satz(a)).toContain(`Steigt von ${FREI} ab.`);
    await ohne(a);
    await steht('Person 5', 'ohne Fahrzeug');
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen: Person 5'));
    expect(personJetzt(5)).toEqual([null, 31]);
  });

  it('bietet es nicht an, wo ein Fahrzeug den Bereitstellungsraum verlässt, und sagt es vorher', async () => {
    stand.fahrzeuge = stand.fahrzeuge.map((f) => (f.id === 31 ? { ...f, aktueller_br_id: 3 } : f));
    renderSeite();
    const a = await akte();
    await sucheKraft(a, '99-9', RegExp(`^${FREI}`));
    expect(satz(a)).toContain(
      'Mit Person 5. Verlässt den Bereitstellungsraum. Lässt sich nicht zurücknehmen.',
    );
    await druecke(`${FREI} zuordnen`, a);
    await screen.findByRole('group', { name: FREI });
    expect(quittung()).toHaveTextContent(`${FREI} → San-Zug`);
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  });

  it('nennt bei „Alle auf eines“ den Grund je Person', async () => {
    renderSeite();
    const a = await akte();
    await alleAuf(a);
    await steht('Person 2', EINS);
    lehneAb('personnel/1/placement', 'Dienst nicht erreichbar', 'put');
    await druecke('Zurücknehmen', a);
    await waitFor(() =>
      expect(quittung()).toHaveTextContent(
        'Zurückgenommen, außer Person 1: Dienst nicht erreichbar',
      ),
    );
  });

  it('nennt den Grund auch, wenn niemand zurückkam', async () => {
    renderSeite();
    const a = await akte();
    await alleAuf(a);
    await steht('Person 2', EINS);
    for (const id of [1, 2]) lehneAb(`personnel/${id}/placement`, 'Dienst nicht erreichbar', 'put');
    await druecke('Zurücknehmen', a);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Nicht zurückgenommen: Dienst nicht erreichbar',
    );
  });
});

describe('Solange an derselben Sache etwas läuft, ist gesperrt, was nicht ginge', () => {
  const gesperrt = (taste: HTMLElement) => expect(taste).toHaveAttribute('aria-disabled', 'true');

  it('„Fahrzeug aus der Einheit“, solange sein Status speichert, am anderen Fahrzeug nicht', async () => {
    renderSeite();
    const a = await akte();
    const weiter = stop();
    await waehle(a, EINS, 'S4 Am Einsatzort');
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    const taste = async (name: string) =>
      knopf('Fahrzeug aus der Einheit', await screen.findByRole('group', { name }));
    gesperrt(await taste(EINS));
    expect(await taste('Musterstadt 83-2')).not.toHaveAttribute('aria-disabled');
    weiter();
  });

  it('eine Kraft, die sich gerade bei ihrer Einheit bewegt', async () => {
    renderSeite('?einheit=2');
    const weiter = stop();
    await waehle(await akte('Betreuungsgruppe'), 'Person 6', 'ohne Fahrzeug');
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    const a = await geh(1, 'San-Zug');
    await sucheKraft(a, 'person 6', /^Person 6/);
    gesperrt(await within(a).findByRole('radio', { name: 'ohne Fahrzeug' }));
    await sucheKraft(a, '41-1', RegExp(`^${FREMD}`));
    gesperrt(await knopf(`${FREMD} zuordnen`, a));
    // Wer mit ihr nichts zu tun hat, ist frei.
    await sucheKraft(a, 'person 5', /^Person 5/);
    expect(await within(a).findByRole('radio', { name: 'ohne Fahrzeug' })).not.toHaveAttribute(
      'aria-disabled',
    );
    weiter();
  });

  it('ein Posten, der sich gerade bei der anderen Einheit bewegt', async () => {
    renderSeite('?einheit=2');
    const zwei = await akte('Betreuungsgruppe');
    await klappe('Material', zwei);
    const weiter = stop();
    await waehle(zwei, 'Feldbett', 'defekt');
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    const a = await geh(1, 'San-Zug');
    await klappe('Material', a);
    await druecke('Material zuordnen', a);
    await druecke(/^Feldbett/, a);
    gesperrt(await within(a).findByRole('radio', { name: 'San-Zug' }));
    weiter();
  });

  it('eine zweite Zeile desselben Felds, eine Zeile eines anderen nicht', async () => {
    setze({
      sprechgruppen: [sprechgruppe(311)],
      verbindungen: [
        { id: 1, mittel: 'mobil', wert: '0171 1', hinweis: null },
        { id: 2, mittel: 'email', wert: 'zug@example.org', hinweis: null },
      ],
    });
    renderSeite();
    const a = await akte();
    await klappe('Funk', a);
    await druecke(/^Mobil 0171/, a);
    const weiter = stop();
    await userEvent.type(within(a).getByRole('textbox', { name: 'Mobil' }), '2{Enter}');
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    gesperrt(await knopf(/^E-Mail zug/, a));
    expect(await knopf(/^Funkrufname/, a)).not.toHaveAttribute('aria-disabled');
    weiter();
  });

  it('das Zurücknehmen, solange an der anderen Einheit etwas läuft, und umgekehrt', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'person 6', /^Person 6/);
    await ohne(a);
    await steht('Person 6', 'ohne Fahrzeug');
    let weiter = stop();
    const zwei = await geh(2, 'Betreuungsgruppe');
    await druecke('Fahrzeug aus der Einheit', zwei);
    const zurueck = () => screen.findAllByRole('button', { name: 'Zurücknehmen' });
    await waitFor(async () => gesperrt((await zurueck())[0]));
    weiter();
    await within(zwei).findByText(`${FREMD} → nicht eingeteilt`);
    weiter = stop();
    const eins = await geh(1, 'San-Zug');
    const [zeile] = await within(await region('Fahrzeuge und Besatzung', eins)).findAllByRole(
      'button',
      { name: 'Zurücknehmen' },
    );
    await userEvent.click(zeile);
    const danach = await geh(2, 'Betreuungsgruppe');
    await waitFor(async () =>
      gesperrt(
        (await within(danach).findAllByRole('button', { name: 'Zurücknehmen' })).slice(-1)[0],
      ),
    );
    weiter();
  });
});

it('Verschwindet der gewählte Posten, legt die Akte keinen neuen an', async () => {
  renderSeite();
  const a = await akte();
  await klappe('Material', a);
  await druecke('Material zuordnen', a);
  await druecke(/^Zelt/, a);
  stand.material = stand.material.filter((p) => p.id !== 43);
  await neuLaden();
  const taste = await within(a).findByRole('radio', { name: /^San-Zug/ });
  await waitFor(() => expect(taste).toHaveAttribute('aria-disabled', 'true'));
  expect(taste).toHaveAccessibleDescription('nicht mehr im Einsatz');
  await userEvent.click(taste);
  expect(within(a).queryByText(/anlegen$/)).toBeNull();
  expect(stand.gesendet).toEqual([]);
});

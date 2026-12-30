import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Einheit, Fahrzeug } from '../../api/types';
import { server } from '../../test/server';
import {
  akte,
  API,
  bucheBewegung,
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
  vergehe,
  verliereAntwort,
} from './akteUmgebung';
import { person } from './kraefteFixture';

/*
 * Was mehrere Schreibwege der Akte gemeinsam betrifft: was nach einer verlorenen Antwort geschieht,
 * wann eine Ablehnung überholt ist, wo es „Zurücknehmen“ gibt, und was gesperrt ist, solange an
 * derselben Sache etwas läuft.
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

  const zeile = (a: HTMLElement) => a.querySelector('[data-angabe="Wolldecke ausgeben"]');
  const ausgegeben = () => stand.material.find((m) => m.id === 41)!.ausgegeben;
  /** Jemand anders gibt aus oder legt zurück; die Seite weiß es erst nach dem nächsten Laden. */
  const andere = (menge: number) => {
    stand.material = stand.material.map((m) =>
      m.id === 41 ? { ...m, ausgegeben: m.ausgegeben + menge } : m,
    );
  };
  const verliere = (tu?: (body: Parameters<typeof bucheBewegung>[1]) => void) =>
    verliereAntwort('material/41/movements', 'post', tu);
  const NIE = () => new Promise<never>(() => {});
  const NICHT_DOPPELT = 'Dieselbe Menge noch einmal übernehmen bucht nicht doppelt.';

  it('steht am offenen Feld nur, dass die Ausgabe ungewiss ist, und was jetzt ausgegeben ist', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    // Meine 20 kommen nie an, jemand anders gibt 30 aus.
    verliere(() => andere(30));
    await druecke('Übernehmen', a);
    await waitFor(() =>
      expect(zeile(a)).toHaveTextContent(
        `Ausgabe von 20 ungewiss, inzwischen 30 ausgegeben. ${NICHT_DOPPELT}`,
      ),
    );
    expect(zeile(a)).toHaveTextContent('Keine Antwort');
    expect(document.body).not.toHaveTextContent(/20 ausgegeben|NICHT abgeschickt/);
    // „Wer es glaubt, bricht ab“: Der zweite Druck holt die fehlenden 20 nach.
    await druecke('Übernehmen', a);
    await waitFor(() => expect(ausgegeben()).toBe(50));
    await waitFor(() => expect(a).not.toHaveTextContent('ungewiss'));
  });

  it('bucht ein zweiter Druck im offenen Feld nicht doppelt', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere((body) => bucheBewegung(41, body));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('inzwischen 20 ausgegeben'));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
    expect(kennungen()[1]).toBe(kennungen()[0]);
    expect(ausgegeben()).toBe(20);
  });

  it('auch nicht, wenn jemand anders zugleich dieselbe Menge ausgibt', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere((body) => {
      bucheBewegung(41, body);
      andere(20);
    });
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('inzwischen 40 ausgegeben'));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
    expect(ausgegeben()).toBe(40);
  });

  it('gibt jemand anders dieselbe Menge aus und meine kam nie an, fehlt sie danach nicht', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere(() => andere(20));
    await druecke('Übernehmen', a);
    await waitFor(() =>
      expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss, inzwischen 20 ausgegeben'),
    );
    await druecke('Übernehmen', a);
    await waitFor(() => expect(ausgegeben()).toBe(40));
  });

  it('bleibt der Hinweis am geschlossenen Feld und steht beim Öffnen da, bevor jemand drückt', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    // Gebucht, das Feld geht zu, und erst dann kommt der Stand.
    verliere((body) => bucheBewegung(41, body));
    server.use(http.get(`${API}/material`, NIE, { once: true }));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss'));
    // Neu geladen ist noch nichts: Der alte Stand steht nicht als „inzwischen“ da.
    expect(zeile(a)).not.toHaveTextContent('inzwischen');
    await userEvent.keyboard('{Escape}');
    expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss');
    await neuLaden();
    await waitFor(() =>
      expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss, inzwischen 20 ausgegeben'),
    );
    await druecke(/^Wolldecke ausgeben/, a);
    expect(zeile(a)).toHaveTextContent(
      'Ausgabe von 20 ungewiss, inzwischen 20 ausgegeben. Übernehmen bucht eine neue Ausgabe.',
    );
    expect(kennungen()).toHaveLength(1);
    // Wer das gelesen hat und trotzdem ausgibt, meint eine neue.
    await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
    await druecke('Übernehmen', a);
    await waitFor(() => expect(ausgegeben()).toBe(40));
    expect(kennungen()[1]).not.toBe(kennungen()[0]);
    await waitFor(() => expect(zeile(a)).not.toHaveTextContent('ungewiss'));
  });

  it('geht der Hinweis, wenn jemand ihn im Feld gelesen und es wieder geschlossen hat', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere((body) => bucheBewegung(41, body));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('inzwischen 20 ausgegeben'));
    await userEvent.keyboard('{Escape}');
    expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss, inzwischen 20 ausgegeben');
    await druecke(/^Wolldecke ausgeben/, a);
    await userEvent.keyboard('{Escape}');
    expect(zeile(a)).not.toHaveTextContent('ungewiss');
  });

  it('ist es ohne neuen Stand auch nach dem Schließen noch dieselbe Ausgabe', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere();
    server.use(http.get(`${API}/material`, NIE, { once: true }));
    await druecke('Übernehmen', a);
    await within(a).findByRole('alert');
    await userEvent.keyboard('{Escape}');
    // Ein eigener anderer Schritt ändert die Liste, geladen ist sie damit nicht.
    server.use(http.get(`${API}/material`, NIE));
    await waehle(a, 'Trage', 'defekt');
    await waitFor(() => expect(quittung()).toHaveTextContent('Trage: einsatzbereit → defekt'));
    await gibAus(a);
    expect(zeile(a)).toHaveTextContent(`Ausgabe von 20 ungewiss. ${NICHT_DOPPELT}`);
    await druecke('Übernehmen', a);
    await waitFor(() => expect(kennungen()).toHaveLength(2));
    expect(kennungen()[1]).toBe(kennungen()[0]);
  });

  it('übersteht der Hinweis, dass die Akte zuging', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    const weiter = stop();
    verliere((body) => bucheBewegung(41, body));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(kennungen()).toHaveLength(1));
    await geh(3, 'Logistiktrupp');
    weiter();
    await waitFor(() =>
      expect(imRahmen()).toContain('Wolldecke: Ausgabe von 20 ungewiss: Keine Antwort'),
    );
    const b = await geh(1, 'San-Zug');
    await klappe('Material', b);
    await waitFor(() =>
      expect(b).toHaveTextContent('Ausgabe von 20 ungewiss, inzwischen 20 ausgegeben'),
    );
  });

  it('steht der Hinweis auch da, wenn nichts mehr übrig ist, und derselbe Druck geht noch', async () => {
    stand.material = stand.material.map((m) => (m.id === 41 ? { ...m, menge: 20 } : m));
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere((body) => bucheBewegung(41, body));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('inzwischen 20 ausgegeben'));
    await druecke('Übernehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent('20 Wolldecke ausgegeben'));
    expect(ausgegeben()).toBe(20);
    expect(zeile(a)).toBeNull();
  });

  it('zählt auch die Fehlerseite eines Gateways als verlorene Antwort', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    server.use(
      http.post(`${API}/material/41/movements`, () => new HttpResponse('Bad', { status: 504 }), {
        once: true,
      }),
    );
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss'));
  });

  it.each([409, 422])('entscheidet der Server mit %i am zweiten Druck', async (status) => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere();
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss'));
    server.use(
      http.post(`${API}/material/41/movements`, () =>
        HttpResponse.json({ error: 'Einsatz ist beendet' }, { status }),
      ),
    );
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('Einsatz ist beendet'));
    expect(zeile(a)).not.toHaveTextContent('ungewiss');
    await druecke('Abbrechen', a);
    expect(a).not.toHaveTextContent('ungewiss');
  });

  it('entscheidet eine Ablehnung, die nichts über die Ausgabe sagt, nichts', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    verliere();
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss'));
    server.use(
      http.post(`${API}/material/41/movements`, () =>
        HttpResponse.json({ error: 'Keine Berechtigung' }, { status: 403 }),
      ),
    );
    await druecke('Übernehmen', a);
    await waitFor(() => expect(zeile(a)).toHaveTextContent('Keine Berechtigung'));
    expect(zeile(a)).toHaveTextContent('Ausgabe von 20 ungewiss');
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

  it('behauptet das Zurücknehmen einer Ausgabe nicht, wenn jemand anders dieselbe Menge zurücklegt', async () => {
    stand.material = stand.material.map((m) => (m.id === 41 ? { ...m, ausgegeben: 30 } : m));
    renderSeite();
    const a = await akte();
    await gibAus(a);
    await druecke('Übernehmen', a);
    await knopf('Zurücknehmen', a);
    verliere(() => andere(-20));
    await druecke('Zurücknehmen', a);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Ungewiss, ob zurückgenommen: Keine Antwort',
    );
    await waitFor(() => expect(a).toHaveTextContent('20 von 50 übrig'));
    await waitFor(() => expect(stand.client.isFetching()).toBe(0));
    expect(document.body).not.toHaveTextContent(/Zurückgenommen|Nicht zurückgenommen/);
    // Dieselbe Kennung: Der zweite Druck ist ungefährlich.
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent('Zurückgenommen: 20 Wolldecke'));
    expect(ausgegeben()).toBe(10);
  });

  it('nennt, was ungewiss ist, auch wenn es danach nichts mehr zurückzunehmen gibt', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    await druecke('Übernehmen', a);
    await knopf('Zurücknehmen', a);
    verliere((body) => bucheBewegung(41, body));
    await druecke('Zurücknehmen', a);
    await waitFor(() =>
      expect(within(a).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull(),
    );
    expect(within(a).getByRole('alert').parentElement).toHaveTextContent(
      '20 Wolldecke ausgegeben. Ungewiss, ob zurückgenommen: Keine Antwort',
    );
  });

  it('sagt auch die Quittung nur, dass es ungewiss ist', async () => {
    renderSeite();
    const a = await akte();
    await gibAus(a);
    await druecke('Übernehmen', a);
    await knopf('Zurücknehmen', a);
    verliere((body) => bucheBewegung(41, body));
    await userEvent.click(
      within(quittung().parentElement!).getByRole('button', { name: 'Zurücknehmen' }),
    );
    await waitFor(() =>
      expect(quittung().parentElement).toHaveTextContent(
        'Ungewiss, ob zurückgenommen: Keine Antwort',
      ),
    );
    expect(document.body).not.toHaveTextContent(/Nicht zurückgenommen|NICHT abgeschickt/);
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

describe('Wer die Wahl mit Esc verlässt, während es läuft', () => {
  it('bekommt sie nicht zurück, und was inzwischen gesucht ist, bleibt', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'Meier', /als Person anlegen$/);
    const weiter = stop();
    await ohne(a);
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    await userEvent.keyboard('{Escape}');
    const feld = within(a).getByRole('textbox', { name: /^Person, Fahrzeug/ });
    await userEvent.clear(feld);
    await userEvent.type(feld, 'person');
    weiter();
    await steht('Meier', 'ohne Fahrzeug');
    await waitFor(() => expect(stand.client.isFetching()).toBe(0));
    expect(within(a).queryByRole('button', { name: 'Zurück zur Suche' })).toBeNull();
    expect(within(a).getByRole('textbox', { name: /^Person, Fahrzeug/ })).toHaveValue('person');
  });
});

describe('Eine Ablehnung ist überholt, sobald an derselben Sache etwas gelingt', () => {
  it('ein Teil eines Postens nimmt keine andere mit', async () => {
    stand.material = [posten(45, 'Decke', { art: 'verbrauchsgut', menge: 20 })];
    renderSeite();
    const teile = async (a: HTMLElement, wohin: string) => {
      await klappe('Material', a);
      await druecke('Material zuordnen', a);
      await druecke(/^Decke/, a);
      const feld = within(a).getByRole('textbox', { name: 'Menge' });
      await userEvent.clear(feld);
      await userEvent.type(feld, '5');
      await userEvent.click(within(a).getByRole('radio', { name: wohin }));
    };
    const a = await akte();
    lehneAb('material/45/split', 'Dienst nicht erreichbar', 'post');
    await teile(a, 'San-Zug');
    await within(a).findByRole('alert');
    const zwei = await geh(2, 'Betreuungsgruppe');
    await waitFor(() => expect(imRahmen()).toContain('Decke nicht zugeordnet'));
    await teile(zwei, 'Betreuungsgruppe');
    await waitFor(() => expect(quittung()).toHaveTextContent('5 Decke → Betreuungsgruppe'));
    expect(imRahmen()).toContain('Decke nicht zugeordnet');
  });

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

describe('„Zurücknehmen“ gibt es nur, wo ein Aufruf den ganzen Stand davor herstellt', () => {
  const hole = async (a: HTMLElement, name: string) => {
    await sucheKraft(a, name.slice(-4), RegExp(`^${name}`));
    await druecke(`${name} zuordnen`, a);
    await screen.findByRole('group', { name });
  };
  /** Quittiert ist es, zurück geht es nirgends. */
  const ohneRueckweg = async (text: string) => {
    await waitFor(() => expect(quittung()).toHaveTextContent(text));
    await waitFor(() => expect(stand.client.isFetching()).toBe(0));
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  };

  it('nicht am freien Fahrzeug, dessen Besatzung mitkommt', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, '99-9', RegExp(`^${FREI}`));
    expect(satz(a)).toContain('Mit Person 5. Lässt sich nicht zurücknehmen.');
    await druecke(`${FREI} zuordnen`, a);
    await steht('Person 5', FREI);
    await ohneRueckweg(`${FREI} → San-Zug`);
  });

  it('am freien Fahrzeug ohne Besatzung schon', async () => {
    stand.personal = stand.personal.filter((p) => p.id !== 5);
    renderSeite();
    const a = await akte();
    await sucheKraft(a, '99-9', RegExp(`^${FREI}`));
    expect(satz(a)).not.toContain('Lässt sich nicht zurücknehmen.');
    await druecke(`${FREI} zuordnen`, a);
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent(`Zurückgenommen: ${FREI}`));
    expect(stand.fahrzeuge.find((f) => f.id === 31)!.einheit_id).toBeNull();
  });

  it.each([
    ['ohne Einheit', null],
    ['aus der Einheit, die es holt', 1],
  ])('nicht am Fahrzeug einer anderen Einheit, auf dem jemand %s sitzt', async (_, einheit) => {
    stand.personal = [...stand.personal, { ...person(7, einheit), fahrzeug_id: 30 }];
    renderSeite();
    const a = await akte();
    await sucheKraft(a, '41-1', RegExp(`^${FREMD}`));
    expect(satz(a)).toContain('Lässt sich nicht zurücknehmen.');
    await druecke(`${FREMD} zuordnen`, a);
    await screen.findByRole('group', { name: FREMD });
    await ohneRueckweg(`${FREMD} → San-Zug`);
  });

  it('nicht für eine Person, die von einem Fahrzeug außerhalb ihrer Einheit absteigt', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'person 5', /^Person 5/);
    expect(satz(a)).toContain(`Steigt von ${FREI} ab. Lässt sich nicht zurücknehmen.`);
    await ohne(a);
    await steht('Person 5', 'ohne Fahrzeug');
    await ohneRueckweg('Person 5 → San-Zug');
  });

  it('auch an ihrer Zeile in der Einheit steht es vorher da', async () => {
    stand.personal = [{ ...person(1, 1), fahrzeug_id: 30 }, person(2, 1)];
    renderSeite();
    const a = await akte();
    const zeile = (await knopf(/^Person 1 /, a)).closest('li')!;
    expect(zeile).not.toHaveTextContent('Lässt sich nicht zurücknehmen.');
    await druecke(/^Person 1 /, a);
    expect(a.querySelector('[data-person="1"]')).toHaveTextContent(
      'Lässt sich nicht zurücknehmen.',
    );
    await waehle(a, 'Person 1', `auf ${EINS}`);
    await steht('Person 1', EINS);
    await ohneRueckweg(`Person 1 → ${EINS}`);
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

  it('nicht für „Alle auf eines“', async () => {
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    expect(
      await within(a).findByRole('radiogroup', { name: 'Alle 2 ohne Fahrzeug' }),
    ).toHaveAccessibleDescription('Lässt sich nicht zurücknehmen.');
    await alleAuf(a);
    await steht('Person 2', EINS);
    await ohneRueckweg(`2 ohne Fahrzeug → ${EINS}`);
  });

  it('nicht am gelösten Fahrzeug, auf dem jemand ohne Einheit sitzt', async () => {
    stand.personal = [...stand.personal, { ...person(7, null), fahrzeug_id: 20 }];
    renderSeite();
    const a = await akte();
    const eins = await screen.findByRole('group', { name: EINS });
    await waitFor(() => expect(eins).toHaveTextContent('Lässt sich nicht zurücknehmen.'));
    expect(screen.getByRole('group', { name: 'Musterstadt 83-2' })).not.toHaveTextContent(
      'Lässt sich nicht zurücknehmen.',
    );
    await druecke('Fahrzeug aus der Einheit', eins);
    await waitFor(() => expect(within(a).queryByRole('group', { name: EINS })).toBeNull());
    await ohneRueckweg(`${EINS} → nicht eingeteilt`);
  });

  it('nicht für jemanden aus dem Stamm und nicht für neu Angelegte', async () => {
    stand.stammFahrzeuge = [
      { id: 60, funkrufname: 'Akkon 1', dienststatus: 'in_dienst' } as unknown as Fahrzeug,
    ];
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'Akkon', /^Akkon 1/);
    expect(satz(a)).toContain('Lässt sich nicht zurücknehmen.');
    await sucheKraft(a, 'Meier', /als Person anlegen$/);
    expect(satz(a)).toContain('Lässt sich nicht zurücknehmen.');
    await ohne(a);
    await steht('Meier', 'ohne Fahrzeug');
    await ohneRueckweg('Meier → San-Zug');
  });

  it('nicht für den Teil eines Postens, für den ganzen schon', async () => {
    stand.material = [posten(45, 'Decke', { art: 'verbrauchsgut', menge: 20 })];
    renderSeite();
    const a = await akte();
    await klappe('Material', a);
    await druecke('Material zuordnen', a);
    await druecke(/^Decke/, a);
    expect(satz(a)).not.toContain('Lässt sich nicht zurücknehmen.');
    const feld = within(a).getByRole('textbox', { name: 'Menge' });
    await userEvent.clear(feld);
    await userEvent.type(feld, '5');
    expect(satz(a)).toContain('Lässt sich nicht zurücknehmen.');
  });

  it('nicht für neu angelegtes Material und nicht für eine neue Sprechgruppe', async () => {
    renderSeite();
    const a = await akte();
    await klappe('Material', a);
    await druecke('Material zuordnen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Material suchen' }), 'Spende');
    await druecke(/^„Spende“ anlegen/, a);
    expect(satz(a)).toContain('Lässt sich nicht zurücknehmen.');
    await druecke('Fertig', a);
    await klappe('Funk', a);
    await druecke('Sprechgruppe zuordnen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Sprechgruppe suchen' }), '777');
    expect(await knopf('„TMO 777“ anlegen', a)).toHaveAccessibleDescription(
      /Lässt sich nicht zurücknehmen\.$/,
    );
    await druecke('„TMO 777“ anlegen', a);
    await knopf('777 lösen', a);
    await ohneRueckweg('777 zugeordnet');
  });

  it.each<[string, () => void]>([
    [
      'sitzt jemand anders darauf',
      () => {
        stand.personal = stand.personal.map((p) => (p.id === 1 ? { ...p, fahrzeug_id: 30 } : p));
      },
    ],
    [
      'ist jemand davon abgestiegen',
      () => {
        stand.personal = stand.personal.map((p) => (p.id === 6 ? { ...p, fahrzeug_id: null } : p));
      },
    ],
    ['führt eine mitgekommene Person die Einheit', () => setze({ fuehrer_id: 6 })],
    [
      'steht das Fahrzeug in einem Raum',
      () => {
        stand.fahrzeuge = stand.fahrzeuge.map((f) =>
          f.id === 30 ? { ...f, aktueller_br_id: 3 } : f,
        );
      },
    ],
  ])('geht weg am geholten Fahrzeug: Inzwischen %s', async (_, tu) => {
    renderSeite();
    const a = await akte();
    await hole(a, FREMD);
    await knopf('Zurücknehmen', a);
    tu();
    await neuLaden();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
  });

  it('geht weg am freien Fahrzeug, das jemand weitergibt, auch wenn der Führer der Einheit darauf sitzt', async () => {
    setze({ fuehrer_id: 1 });
    stand.personal = [{ ...person(1, 1), fahrzeug_id: 31 }, person(2, 1)];
    renderSeite();
    const a = await akte();
    await hole(a, FREI);
    await knopf('Zurücknehmen', a);
    await waitFor(() => expect(stand.client.isFetching()).toBe(0));
    stand.fahrzeuge = stand.fahrzeuge.map((f) => (f.id === 31 ? { ...f, einheit_id: 2 } : f));
    await neuLaden();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
  });

  it('geht mit dem nächsten Schritt, auch wenn der selbst keinen Rückweg hat', async () => {
    renderSeite();
    const a = await akte();
    // Besatzung
    await waehle(a, 'Person 1', `auf ${EINS}`);
    await knopf('Zurücknehmen', a);
    await sucheKraft(a, 'Meier', /als Person anlegen$/);
    await ohne(a);
    await ohneRueckweg('Meier → San-Zug');
    // Material
    await klappe('Material', a);
    await waehle(a, 'Trage', 'defekt');
    await knopf('Zurücknehmen', a);
    await druecke('Material zuordnen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Material suchen' }), 'Spende');
    await druecke(/^„Spende“ anlegen/, a);
    await userEvent.click(await within(a).findByRole('radio', { name: 'San-Zug' }));
    await ohneRueckweg('Spende → San-Zug');
    // Funk
    await klappe('Funk', a);
    await druecke('Sprechgruppe zuordnen', a);
    await druecke(/^TMO 311/, a);
    await knopf('Zurücknehmen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Sprechgruppe suchen' }), '777');
    await druecke('„TMO 777“ anlegen', a);
    await ohneRueckweg('777 zugeordnet');
  });

  it('scheitert der nächste Schritt, bleibt er', async () => {
    renderSeite();
    const a = await akte();
    await waehle(a, 'Person 1', `auf ${EINS}`);
    await knopf('Zurücknehmen', a);
    lehneAb('personnel', 'Einsatz ist beendet', 'post');
    await sucheKraft(a, 'Meier', /als Person anlegen$/);
    await ohne(a);
    await within(a).findByRole('alert');
    expect(await knopf('Zurücknehmen', a)).toBeVisible();
  });

  it('nennt die Quittung den Ort, den der Server meldet', async () => {
    renderSeite();
    const a = await akte();
    await klappe('Material', a);
    await druecke('Material zuordnen', a);
    await druecke(/^Zelt/, a);
    server.use(
      http.patch(`${API}/material/43`, () => {
        stand.material = stand.material.map((m) => (m.id === 43 ? { ...m, einheit_id: 2 } : m));
        return HttpResponse.json(stand.material.find((m) => m.id === 43));
      }),
    );
    await userEvent.click(await within(a).findByRole('radio', { name: 'San-Zug' }));
    await ohneRueckweg('Zelt → Betreuungsgruppe');
    expect(quittung()).not.toHaveTextContent('San-Zug');
  });

  it('geht weg am gelösten Fahrzeug, sobald es in einem Raum steht', async () => {
    renderSeite();
    const a = await akte();
    await druecke('Fahrzeug aus der Einheit', await screen.findByRole('group', { name: EINS }));
    await knopf('Zurücknehmen', a);
    stand.fahrzeuge = stand.fahrzeuge.map((f) => (f.id === 20 ? { ...f, aktueller_br_id: 3 } : f));
    await neuLaden();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
  });

  it('geht weg an der Person, sobald sie ihre neue Einheit führt', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, 'person 6', /^Person 6/);
    await ohne(a);
    await steht('Person 6', 'ohne Fahrzeug');
    await knopf('Zurücknehmen', a);
    setze({ fuehrer_id: 6 });
    await neuLaden();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
  });

  it('geht weg, wenn der Server den Schritt anders ausführte', async () => {
    renderSeite();
    const a = await akte();
    await sucheKraft(a, '41-1', RegExp(`^${FREMD}`));
    // Person 6 bleibt, wo sie war: Gerade macht sie jemand zum Führer der Betreuungsgruppe.
    setze({ fuehrer_id: 6 }, 2);
    // Der neue Stand räumt die Quittung weg. Er wartet, bis sie gesehen ist.
    let weiter = () => {};
    const gesehen = new Promise<void>((r) => (weiter = r));
    server.use(
      http.get(`${API}/personnel`, async () => {
        await gesehen;
        return HttpResponse.json(stand.personal);
      }),
    );
    await druecke(`${FREMD} zuordnen`, a);
    await waitFor(() => expect(quittung()).toHaveTextContent(`${FREMD} → San-Zug`));
    await screen.findAllByRole('button', { name: 'Zurücknehmen' });
    weiter();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
    expect(personJetzt(6)).toEqual([2, 30]);
  });

  it('gilt als zurückgenommen, wenn nur die Antwort verloren ging', async () => {
    renderSeite();
    const a = await akte();
    await hole(a, FREMD);
    await knopf('Zurücknehmen', a);
    verliereAntwort('units/2/vehicles/30', 'put', () => {
      stand.fahrzeuge = stand.fahrzeuge.map((f) => (f.id === 30 ? { ...f, einheit_id: 2 } : f));
      stand.personal = stand.personal.map((p) => (p.id === 6 ? { ...p, einheit_id: 2 } : p));
    });
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent(`Zurückgenommen: ${FREMD}`));
    expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(alarme()).toEqual([]);
  });

  it('bleibt mit dem Grund stehen, wenn der Server es nicht tat', async () => {
    renderSeite();
    const a = await akte();
    await hole(a, FREMD);
    await knopf('Zurücknehmen', a);
    verliereAntwort('units/2/vehicles/30', 'put');
    await druecke('Zurücknehmen', a);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Ungewiss, ob zurückgenommen: Keine Antwort',
    );
    await waitFor(() => expect(stand.client.isFetching()).toBe(0));
    await druecke('Zurücknehmen', a);
    await waitFor(() => expect(quittung()).toHaveTextContent(`Zurückgenommen: ${FREMD}`));
    expect(personJetzt(6)).toEqual([2, 30]);
  });
});

describe('Die Sperre endet mit der Antwort, nicht mit dem Nachladen', () => {
  const NIE = () => new Promise<never>(() => {});

  it('nach einer Ausgabe', async () => {
    renderSeite();
    const a = await akte();
    await klappe('Material', a);
    await druecke(/^Wolldecke ausgeben/, a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
    server.use(http.get(`${API}/material`, NIE));
    await druecke('Übernehmen', a);
    expect(await knopf(/^Trage /, a)).not.toHaveAttribute('aria-disabled');
    await waitFor(() =>
      expect(a.querySelector('[data-posten="41"]')).toHaveTextContent('30 von 50 übrig'),
    );
  });

  it.each<[string, string, string, (a: HTMLElement) => Promise<void>]>([
    [
      'der Besatzung',
      'personnel',
      'put personnel/1/placement',
      (a) => waehle(a, 'Person 1', `auf ${EINS}`),
    ],
    [
      'dem Material',
      'material',
      'patch material/40',
      async (a) => {
        await klappe('Material', a);
        await waehle(a, 'Trage', 'defekt');
      },
    ],
    [
      'einer Angabe',
      'units',
      'patch units/1',
      async (a) => {
        await klappe('Funk', a);
        await druecke(/^Funkrufname/, a);
        await userEvent.type(within(a).getByRole('textbox', { name: 'Funkrufname' }), 'x{Enter}');
      },
    ],
  ])('nach einem Konflikt an %s spätestens nach zwei Sekunden', async (_, liste, ziel, tu) => {
    const [methode, pfad] = ziel.split(' ') as ['put' | 'patch', string];
    renderSeite();
    const a = await akte();
    await waitFor(() => expect(stand.client.isFetching()).toBe(0));
    server.use(
      http[methode](`${API}/${pfad}`, () =>
        HttpResponse.json({ error: 'anders gemeldet', grund: 'veraltet' }, { status: 409 }),
      ),
      http.get(`${API}/${liste}`, NIE),
    );
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await tu(a);
    expect(alarme(a)).toEqual([]);
    await vergehe(2000);
    expect(alarme(a)).toEqual([expect.stringContaining('anders gemeldet')]);
    expect([...a.querySelectorAll('[aria-busy="true"]')]).toEqual([]);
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

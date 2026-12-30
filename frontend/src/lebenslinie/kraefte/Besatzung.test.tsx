import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Fahrzeug, Personal } from '../../api/types';
import { modulRecht } from '../../einsatz/rechte';
import { rechteFuer } from '../../test/rechte';
import { checkSchreibweg } from './akteFaelle';
import {
  akte,
  clearStand,
  druecke,
  fahrzeug,
  klappe,
  knopf,
  lehneAb,
  neuLaden,
  quittung,
  renderSeite,
  resetStand,
  stand,
  stop,
  verliertAntwort,
} from './akteUmgebung';
import { person } from './kraefteFixture';

/** Die API-Schicht legt jeder Anlage eine Kennung bei (LLH-2695). */
const kennung = expect.any(String) as string;

// Das Druckblatt steht hier nicht zur Prüfung; es nennte jede Einheit ein zweites Mal.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));
beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(clearStand);

const EINS = 'Musterstadt 83-1';
const ZWEI = 'Musterstadt 83-2';
const FREMD = 'Musterstadt 41-1';
const stammPerson = (id: number, name: string, labels: string[] = []) =>
  ({
    id,
    name,
    dienststatus: 'in_dienst',
    ist_demo: false,
    qualifikationen: labels.map((label, i) => ({ id: i + 1, label })),
  }) as unknown as Personal;
const mitStamm = () => {
  stand.stammPersonal = [stammPerson(50, 'Zoe Stamm', ['Notarzt']), stammPerson(51, 'Udo Stamm')];
  stand.stammFahrzeuge = [
    { id: 60, funkrufname: 'Akkon 1', dienststatus: 'in_dienst' } as unknown as Fahrzeug,
  ];
};
const mitFremden = () => {
  stand.personal = [
    person(1, 1),
    person(2, 1),
    person(5, null),
    { ...person(6, 2), fahrzeug_id: 30 },
  ];
  stand.fahrzeuge = [
    ...stand.fahrzeuge,
    fahrzeug(30, FREMD, 2, 2),
    fahrzeug(31, 'Musterstadt 99-9', null, 2),
  ];
};

/** Tippt eine Möglichkeit an; ist die Wahl noch zu, öffnet sie. */
const waehle = async (a: HTMLElement, zeile: string, option: string) => {
  if (!within(a).queryByRole('radiogroup', { name: zeile })) await druecke(RegExp(`^${zeile} `), a);
  const gruppe = await within(a).findByRole('radiogroup', { name: zeile });
  await userEvent.click(within(gruppe).getByRole('radio', { name: option }));
};
/** Sucht eine Kraft und führt es aus; nach einer Ablehnung steht sie noch da. */
const ordneZu = (treffer: RegExp, suche: string, option?: string) => async (a: HTMLElement) => {
  const zurueck = within(a).queryByRole('button', { name: 'Zurück zur Suche' });
  if (!zurueck) {
    if (!within(a).queryByRole('button', { name: 'Fertig' })) await druecke('Zuordnen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: /suchen$/ }), suche);
    await druecke(treffer, a);
  }
  await userEvent.click(
    option
      ? await within(a).findByRole('radio', { name: option })
      : await within(a).findByRole('button', { name: /^(?!Material|Sprechgruppe).* zuordnen$/ }),
  );
};
const gruppe = (name: string) => screen.findByRole('group', { name });
const steht = async (wer: string, wo: string) =>
  waitFor(async () => expect(await gruppe(wo)).toHaveTextContent(wer));
const block = async () =>
  within(await akte()).findByRole('region', { name: 'Fahrzeuge und Besatzung' });

checkSchreibweg('Eine Person auf ein Fahrzeug', {
  taste: /^Person 1 /,
  sendeTaste: `auf ${EINS}`,
  tu: (a) => waehle(a, 'Person 1', `auf ${EINS}`),
  sendet: [
    'PUT personnel/1/placement',
    {
      unit_id: 1,
      vehicle_id: 20,
      expected: { unit_id: 1, vehicle_id: null },
    },
  ],
  gelungen: () => steht('Person 1', EINS),
  imRahmen: 'Person 1 nicht umgesetzt',
  fokus: /^Person 1 /,
});

checkSchreibweg('Eine Person aus der Einheit', {
  taste: /^Person 1 /,
  sendeTaste: 'aus der Einheit',
  tu: (a) => waehle(a, 'Person 1', 'aus der Einheit'),
  sendet: [
    'PUT personnel/1/placement',
    { unit_id: null, vehicle_id: null, expected: { unit_id: 1, vehicle_id: null } },
  ],
  gelungen: async () =>
    void (await within(await block()).findByText('Person 1 → nicht eingeteilt')),
  imRahmen: 'Person 1 nicht umgesetzt',
  fokus: 'Zuordnen',
});

checkSchreibweg('Eine freie Person zuordnen', {
  vorher: mitFremden,
  taste: 'Zuordnen',
  sendeTaste: `auf ${ZWEI}`,
  tu: ordneZu(/^Person 5/, 'person 5', `auf ${ZWEI}`),
  sendet: [
    'PUT personnel/5/placement',
    { unit_id: 1, vehicle_id: 21, expected: { unit_id: null, vehicle_id: null } },
  ],
  gelungen: () => steht('Person 5', ZWEI),
  imRahmen: 'Person 5 nicht zugeordnet',
});

checkSchreibweg('Eine Person einer anderen Einheit nehmen', {
  vorher: mitFremden,
  taste: 'Zuordnen',
  sendeTaste: 'ohne Fahrzeug',
  tu: ordneZu(/^Person 6/, 'person 6', 'ohne Fahrzeug'),
  sendet: [
    'PUT personnel/6/placement',
    { unit_id: 1, vehicle_id: null, expected: { unit_id: 2, vehicle_id: 30 } },
  ],
  gelungen: () => steht('Person 6', 'ohne Fahrzeug'),
  imRahmen: 'Person 6 nicht zugeordnet',
});

checkSchreibweg('Ein freies Fahrzeug zuordnen', {
  vorher: mitFremden,
  taste: 'Zuordnen',
  sendeTaste: 'Musterstadt 99-9 zuordnen',
  tu: ordneZu(/^Musterstadt 99-9/, '99-9'),
  sendet: ['PUT units/1/vehicles/31?expected_unassigned=1', null],
  gelungen: async () => void (await gruppe('Musterstadt 99-9')),
  imRahmen: 'Musterstadt 99-9 nicht zugeordnet',
});

checkSchreibweg('Ein Fahrzeug einer anderen Einheit nehmen', {
  vorher: mitFremden,
  taste: 'Zuordnen',
  sendeTaste: `${FREMD} zuordnen`,
  tu: ordneZu(/^Musterstadt 41-1/, '41-1'),
  sendet: ['PUT units/1/vehicles/30?expected_unit_id=2', null],
  gelungen: () => steht('Person 6', FREMD),
  imRahmen: `${FREMD} nicht zugeordnet`,
});

checkSchreibweg('Eine Person aus dem Stamm holen', {
  vorher: mitStamm,
  taste: 'Zuordnen',
  sendeTaste: `auf ${EINS}`,
  tu: ordneZu(/^Zoe Stamm/, 'notarzt', `auf ${EINS}`),
  sendet: ['POST personnel/bulk', { personal_ids: [50], einheit_id: 1, fahrzeug_id: 20 }],
  gelungen: () => steht('Zoe Stamm', EINS),
  imRahmen: 'Zoe Stamm nicht zugeordnet',
});

checkSchreibweg('Ein Fahrzeug aus dem Stamm holen', {
  vorher: mitStamm,
  taste: 'Zuordnen',
  sendeTaste: 'Akkon 1 zuordnen',
  tu: ordneZu(/^Akkon 1/, 'akkon'),
  sendet: ['POST vehicles/bulk', { fahrzeug_ids: [60], einheit_id: 1 }],
  gelungen: async () => void (await gruppe('Akkon 1')),
  imRahmen: 'Akkon 1 nicht zugeordnet',
});

checkSchreibweg('Eine Person anlegen, die es nirgends gibt', {
  taste: 'Zuordnen',
  sendeTaste: 'ohne Fahrzeug',
  tu: ordneZu(/als Person anlegen$/, 'Meier', 'ohne Fahrzeug'),
  sendet: ['POST personnel', { adhoc: { name: 'Meier' }, client_id: kennung }],
  gelungen: () => steht('Meier', 'ohne Fahrzeug'),
  imRahmen: 'Meier nicht zugeordnet',
});

checkSchreibweg('Ein Fahrzeug anlegen, das es nirgends gibt', {
  taste: 'Zuordnen',
  sendeTaste: 'Florian 7 zuordnen',
  tu: ordneZu(/als Fahrzeug anlegen$/, 'Florian 7'),
  sendet: ['POST vehicles', { adhoc: { funkrufname: 'Florian 7' }, client_id: kennung }],
  gelungen: async () => void (await gruppe('Florian 7')),
  imRahmen: 'Florian 7 nicht zugeordnet',
});

const einFahrzeug = () => {
  stand.fahrzeuge = [stand.fahrzeuge[0]];
};
checkSchreibweg('Ein Fahrzeug aus der Einheit lösen', {
  vorher: einFahrzeug,
  taste: 'Fahrzeug aus der Einheit',
  sendeTaste: 'Fahrzeug aus der Einheit',
  tu: (a) => druecke('Fahrzeug aus der Einheit', a),
  sendet: ['DELETE units/1/vehicles/20', null],
  gelungen: async () => {
    await within(await block()).findByText(`${EINS} → nicht eingeteilt`);
  },
  imRahmen: `${EINS} nicht gelöst`,
  fokus: 'Zuordnen',
});

checkSchreibweg('Alle ohne Fahrzeug auf eines', {
  taste: 'Zuordnen',
  sendeTaste: `auf ${EINS}`,
  tu: async (a) => {
    if (!within(a).queryByRole('button', { name: 'Fertig' })) await druecke('Zuordnen', a);
    const wahl = within(a).getByRole('radiogroup', { name: 'Alle 2 ohne Fahrzeug' });
    await userEvent.click(within(wahl).getByRole('radio', { name: `auf ${EINS}` }));
  },
  sendet: ['POST vehicles/20/crew', { ep_ids: [1, 2], expected: { unit_id: 1, vehicle_id: null } }],
  gelungen: () => steht('Person 2', EINS),
  imRahmen: `Nicht auf ${EINS} gesetzt`,
});

describe('Der Rückweg der Besatzung', () => {
  const nimmZurueck = async () =>
    userEvent.click(await within(await block()).findByRole('button', { name: 'Zurücknehmen' }));
  const zuletzt = () => stand.gesendet[stand.gesendet.length - 1];

  it('setzt die Person zurück, gegen den Stand, den der Schritt gesetzt hat', async () => {
    renderSeite();
    await waehle(await akte(), 'Person 1', `auf ${EINS}`);
    await steht('Person 1', EINS);
    await nimmZurueck();
    await steht('Person 1', 'ohne Fahrzeug');
    expect(zuletzt()).toEqual([
      'PUT personnel/1/placement',
      { unit_id: 1, vehicle_id: null, expected: { unit_id: 1, vehicle_id: 20 } },
    ]);
  });

  it('gibt es nicht, wo mit dem Weggang die Führung endet, und das steht vorher da', async () => {
    stand.einheiten = stand.einheiten.map((e) => (e.id === 1 ? { ...e, fuehrer_id: 1 } : e));
    renderSeite();
    const a = await akte();
    await druecke(/^Person 1 /, a);
    expect(
      await within(a).findByText('Endet die Führung: Lässt sich nicht zurücknehmen.'),
    ).toBeVisible();
    await waehle(a, 'Person 1', 'aus der Einheit, Führung endet');
    await waitFor(() =>
      expect(quittung()).toHaveTextContent(
        'Person 1 → nicht eingeteilt, Führung von San-Zug endet',
      ),
    );
    expect(within(await block()).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  });

  it('gibt ein genommenes Fahrzeug der anderen Einheit zurück', async () => {
    mitFremden();
    renderSeite();
    await ordneZu(/^Musterstadt 41-1/, '41-1')(await akte());
    await gruppe(FREMD);
    await nimmZurueck();
    await waitFor(() => expect(screen.queryByRole('group', { name: FREMD })).toBeNull());
    expect(zuletzt()[0]).toBe('PUT units/2/vehicles/30?expected_unit_id=1');
  });

  it('geht, wenn jemand anders die Person umsetzt', async () => {
    renderSeite();
    await waehle(await akte(), 'Person 1', `auf ${EINS}`);
    await within(await block()).findByRole('button', { name: 'Zurücknehmen' });
    stand.personal = stand.personal.map((p) => (p.id === 1 ? { ...p, fahrzeug_id: 21 } : p));
    await neuLaden();
    await waitFor(async () =>
      expect(within(await block()).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull(),
    );
  });
});

describe('War jemand schneller', () => {
  /** Ein anderer setzt die Person um, und diese Seite weiß es noch nicht. */
  const fremd = (einheit_id: number | null, fahrzeug_id: number | null) => {
    stand.personal = stand.personal.map((p) =>
      p.id === 1 ? { ...p, einheit_id, fahrzeug_id } : p,
    );
  };

  it('sagt, wo die Person jetzt ist, auch wenn ihre Zeile weg ist', async () => {
    renderSeite();
    const a = await akte();
    await knopf(/^Person 1 /, a);
    fremd(2, null);
    await waehle(a, 'Person 1', `auf ${EINS}`);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Person 1 nicht umgesetzt: inzwischen bei Betreuungsgruppe, ohne Fahrzeug',
    );
    expect(within(a).queryByRole('button', { name: /^Person 1 / })).toBeNull();
    expect(document.body).not.toHaveFocus();
  });

  it('ist es kein Fehler, wenn sie schon dort sitzt', async () => {
    renderSeite();
    const a = await akte();
    await knopf(/^Person 1 /, a);
    fremd(1, 20);
    await waehle(a, 'Person 1', `auf ${EINS}`);
    await steht('Person 1', EINS);
    expect(within(a).queryByRole('alert')).toBeNull();
  });

  /** Ein anderer hängt ein Fahrzeug um, und diese Seite weiß es noch nicht. */
  const fremdesFahrzeug = (id: number, einheit_id: number | null) => {
    stand.fahrzeuge = stand.fahrzeuge.map((f) => (f.id === id ? { ...f, einheit_id } : f));
  };

  it('nimmt nicht zurück, was ein anderer zuordnete', async () => {
    mitFremden();
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    await knopf(/^Musterstadt 99-9/, a);
    fremdesFahrzeug(31, 1);
    await ordneZu(/^Musterstadt 99-9/, '99-9')(a);
    await waitFor(() => expect(quittung()).toHaveTextContent('Musterstadt 99-9 war schon dort'));
    await gruppe('Musterstadt 99-9');
    expect(within(await block()).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(within(a).queryByRole('alert')).toBeNull();
  });

  it('sagt beim Lösen, dass das Fahrzeug schon gelöst ist', async () => {
    einFahrzeug();
    renderSeite();
    const a = await akte();
    await knopf('Fahrzeug aus der Einheit', a);
    fremdesFahrzeug(20, null);
    await druecke('Fahrzeug aus der Einheit', a);
    await waitFor(() => expect(quittung()).toHaveTextContent(`${EINS} war schon dort`));
    expect(within(await block()).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(within(a).queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('group', { name: EINS })).toBeNull();
  });

  it('sagt beim Lösen, bei wem das Fahrzeug inzwischen steht', async () => {
    einFahrzeug();
    renderSeite();
    const a = await akte();
    await knopf('Fahrzeug aus der Einheit', a);
    fremdesFahrzeug(20, 2);
    await druecke('Fahrzeug aus der Einheit', a);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      `${EINS} nicht gelöst: inzwischen bei Betreuungsgruppe`,
    );
    expect(screen.queryByRole('group', { name: EINS })).toBeNull();
  });

  it('nimmt der zweite Versuch in der Suche den neuen Stand', async () => {
    mitFremden();
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    await druecke(/^Person 5/, a);
    stand.personal = stand.personal.map((p) => (p.id === 5 ? { ...p, einheit_id: 2 } : p));
    await userEvent.click(within(a).getByRole('radio', { name: 'ohne Fahrzeug' }));
    expect(await within(a).findByText('Kommt von Betreuungsgruppe.')).toBeInTheDocument();
    await userEvent.click(within(a).getByRole('radio', { name: 'ohne Fahrzeug' }));
    await steht('Person 5', 'ohne Fahrzeug');
    expect(within(a).queryByRole('alert')).toBeNull();
  });
});

describe('Zuordnen', () => {
  it('ist ein Suchfeld: erst nicht eingeteilte, dann Stamm, dann andere Einheiten', async () => {
    mitFremden();
    mitStamm();
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    await within(a).findByText('Zoe Stamm');
    const teile = within(await block())
      .getAllByRole('region')
      .map((r) => r.getAttribute('aria-label'));
    expect(teile).toEqual(['Nicht eingeteilt', 'Aus dem Stamm', 'Bei anderer Einheit']);
    expect(within(a).getByRole('button', { name: 'Person 6 Betreuungsgruppe' })).toBeVisible();
  });

  it('nennt vorher, wen es wo wegnimmt', async () => {
    mitFremden();
    stand.einheiten = stand.einheiten.map((e) => (e.id === 2 ? { ...e, fuehrer_id: 6 } : e));
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    await druecke(/^Person 6/, a);
    expect(
      within(a).getByText(
        `Kommt von Betreuungsgruppe, ${FREMD}. Die Führung von Betreuungsgruppe endet. Lässt sich nicht zurücknehmen.`,
      ),
    ).toBeInTheDocument();
    expect(stand.gesendet).toEqual([]);
  });

  it('steht nach dem Zuordnen wieder in der leeren Suche', async () => {
    mitFremden();
    renderSeite();
    const a = await akte();
    await ordneZu(/^Person 5/, 'person 5', 'ohne Fahrzeug')(a);
    const suche = await within(a).findByRole('textbox', { name: /suchen$/ });
    expect(suche).toHaveValue('');
    await waitFor(() => expect(suche).toHaveFocus());
  });

  it('geht mit Esc zurück zur Suche, und der Fokus geht mit', async () => {
    mitFremden();
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: /suchen$/ }), 'person 5');
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    expect(within(a).getByRole('radio', { name: `auf ${EINS}` })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    const suche = within(a).getByRole('textbox', { name: /suchen$/ });
    expect(suche).toHaveFocus();
    expect(suche).toHaveValue('person 5');
  });

  it('hält die Akte nicht: Eine Suche ist nichts Begonnenes', async () => {
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    await userEvent.type(within(a).getByRole('textbox', { name: /suchen$/ }), 'x');
    await druecke('Schließen', a);
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    expect(screen.getByTestId('adresse')).toHaveTextContent('/einsaetze/7/kraefteuebersicht');
  });

  it('legt beim zweiten Versuch niemanden doppelt an', async () => {
    renderSeite();
    const a = await akte();
    const tu = ordneZu(/als Person anlegen$/, 'Meier', 'ohne Fahrzeug');
    lehneAb('personnel/92/placement', 'Einheit ist voll', 'put');
    await tu(a);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Meier nicht zugeordnet: Einheit ist voll',
    );
    await tu(a);
    await steht('Meier', 'ohne Fahrzeug');
    expect(stand.gesendet.filter(([was]) => was === 'POST personnel')).toHaveLength(1);
    expect(within(a).queryByRole('alert')).toBeNull();
  });

  it('behauptet ohne Antwort nicht, dass niemand zugeordnet ist (LLH-2740)', async () => {
    renderSeite();
    const a = await akte();
    const tu = ordneZu(/als Person anlegen$/, 'Meier', 'ohne Fahrzeug');
    verliertAntwort('personnel/92/placement', 'put');
    await tu(a);
    const grund = await within(a).findByRole('alert');
    expect(grund).toHaveTextContent(/^Meier: Keine Antwort — /);
    expect(grund).not.toHaveTextContent('nicht zugeordnet');
  });

  it('geht auch, wenn der Bestand nicht zu lesen ist', async () => {
    mitFremden();
    renderSeite();
    const a = await akte();
    await druecke('Zuordnen', a);
    expect(
      await within(a).findByText('Stamm Personal und Fahrzeuge nicht geladen'),
    ).toBeInTheDocument();
    expect(await knopf(/^Person 5/, a)).toBeVisible();
  });

  it('hält eine andere Einheit nicht auf', async () => {
    renderSeite();
    const weiter = stop();
    await waehle(await akte(), 'Person 1', `auf ${EINS}`);
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    stand.geh('/einsaetze/7/kraefteuebersicht?einheit=2');
    const andere = await akte('Betreuungsgruppe');
    expect(await knopf('Zuordnen', andere)).not.toHaveAttribute('aria-disabled');
    weiter();
  });
});

describe('Ohne Schreibrecht an Fahrzeugen', () => {
  it('nennt den Grund an jedem Fahrzeug und lässt nur die Einheit zu', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter(
        (r) => r !== modulRecht('fahrzeuge', 'write'),
      ),
    };
    stand.personal = [person(1, 1), { ...person(2, 1), fahrzeug_id: 20 }];
    renderSeite();
    const a = await akte();
    await druecke(/^Person 1 /, a);
    const eins = await within(a).findByRole('radiogroup', { name: 'Person 1' });
    expect(within(eins).getByRole('radio', { name: `auf ${EINS}` })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(eins).getByRole('radio', { name: 'aus der Einheit' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });
});

describe('Was die Einheit kann', () => {
  const soll = (anzahl: number) => [{ qualifikation_id: 1, label: 'Notarzt', anzahl }];
  beforeEach(() => {
    mitStamm();
    stand.personal = [{ ...person(1, 1), personal_id: 50 }, person(2, 1)];
  });

  it('nennt es in ruhiger Schrift', async () => {
    renderSeite();
    expect(await within(await block()).findByText('Notarzt 1')).toBeInTheDocument();
    expect(within(await block()).queryByText('Fehlt')).toBeNull();
  });

  it('hebt nur hervor, was gefordert ist und fehlt', async () => {
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1 ? ({ ...e, quali_soll: soll(2) } as typeof e) : e,
    );
    renderSeite();
    const fehlt = await within(await block()).findByText('Fehlt');
    expect(fehlt.nextElementSibling).toHaveTextContent('Notarzt 1');
    expect(fehlt.nextElementSibling!.querySelector('[data-art="beachten"]')).not.toBeNull();
  });

  it('schweigt ohne Recht am Bestand, statt alles zu vermissen', async () => {
    stand.stammPersonal = null;
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1 ? ({ ...e, quali_soll: soll(2) } as typeof e) : e,
    );
    renderSeite();
    await knopf(/^Person 1 /);
    expect(within(await block()).queryByText('Fehlt')).toBeNull();
    await klappe('Angaben');
  });
});

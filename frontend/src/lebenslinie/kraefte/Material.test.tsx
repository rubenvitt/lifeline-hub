import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EinsatzMaterial, Einheit } from '../../api/types';
import { http } from 'msw';
import { einsatzKeys } from '../../api/queryKeys';
import { modulRecht } from '../../einsatz/rechte';
import { server } from '../../test/server';
import { rechteFuer } from '../../test/rechte';
import { checkSchreibweg } from './akteFaelle';
import {
  akte,
  API,
  clearStand,
  druecke,
  klappe,
  knopf,
  neuLaden,
  posten,
  renderSeite,
  resetStand,
  stand,
} from './akteUmgebung';

/** Die API-Schicht legt jeder Anlage eine Kennung bei (LLH-2695). */
const kennung = expect.any(String) as string;

// Das Druckblatt steht hier nicht zur Prüfung; es nennte jede Einheit ein zweites Mal.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const DECKEN = { art: 'verbrauchsgut', menge: 50 } as const;
beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.material = [
    posten(40, 'Trage', { einheit_id: 1 }),
    posten(41, 'Wolldecke', { ...DECKEN, einheit_id: 1 }),
    posten(42, 'Absauger', { einsatz_fahrzeug_id: 20 }),
    posten(43, 'Zelt'),
    posten(44, 'Feldbett', { ...DECKEN, menge: 20, einheit_id: 2 }),
  ];
});
afterEach(clearStand);

const open = (a: HTMLElement) => klappe('Material', a);
const ohneOrt = { einheit_id: null, einsatz_fahrzeug_id: null, uhs_id: null, br_id: null };
const inEinheit = (n: number) => ({ ...ohneOrt, einheit_id: n });
const waehle = async (a: HTMLElement, zeile: string, option: string) => {
  await open(a);
  if (!within(a).queryByRole('radiogroup', { name: zeile })) await druecke(RegExp(`^${zeile} `), a);
  const gruppe = await within(a).findByRole('radiogroup', { name: zeile });
  await userEvent.click(within(gruppe).getByRole('radio', { name: option }));
};
const suche = async (a: HTMLElement, text: string, treffer: RegExp) => {
  await open(a);
  if (!within(a).queryByRole('button', { name: 'Fertig' })) await druecke('Material zuordnen', a);
  await userEvent.type(within(a).getByRole('textbox', { name: 'Material suchen' }), text);
  await druecke(treffer, a);
};
/** Sucht und führt es aus; nach einer Ablehnung steht es noch da. */
const ordneZu =
  (text: string, treffer: RegExp, option: string, vorher?: (a: HTMLElement) => Promise<void>) =>
  async (a: HTMLElement) => {
    if (!within(a).queryByRole('button', { name: 'Zurück zur Suche' })) {
      await suche(a, text, treffer);
      await vorher?.(a);
    }
    await userEvent.click(await within(a).findByRole('radio', { name: option }));
  };
const menge = (text: string) => async (a: HTMLElement) => {
  const feld = within(a).getByRole('textbox', { name: 'Menge' });
  await userEvent.clear(feld);
  await userEvent.type(feld, text);
};
const ort = (name: string) => screen.findByRole('region', { name: `Material ${name}` });
const steht = (was: string, wo = 'in der Einheit') =>
  waitFor(async () => expect(await ort(wo)).toHaveTextContent(was));
const inAkte = async (text: string) => void (await within(await akte()).findByText(text));

checkSchreibweg('Der Status eines Postens', {
  open,
  taste: /^Trage /,
  sendeTaste: 'defekt',
  tu: (a) => waehle(a, 'Trage', 'defekt'),
  sendet: ['PATCH material/40', { status: 'defekt', erwartet: { status: 'einsatzbereit' } }],
  gelungen: () => inAkte('Trage: einsatzbereit → defekt'),
  imRahmen: 'Trage: Status nicht geändert',
  fokus: /^Trage /,
});

checkSchreibweg('Material aus der Einheit', {
  open,
  taste: /^Trage /,
  sendeTaste: 'aus der Einheit',
  tu: (a) => waehle(a, 'Trage', 'aus der Einheit'),
  sendet: ['PATCH material/40', { einheit_id: null, erwartet: { ort: inEinheit(1) } }],
  gelungen: () => inAkte('Trage → ohne Ort'),
  imRahmen: 'Trage nicht gelöst',
  fokus: 'Material zuordnen',
});

checkSchreibweg('Material zur Einheit', {
  open,
  taste: 'Material zuordnen',
  sendeTaste: 'San-Zug',
  tu: ordneZu('zelt', /^Zelt/, 'San-Zug'),
  sendet: ['PATCH material/43', { einheit_id: 1, erwartet: { ort: ohneOrt } }],
  gelungen: () => steht('Zelt'),
  imRahmen: 'Zelt nicht zugeordnet',
});

checkSchreibweg('Material auf ein Fahrzeug der Einheit', {
  open,
  taste: 'Material zuordnen',
  sendeTaste: 'Musterstadt 83-1',
  tu: ordneZu('trage', /^Trage San-Zug/, 'Musterstadt 83-1'),
  sendet: ['PATCH material/40', { einsatz_fahrzeug_id: 20, erwartet: { ort: inEinheit(1) } }],
  gelungen: () => steht('Trage', 'auf Musterstadt 83-1'),
  imRahmen: 'Trage nicht zugeordnet',
});

checkSchreibweg('Ein Teil eines Postens', {
  open,
  taste: 'Material zuordnen',
  sendeTaste: 'San-Zug',
  tu: ordneZu('feld', /^Feldbett/, 'San-Zug', menge('5')),
  sendet: [
    'POST material/44/split',
    { menge: 5, einheit_id: 1, expected: inEinheit(2), client_id: kennung },
  ],
  gelungen: () => steht('Feldbett5, einsatzbereit'),
  imRahmen: 'Feldbett nicht zugeordnet',
});

checkSchreibweg('Material anlegen', {
  open,
  taste: 'Material zuordnen',
  sendeTaste: 'San-Zug',
  tu: ordneZu('Spende', /^„Spende“ anlegen/, 'San-Zug', async (a) => {
    await userEvent.click(within(a).getByRole('radio', { name: 'Verbrauchsgut' }));
    await menge('30')(a);
  }),
  sendet: [
    'POST material',
    {
      adhoc: { bezeichnung: 'Spende' },
      menge: 30,
      art: 'verbrauchsgut',
      einheit_id: 1,
      client_id: kennung,
    },
  ],
  gelungen: () => steht('Spende30, einsatzbereit'),
  imRahmen: 'Spende nicht angelegt',
});

checkSchreibweg('Verbrauchsgut ausgeben', {
  open,
  taste: /^Wolldecke ausgeben/,
  sendeTaste: 'Übernehmen',
  tu: async (a) => {
    if (!within(a).queryByRole('textbox', { name: 'Wolldecke ausgeben' })) {
      await open(a);
      await druecke(/^Wolldecke ausgeben/, a);
      await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
    }
    await druecke('Übernehmen', a);
  },
  sendet: [
    'POST material/41/movements',
    { kind: 'issue', quantity: 20, client_id: expect.any(String) as string },
  ],
  gelungen: () => steht('30 von 50 übrig'),
  imRahmen: 'Wolldecke nicht ausgegeben',
  fokus: /^Wolldecke ausgeben/,
});

const dreckig = () => {
  stand.material = [posten(40, 'Trage', { einheit_id: 1, status: 'desinfektion_noetig' })];
};
checkSchreibweg('Desinfektion am Hinweis erfassen', {
  vorher: dreckig,
  taste: 'Trage desinfiziert',
  sendeTaste: 'Trage desinfiziert',
  tu: (a) => druecke('Trage desinfiziert', a),
  sendet: [
    'PATCH material/40',
    { status: 'einsatzbereit', erwartet: { status: 'desinfektion_noetig' } },
  ],
  gelungen: () => inAkte('Trage: Desinfektion nötig → einsatzbereit'),
  imRahmen: 'Trage: Status nicht geändert',
});

describe('Der Rückweg am Material', () => {
  const nimmZurueck = async () => druecke('Zurücknehmen');
  const zuletzt = () => stand.gesendet[stand.gesendet.length - 1];

  it('nimmt den Status mit seinem Beleg zurück', async () => {
    renderSeite();
    await waehle(await akte(), 'Trage', 'defekt');
    await nimmZurueck();
    await waitFor(() =>
      expect(zuletzt()).toEqual([
        'POST material/40/status/undo',
        { status: 'defekt', vorher_status: 'einsatzbereit', gesetzt_at: 'x' },
      ]),
    );
    expect(await knopf('Trage einsatzbereit')).toBeInTheDocument();
  });

  it('legt es an den alten Ort, gegen den neuen', async () => {
    renderSeite();
    await ordneZu('feld', /^Feldbett/, 'San-Zug')(await akte());
    await steht('Feldbett');
    await nimmZurueck();
    await waitFor(() =>
      expect(zuletzt()).toEqual([
        'PATCH material/44',
        { einheit_id: 2, erwartet: { ort: inEinheit(1) } },
      ]),
    );
  });

  it('nimmt eine Ausgabe um ihre Menge zurück', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    await druecke(/^Wolldecke ausgeben/, a);
    await userEvent.type(within(a).getByRole('textbox', { name: 'Wolldecke ausgeben' }), '20');
    await druecke('Übernehmen', a);
    await nimmZurueck();
    await steht('50, einsatzbereit');
    expect(zuletzt()[1]).toMatchObject({ kind: 'return', quantity: 20 });
  });

  it('geht am Ort, wenn jemand anders einen Teil davon wegnimmt', async () => {
    renderSeite();
    await ordneZu('feld', /^Feldbett/, 'San-Zug')(await akte());
    await knopf('Zurücknehmen');
    stand.material = stand.material.map((p) => (p.id === 44 ? { ...p, menge: 15 } : p));
    await neuLaden();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
  });

  it('geht, wenn jemand anders den Posten weglegt', async () => {
    renderSeite();
    await waehle(await akte(), 'Trage', 'defekt');
    await knopf('Zurücknehmen');
    stand.material = stand.material.map((p) => (p.id === 40 ? { ...p, status: 'im_einsatz' } : p));
    await neuLaden();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
  });
});

describe('Material in der Akte', () => {
  const setzeUm = (teil: Partial<EinsatzMaterial>) => {
    stand.material = stand.material.map((p) => (p.id === 40 ? { ...p, ...teil } : p));
  };

  it('nennt nach einem Konflikt, was jetzt gilt', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    await knopf(/^Trage /, a);
    setzeUm({ status: 'im_einsatz' });
    await waehle(a, 'Trage', 'defekt');
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Trage: Status nicht geändert: inzwischen im Einsatz',
    );
  });

  it('ist kein Fehler, wenn es schon so ist', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    await knopf(/^Trage /, a);
    setzeUm({ status: 'defekt' });
    await waehle(a, 'Trage', 'defekt');
    expect(await knopf('Trage defekt', a)).toBeInTheDocument();
    expect(within(a).queryByRole('alert')).toBeNull();
  });

  it('nimmt keinen Teil von einem Ort, an dem der Posten nicht mehr liegt', async () => {
    renderSeite();
    const a = await akte();
    await suche(a, 'feld', /^Feldbett/);
    await menge('5')(a);
    stand.material = stand.material.map((p) => (p.id === 44 ? { ...p, einheit_id: 3 } : p));
    await userEvent.click(await within(a).findByRole('radio', { name: 'San-Zug' }));
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Feldbett nicht zugeordnet: inzwischen woanders',
    );
    expect(stand.material.find((p) => p.id === 44)).toMatchObject({ menge: 20, einheit_id: 3 });
  });

  it('schickt keine Menge, die es nicht gibt', async () => {
    renderSeite();
    const a = await akte();
    await ordneZu('feld', /^Feldbett/, 'San-Zug', menge('21'))(a);
    expect(within(a).getByRole('textbox', { name: 'Menge' })).toHaveAccessibleDescription(
      'Eine Zahl von 1 bis 20',
    );
    expect(stand.gesendet).toEqual([]);
  });

  it('sagt vorher, wem es genommen wird', async () => {
    renderSeite();
    const a = await akte();
    await suche(a, 'feld', /^Feldbett/);
    expect(await within(a).findByText('Feldbett kommt von Betreuungsgruppe.')).toBeVisible();
  });

  it('zählt auch, was auf den Fahrzeugen liegt', async () => {
    renderSeite();
    const a = await akte();
    await waitFor(() =>
      expect([...a.querySelectorAll('summary')].map((s) => s.textContent)).toContain('Material 3'),
    );
    await steht('Absauger', 'auf Musterstadt 83-1');
  });

  it('steht ohne Freigabe zum Lesen da, wie die Einheit es nennt', async () => {
    stand.freigaben = { material: { zugriff: false } } as typeof stand.freigaben;
    stand.einheiten = stand.einheiten.map((e) =>
      e.id === 1
        ? ({
            ...e,
            material_mitglieder: [{ ...posten(0, 'Trage'), em_id: 40 }],
          } as unknown as Einheit)
        : e,
    );
    renderSeite();
    const a = await akte();
    await open(a);
    expect(await ort('in der Einheit')).toHaveTextContent('Trage, einsatzbereit');
    expect(within(a).queryByRole('button', { name: 'Material zuordnen' })).toBeNull();
    // Daneben widerspräche der Satz dem, was dasteht.
    expect(a).not.toHaveTextContent('Material: keine Freigabe');
  });

  it('steht ohne Schreibrecht zum Lesen da', async () => {
    dreckig();
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter(
        (r) => r !== modulRecht('material', 'write'),
      ),
    };
    renderSeite();
    const a = await akte();
    await open(a);
    expect(await ort('in der Einheit')).toHaveTextContent('Trage, Desinfektion nötig');
    expect(within(a).queryByRole('button', { name: /^Trage/ })).toBeNull();
  });
});

it('ein eigener Schritt am Material macht den Stand der Tafel nicht jünger', async () => {
  renderSeite();
  const a = await akte();
  const listenStand = () => stand.client.getQueryState(einsatzKeys.material(7))!;
  const vorher = listenStand().dataUpdatedAt;
  server.use(http.get(`${API}/material`, () => new Promise<never>(() => {})));
  await waehle(a, 'Trage', 'defekt');
  await waitFor(() =>
    expect(listenStand().data).toContainEqual(
      expect.objectContaining({ id: 40, status: 'defekt' }),
    ),
  );
  expect(listenStand().dataUpdatedAt).toBe(vorher);
});

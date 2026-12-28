import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Einheit } from '../../api/types';
import { modulRecht } from '../../einsatz/rechte';
import { rechteFuer } from '../../test/rechte';
import { checkSchreibweg } from './akteFaelle';
import {
  akte,
  clearStand,
  druecke,
  gruppe,
  klappe,
  knopf,
  lehneAb,
  neuLaden,
  renderSeite,
  resetStand,
  stand,
} from './akteUmgebung';

// Das Druckblatt steht hier nicht zur Prüfung; es nennte jede Einheit ein zweites Mal.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

const setze = (teil: object) => {
  stand.einheiten = stand.einheiten.map((e) => (e.id === 1 ? ({ ...e, ...teil } as Einheit) : e));
};
beforeEach(() => {
  localStorage.clear();
  resetStand();
  setze({
    sprechgruppen: [gruppe(311)],
    verbindungen: [
      { id: 1, mittel: 'mobil', wert: '0171 1234567', hinweis: 'Führer' },
      { id: 2, mittel: 'email', wert: 'zug@example.org', hinweis: null },
    ],
  });
});
afterEach(clearStand);

const open = (a: HTMLElement) => klappe('Funk', a);
const MOBIL = { mittel: 'mobil', wert: '0171 1234567', hinweis: 'Führer' };
const MAIL = { mittel: 'email', wert: 'zug@example.org' };
/** Tippt eine Angabe neu ein; nach einer Ablehnung steht sie noch offen da. */
const tippe = (name: string, text: string) => async (a: HTMLElement) => {
  await open(a);
  if (!within(a).queryByRole('textbox', { name })) await druecke(RegExp(`^${name} `), a);
  const feld = within(a).getByRole('textbox', { name });
  await userEvent.clear(feld);
  await userEvent.type(feld, `${text}{Enter}`);
};
const gruppen = () => screen.findByRole('region', { name: 'Sprechgruppen' });
const suche = async (a: HTMLElement, text: string) => {
  await open(a);
  if (!within(a).queryByRole('button', { name: 'Fertig' }))
    await druecke('Sprechgruppe zuordnen', a);
  const feld = within(a).getByRole('textbox', { name: 'Sprechgruppe suchen' });
  await userEvent.clear(feld);
  await userEvent.type(feld, text);
};

checkSchreibweg('Der Funkrufname', {
  open,
  taste: /^Funkrufname /,
  sendeTaste: 'Übernehmen',
  tu: tippe('Funkrufname', 'Rotkreuz 1'),
  sendet: ['PATCH units/1', { funkrufname: 'Rotkreuz 1', erwartet: { funkrufname: null } }],
  gelungen: async () => void (await knopf('Funkrufname Rotkreuz 1')),
  imRahmen: 'San-Zug, Funkrufname',
  fokus: /^Funkrufname /,
});

checkSchreibweg('Eine Nummer ändern', {
  open,
  taste: /^Mobil 0171/,
  sendeTaste: 'Übernehmen',
  tu: tippe('Mobil', '0160 7'),
  sendet: [
    'PATCH units/1',
    {
      verbindungen: [{ ...MOBIL, wert: '0160 7' }, MAIL],
      erwartet: { verbindungen: [MOBIL, MAIL] },
    },
  ],
  gelungen: async () => void (await knopf('Mobil 0160 7')),
  imRahmen: 'San-Zug, Mobil',
  fokus: 'Mobil 0160 7',
});

checkSchreibweg('Eine Verbindung eintragen', {
  open,
  taste: 'Verbindung eintragen',
  sendeTaste: 'Übernehmen',
  tu: async (a) => {
    await open(a);
    if (!within(a).queryByRole('textbox', { name: 'Festnetz' })) {
      await druecke('Verbindung eintragen', a);
      await userEvent.click(within(a).getByRole('radio', { name: 'Festnetz' }));
      expect(within(a).getByRole('textbox', { name: 'Festnetz' })).toHaveFocus();
    }
    const feld = within(a).getByRole('textbox', { name: 'Festnetz' });
    await userEvent.clear(feld);
    await userEvent.type(feld, '0123 45{Enter}');
  },
  sendet: [
    'PATCH units/1',
    {
      verbindungen: [MOBIL, MAIL, { mittel: 'festnetz', wert: '0123 45' }],
      erwartet: { verbindungen: [MOBIL, MAIL] },
    },
  ],
  gelungen: async () => void (await knopf('Festnetz 0123 45')),
  imRahmen: 'San-Zug, Festnetz',
  fokus: 'Verbindung eintragen',
});

checkSchreibweg('Eine Sprechgruppe zuordnen', {
  open,
  taste: 'Sprechgruppe zuordnen',
  sendeTaste: /^DMO 505/,
  tu: async (a) => {
    await suche(a, '505');
    await druecke(/^DMO 505/, a);
  },
  sendet: ['PUT units/1/talk-groups/505', null],
  gelungen: () => waitFor(async () => void (await knopf('505 lösen'))),
  imRahmen: '505 nicht zugeordnet',
});

checkSchreibweg('Eine Sprechgruppe lösen', {
  open,
  taste: '311 lösen',
  sendeTaste: '311 lösen',
  tu: (a) => druecke('311 lösen', a),
  sendet: ['DELETE units/1/talk-groups/311', null],
  gelungen: async () => void (await within(await gruppen()).findByText('ohne Sprechgruppe')),
  imRahmen: '311 nicht gelöst',
});

checkSchreibweg('Eine Sprechgruppe anlegen', {
  open,
  taste: 'Sprechgruppe zuordnen',
  sendeTaste: '„TMO 777“ anlegen',
  tu: async (a) => {
    await suche(a, '777');
    await druecke('„TMO 777“ anlegen', a);
  },
  sendet: ['POST talk-groups', { bezeichnung: '777', betriebsart: 'TMO' }],
  gelungen: async () => void (await knopf('777 lösen')),
  imRahmen: '777 nicht zugeordnet',
});

describe('Funk und Telefon', () => {
  it('nimmt eine gelöste Sprechgruppe zurück', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    await druecke('311 lösen', a);
    await druecke('Zurücknehmen', a);
    expect(await knopf('311 lösen', a)).toBeInTheDocument();
    expect(stand.gesendet.map(([was]) => was)).toEqual([
      'DELETE units/1/talk-groups/311',
      'PUT units/1/talk-groups/311',
    ]);
  });

  it('legt eine Sprechgruppe nicht doppelt an, wenn nur das Zuordnen scheitert', async () => {
    renderSeite();
    const a = await akte();
    await suche(a, '777');
    lehneAb('units/1/talk-groups/900', 'Einheit ist aufgelöst', 'put');
    await druecke('„TMO 777“ anlegen', a);
    expect(await within(a).findByRole('alert')).toHaveTextContent('777 nicht zugeordnet');
    expect(within(a).queryByRole('button', { name: /anlegen$/ })).toBeNull();
    await druecke(/^TMO 777/, a);
    expect(await knopf('777 lösen', a)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lässt sich anrufen und anschreiben', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    expect(within(a).getByRole('link', { name: '0171 1234567 anrufen' })).toHaveAttribute(
      'href',
      'tel:01711234567',
    );
    expect(within(a).getByRole('link', { name: 'zug@example.org schreiben' })).toHaveAttribute(
      'href',
      'mailto:zug@example.org',
    );
  });

  it('nimmt eine geleerte Nummer aus der Liste, samt Hinweis', async () => {
    renderSeite();
    const a = await akte();
    await tippe('Mobil', ' ')(a);
    await waitFor(() =>
      expect(stand.gesendet).toEqual([
        ['PATCH units/1', { verbindungen: [MAIL], erwartet: { verbindungen: [MOBIL, MAIL] } }],
      ]),
    );
  });

  it('ändert den Hinweis zu einer Nummer', async () => {
    renderSeite();
    await tippe('Mobil, Hinweis', 'Melder')(await akte());
    await waitFor(() =>
      expect(stand.gesendet[0]?.[1]).toMatchObject({
        verbindungen: [{ ...MOBIL, hinweis: 'Melder' }, MAIL],
      }),
    );
  });

  describe('Ein Hinweis gilt der Nummer, die beim Öffnen dastand', () => {
    const NEU = { mittel: 'mobil', wert: '0152 9' };
    const oeffneHinweis = async () => {
      renderSeite();
      const a = await akte();
      await open(a);
      await druecke(/^Mobil, Hinweis /, a);
      return a;
    };
    const tippeHinweis = async (a: HTMLElement) => {
      const feld = within(a).getByRole('textbox', { name: 'Mobil, Hinweis' });
      await userEvent.clear(feld);
      await userEvent.type(feld, 'Melder{Enter}');
      await waitFor(() =>
        expect(feld).toHaveAccessibleDescription('Inzwischen geändert: Nummer 0152 9'),
      );
    };

    it.each([
      ['und sie steht schon da', true, null],
      ['und hier noch nicht', false, null],
      ['mit gleichem Hinweis', true, 'Führer'],
      ['mit genau dem Hinweis, der eingetragen werden soll', true, 'Melder'],
    ])('eine andere kam dazwischen, %s', async (_, isGeladen, hinweis) => {
      const a = await oeffneHinweis();
      setze({ verbindungen: [{ id: 3, ...NEU, hinweis }] });
      if (isGeladen) {
        await neuLaden();
        await knopf('Mobil 0152 9', a);
      }
      await tippeHinweis(a);
      expect(stand.einheiten.find((e) => e.id === 1)?.verbindungen).toEqual([
        { id: 3, ...NEU, hinweis },
      ]);
    });

    it('und geht erst auf Wunsch an die neue', async () => {
      const a = await oeffneHinweis();
      setze({ verbindungen: [{ id: 3, ...NEU, hinweis: null }] });
      await tippeHinweis(a);
      await druecke('Trotzdem übernehmen', a);
      await knopf('Mobil, Hinweis Melder', a);
      expect(stand.gesendet[1]?.[1]).toEqual({
        verbindungen: [{ ...NEU, hinweis: 'Melder' }],
        erwartet: { verbindungen: [NEU] },
      });
    });
  });

  it('überschreibt eine fremde Änderung erst auf Wunsch', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    await druecke(/^Mobil 0171/, a);
    setze({ verbindungen: [{ id: 3, mittel: 'mobil', wert: '0152 9', hinweis: null }] });
    const feld = within(a).getByRole('textbox', { name: 'Mobil' });
    await userEvent.clear(feld);
    await userEvent.type(feld, '0160 7{Enter}');
    await waitFor(() => expect(feld).toHaveAccessibleDescription('Inzwischen geändert: 0152 9'));
    expect(stand.gesendet).toHaveLength(1);
    await druecke('Trotzdem übernehmen', a);
    expect(await knopf('Mobil 0160 7', a)).toBeInTheDocument();
  });

  it('hält eine begonnene neue Verbindung, bis sie verworfen ist', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    await druecke('Verbindung eintragen', a);
    await userEvent.click(within(a).getByRole('radio', { name: 'Fax' }));
    await userEvent.type(within(a).getByRole('textbox', { name: 'Fax' }), '0123');
    await druecke('Schließen', a);
    await neuLaden();
    stand.geh('/einsaetze/7/kraefteuebersicht?einheit=1');
    expect(await screen.findByDisplayValue('0123')).toBeInTheDocument();
  });

  it('steht ohne Schreibrecht zum Lesen da, die Nummer bleibt anrufbar', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter(
        (r) => r !== modulRecht('einheiten', 'write'),
      ),
    };
    renderSeite();
    const a = await akte();
    await open(a);
    expect(await gruppen()).toHaveTextContent('TMO 311');
    expect(within(a).getByRole('link', { name: '0171 1234567' })).toBeInTheDocument();
    expect(
      within(a).queryByRole('button', {
        name: /lösen$|^Verbindung eintragen$|^Sprechgruppe zuordnen$|^Mobil/,
      }),
    ).toBeNull();
  });
});

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkSchreibweg } from './akteFaelle';
import {
  akte,
  clearStand,
  druecke,
  ereignis,
  klappe,
  knopf,
  neuLaden,
  renderSeite,
  resetStand,
  stand,
  stop,
} from './akteUmgebung';
import { einheit } from './kraefteFixture';

// Das Druckblatt steht hier nicht zur Prüfung; es nennte jede Einheit ein zweites Mal.
vi.mock('./KraefteDruck', () => ({ KraefteDruck: () => null }));

/** „2026-01-01T18:10“ dieser Uhr, wie es der Server speichert. */
const utc = (hier: string) => new Date(hier).toISOString().slice(0, 19).replace('T', ' ');
const ALARM = utc('2026-01-01T17:40');
const DA = utc('2026-01-01T18:10');

beforeEach(() => {
  // Die Zeiten unten tragen das Jahr 2026: In einem anderen fragte jedes Formular erst nach.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-01T12:00') });
  localStorage.clear();
  resetStand();
  stand.zeitachse[1] = [ereignis(1, 'alarmierung', ALARM), ereignis(2, 'eintreffen', DA)];
});
afterEach(() => {
  clearStand();
  vi.useRealTimers();
});

const open = (a: HTMLElement) => klappe('Zeitachse', a);
const tippe = async (a: HTMLElement, name: string, text: string) => {
  const feld = within(a).getByRole('textbox', { name });
  await userEvent.clear(feld);
  await userEvent.type(feld, text);
};
const openEintreffen = async (a: HTMLElement) => {
  await open(a);
  const zeile = await knopf(/Eintreffen/, a);
  if (zeile.getAttribute('aria-expanded') !== 'true') await userEvent.click(zeile);
};
/** Öffnet am Eintreffen ein Formular, wenn es nicht noch offen ist. */
const mitEintreffen = async (a: HTMLElement, taste: string, gruppe: RegExp) => {
  await openEintreffen(a);
  if (!within(a).queryByRole('group', { name: gruppe })) await druecke(taste, a);
};
const berichtige = async (a: HTMLElement) => {
  await mitEintreffen(a, 'Zeit berichtigen', /berichtigen$/);
  await tippe(a, 'Zeit', '011830jan26');
  await tippe(a, 'Grund', 'Uhr ging nach');
  await druecke('Berichtigen', a);
};
const nachtrag = async (a: HTMLElement) => {
  await open(a);
  if (!within(a).queryByRole('group', { name: 'Zeitpunkt nachtragen' }))
    await druecke('Nachtragen', a);
  if (within(a).getByRole('radio', { name: 'Entlassung' }).getAttribute('aria-checked') !== 'true')
    await userEvent.click(within(a).getByRole('radio', { name: 'Entlassung' }));
  await tippe(a, 'Zeit', '012000jan26');
  await tippe(a, 'Notiz', 'per Funk');
  await druecke('Nachtragen', a);
};

checkSchreibweg('Eine Zeit berichtigen', {
  open: openEintreffen,
  taste: /^(Zeit b|B)erichtigen/,
  sendeTaste: 'Berichtigen',
  tu: berichtige,
  sendet: [
    'POST units/1/timeline/2/correct',
    { zeitpunkt_at: utc('2026-01-01T18:30'), grund: 'Uhr ging nach' },
  ],
  gelungen: async () => void (await knopf(/^011830 Eintreffen nachgetragen/)),
  imRahmen: 'San-Zug, Eintreffen 011810 nicht berichtigt',
  fokus: /^011830 Eintreffen/,
});

checkSchreibweg('Ein Ereignis streichen', {
  open: openEintreffen,
  taste: /^Streichen/,
  sendeTaste: 'Streichen',
  tu: async (a) => {
    await mitEintreffen(a, 'Streichen', /streichen$/);
    await tippe(a, 'Grund', 'doppelt');
    await druecke('Streichen', a);
  },
  sendet: ['POST units/1/timeline/2/strike', { grund: 'doppelt' }],
  gelungen: async () => void (await screen.findByText('gestrichen: doppelt')),
  imRahmen: 'San-Zug, Eintreffen 011810 nicht gestrichen',
  fokus: 'Nachtragen',
});

checkSchreibweg('Einen Zeitpunkt nachtragen', {
  open,
  taste: 'Nachtragen',
  sendeTaste: 'Nachtragen',
  tu: nachtrag,
  sendet: [
    'POST units/1/timeline',
    { art: 'entlassung', zeitpunkt_at: utc('2026-01-01T20:00'), notiz: 'per Funk' },
  ],
  gelungen: async () => void (await knopf(/^012000 Entlassung/)),
  imRahmen: 'San-Zug, Zeitachse nicht nachgetragen',
  fokus: /^012000 Entlassung/,
});

checkSchreibweg('Einen Zeitraum nachtragen', {
  open,
  taste: 'Nachtragen',
  sendeTaste: 'Nachtragen',
  tu: async (a) => {
    await open(a);
    if (!within(a).queryByRole('group', { name: 'Zeitraum nachtragen' })) {
      await druecke('Nachtragen', a);
      await userEvent.click(within(a).getByRole('radio', { name: 'Zeitraum' }));
    }
    await tippe(a, 'Eintreffen', '010800jan26');
    await tippe(a, 'Entlassung', '010900jan26');
    await druecke('Nachtragen', a);
  },
  sendet: [
    'POST units/1/timeline/period',
    { eintreffen_at: utc('2026-01-01T08:00'), entlassung_at: utc('2026-01-01T09:00') },
  ],
  gelungen: async () => void (await knopf(/^010900 Entlassung/)),
  imRahmen: 'San-Zug, Zeitachse nicht nachgetragen',
  fokus: /^010900 Entlassung/,
});

describe('Zeitachse', () => {
  it('zeigt Berichtigen und Streichen erst am offenen Ereignis', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    expect(within(a).queryByRole('button', { name: /berichtigen|Streichen/ })).toBeNull();
    await druecke(/Eintreffen/, a);
    expect(within(a).getByRole('button', { name: 'Zeit berichtigen' })).toBeInTheDocument();
    await druecke(/Eintreffen/, a);
    expect(within(a).queryByRole('button', { name: 'Zeit berichtigen' })).toBeNull();
  });

  it('nimmt an, was eine Ablösung eintrug, aber ändert es nicht', async () => {
    stand.zeitachse[1] = [ereignis(1, 'abloesung', DA, { quelle: 'abloesung' })];
    renderSeite();
    const a = await akte();
    await open(a);
    expect(await within(a).findByText(/^Ablösung(?! planen)/)).toHaveTextContent('aus Ablösung');
    expect(within(a).queryByRole('button', { name: /Ablösung/ })).toBeNull();
  });

  it('nennt vor dem Senden, was fehlt, und stellt den Fokus dorthin', async () => {
    renderSeite();
    const a = await akte();
    await mitEintreffen(a, 'Zeit berichtigen', /berichtigen$/);
    await druecke('Berichtigen', a);
    const zeit = within(a).getByRole('textbox', { name: 'Zeit' });
    expect(zeit).toHaveAccessibleDescription('steht schon so da');
    expect(zeit).toHaveFocus();
    await tippe(a, 'Zeit', 'heute früh');
    await druecke('Berichtigen', a);
    expect(zeit).toHaveAccessibleDescription(/nicht lesbar/);
    await tippe(a, 'Zeit', '011830jan26');
    await druecke('Berichtigen', a);
    expect(within(a).getByRole('textbox', { name: 'Grund' })).toHaveFocus();
    expect(stand.gesendet).toEqual([]);
  });

  it('nennt vorher, was gelesen wurde, für wen es gilt und dass es nicht zurückgeht', async () => {
    renderSeite();
    const a = await akte();
    await mitEintreffen(a, 'Zeit berichtigen', /berichtigen$/);
    await tippe(a, 'Zeit', '01.01.2026 18:30');
    expect(a).toHaveTextContent(
      'Danach Eintreffen 011830jan26. Gilt auch für die Personen der Einheit. ' +
        'Lässt sich nicht zurücknehmen.',
    );
  });

  it('nennt „gestern“, und ein anderes Jahr geht erst mit dem zweiten Druck hinaus', async () => {
    renderSeite();
    const a = await akte();
    await openEintreffen(a);
    await druecke('Zeit berichtigen', a);
    const form = within(a).getByRole('group', { name: /berichtigen$/ });
    // Um 1200 ist 1500 noch nicht gewesen.
    await tippe(a, 'Zeit', '1500');
    expect(form).toHaveTextContent('Danach Eintreffen gestern 1500.');
    await tippe(a, 'Zeit', '01.06. 1500');
    await tippe(a, 'Grund', 'Uhr ging nach');
    expect(form).toHaveTextContent('Danach Eintreffen 011500jun25.');
    await druecke('Berichtigen', a);
    expect(stand.gesendet).toEqual([]);
    expect(within(a).getByRole('textbox', { name: 'Zeit' })).toHaveAccessibleDescription(
      'Zeit liegt im Jahr 2025',
    );
    // Ein anderer Grund ändert an der Zeit nichts.
    await tippe(a, 'Grund', 'Falsch gehört');
    await waitFor(async () => {
      await druecke('Trotzdem berichtigen', a);
      expect(stand.gesendet).toHaveLength(1);
    });
    expect(stand.gesendet[0][1]).toMatchObject({ zeitpunkt_at: utc('2025-06-01T15:00') });
  });

  it.each(['Zeitpunkt', 'Zeitraum'])(
    'sagt auch vor dem Nachtragen (%s), dass es nicht zurückgeht',
    async (was) => {
      renderSeite();
      const a = await akte();
      await open(a);
      await druecke('Nachtragen', a);
      await userEvent.click(within(a).getByRole('radio', { name: was }));
      expect(within(a).getByRole('group', { name: `${was} nachtragen` })).toHaveTextContent(
        'Gilt auch für die Personen der Einheit. Lässt sich nicht zurücknehmen.',
      );
    },
  );

  it('behält Getipptes beim Wechsel zwischen Zeitpunkt und Zeitraum', async () => {
    renderSeite();
    const a = await akte();
    await open(a);
    await druecke('Nachtragen', a);
    await tippe(a, 'Notiz', 'aus dem Funkprotokoll');
    await userEvent.click(within(a).getByRole('radio', { name: 'Zeitraum' }));
    expect(within(a).getByRole('textbox', { name: 'Notiz' })).toHaveValue('aus dem Funkprotokoll');
  });

  it('sendet beim zweiten Druck nicht noch einmal', async () => {
    renderSeite();
    const a = await akte();
    const weiter = stop();
    await nachtrag(a);
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    const feld = within(a).getByRole('textbox', { name: 'Notiz' });
    expect(feld).toHaveAttribute('readonly');
    await userEvent.type(feld, '{Enter}');
    await druecke(/^Nachtragen/, a);
    weiter();
    await knopf(/^012000 Entlassung/, a);
    expect(stand.gesendet).toHaveLength(1);
  });

  it('hält Begonnenes, bis es gesendet oder abgebrochen ist', async () => {
    renderSeite();
    const a = await akte();
    await mitEintreffen(a, 'Streichen', /streichen$/);
    await tippe(a, 'Grund', 'verwechselt');
    await druecke('Schließen', a);
    await neuLaden();
    stand.geh('/einsaetze/7/kraefteuebersicht?einheit=1');
    expect(await screen.findByDisplayValue('verwechselt')).toBeInTheDocument();
    await druecke('Abbrechen', await akte());
    expect(await knopf(/Eintreffen/)).toHaveFocus();
  });

  it('beginnt leer, wenn es gelang, während die Akte zu war', async () => {
    renderSeite();
    const a = await akte();
    const weiter = stop();
    await berichtige(a);
    await waitFor(() => expect(stand.gesendet).toHaveLength(1));
    stand.geh('/einsaetze/7/kraefteuebersicht?einheit=2');
    await akte('Betreuungsgruppe');
    weiter();
    await waitFor(() => expect(stand.zeitachse[1]).toHaveLength(3));
    stand.geh('/einsaetze/7/kraefteuebersicht?einheit=1');
    const wieder = await akte();
    expect(await knopf(/^011830 Eintreffen/, wieder)).toBeInTheDocument();
    expect(within(wieder).queryByRole('group', { name: /berichtigen$/ })).toBeNull();
  });

  it('sperrt das Formular, wenn jemand das Ereignis inzwischen gestrichen hat', async () => {
    renderSeite();
    const a = await akte();
    await mitEintreffen(a, 'Zeit berichtigen', /berichtigen$/);
    stand.zeitachse[1] = [
      stand.zeitachse[1][0],
      { ...stand.zeitachse[1][1], gestrichen_at: DA, streichgrund: 'doppelt' },
    ];
    await neuLaden();
    await waitFor(() =>
      expect(within(a).getByRole('button', { name: /Berichtigen/ })).toHaveAccessibleDescription(
        'inzwischen gestrichen',
      ),
    );
  });

  it('steht an der aufgelösten Einheit zum Lesen da', async () => {
    stand.aufgeloeste = [
      { ...einheit(8, 'Vorauskommando', 10), aufgeloest_at: '2026-01-01 18:22:00' },
    ];
    stand.zeitachse[8] = [
      ereignis(5, 'eintreffen', DA, { gestrichen_at: DA, streichgrund: 'verwechselt' }),
      ereignis(6, 'entlassung', DA),
    ];
    renderSeite('?einheit=8');
    const a = await akte('Vorauskommando');
    await open(a);
    expect(await within(a).findByText('gestrichen: verwechselt')).toBeInTheDocument();
    expect(within(a).getByText(/^Entlassung/)).toBeInTheDocument();
    expect(
      within(a)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Schließen']);
  });
});

import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import { queueLaden, queueLeerenFuerTests } from '../../offline/queue';
import { getErteilenEintrag, type Erteilen } from '../../routing/deeplinks';
import { benutzerFixture } from '../../test/fixtures';
import { setzeOnline } from '../../test/utils';
import { eintrag } from '../etb/etbFixture';
import { meldung } from '../meldungen/meldungFixture';
import { akte, erteile, ort, quittung, renderSeite, resetStand, stand } from './auftraegeUmgebung';

beforeEach(async () => {
  localStorage.clear();
  await queueLeerenFuerTests();
  resetStand();
  stand.buch = [
    eintrag(11, { inhalt: 'Pegel 320' }),
    eintrag(12, { lfd_nr: 212, inhalt: 'Deich an der Nordstraße weich' }),
    eintrag(13, { inhalt: 'Strom ausgefallen' }),
  ];
  stand.meldungen = [meldung(66, { absender: 'RK 1', inhalt: 'Person im Keller' })];
});
afterEach(() => setzeOnline(true));

const formular = () => akte('Neuer Auftrag');
const text = () => screen.findByRole('textbox', { name: 'Auftrag' });
const druecke = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const waehle = async (name = 'Trupp 1') =>
  userEvent.click(await screen.findByRole('checkbox', { name }));
const schliesse = async (name: string) =>
  userEvent.click(within(await akte(name)).getByRole('button', { name: 'Schließen' }));
/** Die Ablehnung, die im Rahmen steht. */
const imRahmen = () => screen.findByRole('alert');
const keinFormular = () =>
  expect(screen.queryByRole('complementary', { name: 'Neuer Auftrag' })).toBeNull();
/** „Auftrag erteilen“ auf einer anderen Seite, die an `von` steht. */
const jump = async (aus: Erteilen, von = 'etb?q=Deich') => {
  renderSeite(von);
  await screen.findByText('woanders');
  const eintragId = getErteilenEintrag(aus);
  act(() =>
    stand.jump(
      eintragId === null
        ? { art: 'meldung', aus: stand.meldungen.find((m) => m.id === aus)! }
        : { art: 'eintrag', aus: stand.buch.find((e) => e.id === eintragId)! },
    ),
  );
  await text();
};
const ohneRecht = (recht: string) => {
  stand.einsatz = {
    ...stand.einsatz,
    meine_rechte: stand.einsatz.meine_rechte?.filter((r) => r !== recht),
  } as EinsatzAnzeige;
};

describe('Aus einem Tagebucheintrag', () => {
  it('beginnt mit seinem Inhalt, nennt ihn und geht über seine Route hinaus', async () => {
    await jump('etb-12');
    expect(ort()).toBe('auftraege?erteilen=etb-12');
    expect(await text()).toHaveValue('Deich an der Nordstraße weich');
    expect(screen.getByRole('link', { name: 'Aus Nr. 212 im Tagebuch' })).toHaveAttribute(
      'href',
      '/einsaetze/7/etb?eintrag=12',
    );
    expect(screen.queryByRole('checkbox', { name: 'Werte behalten' })).toBeNull();
    await waehle();
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(stand.schritte).toEqual(['erteileAusEintrag 12']);
    expect(stand.erteilt).toMatchObject({ auftrag_text: 'Deich an der Nordstraße weich' });
    expect(quittung()).toContain('Auftrag 2 an Trupp 1 erteilt');
  });

  it('der Wortlaut bleibt lesbar, sobald der Auftragstext ein anderer ist', async () => {
    await jump('etb-12');
    expect(screen.queryByText(/Wortlaut/)).toBeNull();
    await userEvent.clear(await text());
    await userEvent.type(await text(), 'Deich sichern');
    expect(screen.getByText('Wortlaut: Deich an der Nordstraße weich')).toBeVisible();
  });

  it('zwei Einträge, die Meldung mit derselben Nummer und der freie teilen sich keinen Entwurf', async () => {
    stand.meldungen = [meldung(12, { absender: 'RK 1', inhalt: 'Person im Keller' })];
    await jump('etb-12');
    await userEvent.type(await text(), ', sichern');
    const geh = (wert: string) =>
      act(() => stand.geh(`/einsaetze/7/auftraege?frage=laeuft&erteilen=${wert}`));
    geh('etb-13');
    await waitFor(async () => expect(await text()).toHaveValue('Strom ausgefallen'));
    geh('12');
    await waitFor(async () => expect(await text()).toHaveValue('RK 1: Person im Keller'));
    geh('frei');
    await waitFor(async () => expect(await text()).toHaveValue(''));
    geh('etb-12');
    await waitFor(async () =>
      expect(await text()).toHaveValue('Deich an der Nordstraße weich, sichern'),
    );
  });

  it('eine Ablehnung steht im Formular und verliert nichts', async () => {
    stand.ablehnung = { erteileAusEintrag: 'Einheit ist abgerückt' };
    await jump('etb-12');
    await waehle();
    await druecke('An Trupp 1 erteilen');
    await waitFor(() =>
      expect(document.querySelector('.ll-akte-ablehnung')).toHaveTextContent(
        'Nicht erteilt: Einheit ist abgerückt',
      ),
    );
    expect(await text()).toHaveValue('Deich an der Nordstraße weich');
    expect(screen.getByRole('checkbox', { name: 'Trupp 1' })).toBeChecked();
  });

  it('findet ihn nach einer verlorenen Antwort und erteilt nicht noch einmal', async () => {
    await jump('etb-12');
    await waehle();
    stand.antwortVerloren = 'erteileAusEintrag';
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(stand.schritte).toEqual(['erteileAusEintrag 12']);
  });

  it('ein gleicher Auftrag ohne diesen Bezug gilt nicht als der verlorene', async () => {
    await jump('etb-12');
    await waehle();
    stand.ohneAntwort = 'erteileAusEintrag';
    erteile({
      auftrag_text: 'Deich an der Nordstraße weich',
      empfaenger: [{ empfaenger_typ: 'einheit', einheit_id: 1 }],
    } as Parameters<typeof erteile>[0]);
    await druecke('An Trupp 1 erteilen');
    await waitFor(() =>
      expect(document.querySelector('.ll-akte-ablehnung')).toHaveTextContent(
        /^Ungewiss, ob erteilt/,
      ),
    );
  });

  it('merkt ihn ohne Netz mit seiner Nummer vor', async () => {
    await jump('etb-12');
    await waehle();
    act(() => setzeOnline(false));
    await druecke('Als Tagebucheintrag vormerken');
    await waitFor(() => expect(quittung()).toContain('Vorgemerkt, noch nicht erteilt'));
    const wartende = await queueLaden(benutzerFixture().id, 7);
    expect(wartende.map((w) => w.eintrag.inhalt)).toEqual([
      'Deich an der Nordstraße weich\nAus ETB-Eintrag #212',
    ]);
  });

  it('einen Eintrag, den es hier nicht gibt, ersetzt kein anderer', async () => {
    renderSeite('auftraege?erteilen=etb-99');
    await formular();
    expect(await screen.findByText(/^Eintrag:/)).toHaveTextContent('Eintrag: nicht geladen');
    expect(screen.queryByRole('textbox', { name: 'Auftrag' })).toBeNull();
  });

  it.each(['etb-', 'etb-x', 'etb-0', '0x42', 'meldung-66'])(
    'eine unlesbare Angabe öffnet kein Formular: %s',
    async (wert) => {
      renderSeite(`auftraege?erteilen=${wert}`);
      await screen.findByText('Quittung fehlt');
      keinFormular();
    },
  );

  it.each([
    ['ohne Schreibrecht im Tagebuch', () => ohneRecht('module:etb:write')],
    ['ohne Schreibrecht in den Aufträgen', () => ohneRecht('module:auftraege:write')],
    [
      'bei gesperrtem Tagebuch',
      () => void (stand.freigaben = { etb: { sichtbar: true, zugriff: false } }),
    ],
  ])('öffnet nicht %s', async (_, sperre) => {
    sperre();
    renderSeite('auftraege?erteilen=etb-12');
    await waitFor(() => expect(ort()).toBe('auftraege'));
    keinFormular();
  });
});

describe('Aus einer gewöhnlichen Meldung', () => {
  it('der Wortlaut bleibt lesbar, und sie gilt danach als in Bearbeitung', async () => {
    await jump(66, 'meldungen?meldung=66');
    expect(await text()).toHaveValue('RK 1: Person im Keller');
    await userEvent.type(await text(), ', retten');
    expect(screen.getByText('Wortlaut: RK 1: Person im Keller')).toBeVisible();
    await waehle();
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    await waitFor(() =>
      expect(stand.schritte).toEqual(['erteileAusMeldung 66', 'status 66 in_bearbeitung']),
    );
  });

  it.each(['in_bearbeitung', 'erledigt'] as const)('der Status bleibt %s', async (status) => {
    stand.meldungen = [{ ...stand.meldungen[0], status }];
    await jump(66);
    await waehle();
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(stand.schritte).toEqual(['erteileAusMeldung 66']);
  });

  it('scheitert der Status, ist der Auftrag trotzdem erteilt, und im Rahmen steht, was fehlt', async () => {
    stand.ablehnung = { status: 'Störung' };
    await jump(66);
    await waehle();
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    expect(await imRahmen()).toHaveTextContent(
      'Auftrag aus Nr. 166 erteilt, aber nicht als in Arbeit eingetragen: Störung',
    );
    await druecke('Öffnen');
    expect(ort()).toBe('meldungen?meldung=66');
  });

  it('auch nach einer verlorenen Antwort geht sie in Bearbeitung', async () => {
    await jump(66);
    await waehle();
    stand.antwortVerloren = 'erteileAusMeldung';
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    await waitFor(() =>
      expect(stand.schritte).toEqual(['erteileAusMeldung 66', 'status 66 in_bearbeitung']),
    );
  });
});

describe('Zurück', () => {
  it.each([
    ['etb-12', 'etb?q=Deich'],
    [66, 'meldungen?frage=neu&meldung=66'],
  ] as const)('„Schließen“ führt dorthin, woher der Sprung kam: %s', async (aus, von) => {
    await jump(aus, von);
    await schliesse('Neuer Auftrag');
    expect(ort()).toBe(von);
  });

  it.each([
    ['etb-12', 'etb?q=Deich'],
    [66, 'meldungen?frage=neu&meldung=66'],
  ] as const)('auch aus dem neuen Auftrag, in einem Schritt: %s', async (aus, von) => {
    await jump(aus, von);
    await waehle();
    await druecke('An Trupp 1 erteilen');
    await schliesse('Auftrag 2');
    expect(ort()).toBe(von);
  });

  it('der Browser auch', async () => {
    await jump('etb-12');
    await waehle();
    await druecke('An Trupp 1 erteilen');
    await akte('Auftrag 2');
    act(() => stand.geh(-1));
    expect(ort()).toBe('etb?q=Deich');
  });

  it('wer die Adresse direkt öffnet, landet in der Liste', async () => {
    renderSeite('auftraege?erteilen=etb-12');
    await text();
    await schliesse('Neuer Auftrag');
    expect(ort()).toBe('auftraege');
    await screen.findByRole('button', { name: 'Auftrag erteilen' });
  });
});

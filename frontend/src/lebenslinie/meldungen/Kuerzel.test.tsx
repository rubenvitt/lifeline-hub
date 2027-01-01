import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { meldung, PFLICHT_OFFEN } from './meldungFixture';
import { akte, ort, renderSeite, resetStand, stand } from './meldungenUmgebung';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const zeile = (id: number) =>
  waitFor(() => {
    const da = document.getElementById(`meldung-${id}`);
    if (!da) throw new Error(`Zeile ${id} fehlt`);
    return da;
  });
const aufZeile = async (id: number, tasten: string) => {
  (await zeile(id)).focus();
  await userEvent.keyboard(tasten);
};
const suche = () => screen.getByRole('textbox', { name: /Suche/ });
const geschrieben = () => stand.schritte;

describe('auf einer Zeile', () => {
  it('G: gelesen, und der Fokus bleibt auf ihr', async () => {
    renderSeite();
    await aufZeile(1, 'g');
    await waitFor(() => expect(geschrieben()).toEqual(['status 1 gesichtet']));
    await screen.findByText(/Nr. 101 gelesen/);
    expect(document.activeElement?.id).toBe('meldung-1');
    expect(ort()).toBe('meldungen');
  });

  it('E: erledigt; ein zweiter Druck tut nichts mehr', async () => {
    renderSeite();
    await aufZeile(2, 'E');
    await waitFor(() => expect(geschrieben()).toEqual(['status 2 erledigt']));
    await waitFor(async () => expect(await zeile(2)).toHaveTextContent(/erledigt/));
    await userEvent.keyboard('ge');
    expect(geschrieben()).toEqual(['status 2 erledigt']);
  });

  it('L: öffnet die Akte im Feld für die Lage', async () => {
    renderSeite();
    await aufZeile(1, 'l');
    const feld = await within(await akte('Trupp 1')).findByRole('textbox', {
      name: 'Text für die Lage',
    });
    await waitFor(() => expect(feld).toHaveFocus());
    expect(geschrieben()).toEqual([]);
  });

  it('A: führt ins Formular „Neuer Auftrag“, und zurück steht ihre Akte da', async () => {
    renderSeite();
    await aufZeile(2, 'a');
    await waitFor(() => expect(ort()).toBe('auftraege?erteilen=2'));
    act(() => stand.geh(-1));
    await akte('Trupp 2');
    expect(ort()).toBe('meldungen?meldung=2');
    expect(geschrieben()).toEqual([]);
  });

  it('/: springt in die Suche', async () => {
    renderSeite();
    await aufZeile(1, '/');
    expect(suche()).toHaveFocus();
    expect(suche()).toHaveValue('');
  });

  it('überspringt keine offene Empfangsbestätigung', async () => {
    stand.meldungen = [meldung(1, { ...PFLICHT_OFFEN, ist_ueberfaellig: true })];
    renderSeite();
    await aufZeile(1, 'e');
    expect(screen.getByRole('button', { name: 'Empfang bestätigen' })).toHaveFocus();
    await userEvent.keyboard('gela');
    expect(geschrieben()).toEqual([]);
    expect(ort()).toBe('meldungen');
  });

  it('gilt nicht mit Strg, Alt oder Meta und nicht ohne Recht', async () => {
    renderSeite();
    await aufZeile(1, '{Control>}g{/Control}{Alt>}e{/Alt}{Meta>}g{/Meta}');
    expect(geschrieben()).toEqual([]);
  });

  it('nennt eine Ablehnung', async () => {
    stand.ablehnung = { status: 'Einsatz ist beendet' };
    renderSeite();
    await aufZeile(1, 'g');
    expect(await screen.findByText(/Nr. 101 nicht als gelesen eingetragen/)).toBeVisible();
  });
});

describe('in der Akte', () => {
  it('G führt zur nächsten, wie die Taste', async () => {
    stand.meldungen = [meldung(1), meldung(2)];
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    const taste = await within(offen).findByRole('button', { name: /^Gelesen, nächste/ });
    expect(taste).toHaveAttribute('aria-keyshortcuts', 'G');
    // Der Riegel der Akte: Was eben erst dasteht, nimmt noch nichts an.
    await new Promise((r) => setTimeout(r, 450));
    taste.focus();
    await userEvent.keyboard('g');
    await akte('Trupp 2');
    expect(geschrieben()).toEqual(['status 1 gesichtet']);
  });

  it('schreibt in ihren Feldern, statt etwas zu tun', async () => {
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    await new Promise((r) => setTimeout(r, 450));
    const offen = await akte('Trupp 1');
    offen.focus();
    await userEvent.keyboard('l');
    const feld = await within(offen).findByRole('textbox', { name: 'Text für die Lage' });
    await waitFor(() => expect(feld).toHaveFocus());
    await userEvent.keyboard('gela/');
    expect(feld).toHaveValue('gela/Wortlaut 1');
    expect(geschrieben()).toEqual([]);
  });

  it('wartet auf die Antwort einer offenen Rückfrage', async () => {
    stand.meldungen = [meldung(1, PFLICHT_OFFEN), meldung(2)];
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await userEvent.click(await within(offen).findByRole('button', { name: 'Empfang bestätigen' }));
    await within(offen).findByText('Empfang von Nr. 101 bestätigen?');
    await userEvent.keyboard('eg');
    expect(geschrieben()).toEqual([]);
    expect(within(offen).getByText('Empfang von Nr. 101 bestätigen?')).toBeVisible();
  });
});

it('gilt auch auf anderen Zeilen nicht, solange in der Liste eine Rückfrage offen ist', async () => {
  stand.meldungen = [meldung(1, { ...PFLICHT_OFFEN, ist_ueberfaellig: true }), meldung(2)];
  renderSeite();
  await userEvent.click(await screen.findByRole('button', { name: 'Empfang bestätigen' }));
  await screen.findByText('Empfang von Nr. 101 bestätigen?');
  await aufZeile(2, 'ge');
  expect(geschrieben()).toEqual([]);
  expect(screen.getByText('Empfang von Nr. 101 bestätigen?')).toBeVisible();
});

it('gilt nicht in der Suche und nicht außerhalb von Liste und Akte', async () => {
  renderSeite();
  await zeile(1);
  suche().focus();
  await userEvent.keyboard('gela');
  expect(suche()).toHaveValue('gela');
  await userEvent.clear(suche());
  screen.getByRole('button', { name: 'neu 1' }).focus();
  await userEvent.keyboard('ge');
  expect(geschrieben()).toEqual([]);
});

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Einheit } from '../../api/types';
import { meldung, SOFORT } from './meldungFixture';
import { akte, ort, renderSeite, resetStand, stand } from './meldungenUmgebung';

const ANFRAGE = { meldungsart: 'anfrage' } as const;
const NUR_ERFASSEN = ['module:meldungen:record'];

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.meldungen = [meldung(1, ANFRAGE)];
  stand.einheiten = [{ id: 3, name: '83-1' } as Einheit];
});

const druecke = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const waehle = async (name: string) => userEvent.click(await screen.findByRole('radio', { name }));
const klappe = async (name = 'Berichtigen') => {
  const titel = await screen.findByText(name);
  await userEvent.click(titel);
  return within(titel.closest('details')!);
};

describe('Berichtigen', () => {
  it.each([
    [/^Art/, 'Rückmeldung', '{"meldungsart":"rueckmeldung"}'],
    [/^Priorität/, 'Dringend', '{"prioritaet":"dringend"}'],
    [/^Richtung/, 'von außen', '{"richtung":"extern"}'],
    [/^Von/, '83-1', '{"einheit_id":3,"abschnitt_id":null}'],
    [/^Von/, 'Nord', '{"einheit_id":null,"abschnitt_id":5}'],
  ])('%s: ein Druck auf %s gilt sofort', async (zeile, wahl, rumpf) => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await druecke(zeile);
    await waehle(wahl);
    await waitFor(() => expect(stand.schritte).toEqual([`aendere 1 ${rumpf}`]));
  });

  it('der freie Empfänger ist ein Feld und lässt sich leeren', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await druecke(/^Empfänger/);
    await userEvent.clear(await screen.findByRole('textbox', { name: 'Empfänger' }));
    await druecke('Übernehmen');
    await waitFor(() => expect(stand.schritte).toEqual(['aendere 1 {"empfaenger":null}']));
  });

  it('das angefangene Feld bleibt stehen, wenn jemand die Frage wechselt', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await druecke(/^Empfänger/);
    const feld = await screen.findByRole('textbox', { name: 'Empfänger' });
    await userEvent.clear(feld);
    await userEvent.type(feld, 'S4');
    await druecke(/^neu/i);
    await waitFor(() => expect(ort()).toBe('meldungen?meldung=1&frage=neu'));
    expect(await screen.findByRole('textbox', { name: 'Empfänger' })).toHaveValue('S4');
  });

  it('Hochstufen auf Sofort steht für sich und sagt vorher, dass es alarmiert', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await druecke(/^Priorität/);
    expect(screen.queryByRole('radio', { name: 'Sofort' })).toBeNull();
    await druecke('Abbrechen');
    await druecke(/^Art/);
    expect(screen.queryByRole('radio', { name: 'Sofortmeldung' })).toBeNull();
    await druecke('Abbrechen');
    await druecke('Auf Sofort hochstufen');
    expect(screen.getByRole('alert')).toHaveTextContent(/Löst den Sofortalarm .* aus/);
    expect(stand.schritte).toEqual([]);
    await druecke('Auf Sofort hochstufen');
    await waitFor(() => expect(stand.schritte).toEqual(['aendere 1 {"prioritaet":"sofort"}']));
  });

  it('eine Sofortmeldung lässt sich ohne Alarm umwidmen und herabstufen', async () => {
    stand.meldungen = [meldung(1, SOFORT)];
    renderSeite('meldungen?meldung=1');
    await klappe();
    expect(screen.queryByRole('button', { name: 'Auf Sofort hochstufen' })).toBeNull();
    await druecke(/^Priorität/);
    expect(screen.getByRole('radio', { name: 'Sofort' })).toBeChecked();
  });

  it('hat jemand anders dasselbe geändert, steht das da, statt es zu überschreiben', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await druecke(/^Art/);
    stand.meldungen = [meldung(1, { meldungsart: 'rueckmeldung', prioritaet: 'dringend' })];
    await waehle('Vollzugsmeldung');
    expect(await screen.findByRole('alert')).toHaveTextContent('Inzwischen geändert: Rückmeldung');
    expect(stand.schritte).toEqual([]);
  });

  it('die Mitarbeit berichtigt eigene, aber macht keine Lagemeldung daraus', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: NUR_ERFASSEN };
    stand.meldungen = [meldung(1, { ...ANFRAGE, erfasst_von_id: 1 })];
    renderSeite('meldungen?meldung=1');
    await klappe();
    await druecke(/^Art/);
    expect(screen.queryByRole('radio', { name: 'Lagemeldung' })).toBeNull();
  });

  it('fremde liest sie nur', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: NUR_ERFASSEN };
    stand.meldungen = [meldung(1, { ...ANFRAGE, erfasst_von_id: 9 })];
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    const angaben = await klappe('Angaben');
    expect(angaben.getByText('Anfrage')).toBeInTheDocument();
    expect(angaben.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Berichtigen')).toBeNull();
    expect(screen.queryByText('Weitergeben an')).toBeNull();
  });
});

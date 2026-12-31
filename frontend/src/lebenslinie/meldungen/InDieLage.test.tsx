import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setzeOnline } from '../../test/utils';
import { meldung } from './meldungFixture';
import { akte, lageVon, ort, renderSeite, resetStand, stand } from './meldungenUmgebung';

const ANFRAGE = { meldungsart: 'anfrage', status: 'gesichtet' } as const;
const IN_DER_LAGE = { ...ANFRAGE, lagerelevant: true } as const;

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.meldungen = [meldung(1, ANFRAGE), meldung(2, ANFRAGE)];
});
afterEach(() => setzeOnline(true));

const klappe = async () => userEvent.click(await screen.findByText('In die Lage'));
const feld = (name: string) => screen.findByRole('textbox', { name });
const druecke = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }));

describe('In die Lage', () => {
  it('klappt in der Akte auf, mit dem Wortlaut als Text, und legt Text und Ort in die Lage', async () => {
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    await klappe();
    expect(await feld('Text für die Lage')).toHaveValue('Wortlaut 1');
    await userEvent.type(await feld('Ort'), 'Deich Nord');
    await druecke('In die Lage übernehmen');
    await waitFor(() =>
      expect(stand.schritte).toEqual(['lage 1 {"text":"Wortlaut 1","ort":"Deich Nord"}']),
    );
    const offen = await akte('Trupp 1');
    expect(
      await within(offen).findByRole('link', { name: 'unter Lagemeldungen zeigen' }),
    ).toHaveAttribute('href', '/einsaetze/7/lagemeldungen?meldung=1');
    expect(within(offen).queryByText('In die Lage')).toBeNull();
    expect(ort()).toBe('meldungen?meldung=1');
  });

  it('eine getippte Koordinate geht als Punkt mit', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await userEvent.type(await feld('Ort'), '53.500, 10.000');
    await druecke('In die Lage übernehmen');
    await waitFor(() => expect(stand.schritte[0]).toContain('"lat":53.5,"lon":10'));
  });

  it('das Getippte überlebt Schließen und erneutes Öffnen', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await userEvent.type(await feld('Text für die Lage'), ', Pumpe nötig');
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    act(() => stand.geh('/einsaetze/7/meldungen?meldung=1'));
    expect(await feld('Text für die Lage')).toHaveValue('Wortlaut 1, Pumpe nötig');
    act(() => stand.geh('/einsaetze/7/meldungen?meldung=2'));
    await akte('Trupp 2');
    await klappe();
    expect(await feld('Text für die Lage')).toHaveValue('Wortlaut 2');
  });

  it('ohne Netz ist die Taste gesperrt und sagt warum, der Text bleibt lesbar', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await userEvent.type(await feld('Text für die Lage'), ', Pumpe nötig');
    act(() => setzeOnline(false));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'In die Lage übernehmen' }),
      ).toHaveAccessibleDescription('ohne Netz'),
    );
    expect(await feld('Text für die Lage')).toHaveValue('Wortlaut 1, Pumpe nötig');
    await druecke('In die Lage übernehmen');
    expect(stand.schritte).toEqual([]);
  });

  it('lehnt der Server ab, steht der Grund im Formular, der Text bleibt', async () => {
    stand.ablehnung = { lage: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await klappe();
    await druecke('In die Lage übernehmen');
    expect(await screen.findByRole('alert')).toHaveTextContent('Störung am Server');
    expect(await feld('Text für die Lage')).toHaveValue('Wortlaut 1');
  });

  it('war jemand schneller, überschreibt der erste Druck nichts und zeigt den fremden Text', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await userEvent.type(await feld('Text für die Lage'), ', von mir');
    stand.meldungen = [meldung(1, IN_DER_LAGE)];
    stand.lagemeldungen = [lageVon(stand.meldungen[0], { text: 'Deich hält' })];
    await druecke('In die Lage übernehmen');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Steht inzwischen in der Lage: Deich hält',
    );
    expect(stand.schritte).toEqual([]);
    expect(await feld('Text für die Lage')).toHaveValue('Wortlaut 1, von mir');
    await druecke('Trotzdem ersetzen');
    await waitFor(() =>
      expect(stand.schritte).toEqual(['aendere 1 {"lage_text":"Wortlaut 1, von mir"}']),
    );
  });
});

describe('Das Angefangene in „In die Lage“', () => {
  const NEU = { name: /^neu/i };
  const begin = async (ziel: string) => {
    renderSeite(ziel);
    await akte('Trupp 1');
    await klappe();
    await userEvent.type(await feld('Text für die Lage'), ', Pumpe nötig');
  };
  const BEGONNEN = 'Wortlaut 1, Pumpe nötig';

  it('bleibt mit der Akte stehen, wenn jemand die Frage wechselt', async () => {
    await begin('meldungen?meldung=1');
    await userEvent.click(screen.getByRole('button', NEU));
    await waitFor(() => expect(ort()).toBe('meldungen?meldung=1&frage=neu'));
    await akte('Trupp 1');
    expect(await feld('Text für die Lage')).toHaveValue(BEGONNEN);
  });

  it('steht nach Schließen und Verlassen unter jeder Frage und Eingrenzung wieder da', async () => {
    await begin('meldungen?meldung=1');
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    act(() => stand.geh('/einsaetze/7/meldungen?frage=ohne_bearbeiter&meldung=1'));
    expect(await feld('Text für die Lage')).toHaveValue(BEGONNEN);
    act(() => stand.geh('/einsaetze/7/meldungen?nur=unbearbeitet&richtung=intern'));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    act(() => stand.geh('/einsaetze/7/meldungen?richtung=intern&meldung=1'));
    expect(await feld('Text für die Lage')).toHaveValue(BEGONNEN);
  });

  it('gehört zu seiner Meldung, nicht zur nächsten', async () => {
    await begin('meldungen?meldung=1');
    act(() => stand.geh('/einsaetze/7/meldungen?frage=in_arbeit&meldung=2'));
    const zweite = await akte('Trupp 2');
    await userEvent.click(within(zweite).getByText('In die Lage'));
    expect(await feld('Text für die Lage')).toHaveValue('Wortlaut 2');
  });

  it('„Öffnen“ aus der Ablehnung führt auch nach einem Wechsel der Frage zu ihr', async () => {
    stand.ablehnung = { lage: 'Störung am Server' };
    let weiter = () => {};
    stand.halt = new Promise((los) => (weiter = los));
    await begin('meldungen?nur=sofort&meldung=1');
    await druecke('In die Lage übernehmen');
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    act(() => stand.geh('/einsaetze/7/meldungen?frage=neu'));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    weiter();
    expect(
      await screen.findByText(/^Nr\. 101 nicht in die Lage übernommen: Störung am Server/),
    ).toBeInTheDocument();
    await druecke('Öffnen');
    await akte('Trupp 1');
    expect(ort()).toBe('meldungen?meldung=1');
    expect(await feld('Text für die Lage')).toHaveValue(BEGONNEN);
  });
});

describe('Aus der Lage nehmen', () => {
  it('fragt nach und nennt, was verloren geht', async () => {
    stand.meldungen = [meldung(1, IN_DER_LAGE)];
    stand.lagemeldungen = [lageVon(stand.meldungen[0], { text: 'Deich hält', ort: 'Deich Nord' })];
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    const inDerLage = await within(offen).findByRole('region', { name: 'In der Lage' });
    expect(
      await within(inDerLage).findByText('Deich hält', { selector: '.ll-akte-wert > *' }),
    ).toBeInTheDocument();
    expect(within(inDerLage).getByText('Deich Nord')).toBeInTheDocument();
    await druecke('Aus der Lage nehmen');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Text und Ort für die Lage gehen verloren. Lässt sich nicht zurücknehmen.',
    );
    await druecke('Aus der Lage nehmen');
    await waitFor(() => expect(stand.schritte).toEqual(['aendere 1 {"lagerelevant":false}']));
    expect(await screen.findByText('In die Lage')).toBeInTheDocument();
  });

  it('gibt es an einer Lagemeldung nicht: Sie steht immer in der Lage', async () => {
    stand.meldungen = [meldung(1, { lagerelevant: true })];
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    await screen.findByText('Weitergeben an');
    expect(screen.queryByRole('button', { name: 'Aus der Lage nehmen' })).toBeNull();
    expect(screen.queryByText('In die Lage')).toBeNull();
  });
});

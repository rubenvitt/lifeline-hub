import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LageMeldung } from '../../api/types';
import { setzeOnline } from '../../test/utils';
import { meldung } from './meldungFixture';
import {
  akte,
  EINGEARBEITET,
  lageVon,
  ort,
  renderSeite,
  resetStand,
  stand,
} from './meldungenUmgebung';

const setLage = (lage: Partial<LageMeldung> = {}) => {
  stand.meldungen = [meldung(1, { meldungsart: 'sonstige', lagerelevant: true })];
  stand.lagemeldungen = [
    lageVon(stand.meldungen[0], { text: 'Deich hält', ort: 'Deich Nord', ...lage }),
  ];
};

beforeEach(() => {
  localStorage.clear();
  resetStand();
  setLage();
});
afterEach(() => setzeOnline(true));

const klappe = async () => userEvent.click(await screen.findByText('Text und Ort ändern'));
const feld = (name: string) => screen.findByRole('textbox', { name });
const druecke = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }));
const schreibe = async (name: string, text: string) => {
  await userEvent.clear(await feld(name));
  if (text) await userEvent.type(await feld(name), text);
};
const ADRESSEN = ['meldungen?meldung=1', 'lagemeldungen?meldung=1'];

describe('Das Angefangene in „Text und Ort ändern“', () => {
  it('bleibt mit der Akte stehen, wenn jemand die Frage wechselt', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'Deich bricht');
    await userEvent.click(screen.getByRole('button', { name: /^neu/i }));
    await waitFor(() => expect(ort()).toBe('meldungen?meldung=1&frage=neu'));
    await akte('Trupp 1');
    expect(await feld('Text für die Lage')).toHaveValue('Deich bricht');
  });

  it('steht in der anderen Sicht und unter ihren Eingrenzungen auch da', async () => {
    renderSeite('meldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'Deich bricht');
    act(() => stand.geh('/einsaetze/7/lagemeldungen?ort=mit&meldung=1'));
    expect(await feld('Text für die Lage')).toHaveValue('Deich bricht');
    act(() => stand.geh('/einsaetze/7/lagemeldungen'));
    await waitFor(() => expect(screen.queryByRole('complementary')).toBeNull());
    act(() => stand.geh('/einsaetze/7/lagemeldungen?herkunft=geraet&meldung=1'));
    expect(await feld('Text für die Lage')).toHaveValue('Deich bricht');
  });
});

describe('Text und Ort für die Lage ändern', () => {
  it.each(ADRESSEN)(
    'beginnt mit dem, was dasteht, und schickt nur Geändertes (%s)',
    async (ziel) => {
      renderSeite(ziel);
      await klappe();
      expect(await feld('Text für die Lage')).toHaveValue('Deich hält');
      expect(await feld('Ort')).toHaveValue('Deich Nord');
      await schreibe('Text für die Lage', 'Deich bricht');
      await druecke('Ändern');
      await waitFor(() =>
        expect(stand.schritte).toEqual(['aendere 1 {"lage_text":"Deich bricht"}']),
      );
      expect(
        await within(await akte('Trupp 1')).findByText('Deich bricht', {
          selector: 'p, .ll-akte-wert > *',
        }),
      ).toBeInTheDocument();
      expect(ort()).toBe(ziel);
    },
  );

  it('der Ort allein, auch weggenommen', async () => {
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await schreibe('Ort', '');
    await druecke('Ändern');
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    expect(stand.schritte[0]).toContain('"lage_ort":null');
    expect(stand.schritte[0]).not.toContain('lage_text');
  });

  it('ohne Änderung geht nichts hinaus, die Klappe schließt', async () => {
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await feld('Ort');
    await druecke('Ändern');
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Ort' })).not.toBeVisible());
    expect(stand.schritte).toEqual([]);
  });

  it('sagt an einer eingearbeiteten, dass ein neuer Text sie wieder offen macht', async () => {
    setLage(EINGEARBEITET);
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await feld('Text für die Lage');
    expect(screen.queryByText(/wieder einzuarbeiten/)).toBeNull();
    await schreibe('Text für die Lage', 'Deich bricht');
    expect(screen.getByText('Mit neuem Text ist sie wieder einzuarbeiten.')).toBeInTheDocument();
    await druecke('Ändern');
    expect(await screen.findByText('Noch nicht eingearbeitet.')).toBeInTheDocument();
  });

  it('war jemand schneller, bleibt beides stehen, erst der zweite Druck ersetzt', async () => {
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'von mir');
    stand.lagemeldungen = [{ ...stand.lagemeldungen[0], text: 'von jemand anderem' }];
    await druecke('Ändern');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Inzwischen geändert: von jemand anderem',
    );
    expect(stand.schritte).toEqual([]);
    expect(await feld('Text für die Lage')).toHaveValue('von mir');
    await druecke('Trotzdem ändern');
    await waitFor(() => expect(stand.schritte).toEqual(['aendere 1 {"lage_text":"von mir"}']));
  });

  it('was jemand anders am Ort änderte, bleibt, wenn ich nur den Text ändere', async () => {
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'von mir');
    stand.lagemeldungen = [{ ...stand.lagemeldungen[0], ort: 'Deich Süd' }];
    await druecke('Ändern');
    await waitFor(() => expect(stand.schritte).toEqual(['aendere 1 {"lage_text":"von mir"}']));
    expect(stand.lagemeldungen[0].ort).toBe('Deich Süd');
  });

  it('das Getippte überlebt Schließen und erneutes Öffnen', async () => {
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'halb fertig');
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    act(() => stand.geh('/einsaetze/7/lagemeldungen?meldung=1'));
    expect(await feld('Text für die Lage')).toHaveValue('halb fertig');
    expect(await feld('Ort')).toHaveValue('Deich Nord');
  });

  it('ohne Netz ist die Taste gesperrt', async () => {
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'neu');
    act(() => setzeOnline(false));
    await waitFor(async () =>
      expect(await screen.findByRole('button', { name: 'Ändern' })).toHaveAccessibleDescription(
        'ohne Netz',
      ),
    );
    await druecke('Ändern');
    expect(stand.schritte).toEqual([]);
  });

  it('steht sie nicht mehr in der Lage, sagt es der Grund', async () => {
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'neu');
    stand.lagemeldungen = [];
    stand.meldungen = [{ ...stand.meldungen[0], lagerelevant: false }];
    await druecke('Ändern');
    // Die Meldung ist danach frisch geladen: Das Getippte bleibt mit dem Grund.
    expect(await screen.findByText('In die Lage')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Steht nicht mehr in der Lage.');
    expect(screen.getAllByRole('textbox', { name: 'Text für die Lage' })[0]).toHaveValue('neu');
    expect(stand.schritte).toEqual([]);
  });

  it('bleibt die Antwort aus, behauptet es kein Scheitern', async () => {
    stand.ohneAntwort = 'aendere';
    renderSeite('lagemeldungen?meldung=1');
    await klappe();
    await schreibe('Text für die Lage', 'neu');
    await druecke('Ändern');
    expect(await screen.findByRole('alert')).toHaveTextContent(/keine Antwort/i);
    expect(document.body).not.toHaveTextContent('icht geändert');
    expect(await feld('Text für die Lage')).toHaveValue('neu');
  });
});

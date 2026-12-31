import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Einheit } from '../../api/types';
import { AUSGANG_UNBEKANNT_TEXT } from '../../api/client';
import { setzeOnline } from '../../test/utils';
import { IN_ARBEIT, meldung, PFLICHT_OFFEN, vorschlag } from './meldungFixture';
import { lageVon, renderSeite, resetStand, stand } from './meldungenUmgebung';

// Bleibt die Antwort aus, weiß nur der Server, ob der Schritt geschah: Kein Satz darf sagen, er sei
// gescheitert. Wer die Akte inzwischen verließ, liest ihn im Rahmen, und dort steht, worum es geht.

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => setzeOnline(true));

/** Eine Klappe hat keinen Namen als Taste: Ihr Titel nimmt den Druck an. */
const KLAPPEN = ['Berichtigen', 'In die Lage'];
const druecke = async (name: string) =>
  userEvent.click(
    KLAPPEN.includes(name)
      ? await screen.findByText(name)
      : await screen.findByRole('button', { name }),
  );
const GELESEN = { status: 'gesichtet' } as const;
/** Drückt, geht weg und bekommt erst dann, was aus dem Schritt wurde. */
const drueckeUndGeh = async (...tasten: string[]) => {
  let weiter = () => {};
  stand.halt = new Promise((r) => (weiter = r));
  for (const t of tasten) await druecke(t);
  await waitFor(() => expect(stand.schritte).toHaveLength(1));
  act(() => stand.geh('/weg'));
  await screen.findByText('woanders');
  weiter();
};

interface Fall {
  schritt: NonNullable<typeof stand.ohneAntwort>;
  gegenstand: string;
  scheitert: string;
  richte: () => void;
  ziel: string;
  tasten: string[];
}
const FAELLE: Fall[] = [
  {
    schritt: 'confirm',
    gegenstand: 'Nr. 101',
    scheitert: 'nicht bestätigt',
    richte: () => (stand.meldungen = [meldung(1, PFLICHT_OFFEN)]),
    ziel: 'meldungen',
    tasten: ['Empfang bestätigen', 'Empfang bestätigen'],
  },
  {
    schritt: 'assign',
    gegenstand: 'Nr. 101',
    scheitert: 'nicht übernommen',
    richte: () => (stand.meldungen = [meldung(1, IN_ARBEIT)]),
    ziel: 'meldungen?meldung=1',
    tasten: ['Von M. Beispiel übernehmen', 'Von M. Beispiel übernehmen'],
  },
  {
    schritt: 'aendere',
    gegenstand: 'Nr. 101',
    scheitert: 'nicht hochgestuft',
    richte: () => (stand.meldungen = [meldung(1, GELESEN)]),
    ziel: 'meldungen?meldung=1',
    tasten: ['Berichtigen', 'Auf Sofort hochstufen', 'Auf Sofort hochstufen'],
  },
  {
    schritt: 'aendere',
    gegenstand: 'Nr. 101',
    scheitert: 'nicht aus der Lage genommen',
    richte: () => {
      stand.meldungen = [meldung(1, { ...GELESEN, meldungsart: 'sonstige', lagerelevant: true })];
      stand.lagemeldungen = [lageVon(stand.meldungen[0])];
    },
    ziel: 'meldungen?meldung=1',
    tasten: ['Aus der Lage nehmen', 'Aus der Lage nehmen'],
  },
  {
    schritt: 'lage',
    gegenstand: 'Nr. 101',
    scheitert: 'nicht in die Lage übernommen',
    richte: () => (stand.meldungen = [meldung(1, { ...GELESEN, meldungsart: 'sonstige' })]),
    ziel: 'meldungen?meldung=1',
    tasten: ['In die Lage', 'In die Lage übernehmen'],
  },
  {
    schritt: 'abweisen',
    gegenstand: '83-1',
    scheitert: 'nicht abgewiesen',
    richte: () => {
      stand.meldungen = [meldung(1, { ...GELESEN, einheit_id: 3 })];
      stand.einheiten = [
        { id: 3, name: '83-1', nicht_uebernommen_seit: '2026-01-01 09:00:00' } as Einheit,
      ];
    },
    ziel: 'meldungen?meldung=1',
    tasten: ['Einheit abweisen', 'Einheit abweisen'],
  },
  {
    schritt: 'verwirf',
    gegenstand: 'Eingang',
    scheitert: 'nicht verworfen',
    richte: () => (stand.vorschlaege = [vorschlag(1)]),
    ziel: 'meldungen?eingang=1',
    tasten: ['Verwerfen', 'Verwerfen'],
  },
];

describe.each(FAELLE)('„$gegenstand $scheitert“', (fall) => {
  const { schritt, gegenstand, scheitert, richte, ziel, tasten } = fall;

  it('ohne Antwort steht nur, worum es geht und dass es unklar ist', async () => {
    richte();
    stand.ohneAntwort = schritt;
    renderSeite(ziel);
    await drueckeUndGeh(...tasten);
    expect(await screen.findByText(new RegExp(AUSGANG_UNBEKANNT_TEXT))).toHaveTextContent(
      `${gegenstand}: ${AUSGANG_UNBEKANNT_TEXT}`,
    );
  });

  it('lehnt der Server ab, sagt sie es', async () => {
    richte();
    stand.ablehnung = { [schritt]: 'Störung am Server' };
    renderSeite(ziel);
    await drueckeUndGeh(...tasten);
    expect(await screen.findByText(/Störung am Server/)).toHaveTextContent(
      `${gegenstand} ${scheitert}: Störung am Server`,
    );
  });
});

describe('Ohne Antwort in der offenen Akte', () => {
  it('„In die Lage“ behauptet nicht, es sei nicht übernommen', async () => {
    stand.meldungen = [meldung(1, { ...GELESEN, meldungsart: 'sonstige' })];
    stand.ohneAntwort = 'lage';
    renderSeite('meldungen?meldung=1');
    await druecke('In die Lage');
    await druecke('In die Lage übernehmen');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      new RegExp(`^${AUSGANG_UNBEKANNT_TEXT}`),
    );
  });

  it('bleibt nach dem Übernehmen nur der Status offen, sagt der Satz beides', async () => {
    stand.meldungen = [meldung(1, GELESEN)];
    stand.ohneAntwort = 'status';
    renderSeite('meldungen?meldung=1');
    await druecke('Ich übernehme das');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `Übernommen. In Arbeit: ${AUSGANG_UNBEKANNT_TEXT}`,
    );
  });

  it('„Alle verwerfen“ nennt, wie viele offen sind, ohne „nicht verworfen“', async () => {
    stand.vorschlaege = [vorschlag(1), vorschlag(2)];
    stand.ohneAntwort = 'verwirf';
    renderSeite();
    await druecke('Alle 2 von „Brücke Nord“ verwerfen');
    await druecke('Alle 2 von „Brücke Nord“ verwerfen');
    expect(await screen.findByText(/^Eingänge von/)).toHaveTextContent(
      `Eingänge von „Brücke Nord“: 2 von 2: ${AUSGANG_UNBEKANNT_TEXT}`,
    );
  });
});

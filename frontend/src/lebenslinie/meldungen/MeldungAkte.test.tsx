import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UebernahmeAnzeige } from '../../api/types';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { setzeOnline } from '../../test/utils';
import {
  BEI_MIR,
  BESTAETIGT,
  erledigt,
  IN_ARBEIT,
  meldung,
  MIT_AUFTRAG,
  PFLICHT_OFFEN,
  SOFORT,
} from './meldungFixture';
import {
  akte,
  amHandy,
  fuss,
  gruppen,
  hell,
  ort,
  renderSeite,
  resetStand,
  stand,
} from './meldungenUmgebung';

// Die geöffnete Meldung mit ihrem nächsten Schritt. Welcher es ist, prüft `naechsterSchritt.test.ts`,
// was ein Schritt schreibt, `useMeldungSchritte.test.tsx`.

const GELESEN = { status: 'gesichtet' } as const;
const VON_S2: UebernahmeAnzeige = {
  id: 5,
  mine: false,
  reference_id: 1,
  reference_type: 'meldung',
  role: 'S2',
  since: '2026-01-01 11:51:00',
  until: '2099-01-01 12:06:00',
  user_name: 'M. Beispiel',
};

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => {
  setzeOnline(true);
  vi.restoreAllMocks();
});

const taste = (name: string | RegExp) => screen.findByRole('button', { name });
const druecke = async (name: string | RegExp) => userEvent.click(await taste(name));
const waitForFuss = (...texte: string[]) => waitFor(() => expect(fuss()).toEqual(texte));
const quittung = () => document.querySelector('.ll-quittung')?.textContent ?? '';

describe('Fuß der Akte', () => {
  it.each([
    ['neu', {}, 'Gelesen', ['Gelesen', 'Erledigt', 'Ich übernehme das']],
    ['gelesen', GELESEN, 'Ich übernehme das', ['Ich übernehme das', 'Erledigt']],
    ['bei mir', BEI_MIR, 'Erledigt', ['Erledigt']],
    ['mit Auftrag', MIT_AUFTRAG, 'Erledigt', ['Erledigt', 'Ich übernehme das']],
    ['erledigt', erledigt('11:00'), undefined, ['Wieder öffnen']],
    [
      'Bestätigung offen',
      PFLICHT_OFFEN,
      'Empfang bestätigen',
      ['Empfang bestätigen', 'Ich übernehme das', 'Erledigt'],
    ],
    [
      'Sofortmeldung ohne Auftrag',
      { ...SOFORT, ...BESTAETIGT, ...GELESEN },
      'Ich übernehme das',
      ['Ich übernehme das', 'Auftrag erteilen', 'Erledigt'],
    ],
  ])(
    '%s: der nächste Schritt ist gefüllt, daneben stehen höchstens zwei weitere, „Mehr“ fehlt',
    async (_, teil, haupt, alle) => {
      stand.meldungen = [meldung(1, teil)];
      renderSeite('meldungen?meldung=1');
      await akte('Trupp 1');
      await waitForFuss(...alle);
      expect(hell()).toBe(haupt);
    },
  );

  it('am Handy stehen unten höchstens zwei, der Rest unter „Mehr“', async () => {
    amHandy();
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    await waitForFuss('Gelesen', 'Erledigt');
    await druecke('Mehr');
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Ich übernehme das' }));
    await waitFor(() => expect(stand.schritte).toEqual(['takeovers 1', 'status 1 in_bearbeitung']));
    await waitForFuss('Erledigt');
  });

  it('bei anderen nennt sie die Stelle und drängt nicht', async () => {
    stand.meldungen = [meldung(1, IN_ARBEIT)];
    stand.uebernahmen = [VON_S2];
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await waitForFuss('Von S2 übernehmen', 'Erledigt');
    expect(hell()).toBeUndefined();
    expect(within(offen).getByText('bei S2')).toBeInTheDocument();
    expect(within(offen).getByRole('list', { name: 'Verlauf' })).toHaveTextContent(
      'Übernommen von S2',
    );
  });

  it('sagt an einer gelesenen, dass niemand dran ist', async () => {
    stand.meldungen = [meldung(1, GELESEN)];
    renderSeite('meldungen?meldung=1');
    expect(await akte('Trupp 1')).toHaveTextContent('ohne Bearbeiter');
  });
});

describe('Gelesen, nächste', () => {
  it('geht zur nächsten, die vor dem Schreiben feststand, und „Zurück“ zur Liste', async () => {
    stand.meldungen = [
      meldung(1),
      meldung(2, { ereigniszeit: '2026-01-01 10:05:00' }),
      meldung(3, { ereigniszeit: '2026-01-01 10:10:00' }),
    ];
    let go = () => {};
    stand.halt = new Promise((resolve) => (go = resolve));
    renderSeite();
    await userEvent.click(await screen.findByRole('button', { name: /Trupp 1/ }));
    await druecke('Gelesen, nächste');
    // Noch vor der Antwort kommt etwas Dringendes: Es steht oben, die Person geht trotzdem zu Trupp 2.
    stand.meldungen = [...stand.meldungen, meldung(4, SOFORT)];
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(gruppen()[0]).toBe('Zuerst 1: Trupp 4'));
    expect(ort()).toBe('meldungen?meldung=1');
    await act(async () => go());
    await akte('Trupp 2');
    expect(ort()).toBe('meldungen?meldung=2');
    act(() => stand.geh(-1));
    await waitFor(() => expect(ort()).toBe('meldungen'));
  });

  it('heißt bei der letzten nur „Gelesen“ und schließt', async () => {
    stand.meldungen = [meldung(1), meldung(2, GELESEN)];
    renderSeite('meldungen?meldung=1');
    await druecke('Gelesen');
    await waitFor(() => expect(ort()).toBe('meldungen'));
    expect(stand.schritte).toEqual(['status 1 gesichtet']);
    expect(quittung()).toContain('Nr. 101 gelesen');
  });

  it('ein zweiter Druck gleich danach hakt die nächste nicht ab', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    stand.meldungen = [meldung(1), meldung(2), meldung(3)];
    renderSeite('meldungen?meldung=1');
    await taste('Gelesen, nächste');
    uhr.mockReturnValue(2000);
    await druecke('Gelesen, nächste');
    await akte('Trupp 2');
    uhr.mockReturnValue(2000 + UNGEWOEHNLICH_SPERRE_MS - 1);
    await druecke('Gelesen, nächste');
    expect(stand.schritte).toEqual(['status 1 gesichtet']);
    uhr.mockReturnValue(3000);
    await druecke('Gelesen, nächste');
    await akte('Trupp 3');
    expect(stand.schritte).toEqual(['status 1 gesichtet', 'status 2 gesichtet']);
  });

  it('bleibt stehen, wenn es scheitert, und nennt den Grund', async () => {
    stand.meldungen = [meldung(1), meldung(2)];
    stand.ablehnung = { status: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await druecke('Gelesen, nächste');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nr. 101 nicht als gelesen eingetragen: Störung am Server',
    );
    expect(ort()).toBe('meldungen?meldung=1');
    expect(await taste('Gelesen, nächste')).not.toHaveAttribute('aria-disabled');
  });

  it('„Erledigt“ führt ebenso weiter', async () => {
    stand.meldungen = [meldung(1), meldung(2)];
    renderSeite('meldungen?meldung=1');
    await druecke('Erledigt');
    await akte('Trupp 2');
    expect(stand.schritte).toEqual(['status 1 erledigt']);
  });

  it('wer inzwischen zur Liste ging, bleibt dort', async () => {
    let go = () => {};
    stand.halt = new Promise((resolve) => (go = resolve));
    stand.meldungen = [meldung(1), meldung(2)];
    renderSeite('meldungen?meldung=1');
    await druecke('Gelesen, nächste');
    await druecke(/Schließen/);
    await waitFor(() => expect(ort()).toBe('meldungen'));
    await act(async () => go());
    await waitFor(() => expect(quittung()).toContain('Nr. 101 gelesen'));
    expect(ort()).toBe('meldungen');
  });

  it('am Handy steht der Rückweg an der nächsten, denn die Quittung ist dort verdeckt', async () => {
    amHandy();
    stand.meldungen = [meldung(1), meldung(2)];
    renderSeite('meldungen?meldung=1');
    await druecke('Gelesen, nächste');
    const naechste = await akte('Trupp 2');
    const rueckweg = within(naechste).getByText('Nr. 101 gelesen').parentElement!;
    await userEvent.click(within(rueckweg).getByRole('button', { name: 'Zurücknehmen' }));
    await waitFor(() => expect(stand.schritte).toEqual(['status 1 gesichtet', 'status 1 neu']));
    await waitFor(() => expect(naechste).not.toHaveTextContent('Nr. 101 gelesen'));
  });
});

describe('Übernehmen', () => {
  it('hat sie schon jemand, steht der Text des Servers in der Akte', async () => {
    stand.meldungen = [meldung(1, GELESEN)];
    stand.ablehnung = { takeovers: 'S2 hat das schon übernommen, seit 2151' };
    renderSeite('meldungen?meldung=1');
    await druecke('Ich übernehme das');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nr. 101 nicht übernommen: S2 hat das schon übernommen, seit 2151',
    );
  });

  it('scheitert der zweite Aufruf, bleibt sie bei der Person, und der Satz sagt es', async () => {
    stand.meldungen = [meldung(1, GELESEN)];
    stand.ablehnung = { status: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await druecke('Ich übernehme das');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /^Übernommen, aber nicht als in Arbeit eingetragen: Störung am Server$/,
    );
    await waitForFuss('Erledigt');
  });

  it('lässt sich an Ort und Stelle zurücknehmen', async () => {
    stand.meldungen = [meldung(1, GELESEN)];
    renderSeite('meldungen?meldung=1');
    await druecke('Ich übernehme das');
    const offen = await akte('Trupp 1');
    await within(offen).findByText('Nr. 101 übernommen');
    await waitFor(() => expect(offen).toHaveTextContent('bei mir'));
    await userEvent.click(within(offen).getByRole('button', { name: 'Zurücknehmen' }));
    await waitForFuss('Ich übernehme das', 'Erledigt');
  });

  it('nimmt sie jemand anders, geht der Rückweg', async () => {
    stand.meldungen = [meldung(1, GELESEN)];
    renderSeite('meldungen?meldung=1');
    await druecke('Ich übernehme das');
    const offen = await akte('Trupp 1');
    await within(offen).findByText('Nr. 101 übernommen');
    stand.meldungen = [meldung(1, IN_ARBEIT)];
    stand.uebernahmen = [VON_S2];
    await act(() => stand.client.invalidateQueries());
    await waitForFuss('Von S2 übernehmen', 'Erledigt');
    expect(within(offen).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
  });

  it('von S2 fragt vorher nach', async () => {
    stand.meldungen = [meldung(1, IN_ARBEIT)];
    stand.uebernahmen = [VON_S2];
    renderSeite('meldungen?meldung=1');
    await druecke('Von S2 übernehmen');
    expect(screen.getByRole('alert')).toHaveTextContent('Nr. 101 von S2 übernehmen?');
    expect(stand.schritte).toEqual([]);
    await druecke('Von S2 übernehmen');
    await waitFor(() => expect(stand.schritte).toEqual(['assign 1 1', 'takeovers 1']));
    await waitForFuss('Erledigt');
  });
});

describe('Empfang bestätigen', () => {
  it('fragt nach, sagt, dass es endgültig ist, und bleibt an der Meldung', async () => {
    stand.meldungen = [meldung(1, PFLICHT_OFFEN), meldung(2)];
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await userEvent.click(await within(offen).findByRole('button', { name: 'Empfang bestätigen' }));
    expect(within(offen).getByRole('alert')).toHaveTextContent('Lässt sich nicht zurücknehmen.');
    await userEvent.click(within(offen).getByRole('button', { name: 'Empfang bestätigen' }));
    await waitForFuss('Ich übernehme das', 'Auftrag erteilen', 'Erledigt');
    expect(offen).toHaveTextContent('Empfang bestätigt, Nutzer');
    expect(within(offen).queryByRole('button', { name: 'Zurücknehmen' })).toBeNull();
    expect(ort()).toBe('meldungen?meldung=1');
  });

  it('geht unter „Zuerst“ auch in der Zeile, mit zwei Griffen und ohne sie zu öffnen', async () => {
    stand.meldungen = [
      meldung(1, PFLICHT_OFFEN),
      meldung(2, { ...SOFORT, ...BESTAETIGT, ...GELESEN }),
    ];
    renderSeite();
    await druecke('Empfang bestätigen');
    await druecke('Empfang bestätigen');
    await waitFor(() => expect(stand.schritte).toEqual(['confirm 1']));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Empfang bestätigen' })).toBeNull(),
    );
    expect(ort()).toBe('meldungen');
    expect(screen.getByRole('button', { name: /Trupp 1/ })).toHaveFocus();
    expect(quittung()).toContain('Empfang von Nr. 101 bestätigt');
  });

  it('nennt ohne Netz an der Zeile den Weg über Funk', async () => {
    stand.meldungen = [meldung(1, PFLICHT_OFFEN)];
    renderSeite();
    await taste('Empfang bestätigen');
    act(() => setzeOnline(false));
    expect(await taste('Empfang bestätigen')).toHaveAccessibleDescription(
      'ohne Netz über Funk bestätigen',
    );
  });

  it('steht ohne Recht nicht da', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: ['module:meldungen:record'] };
    stand.meldungen = [meldung(1, PFLICHT_OFFEN)];
    renderSeite();
    await screen.findByText('Trupp 1');
    await waitFor(() => expect(gruppen()).toHaveLength(1));
    expect(screen.queryByRole('button', { name: 'Empfang bestätigen' })).toBeNull();
  });
});

describe('Wenn nichts geht', () => {
  it('geht das Netz mitten in der Akte, steht der Grund statt der Tasten, der Wortlaut bleibt', async () => {
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await taste('Gelesen');
    act(() => setzeOnline(false));
    await within(offen).findByText('Ohne Verbindung nicht änderbar.');
    expect(fuss()).toEqual([]);
    expect(within(offen).getByText('Wortlaut 1', { selector: 'p' })).toBeInTheDocument();
    act(() => setzeOnline(true));
    await taste('Gelesen');
  });

  it('der Grund einer Ablehnung bleibt stehen, wenn danach das Netz geht', async () => {
    stand.ablehnung = { status: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await druecke(/^Gelesen/);
    await screen.findByRole('alert');
    act(() => setzeOnline(false));
    await screen.findByText('Ohne Verbindung nicht änderbar.');
    expect(screen.getByRole('alert')).toHaveTextContent('Störung am Server');
  });

  it('er steht auch über „Der neue Stand ist nicht geladen“', async () => {
    stand.ablehnung = { status: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await druecke(/^Gelesen/);
    await screen.findByRole('alert');
    stand.meldungen = [meldung(1, erledigt('11:00')), stand.meldungen[1]];
    stand.stoerung = { einzeln: 500 };
    await act(() => stand.client.invalidateQueries());
    await screen.findByText('Der neue Stand ist nicht geladen.');
    expect(screen.getByRole('alert')).toHaveTextContent('Störung am Server');
  });

  it('sagt der Mitarbeit in einem Satz, was sie darf', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: ['module:meldungen:record'] };
    renderSeite('meldungen?meldung=1');
    expect(await akte('Trupp 1')).toHaveTextContent(
      'Meldungen erfassen und eigene berichtigen geht, bearbeiten nicht.',
    );
    expect(fuss()).toEqual([]);
  });

  it('erledigt sie jemand anders, bleibt sie offen, sagt wann und bietet „Wieder öffnen“', async () => {
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await taste('Gelesen');
    stand.meldungen = [meldung(1, erledigt('11:00')), stand.meldungen[1]];
    await act(() => stand.client.invalidateQueries());
    await waitForFuss('Wieder öffnen');
    expect(offen).toHaveTextContent('Wortlaut 1');
    expect(within(offen).getByText(/^erledigt /)).toBeInTheDocument();
  });

  it('kennt sie den neuen Stand nicht, bietet sie keinen Schritt, sondern das Laden an', async () => {
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await taste('Gelesen');
    stand.meldungen = [meldung(1, erledigt('11:00')), stand.meldungen[1]];
    stand.stoerung = { einzeln: 500 };
    await act(() => stand.client.invalidateQueries());
    await within(offen).findByText('Der neue Stand ist nicht geladen.');
    expect(fuss()).toEqual(['Erneut laden']);
    stand.stoerung = {};
    await druecke('Erneut laden');
    await waitForFuss('Wieder öffnen');
  });
});

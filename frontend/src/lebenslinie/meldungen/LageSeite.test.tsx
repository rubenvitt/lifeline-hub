import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LageMeldung, Meldung } from '../../api/types';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { rechteFuer } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import { erledigt, meldung, PFLICHT_OFFEN } from './meldungFixture';
import {
  akte,
  EINGEARBEITET,
  fuss,
  gruppen,
  lageVon,
  ort,
  renderSeite,
  resetStand,
  stand,
} from './meldungenUmgebung';

// Die Sicht „Lage“ (`/lagemeldungen`). Was in welcher Gruppe steht und wie der Filter heißt, prüft
// `lageSicht.test.ts`.

const IN_DER_LAGE = { meldungsart: 'sonstige', lagerelevant: true } as const;

/** Legt Meldungen an, die in der Lage stehen, je mit Text und Ort für die Lage. */
const setLage = (...liste: [id: number, lage?: Partial<LageMeldung>, m?: Partial<Meldung>][]) => {
  stand.meldungen = liste.map(([id, , m]) => meldung(id, { ...IN_DER_LAGE, ...m }));
  stand.lagemeldungen = liste.map(([, lage], i) => lageVon(stand.meldungen[i], lage));
};
/** Liest nur die Lagemeldungen; Schreiben hängt am Recht dort. */
const setNurLage = (darfSchreiben = true) => {
  stand.freigaben = { meldungen: { zugriff: false } };
  const meine_rechte = rechteFuer('einsatzleitung').filter(
    (r) =>
      !r.startsWith('module:meldungen:') &&
      (darfSchreiben || !r.startsWith('module:lagemeldungen:')),
  );
  stand.einsatz = { ...stand.einsatz, meine_rechte } as typeof stand.einsatz;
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
const waitForGruppen = (...texte: string[]) => waitFor(() => expect(gruppen()).toEqual(texte));
const quittung = () => document.querySelector('.ll-quittung')?.textContent ?? '';
const wahl = async (name: string, text: string | RegExp) =>
  userEvent.click(
    await within(await screen.findByRole('radiogroup', { name })).findByRole('radio', {
      name: text,
    }),
  );

describe('Liste', () => {
  it('zeigt Text und Ort für die Lage statt des Wortlauts, Offenes zuerst', async () => {
    setLage([1, EINGEARBEITET], [2, { text: 'Deich hält', ort: 'Deich Nord' }], [3]);
    renderSeite('lagemeldungen');
    await waitForGruppen('Noch einarbeiten 2: Deich Nord, Trupp 3', 'In der Lage 1: Trupp 1');
    expect(screen.getByText('Deich hält')).toBeInTheDocument();
    expect(screen.queryByText('Wortlaut 2')).toBeNull();
    expect(await taste('Lage 3')).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['von=2026-01-01 10:30:00', ['Noch einarbeiten 1: Trupp 2'], '1 von 2, seit'],
    ['bis=2026-01-01 10:30:00', ['Noch einarbeiten 1: Trupp 1'], '1 von 2, bis'],
    ['ort=mit', ['Noch einarbeiten 1: Trupp 2'], '1 von 2, mit Punkt auf der Karte'],
    ['ort=ohne', ['Noch einarbeiten 1: Trupp 1'], '1 von 2, ohne Punkt auf der Karte'],
    ['herkunft=geraet', ['Noch einarbeiten 1: Trupp 1'], '1 von 2, von einem Gerät'],
    ['herkunft=uebernommen', ['Noch einarbeiten 1: Trupp 2'], '1 von 2, aus anderen Meldungen'],
  ])('Links der alten Seite gelten: ?%s', async (angabe, erwartet, hinweis) => {
    setLage(
      [1, { is_von_geraet: true }, { meldungsart: 'lagemeldung' }],
      [2, { lat: 53.5, lon: 10 }, { ereigniszeit: '2026-01-01 11:00:00' }],
    );
    renderSeite(`lagemeldungen?${angabe}`);
    await waitForGruppen(...erwartet);
    expect(screen.getByText(new RegExp(`^${hinweis}`))).toBeInTheDocument();
    // Die Zahl an der Frage zählt alles, was in der Lage steht.
    expect(await taste('Lage 2')).toBeInTheDocument();
    await druecke('aufheben');
    await waitFor(() => expect(ort()).toBe('lagemeldungen'));
  });

  it('grenzt mit Zeit, Ort und Quelle ein und schreibt es in die Adresse', async () => {
    setLage([1], [2, { lat: 53.5, lon: 10 }]);
    renderSeite('lagemeldungen');
    await druecke(/Zeit, Ort, Quelle/);
    await wahl('Ort', 'Mit Punkt auf der Karte');
    await waitFor(() => expect(ort()).toBe('lagemeldungen?ort=mit'));
    await waitForGruppen('Noch einarbeiten 1: Trupp 2');
    // Zugeklappt steht da, was übrig bleibt; der Fokus geht an die Taste zurück.
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(await taste(/Zeit, Ort, Quelle/)).toHaveFocus();
    await druecke(/Zeit, Ort, Quelle/);
    await wahl('Ort', 'Ohne Punkt auf der Karte');
    await waitForGruppen('Noch einarbeiten 1: Trupp 1');
    // Eine andere Frage meint anderes: Die Angaben gehen mit der Sicht.
    await druecke(/^neu/);
    await waitFor(() => expect(ort()).toBe('meldungen?frage=neu'));
  });

  it('ein eigener Zeitraum gilt erst mit „Übernehmen“, was nicht zu lesen ist, bleibt stehen', async () => {
    setLage([1]);
    renderSeite('lagemeldungen');
    await druecke(/Zeit, Ort, Quelle/);
    await wahl('Zeitraum', 'Von, bis');
    await userEvent.type(await screen.findByRole('textbox', { name: 'Von' }), 'gestern halb');
    await druecke('Übernehmen');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(ort()).toBe('lagemeldungen');
    await userEvent.clear(screen.getByRole('textbox', { name: 'Von' }));
    await userEvent.type(screen.getByRole('textbox', { name: 'Von' }), '0001');
    await druecke('Übernehmen');
    await waitFor(() => expect(ort()).toMatch(/^lagemeldungen\?von=\d{4}-\d\d-\d\d.\d\d:01:00$/));
  });

  it('die Suche trifft den Text für die Lage und den Ort', async () => {
    setLage([1, { text: 'Deich hält' }], [2, { ort: 'Mühlbachweg' }]);
    renderSeite('lagemeldungen');
    await waitForGruppen('Noch einarbeiten 2: Trupp 1, Mühlbachweg');
    await userEvent.type(screen.getByRole('textbox', { name: /Suche/ }), 'mühlbach');
    await waitForGruppen('Noch einarbeiten 1: Mühlbachweg');
    await userEvent.clear(screen.getByRole('textbox', { name: /Suche/ }));
    await userEvent.type(screen.getByRole('textbox', { name: /Suche/ }), 'gibtesnicht');
    expect(await screen.findByText(/keine Treffer/)).toBeInTheDocument();
  });

  it('ein Nachtrag von vor der Lagebesprechung fehlt nicht still', async () => {
    stand.letzteLb = '2026-01-01 10:30:42';
    setLage(
      [1, { erstellt_at: '2026-01-01 10:50:00' }],
      [2, { erstellt_at: '2026-01-01 11:00:00' }, { ereigniszeit: '2026-01-01 11:00:00' }],
    );
    renderSeite('lagemeldungen');
    await waitForGruppen('Noch einarbeiten 2: Trupp 1, Trupp 2');
    expect(screen.queryByText(/Nachtrag/)).toBeNull();
    await druecke(/Zeit, Ort, Quelle/);
    await wahl('Zeitraum', /Lagebesprechung/);
    await waitForGruppen('Noch einarbeiten 1: Trupp 2');
    expect(await screen.findByText(/1 Nachtrag fehlt hier/)).toBeInTheDocument();
    await druecke('Nachtrag zeigen');
    await waitForGruppen('Noch einarbeiten 2: Trupp 1, Trupp 2');
  });

  it('scheitert der Abruf, steht das da und keine Zahl', async () => {
    stand.stoerung = { lage: 500 };
    renderSeite('lagemeldungen');
    expect(await screen.findByText('Störung am Server')).toBeInTheDocument();
    expect(await taste('Lage')).toHaveAccessibleDescription('nicht geladen');
    stand.stoerung = {};
    setLage([1]);
    await druecke('Erneut laden');
    await waitForGruppen('Noch einarbeiten 1: Trupp 1');
  });
});

describe('Eingearbeitet, nächste', () => {
  it('geht zur nächsten, die vor dem Schreiben feststand, „Zurück“ zur Liste', async () => {
    setLage(
      [1],
      [2, {}, { ereigniszeit: '2026-01-01 10:05:00' }],
      [3, {}, { ereigniszeit: '2026-01-01 10:10:00' }],
    );
    let go = () => {};
    stand.halt = new Promise((resolve) => (go = resolve));
    renderSeite('lagemeldungen');
    await druecke(/Trupp 1/);
    await druecke('Eingearbeitet, nächste');
    const frueher = meldung(4, { ...IN_DER_LAGE, ereigniszeit: '2026-01-01 09:00:00' });
    stand.meldungen = [...stand.meldungen, frueher];
    stand.lagemeldungen = [...stand.lagemeldungen, lageVon(frueher)];
    await act(() => stand.client.invalidateQueries());
    await waitForGruppen('Noch einarbeiten 4: Trupp 4, Trupp 1, Trupp 2, Trupp 3');
    await act(async () => go());
    await akte('Trupp 2');
    expect(ort()).toBe('lagemeldungen?meldung=2');
    act(() => stand.geh(-1));
    await waitFor(() => expect(ort()).toBe('lagemeldungen'));
    expect(stand.schritte).toEqual(['eingearbeitet 1']);
  });

  it('heißt bei der letzten nur „Eingearbeitet“ und schließt', async () => {
    setLage([1], [2, EINGEARBEITET]);
    renderSeite('lagemeldungen?meldung=1');
    await druecke('Eingearbeitet');
    await waitFor(() => expect(ort()).toBe('lagemeldungen'));
    expect(quittung()).toContain('Nr. 101 eingearbeitet');
    await waitForGruppen('In der Lage 2: Trupp 2, Trupp 1');
  });

  it.each([
    ['Meldungen', () => {}],
    ['nur Lagemeldungen', () => setNurLage()],
  ])('ein Doppeltipp trägt die nächste nicht mit ein (%s)', async (_, setRecht) => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    setLage([1], [2], [3]);
    setRecht();
    renderSeite('lagemeldungen?meldung=1');
    await taste('Eingearbeitet, nächste');
    uhr.mockReturnValue(2000);
    await druecke('Eingearbeitet, nächste');
    await akte('Trupp 2');
    uhr.mockReturnValue(2000 + UNGEWOEHNLICH_SPERRE_MS - 1);
    await druecke('Eingearbeitet, nächste');
    expect(stand.schritte).toEqual(['eingearbeitet 1']);
    uhr.mockReturnValue(3000);
    await druecke('Eingearbeitet, nächste');
    await akte('Trupp 3');
    expect(stand.schritte).toEqual(['eingearbeitet 1', 'eingearbeitet 2']);
  });

  it('setzt „gelesen“ nicht, und „Gelesen“ setzt es nicht', async () => {
    setLage([1], [2]);
    renderSeite('lagemeldungen?meldung=1');
    await akte('Trupp 1');
    await waitForFuss('Eingearbeitet, nächste', 'Gelesen', 'Erledigt', 'Mehr');
    await druecke('Gelesen');
    await waitFor(() => expect(stand.schritte).toEqual(['status 1 gesichtet']));
    // Gelesen allein führt hier nicht weiter: Eingearbeitet ist sie noch nicht.
    expect(ort()).toBe('lagemeldungen?meldung=1');
    expect(stand.lagemeldungen[0].is_neu).toBe(true);
    await druecke('Eingearbeitet, nächste');
    await akte('Trupp 2');
    await druecke('Eingearbeitet');
    await waitFor(() =>
      expect(stand.schritte).toEqual(['status 1 gesichtet', 'eingearbeitet 1', 'eingearbeitet 2']),
    );
    expect(stand.meldungen.map((m) => m.status)).toEqual(['gesichtet', 'neu']);
  });

  it('eine offene Bestätigung bleibt die erste Taste', async () => {
    setLage([1, {}, PFLICHT_OFFEN]);
    renderSeite('lagemeldungen?meldung=1');
    await akte('Trupp 1');
    await waitForFuss('Empfang bestätigen', 'Eingearbeitet', 'Ich übernehme das', 'Mehr');
  });

  it('auch eine erledigte lässt sich noch einarbeiten', async () => {
    setLage([1, {}, erledigt('11:00')]);
    renderSeite('lagemeldungen?meldung=1');
    await druecke('Eingearbeitet');
    await waitFor(() => expect(stand.schritte).toEqual(['eingearbeitet 1']));
  });

  it('bleibt stehen, wenn es scheitert, und nennt den Grund', async () => {
    setLage([1], [2]);
    stand.ablehnung = { eingearbeitet: 'Störung am Server' };
    renderSeite('lagemeldungen?meldung=1');
    await druecke('Eingearbeitet, nächste');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nr. 101 nicht als eingearbeitet eingetragen: Störung am Server',
    );
    expect(ort()).toBe('lagemeldungen?meldung=1');
  });

  const GRUND = 'Nr. 101 nicht als eingearbeitet eingetragen: Störung am Server';

  it('nennt den Grund auch, wer die Meldungen nur erfassen darf', async () => {
    setLage([1]);
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter((r) => r !== 'module:meldungen:write'),
    } as typeof stand.einsatz;
    stand.ablehnung = { eingearbeitet: 'Störung am Server' };
    renderSeite('lagemeldungen?meldung=1');
    await druecke('Eingearbeitet');
    expect(await screen.findByRole('alert')).toHaveTextContent(GRUND);
    expect(await akte('Trupp 1')).toHaveTextContent('bearbeiten nicht.');
    // Dieselbe Taste steht noch da, mit dem Fokus.
    expect(await taste('Eingearbeitet')).toHaveFocus();
  });

  it('der Grund bleibt stehen, wenn danach das Netz geht, auch wer nur die Lage liest', async () => {
    setLage([1]);
    setNurLage();
    stand.ablehnung = { eingearbeitet: 'Störung am Server' };
    renderSeite('lagemeldungen?meldung=1');
    await druecke('Eingearbeitet');
    await screen.findByRole('alert');
    act(() => setzeOnline(false));
    await screen.findByText('Ohne Verbindung nicht änderbar.');
    expect(screen.getByRole('alert')).toHaveTextContent(GRUND);
  });

  it('in den Meldungen steht der Stand, nicht die Taste', async () => {
    setLage([1]);
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    expect(await within(offen).findByText('Noch nicht eingearbeitet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Eingearbeitet/ })).toBeNull();
  });

  it('der Verlauf nennt, wer sie eingearbeitet hat', async () => {
    setLage([1, EINGEARBEITET]);
    renderSeite('lagemeldungen?meldung=1');
    expect(await screen.findByText('In die Lage eingearbeitet, M. Beispiel')).toBeInTheDocument();
  });
});

describe('Bis hier eingearbeitet', () => {
  const BIS_HIER = 'Bis hier eingearbeitet';

  it('trägt genau die ein, die beim Fragen dastanden', async () => {
    setLage([1], [2], [3, EINGEARBEITET]);
    renderSeite('lagemeldungen');
    await druecke(BIS_HIER);
    expect(await screen.findByText('2 Lagemeldungen als eingearbeitet eintragen?')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Lässt sich nicht zurücknehmen.');
    const spaeter = meldung(4, IN_DER_LAGE);
    stand.meldungen = [...stand.meldungen, spaeter];
    stand.lagemeldungen = [...stand.lagemeldungen, lageVon(spaeter)];
    await act(() => stand.client.invalidateQueries());
    // Der Zeiger steht noch auf der Liste: Die dritte wartet.
    await waitForGruppen('Noch einarbeiten 3: Trupp 1, Trupp 2', 'In der Lage 1: Trupp 3');
    expect(screen.getByText('2 Lagemeldungen als eingearbeitet eintragen?')).toBeVisible();
    await druecke(BIS_HIER);
    await waitFor(() => expect(stand.schritte).toEqual(['alleEingearbeitet 1 2']));
    await waitForGruppen('Noch einarbeiten 1: Trupp 4', 'In der Lage 3: Trupp 3, Trupp 2, Trupp 1');
    expect(quittung()).toContain('2 Lagemeldungen eingearbeitet');
  });

  it('nimmt nur, was Filter und Suche zeigen', async () => {
    setLage([1, { ort: 'Nord' }], [2, { ort: 'Nord' }], [3]);
    renderSeite('lagemeldungen');
    await waitForGruppen('Noch einarbeiten 3: Nord, Nord, Trupp 3');
    await userEvent.type(screen.getByRole('textbox', { name: /Suche/ }), 'nord');
    await waitForGruppen('Noch einarbeiten 2: Nord, Nord');
    await druecke(BIS_HIER);
    await druecke(BIS_HIER);
    await waitFor(() => expect(stand.schritte).toEqual(['alleEingearbeitet 1 2']));
  });

  it('„Abbrechen“ trägt nichts ein', async () => {
    setLage([1], [2]);
    renderSeite('lagemeldungen');
    await druecke(BIS_HIER);
    await druecke('Abbrechen');
    expect(stand.schritte).toEqual([]);
  });

  it('lehnt der Server ab, steht der Grund da und alles bleibt offen', async () => {
    setLage([1], [2]);
    stand.ablehnung = { alleEingearbeitet: 'Störung am Server' };
    renderSeite('lagemeldungen');
    await druecke(BIS_HIER);
    await druecke(BIS_HIER);
    expect(await screen.findByText('Störung am Server')).toBeInTheDocument();
    expect(gruppen()).toEqual(['Noch einarbeiten 2: Trupp 1, Trupp 2']);
  });

  it('bleibt die Antwort aus, behauptet es kein Scheitern', async () => {
    setLage([1], [2]);
    stand.ohneAntwort = 'alleEingearbeitet';
    renderSeite('lagemeldungen');
    await druecke(BIS_HIER);
    await druecke(BIS_HIER);
    await waitFor(() => expect(document.body).toHaveTextContent(/keine Antwort/i));
  });

  it('fehlt bei einer einzigen und ist ohne Netz gesperrt', async () => {
    setLage([1], [2]);
    renderSeite('lagemeldungen');
    await taste(BIS_HIER);
    act(() => setzeOnline(false));
    await waitFor(async () =>
      expect(await taste(BIS_HIER)).toHaveAccessibleDescription('ohne Netz'),
    );
    act(() => setzeOnline(true));
    stand.lagemeldungen = stand.lagemeldungen.slice(0, 1);
    await act(() => stand.client.invalidateQueries());
    await waitForGruppen('Noch einarbeiten 1: Trupp 1');
    expect(screen.queryByRole('button', { name: BIS_HIER })).toBeNull();
  });
});

describe('Rechte', () => {
  it('wer nur Lagemeldungen darf, sieht nur diese Sicht, die übrigen Fragen nennen den Grund', async () => {
    setLage([1, { text: 'Deich hält', ort: 'Deich Nord' }], [2]);
    setNurLage();
    renderSeite('lagemeldungen');
    await waitForGruppen('Noch einarbeiten 2: Deich Nord, Trupp 2');
    for (const name of ['neu', 'ohne Bearbeiter', 'in Arbeit', 'erledigt'])
      expect(await taste(name)).toHaveAccessibleDescription('Keine Berechtigung');
    // Auch „Lage“ wegzunehmen führte nur dorthin, wo nichts zu sehen ist.
    await druecke(/^Lage \d/);
    expect(ort()).toBe('lagemeldungen');
    await druecke(/Deich Nord/);
    const offen = await akte('Trupp 1');
    expect(within(offen).getByText('Deich hält')).toBeInTheDocument();
    expect(fuss()).toEqual(['Eingearbeitet, nächste']);
    expect(screen.queryByText('Text und Ort ändern')).toBeNull();
    await druecke('Eingearbeitet, nächste');
    await akte('Trupp 2');
    expect(stand.schritte).toEqual(['eingearbeitet 1']);
    // Der Server wiese jeden davon ab.
    expect(stand.abrufe.filter((a) => a.startsWith('/report'))).toEqual([]);
  });

  it('wer die Lagemeldungen nur liest, erfährt es und hat keine Taste', async () => {
    setLage([1], [2]);
    setNurLage(false);
    renderSeite('lagemeldungen?meldung=1');
    const offen = await akte('Trupp 1');
    expect(await within(offen).findByText(/^Nur lesen, /)).toBeInTheDocument();
    expect(fuss()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Bis hier eingearbeitet' })).toBeNull();
  });

  it.each([
    ['Meldungen', () => {}],
    ['nur Lagemeldungen', () => setNurLage()],
  ])('ohne Netz steht statt der Taste, warum nichts geht (%s)', async (_, setRecht) => {
    setLage([1], [2]);
    setRecht();
    renderSeite('lagemeldungen?meldung=1');
    await taste('Eingearbeitet, nächste');
    act(() => setzeOnline(false));
    await waitFor(() => expect(fuss()).toEqual([]));
    expect(await akte('Trupp 1')).toHaveTextContent(/Ohne Verbindung|Ohne Netz|Keine Verbindung/i);
  });

  it('wer Meldungen schreibt, aber nicht die Lagemeldungen, ändert Text und Ort, ohne „Eingearbeitet“', async () => {
    setLage([1], [2]);
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter(
        (r) => !r.startsWith('module:lagemeldungen:'),
      ),
    } as typeof stand.einsatz;
    renderSeite('lagemeldungen?meldung=1');
    await akte('Trupp 1');
    expect(await screen.findByText('Text und Ort ändern')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Eingearbeitet/ })).toBeNull();
  });

  it('wer die Meldungen nur liest, arbeitet trotzdem ein, ändert aber nichts', async () => {
    setLage([1]);
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter((r) => !r.startsWith('module:meldungen:')),
    } as typeof stand.einsatz;
    renderSeite('lagemeldungen?meldung=1');
    await akte('Trupp 1');
    await waitForFuss('Eingearbeitet');
    expect(screen.queryByText('Text und Ort ändern')).toBeNull();
    await druecke('Eingearbeitet');
    await waitFor(() => expect(stand.schritte).toEqual(['eingearbeitet 1']));
  });

  it('ohne Freigabe der Lagemeldungen steht das da', async () => {
    stand.stoerung = { lage: 403 };
    stand.freigaben = { lagemeldungen: { zugriff: false } };
    renderSeite('lagemeldungen');
    await waitFor(() => expect(document.body).toHaveTextContent(/Lagemeldungen: keine Freigabe/));
  });

  it('was nicht in der Lage steht, zeigt der Link als fehlend', async () => {
    setLage([1]);
    setNurLage();
    renderSeite('lagemeldungen?meldung=9');
    expect(await screen.findByText('Diese Meldung steht nicht in der Lage.')).toBeInTheDocument();
  });
});

import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Meldung } from '../../api/types';
import { erledigt, meldung } from './meldungFixture';
import {
  akte,
  auftrag,
  fuss,
  gruppen,
  lageVon,
  ort,
  renderSeite,
  resetStand,
  stand,
} from './meldungenUmgebung';

/** Welcher Stand in der Akte steht, wenn mehrere Abfragen die Meldung kennen und manche ruhen. */
const ZWEITE: Partial<Meldung> = { meldungsart: 'anfrage', ...erledigt('11:00') };

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.meldungen = [meldung(1), meldung(2, ZWEITE)];
});

const change = async (teil: Partial<Meldung>) => {
  stand.meldungen = [stand.meldungen[0], { ...stand.meldungen[1], ...teil }];
  await act(() => stand.client.invalidateQueries());
};
const geh = (ziel: string) => act(() => stand.geh(`/einsaetze/7/${ziel}`));
/** Unter „erledigt“ gewesen: Von da an steht die Liste im Speicher. */
const beginErledigt = async (ziel = 'meldungen?frage=erledigt') => {
  renderSeite(ziel);
  await waitFor(() => expect(gruppen()).toEqual(['Erledigt 1: Trupp 2']));
};

describe('Eine erledigte, deren Liste nicht mehr abgefragt wird', () => {
  it('zeigt nach dem eigenen Schritt den neuen Stand', async () => {
    await beginErledigt();
    geh('meldungen?meldung=2');
    const offen = await akte('Trupp 2');
    await userEvent.click(await within(offen).findByText('In die Lage'));
    await userEvent.click(within(offen).getByRole('button', { name: 'In die Lage übernehmen' }));
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    expect(
      await within(offen).findByRole('link', { name: 'unter Lagemeldungen zeigen' }),
    ).toBeInTheDocument();
    expect(within(offen).queryByText('In die Lage')).toBeNull();
  });

  it('zeigt, was jemand anders ändert', async () => {
    await beginErledigt();
    geh('meldungen?meldung=2');
    const offen = await akte('Trupp 2');
    await change({ inhalt: 'Von der Führung berichtigt' });
    expect(await within(offen).findByText('Von der Führung berichtigt')).toBeInTheDocument();
  });

  it('bleibt beim Wechsel der Frage gefüllt, auch wenn ihr Abruf scheitert', async () => {
    await beginErledigt('meldungen?frage=erledigt&meldung=2');
    const offen = await akte('Trupp 2');
    stand.stoerung = { einzeln: 500 };
    await userEvent.click(screen.getByRole('button', { name: /^neu/i }));
    await waitFor(() => expect(ort()).toBe('meldungen?meldung=2&frage=neu'));
    // Sofort, nicht erst nach dem Laden.
    expect(offen).toHaveTextContent('Wortlaut 2');
    await within(offen).findByText('Der neue Stand ist nicht geladen.');
    expect(offen).toHaveTextContent('Wortlaut 2');
    stand.stoerung = {};
    await userEvent.click(within(offen).getByRole('button', { name: 'Erneut laden' }));
    await waitFor(() => expect(fuss()).toEqual(['Wieder öffnen']));
  });

  it('fällt dabei nicht auf einen älteren Stand zurück', async () => {
    renderSeite('meldungen?meldung=2');
    const offen = await akte('Trupp 2');
    await change({ inhalt: 'Alter Stand' });
    await within(offen).findByText('Alter Stand', { selector: 'p' });
    await userEvent.click(screen.getByRole('button', { name: /^erledigt/i }));
    await waitFor(() => expect(gruppen()).toEqual(['Erledigt 1: Trupp 2']));
    await change({ inhalt: 'Neuer Stand' });
    await within(offen).findByText('Neuer Stand', { selector: 'p' });
    stand.stoerung = { einzeln: 500 };
    await userEvent.click(screen.getByRole('button', { name: /^neu/i }));
    await within(offen).findByText('Der neue Stand ist nicht geladen.');
    expect(within(offen).getByText('Neuer Stand', { selector: 'p' })).toBeInTheDocument();
  });

  it('nimmt zurück unter „erledigt“ nicht den Stand von vor dem Weggehen', async () => {
    await beginErledigt();
    geh('meldungen?meldung=2');
    const offen = await akte('Trupp 2');
    await change({ inhalt: 'Neuer Stand' });
    await within(offen).findByText('Neuer Stand', { selector: 'p' });
    stand.stoerung = { abgeschlossen: 500 };
    await userEvent.click(screen.getByRole('button', { name: /^erledigt/i }));
    await screen.findByText(/^Stand /);
    expect(within(offen).getByText('Neuer Stand', { selector: 'p' })).toBeInTheDocument();
  });
});

describe('Mit der Freigabe eines Moduls geht auch sein letzter Stand', () => {
  it('zeigt ohne die Lagemeldungen Text und Ort für die Lage nicht weiter', async () => {
    stand.meldungen = [meldung(1), meldung(2, { meldungsart: 'anfrage', lagerelevant: true })];
    stand.lagemeldungen = [lageVon(stand.meldungen[1], { text: 'Deich hält', ort: 'Deich Nord' })];
    renderSeite('meldungen?meldung=2');
    const offen = await akte('Trupp 2');
    await within(offen).findByText('Deich hält', { selector: '.ll-akte-wert > *' });
    stand.freigaben = { lagemeldungen: { zugriff: false } };
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(offen).not.toHaveTextContent('Deich hält'));
  });

  it('zeigt ohne die Aufträge nicht weiter, an wen er ging', async () => {
    stand.meldungen = [meldung(1), meldung(2, { status: 'gesichtet', auftrag_id: 40 })];
    stand.auftraege = [auftrag(40)];
    renderSeite('meldungen?meldung=2');
    const offen = await akte('Trupp 2');
    await within(offen).findByText('Auftrag an San-Zug erteilt');
    stand.freigaben = { auftraege: { zugriff: false } };
    await act(() => stand.client.invalidateQueries());
    await within(offen).findByText('Auftrag erteilt');
  });
});

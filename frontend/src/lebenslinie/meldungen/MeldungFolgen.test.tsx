import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Einheit } from '../../api/types';
import { KEINE_BERECHTIGUNG } from '../../einsatz/modulRegistry';
import { setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { erledigt, meldung, MIT_AUFTRAG } from './meldungFixture';
import {
  akte,
  amHandy,
  auftrag,
  gruppen,
  ort,
  renderSeite,
  resetStand,
  stand,
} from './meldungenUmgebung';

// Was aus einer Meldung wird: Auftrag, Patient, Erinnerung, und dass jede Folge einmal dasteht.

const GELESEN = { status: 'gesichtet', meldungsart: 'anfrage' } as const;

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.meldungen = [meldung(1, GELESEN)];
});
afterEach(() => setzeOnline(true));

const druecke = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const punkte = async () => {
  await druecke('Mehr');
  return (await screen.findAllByRole('menuitem')).map((e) => e.textContent);
};
const quittung = () => document.querySelector('.ll-quittung')?.textContent ?? '';
const oeffneAuftrag = async () => {
  await druecke('Auftrag erteilen');
  const dialog = await screen.findByRole('dialog', { name: 'Aus Meldung Auftrag erteilen' });
  await userEvent.type(within(dialog).getByLabelText('Empfänger'), 'S3{Enter}');
  return within(dialog);
};
const erteile = async () => {
  const dialog = await oeffneAuftrag();
  await userEvent.click(dialog.getByRole('button', { name: 'Auftrag erteilen' }));
};

describe('Auftrag erteilen', () => {
  it('legt ihn an, setzt eine gelesene in Arbeit und führt zur Akte zurück', async () => {
    renderSeite('meldungen?meldung=1');
    await erteile();
    await waitFor(() => expect(stand.schritte).toEqual(['erteile 1', 'status 1 in_bearbeitung']));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const offen = await akte('Trupp 1');
    expect(within(offen).getByRole('link', { name: 'ein Auftrag' })).toHaveAttribute(
      'href',
      '/einsaetze/7/auftraege?auftrag=40',
    );
    expect(ort()).toBe('meldungen?meldung=1');
    await waitFor(() => expect(offen).toContainElement(document.activeElement as HTMLElement));
    await waitFor(() => expect(gruppen()).toEqual(['In Arbeit 1: Trupp 1']));
    // Was daraus wurde, geht nicht noch einmal.
    expect(within(offen).queryByRole('button', { name: 'Auftrag erteilen' })).toBeNull();
  });

  it.each([
    ['in Bearbeitung', { status: 'in_bearbeitung' } as const],
    ['erledigt', erledigt('11:00')],
  ])('lässt eine Meldung, die schon %s ist, wie sie ist', async (_, teil) => {
    stand.meldungen = [meldung(1, { ...GELESEN, ...teil })];
    renderSeite('meldungen?meldung=1');
    await erteile();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(quittung()).toContain('Auftrag aus Nr. 101 erteilt'));
    expect(stand.schritte).toEqual(['erteile 1']);
  });

  it('erledigt sie jemand, während das Fenster offen ist, bleibt sie erledigt', async () => {
    renderSeite('meldungen?meldung=1');
    const dialog = await oeffneAuftrag();
    stand.meldungen = [meldung(1, { ...GELESEN, ...erledigt('11:00') })];
    await userEvent.click(dialog.getByRole('button', { name: 'Auftrag erteilen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(stand.schritte).toEqual(['erteile 1']);
  });

  it('scheitert nur der Status, geht das Fenster zu und der Satz sagt es', async () => {
    stand.ablehnung = { status: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await erteile();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(quittung()).toContain(
      'Auftrag aus Nr. 101 erteilt, aber nicht als in Arbeit eingetragen: Störung am Server',
    );
  });

  it('lehnt der Server ab, bleibt das Fenster mit dem Grund stehen', async () => {
    stand.ablehnung = { erteile: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await erteile();
    expect(await screen.findByText(/Störung am Server/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('ist ohne Schreibrecht in den Aufträgen gesperrt und sagt warum', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: ['module:meldungen:record', 'module:meldungen:write'],
    };
    renderSeite('meldungen?meldung=1');
    expect(
      await screen.findByRole('button', { name: 'Auftrag erteilen' }),
    ).toHaveAccessibleDescription(KEINE_BERECHTIGUNG);
    // Verknüpfen ändert nur den Verweis.
    expect(
      screen.getByRole('button', { name: 'Mit Auftrag verknüpfen' }),
    ).not.toHaveAccessibleDescription(KEINE_BERECHTIGUNG);
  });
});

describe('Daraus wurde', () => {
  it('löst einen verknüpften Auftrag, und das lässt sich zurücknehmen', async () => {
    stand.meldungen = [meldung(1, { ...GELESEN, auftrag_id: 40, is_auftrag_verknuepft: true })];
    renderSeite('meldungen?meldung=1');
    await druecke('Vom Auftrag lösen');
    await waitFor(() => expect(stand.schritte).toEqual(['loese 1']));
    const offen = await akte('Trupp 1');
    await within(offen).findByText('Nr. 101 vom Auftrag gelöst');
    await userEvent.click(within(offen).getByRole('button', { name: 'Zurücknehmen' }));
    await waitFor(() => expect(stand.schritte).toEqual(['loese 1', 'verknuepfe 1 40']));
  });

  it('ein daraus erteilter lässt sich nicht lösen, ein aufgehobener ist kein Weg mehr', async () => {
    stand.meldungen = [meldung(1, { ...GELESEN, auftrag_id: 40, is_auftrag_aufgehoben: true })];
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    expect(await within(offen).findByText('ein Auftrag, inzwischen aufgehoben')).toBeVisible();
    expect(within(offen).queryByRole('button', { name: 'Vom Auftrag lösen' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Auftrag erteilen' })).toBeInTheDocument();
  });

  it('nennt die Patienten mit ihrer Nummer', async () => {
    stand.meldungen = [meldung(1, { ...GELESEN, patienten: [{ id: 9, registrier_nr: 4 }] })];
    renderSeite('meldungen?meldung=1');
    expect(await screen.findByRole('link', { name: 'Patient R-004' })).toHaveAttribute(
      'href',
      '/einsaetze/7/personen/9',
    );
  });

  it('fehlt, solange nichts daraus wurde', async () => {
    renderSeite('meldungen?meldung=1');
    await screen.findByText('Weitergeben an');
    expect(screen.queryByText('Daraus wurde')).toBeNull();
  });
});

describe('Erinnern', () => {
  it('legt sie mit einem Druck an und sagt, wann', async () => {
    renderSeite('meldungen?meldung=1');
    await userEvent.click(await screen.findByText('Erinnern'));
    await druecke('in 30 Minuten');
    await waitFor(() =>
      expect(stand.schritte).toEqual(['erinnere meldung 1 Meldung #101: Wortlaut 1']),
    );
    await waitFor(() => expect(quittung()).toMatch(/Erinnerung an Nr\. 101 um /));
  });

  it('lehnt der Server ab, steht der Grund daneben', async () => {
    stand.ablehnung = { erinnere: 'Störung am Server' };
    renderSeite('meldungen?meldung=1');
    await userEvent.click(await screen.findByText('Erinnern'));
    await druecke('in 15 Minuten');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Erinnerung nicht angelegt: Störung am Server',
    );
  });
});

describe('Einheit, die niemand angemeldet hat', () => {
  beforeEach(() => {
    stand.meldungen = [meldung(1, { ...GELESEN, einheit_id: 3 })];
    stand.einheiten = [
      { id: 3, name: '83-1', nicht_uebernommen_seit: '2026-01-01 09:00:00' } as Einheit,
    ];
  });

  it('lässt sich aus der Meldung übernehmen', async () => {
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    await within(offen).findByText(/83-1 ist nicht angemeldet/);
    await druecke('Einheit übernehmen');
    await waitFor(() => expect(stand.schritte).toEqual(['einheit 3']));
    await waitFor(() => expect(offen).not.toHaveTextContent('nicht angemeldet'));
  });

  it('Abweisen fragt vorher und sagt, was danach gilt', async () => {
    renderSeite('meldungen?meldung=1');
    await druecke('Einheit abweisen');
    expect(screen.getByRole('alert')).toHaveTextContent('Alle Fahrzeuge werden entlassen.');
    expect(stand.schritte).toEqual([]);
  });
});

describe('Jede Folge steht einmal', () => {
  /** Alles, worauf sich drücken lässt, ohne die Zeilen der Liste. */
  const griffe = (offen: HTMLElement) =>
    [...offen.querySelectorAll('button, summary')].map((e) => e.textContent);
  const FOLGEN = [
    'Auftrag erteilen',
    'Patient anlegen',
    'Mit Auftrag verknüpfen',
    'In die Lage',
    'Erinnern',
    'Berichtigen',
  ];

  it.each([
    ['Handy', 390, 'finger', GELESEN, []],
    ['Handy, neu', 390, 'finger', { ...GELESEN, status: 'neu' }, ['Ich übernehme das']],
    ['Handy, mit Auftrag', 390, 'finger', MIT_AUFTRAG, ['Ich übernehme das']],
    ['Handschuh am Rechner', 1440, 'handschuh', GELESEN, []],
    [
      'Handschuh am Rechner, neu',
      1440,
      'handschuh',
      { ...GELESEN, status: 'neu' },
      ['Ich übernehme das'],
    ],
    ['Rechner', 1440, 'maus', { ...GELESEN, status: 'neu' }, []],
  ] as const)(
    '%s: die Folgen im Inhalt, unter „Mehr“ nur, was unten fehlt',
    async (_, breite, hand, teil, mehr) => {
      if (breite === 390) amHandy();
      else setzeViewportBreite(breite);
      if (hand === 'handschuh') localStorage.setItem('lifeline-hub.dichte', 'handschuh');
      stand.meldungen = [meldung(1, { meldungsart: 'anfrage', ...teil })];
      renderSeite('meldungen?meldung=1');
      const offen = await akte('Trupp 1');
      await screen.findByText('Weitergeben an');
      const alle = griffe(offen);
      const hasAuftrag = 'auftrag_id' in teil;
      for (const folge of FOLGEN)
        expect(alle.filter((t) => t === folge)).toHaveLength(
          hasAuftrag && folge.includes('Auftrag') ? 0 : 1,
        );
      if (mehr.length > 0) expect(await punkte()).toEqual(mehr);
      else expect(screen.queryByRole('button', { name: 'Mehr' })).toBeNull();
    },
  );
});

describe('Mit Auftrag', () => {
  beforeEach(() => {
    stand.meldungen = [meldung(1, { ...GELESEN, ...MIT_AUFTRAG }), meldung(2, MIT_AUFTRAG)];
  });

  it('steht sie unter „In Arbeit“ und nennt den Empfänger aus einem einzigen Abruf', async () => {
    stand.auftraege = [auftrag(40)];
    renderSeite();
    await waitFor(() => expect(gruppen()).toEqual(['In Arbeit 2: Trupp 1, Trupp 2']));
    await waitFor(() => expect(screen.getAllByText('Auftrag an San-Zug erteilt')).toHaveLength(2));
    expect(stand.abrufe.filter((a) => a === '/tasks')).toHaveLength(1);
  });

  it('ohne Freigabe der Aufträge fragt sie nicht danach und sagt nur, dass er erteilt ist', async () => {
    stand.freigaben = { auftraege: { zugriff: false } };
    renderSeite();
    await waitFor(() => expect(gruppen()).toEqual(['In Arbeit 2: Trupp 1, Trupp 2']));
    expect(await screen.findAllByText('Auftrag erteilt')).toHaveLength(2);
    expect(stand.abrufe).not.toContain('/tasks');
  });

  it('bleibt nach dem Vollzug in Arbeit, bis jemand sie erledigt, und sagt es', async () => {
    stand.auftraege = [auftrag(40, { bearbeitungsstatus: 'vollzogen' })];
    renderSeite('meldungen?meldung=1');
    const offen = await akte('Trupp 1');
    expect(await within(offen).findByText('Auftrag an San-Zug vollzogen')).toBeInTheDocument();
    expect(offen).not.toHaveTextContent('ohne Bearbeiter');
    expect(gruppen()).toEqual(['In Arbeit 2: Trupp 1, Trupp 2']);
  });
});

describe('Ohne Netz', () => {
  it('sperrt, was den Server braucht, und nennt den Grund; der Patient geht trotzdem', async () => {
    renderSeite('meldungen?meldung=1');
    await screen.findByRole('button', { name: 'Auftrag erteilen' });
    act(() => setzeOnline(false));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Auftrag erteilen' })).toHaveAccessibleDescription(
        'ohne Netz',
      ),
    );
    expect(
      screen.getByRole('button', { name: 'Mit Auftrag verknüpfen' }),
    ).toHaveAccessibleDescription('ohne Netz');
    expect(screen.getByRole('button', { name: 'Patient anlegen' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });
});

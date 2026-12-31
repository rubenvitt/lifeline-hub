import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setzeOnline } from '../../test/utils';
import { erledigt, IN_ARBEIT, meldung, SOFORT } from './meldungFixture';
import { akte, gruppen, lageVon, ort, renderSeite, resetStand, stand } from './meldungenUmgebung';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => {
  setzeOnline(true);
  vi.useRealTimers();
});

const steht = (text: string | RegExp) => screen.findByText(text);
const frage = (name: string | RegExp) => screen.findByRole('button', { name });
const suche = () => screen.getByRole('textbox', { name: /Suche/ });
const zeile = (absender: string) =>
  within(screen.getByText(absender, { selector: '.ll-meldung-von > span' }).closest('ul')!)
    .getAllByRole('button')
    .find((z) => z.textContent?.includes(absender))!;

describe('Liste', () => {
  it('zeigt die offenen in ihren Gruppen, mit Fragen und Zahl', async () => {
    stand.meldungen = [
      meldung(1),
      meldung(2, { status: 'gesichtet' }),
      meldung(3, IN_ARBEIT),
      meldung(4, SOFORT),
      meldung(5, erledigt('11:00')),
    ];
    renderSeite();
    await steht('Trupp 4');
    expect(gruppen()).toEqual([
      'Zuerst 1: Trupp 4',
      'Neu 1: Trupp 1',
      'Gelesen, ohne Bearbeiter 1: Trupp 2',
      'In Arbeit 1: Trupp 3',
    ]);
    expect(screen.getByTestId('titel')).toHaveTextContent('Meldungen');
    expect(await frage('neu 2')).toBeEnabled();
    expect(await frage('erledigt 1')).toBeEnabled();
  });

  it('stellt eine Frage in die Adresse und nimmt sie wieder weg', async () => {
    renderSeite();
    await userEvent.click(await frage('neu 1'));
    expect(ort()).toBe('meldungen?frage=neu');
    expect(gruppen()).toEqual(['Neu 1: Trupp 1']);
    await userEvent.click(await frage('ohne Bearbeiter 1'));
    expect(gruppen()).toEqual(['Gelesen, ohne Bearbeiter 1: Trupp 2']);
    await userEvent.click(await frage('ohne Bearbeiter 1'));
    expect(ort()).toBe('meldungen');
  });

  it('hat für „Lage“ die eigene Adresse und bleibt dabei dieselbe Seite', async () => {
    stand.meldungen = [meldung(1), meldung(2, { lagerelevant: true })];
    stand.lagemeldungen = [lageVon(stand.meldungen[1])];
    renderSeite();
    await userEvent.type(await screen.findByRole('textbox', { name: /Suche/ }), 'Trupp');
    await userEvent.click(await frage('Lage 1'));
    expect(ort()).toBe('lagemeldungen');
    expect(screen.getByTestId('titel')).toHaveTextContent('Lagemeldungen');
    await waitFor(() => expect(gruppen()).toEqual(['Noch einarbeiten 1: Trupp 2']));
    await userEvent.click(await frage('neu 2'));
    expect(ort()).toBe('meldungen?frage=neu');
    act(() => stand.geh('/einsaetze/7/lagemeldungen'));
    await userEvent.click(await frage('Lage 1'));
    expect(ort()).toBe('meldungen');
  });

  it('sperrt die Frage nach einer Seite ohne Freigabe', async () => {
    stand.freigaben = { lagemeldungen: { zugriff: false } };
    renderSeite();
    const lage = await frage(/^Lage/);
    await waitFor(() => expect(lage).toHaveAccessibleDescription('Keine Berechtigung'));
    expect(lage).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('Links anderer Seiten', () => {
  it('sagt, was ein Link eingrenzt, und hebt es auf', async () => {
    stand.meldungen = [meldung(1, SOFORT), meldung(2), meldung(3, { richtung: 'extern' })];
    renderSeite('meldungen?nur=sofort');
    await steht('1 von 3, nur unbestätigte Sofortmeldungen');
    expect(gruppen()).toEqual(['Zuerst 1: Trupp 1']);
    await userEvent.click(screen.getByRole('button', { name: 'aufheben' }));
    expect(ort()).toBe('meldungen');
    expect(gruppen()).toHaveLength(2);
  });

  it('behält die Richtung über eine Frage, und die Zahlen meinen sie', async () => {
    stand.meldungen = [meldung(1), meldung(3, { richtung: 'extern' })];
    renderSeite('meldungen?richtung=extern');
    await steht('1 von 2, nur von außen');
    await userEvent.click(await frage('neu 1'));
    expect(ort()).toBe('meldungen?richtung=extern&frage=neu');
  });

  it('zeigt unter „überfällige Bestätigungen“ auch die erledigten', async () => {
    const pflicht = { bestaetigung_pflicht: true, ist_ueberfaellig: true };
    stand.meldungen = [
      meldung(1, pflicht),
      meldung(2, { ...pflicht, ...erledigt('11:00') }),
      meldung(3),
    ];
    renderSeite('meldungen?nur=bestaetigung');
    await steht('2 von 3, nur überfällige Bestätigungen');
    expect(gruppen()).toEqual(['Zuerst 1: Trupp 1', 'Erledigt 1: Trupp 2']);
  });

  it('liest `?sicht=abgeschlossen` als „erledigt“', async () => {
    stand.meldungen = [meldung(1), meldung(2, erledigt('11:00'))];
    renderSeite('meldungen?sicht=abgeschlossen');
    await steht('Trupp 2');
    expect(await frage('erledigt 1')).toHaveAttribute('aria-pressed', 'true');
    expect(gruppen()).toEqual(['Erledigt 1: Trupp 2']);
    await userEvent.click(await frage('erledigt 1'));
    expect(ort()).toBe('meldungen');
  });
});

describe('Suche', () => {
  it('sucht in dem, was dasteht, und zählt', async () => {
    renderSeite();
    await steht('Trupp 1');
    await userEvent.type(suche(), 'Nr. 102');
    expect(gruppen()).toEqual(['Gelesen, ohne Bearbeiter 1: Trupp 2']);
    expect(screen.getByText('1 von 2')).toBeInTheDocument();
    await userEvent.clear(suche());
    await userEvent.type(suche(), 'gibtsnicht');
    expect(gruppen()).toEqual([]);
    expect(screen.getByText('kein Treffer')).toBeInTheDocument();
    expect(ort()).toBe('meldungen');
  });

  it('sagt unter „erledigt“, dass sie nur die geladenen trifft, und lädt ältere nach', async () => {
    stand.meldungen = Array.from({ length: 130 }, (_, i) =>
      meldung(i + 1, erledigt(`${10 + Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}`)),
    );
    renderSeite('meldungen?frage=erledigt');
    await steht('Trupp 130');
    expect(gruppen()[0]).toMatch(/^Erledigt 130: Trupp 130, Trupp 129/);
    expect(screen.queryByText('Trupp 1')).toBeNull();
    await userEvent.type(suche(), 'Nr. 101');
    await steht('Die Suche trifft nur die 100 geladenen von 130.');
    await userEvent.click(screen.getByRole('button', { name: 'Ältere laden' }));
    await steht('Trupp 1');
    expect(screen.queryByText(/Die Suche trifft nur/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ältere laden' })).toBeNull();
  });
});

describe('Zustände', () => {
  it('steht beim Laden schon mit Fragen da', async () => {
    renderSeite();
    expect(screen.getByText('Meldungen: lädt')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Filter' })).toBeInTheDocument();
    await steht('Trupp 1');
    expect(screen.queryByText('Meldungen: lädt')).toBeNull();
  });

  it('nennt den Fehler und lädt auf Druck noch einmal', async () => {
    stand.stoerung = { offen: 500 };
    renderSeite();
    await steht('Störung am Server');
    expect(screen.queryByRole('button', { name: 'neu 0' })).toBeNull();
    stand.stoerung = {};
    await userEvent.click(screen.getByRole('button', { name: 'Erneut laden' }));
    await steht('Trupp 1');
  });

  it('lässt Geladenes stehen, wenn ein neuer Abruf scheitert', async () => {
    renderSeite();
    await steht('Trupp 1');
    stand.stoerung = { offen: 500 };
    await act(() => stand.client.invalidateQueries());
    await steht(/^Stand/);
    expect(gruppen()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Erneut laden' })).toBeInTheDocument();
  });

  it('nennt ohne Netz den Stand und bietet kein Laden an', async () => {
    renderSeite();
    await steht('Trupp 1');
    act(() => setzeOnline(false));
    await steht(/^Stand .*, ohne Netz/);
    expect(gruppen()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Erneut laden' })).toBeNull();
  });

  it('sagt „keine Freigabe“, wenn der Server ablehnt', async () => {
    stand.stoerung = { offen: 403, zahlen: 403 };
    renderSeite();
    await steht('Meldungen: keine Freigabe');
    expect(screen.queryByRole('button', { name: 'Erneut laden' })).toBeNull();
  });

  it('unterscheidet „noch keine“ von „alles erledigt“', async () => {
    stand.meldungen = [];
    const { unmount } = renderSeite();
    await steht('Noch keine Meldung.');
    unmount();
    stand.meldungen = [meldung(1, erledigt('10:30')), meldung(2, erledigt('11:51'))];
    renderSeite();
    await steht(/^Nichts offen, zuletzt erledigt .*51\.$/);
    await userEvent.click(screen.getByRole('button', { name: 'Erledigte zeigen' }));
    expect(ort()).toBe('meldungen?frage=erledigt');
    await steht('Trupp 2');
  });

  it.each([
    ['meldungen?frage=neu', 'Alles gelesen.'],
    ['meldungen?frage=ohne_bearbeiter', 'Keine gelesene Meldung ohne Bearbeiter.'],
    ['meldungen?frage=in_arbeit', 'Nichts in Arbeit.'],
    ['meldungen?frage=erledigt', 'Noch nichts erledigt.'],
    ['lagemeldungen', 'Noch keine Meldung in der Lage. In einer Meldung „In die Lage“ wählen.'],
  ])('nennt an %s, was leer ist', async (ziel, text) => {
    stand.meldungen = [];
    renderSeite(ziel);
    await steht(text);
  });
});

describe('Akte aus der Adresse', () => {
  it('öffnet sich aus der Zeile mit vollem Wortlaut und geht zur Liste zurück', async () => {
    renderSeite('meldungen?frage=neu');
    await userEvent.click(await screen.findByRole('button', { name: /Trupp 1/ }));
    expect(ort()).toBe('meldungen?frage=neu&meldung=1');
    const offen = await akte('Trupp 1');
    expect(offen).toHaveTextContent('Nr. 101');
    expect(within(offen).getByText('Wortlaut 1', { selector: 'p' })).toBeInTheDocument();
    expect(zeile('Trupp 1')).toHaveAttribute('aria-current', 'true');
    await userEvent.click(within(offen).getByRole('button', { name: /Schließen|zurück/ }));
    await waitFor(() => expect(ort()).toBe('meldungen?frage=neu'));
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(zeile('Trupp 1')).toHaveFocus();
  });

  it('holt eine erledigte einzeln', async () => {
    stand.meldungen.push(meldung(9, erledigt('11:00')));
    renderSeite('meldungen?meldung=9');
    expect(await akte('Trupp 9')).toHaveTextContent('Wortlaut 9');
    expect(gruppen()).toHaveLength(2);
    expect(stand.abrufe).toContain('/reports/9');
  });

  it('fragt keine einzeln ab, die schon dasteht', async () => {
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    expect(stand.abrufe.filter((a) => /\/reports\/\d/.test(a))).toEqual([]);
  });

  it.each(['meldungen?meldung=40', 'meldungen?meldung=abc'])(
    'sagt an %s, dass es sie nicht gibt, statt eine leere Akte zu öffnen',
    async (ziel) => {
      renderSeite(ziel);
      await steht('Diese Meldung gibt es in diesem Einsatz nicht.');
      expect(screen.queryByRole('complementary')).toBeNull();
      await waitFor(() => expect(gruppen()).toHaveLength(2));
      await userEvent.click(screen.getByRole('button', { name: 'Hinweis schließen' }));
      await waitFor(() => expect(ort()).toBe('meldungen'));
      expect(screen.queryByText(/gibt es in diesem Einsatz nicht/)).toBeNull();
    },
  );

  it('nimmt den Fokus mit zum Hinweis, wenn die Akte mangels Meldung wieder zugeht', async () => {
    renderSeite('meldungen?meldung=40');
    await akte('Meldung');
    await waitFor(() =>
      expect(screen.getByText('Diese Meldung gibt es in diesem Einsatz nicht.')).toHaveFocus(),
    );
  });

  it('sagt in der Akte, wenn der Einzelabruf scheitert, und lädt erneut', async () => {
    stand.meldungen.push(meldung(9, erledigt('11:00')));
    stand.stoerung = { einzeln: 500 };
    renderSeite('meldungen?meldung=9');
    const offen = await akte('Meldung');
    await within(offen).findByText('Störung am Server');
    stand.stoerung = {};
    await userEvent.click(within(offen).getByRole('button', { name: 'Erneut laden' }));
    await akte('Trupp 9');
  });

  it('bleibt offen und gefüllt, wenn jemand anders die Meldung erledigt', async () => {
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    stand.meldungen = [meldung(1, erledigt('11:00')), stand.meldungen[1]];
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(gruppen()).toHaveLength(1));
    expect(await akte('Trupp 1')).toHaveTextContent('Wortlaut 1');
  });
});

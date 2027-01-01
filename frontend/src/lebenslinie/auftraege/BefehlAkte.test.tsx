import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BefehlKopf } from '../../api/types';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { LESEN } from '../../test/rechte';
import { setzeOnline } from '../../test/utils';
import {
  akte,
  amHandy,
  fuss,
  ort,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './auftraegeUmgebung';
import { befehl, ENTWURF } from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
  stand.auftraege = [];
});
afterEach(() => setzeUngewoehnlichSperre(0));

const AN = { quittiert_at: '2026-01-01 10:04:00' };
const verteiler = (...quittiert: boolean[]): BefehlKopf['verteiler'] =>
  quittiert.map((q, i) => ({
    ...befehl(1).verteiler[0],
    id: i + 1,
    snap_anzeige: ['Nord', 'Süd', 'Ost'][i],
    ...(q && AN),
  }));
const ERSETZT = { is_quittierbar: false } as const;

const open = async (teil: Partial<BefehlKopf> = {}, ...weitere: BefehlKopf[]) => {
  stand.befehle = [befehl(6, teil), ...weitere];
  renderSeite('auftraege?befehl=6');
  return akte(`Befehl, Fassung ${teil.version ?? 1}`);
};
const druecke = async (a: HTMLElement, name: string | RegExp) =>
  userEvent.click(await within(a).findByRole('button', { name }));
const teil = (a: HTMLElement, name: string) => within(a).findByRole('region', { name });
/** So lange, dass ein Aufruf, den ein zu viel gedrückter Tipp auslöst, angekommen wäre. */
const warteAufAufrufe = () => act(() => new Promise((r) => setTimeout(r, 150)));

describe('Befehl lesen', () => {
  it('öffnet sich aus der Zeile, nennt Fassung und Freigabe und zeigt den Text gegliedert', async () => {
    stand.befehle = [befehl(6, { version: 2, titel: 'Deich  halten' })];
    stand.texte = {
      6: [
        { schluessel: 'lage', text: 'Pegel **steigt**.' },
        { schluessel: 'auftrag', text: '- Sandsäcke\n- Pumpen' },
      ],
    };
    renderSeite('auftraege?q=deich');
    await userEvent.click(await screen.findByRole('button', { name: /Deich halten.*Fassung/ }));
    expect(ort()).toBe('auftraege?q=deich&befehl=6');
    const a = await akte('Befehl, Fassung 2');
    expect(within(a).getByText('Deich  halten', { normalizer: (t) => t })).toBeInTheDocument();
    expect(a).toHaveTextContent(/freigegeben \d{4}/);
    // Die Folge ist die des Schemas; ein leerer Teil steht mit „—“ da.
    await teil(a, 'Lage');
    const titel = within(a)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent);
    expect(titel.filter((t) => ['Lage', 'Auftrag', 'Durchführung'].includes(t))).toEqual([
      'Lage',
      'Auftrag',
      'Durchführung',
    ]);
    expect((await teil(a, 'Lage')).querySelector('strong')).toHaveTextContent('steigt');
    expect(within(await teil(a, 'Auftrag')).getAllByRole('listitem')).toHaveLength(2);
    expect(await teil(a, 'Durchführung')).toHaveTextContent('—');
  });

  it('ohne Netz fehlt der Text, und das steht da', async () => {
    renderSeite();
    stand.befehle = [befehl(6)];
    await act(() => stand.client.invalidateQueries());
    const zeile = await screen.findByRole('button', { name: /Befehl 6.*Fassung/ });
    act(() => setzeOnline(false));
    await userEvent.click(zeile);
    const a = await akte('Befehl, Fassung 1');
    expect(await within(a).findByText('Der Text fehlt ohne Netz.')).toBeInTheDocument();
    expect(within(a).queryByRole('button', { name: 'Erneut laden' })).toBeNull();
    // Quittieren geht erst wieder mit Netz.
    expect(fuss()).not.toContain('Alle quittieren');
    for (const t of within(a).queryAllByRole('button', { name: /^Quittung eintragen/ }))
      expect(t).toHaveAttribute('aria-disabled', 'true');
  });

  it('lädt der Text nicht, steht der Rest da, und er lässt sich erneut laden', async () => {
    stand.stoerung = { befehl: 500 };
    const a = await open();
    expect(await within(a).findByText('Störung am Server')).toBeInTheDocument();
    expect(await teil(a, 'Verteiler')).toHaveTextContent('Nord');
    stand.stoerung = {};
    await druecke(a, 'Erneut laden');
    await teil(a, 'Lage');
  });

  it('zeigt einen Befehl, den die Liste noch nicht kennt', async () => {
    renderSeite();
    await waitFor(() => expect(stand.abrufe).toContain('/orders'));
    stand.befehle = [befehl(9, ENTWURF)];
    act(() => stand.geh('/einsaetze/7/auftraege?befehl=9'));
    await akte('Befehl, Fassung 1');
  });

  it.each(['99', 'abc'])('sagt, wenn es ihn nicht gibt: %s', async (id) => {
    renderSeite(`auftraege?befehl=${id}`);
    await screen.findByText('Diesen Befehl gibt es in diesem Einsatz nicht.');
    await userEvent.click(screen.getByRole('button', { name: 'Hinweis schließen' }));
    expect(ort()).toBe('auftraege');
  });
});

describe('Befehl quittieren', () => {
  it('quittiert alle und nimmt sie als einen Schritt zurück', async () => {
    const a = await open();
    await druecke(a, 'Alle quittieren');
    await waitFor(() =>
      expect(quittung()).toContain('Befehl „Befehl 6“, 2 Quittungen eingetragen'),
    );
    expect(stand.schritte).toEqual(['quittiereBefehl 6/1', 'quittiereBefehl 6/2']);
    await waitFor(() => expect(fuss()).not.toContain('Alle quittieren'));
    await userEvent.click(within(a).getAllByRole('button', { name: 'Zurücknehmen' })[0]);
    await waitFor(() =>
      expect(stand.schritte.slice(2)).toEqual(['undoBefehl 6/1', 'undoBefehl 6/2']),
    );
    await waitFor(() => expect(fuss()).toContain('Alle quittieren'));
  });

  it('fehlt nur einer, heißt es „Quittung eintragen“', async () => {
    await open({ verteiler: verteiler(true, false) });
    await waitFor(() => expect(fuss()).toContain('Quittung eintragen'));
    expect(fuss()).not.toContain('Alle quittieren');
  });

  it('trägt an einem ein und nimmt dort dauerhaft zurück', async () => {
    const a = await open({ verteiler: verteiler(true, false, false) });
    const an = await teil(a, 'Verteiler');
    expect(an).toHaveTextContent('1 von 3 quittiert');
    await druecke(an, 'Quittung eintragen für Ost');
    await waitFor(() => expect(stand.schritte).toEqual(['quittiereBefehl 6/3']));
    await waitFor(() => expect(an).toHaveTextContent('2 von 3 quittiert'));
    await druecke(an, 'Zurücknehmen der Quittung von Nord');
    await waitFor(() => expect(stand.schritte[1]).toBe('undoBefehl 6/1'));
    await waitFor(() => expect(an).toHaveTextContent('1 von 3 quittiert'));
  });

  it('gelingt es halb, steht je Empfänger da, was fehlt; der zweite Druck trägt nur den Rest ein', async () => {
    stand.ablehnung = { 'quittiereBefehl 6/2': 'Störung am Server' };
    const a = await open({ verteiler: verteiler(false, false, false) });
    await druecke(a, 'Alle quittieren');
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Befehl „Befehl 6“, 2 von 3 Quittungen eingetragen. Süd: Störung am Server',
    );
    stand.ablehnung = {};
    stand.schritte = [];
    await waitFor(() => expect(fuss()).toContain('Quittung eintragen'));
    await userEvent.click(
      within(a.querySelector<HTMLElement>('.ll-akte-fuss')!).getByRole('button', {
        name: 'Quittung eintragen',
      }),
    );
    await waitFor(() => expect(stand.schritte).toEqual(['quittiereBefehl 6/2']));
    await waitFor(() => expect(within(a).queryByRole('alert')).toBeNull());
  });

  it('nennt die Ablehnung des Servers, wenn der Empfänger nicht mehr dabei ist', async () => {
    const a = await open({ verteiler: verteiler(false) });
    await within(a).findByRole('button', { name: 'Quittung eintragen für Nord' });
    stand.befehle = [befehl(6, { verteiler: verteiler(true, true).slice(1) })];
    await druecke(a, 'Quittung eintragen für Nord');
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Befehl „Befehl 6“, Nord nicht quittiert: steht nicht mehr im Verteiler',
    );
  });

  it('ohne Antwort ist es ungewiss, und die übrigen gehen nicht mehr hinaus', async () => {
    stand.ohneAntwort = 'quittiereBefehl';
    const a = await open({ verteiler: verteiler(false, false) });
    await druecke(a, 'Alle quittieren');
    expect(await within(a).findByRole('alert')).toHaveTextContent('Süd: nicht mehr versucht');
    expect(stand.schritte).toEqual(['quittiereBefehl 6/1']);
  });

  it('bietet nur die eigenen zum Zurücknehmen an und nennt, wer inzwischen quittiert ist', async () => {
    const a = await open({ verteiler: verteiler(false, false, false) });
    await waitFor(() => expect(fuss()).toContain('Alle quittieren'));
    stand.befehle = [befehl(6, { verteiler: verteiler(false, true, false) })];
    await druecke(a, 'Alle quittieren');
    await waitFor(() =>
      expect(quittung()).toMatch(
        /Befehl „Befehl 6“, 2 Quittungen eingetragen\. Inzwischen quittiert: Süd \d{4,6}/,
      ),
    );
    stand.schritte = [];
    await userEvent.click(within(a).getAllByRole('button', { name: 'Zurücknehmen' })[0]);
    await waitFor(() => expect(stand.schritte).toEqual(['undoBefehl 6/1', 'undoBefehl 6/3']));
  });

  it('war jemand anders schneller, steht da, wann, und kein Rückweg', async () => {
    const a = await open({ verteiler: verteiler(false) });
    await waitFor(() => expect(fuss()).toContain('Quittung eintragen'));
    stand.befehle = [befehl(6, { verteiler: verteiler(true) })];
    await druecke(a, 'Quittung eintragen');
    await waitFor(() =>
      expect(quittung()).toMatch(/Befehl „Befehl 6“, Nord inzwischen quittiert, \d{4,6}$/),
    );
    expect(a.querySelector('.ll-rueckweg')).toBeNull();
  });

  it('endet, wenn jemand anders sie zurücknahm und neu setzte', async () => {
    const a = await open({ verteiler: verteiler(false) });
    await druecke(a, 'Quittung eintragen');
    await waitFor(() => expect(quittung()).toContain('Zurücknehmen'));
    stand.befehle = [befehl(6, { verteiler: verteiler(true) })];
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(quittung()).not.toContain('Zurücknehmen'));
    expect(a.querySelector('.ll-rueckweg')).toBeNull();
  });

  it('ein Doppeldruck trägt nicht zweimal ein', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const a = await open({ verteiler: verteiler(false, false) });
    const taste = await within(a).findByRole('button', { name: 'Alle quittieren' });
    await act(() => new Promise((r) => setTimeout(r, UNGEWOEHNLICH_SPERRE_MS + 50)));
    act(() => taste.click());
    act(() => taste.click());
    await waitFor(() => expect(stand.schritte).toHaveLength(2));
    await warteAufAufrufe();
    expect(stand.schritte).toEqual(['quittiereBefehl 6/1', 'quittiereBefehl 6/2']);
  });

  it('im Verteiler trifft der zweite Tipp nicht den Nachbarn', async () => {
    setzeUngewoehnlichSperre(600);
    const a = await open({ verteiler: verteiler(false, false) });
    const nachbar = await within(a).findByRole('button', { name: 'Quittung eintragen für Nord' });
    act(() => within(a).getByRole('button', { name: 'Quittung eintragen für Süd' }).click());
    await waitFor(() => expect(a).toHaveTextContent('1 von 2 quittiert'));
    expect(nachbar).toHaveAttribute('aria-disabled', 'true');
    act(() => nachbar.click());
    await warteAufAufrufe();
    expect(stand.schritte).toEqual(['quittiereBefehl 6/2']);
    await waitFor(() => expect(nachbar).not.toHaveAttribute('aria-disabled'));
  });

  it('im Verteiler ruhen die Tasten auch, wenn jemand anders quittiert', async () => {
    setzeUngewoehnlichSperre(600);
    // Zu dritt bleibt unten dieselbe Taste stehen.
    const a = await open({ verteiler: verteiler(false, false, false) });
    const sued = await within(a).findByRole('button', { name: 'Quittung eintragen für Süd' });
    stand.befehle = stand.befehle.map((b) => ({
      ...b,
      verteiler: verteiler(true, false, false),
    }));
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(a).toHaveTextContent('1 von 3 quittiert'));
    expect(sued).toHaveAttribute('aria-disabled', 'true');
  });

  it('ohne Schreibrecht steht der Grund da, keine Taste', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: LESEN };
    const a = await open({ verteiler: verteiler(true, false) });
    expect(await within(a).findByText(/^Nur lesen/)).toBeInTheDocument();
    expect(within(a).queryByRole('button', { name: /^(Quittung|Zurück)/ })).toBeNull();
  });
});

describe('Fassungen', () => {
  const NEU = befehl(8, { version: 3, vorgaenger_id: 7, titel: 'Neu' });
  const DAZWISCHEN = befehl(7, { version: 2, vorgaenger_id: 6, ...ERSETZT });

  it('nur die jüngste freigegebene ist quittierbar; die alte sagt es und führt mit einem Druck hin', async () => {
    const a = await open({ ...ERSETZT, verteiler: verteiler(true, false) }, DAZWISCHEN, NEU);
    expect(
      await within(a).findByText('Fassung 3 ist freigegeben, diese gilt nicht mehr.'),
    ).toBeInTheDocument();
    expect(within(a).queryByRole('button', { name: /quittieren|^Quittung|^Zurück/ })).toBeNull();
    await druecke(a, 'Fassung 3 öffnen');
    await akte('Befehl, Fassung 3');
    expect(ort()).toBe('auftraege?befehl=8');
    expect(fuss()).toContain('Alle quittieren');
    // „Zurück“ führt zur Liste, nicht zur überholten Fassung.
    await userEvent.click(screen.getByRole('button', { name: 'Schließen' }));
    expect(ort()).toBe('auftraege');
  });

  it('erscheint sie, während die alte offen ist, wird an der alten nichts mehr quittiert', async () => {
    const a = await open();
    await within(a).findByRole('button', { name: 'Alle quittieren' });
    stand.befehle = [befehl(6, ERSETZT), befehl(7, { version: 2, vorgaenger_id: 6 })];
    await act(() => stand.client.invalidateQueries());
    await within(a).findByRole('button', { name: 'Fassung 2 öffnen' });
    expect(within(a).queryByRole('button', { name: /quittieren|^Quittung/ })).toBeNull();
    expect(stand.schritte).toEqual([]);
  });

  it('weiß die Seite noch nichts davon, lehnt der Server ab, und es steht in der Akte', async () => {
    const a = await open({ verteiler: verteiler(false) });
    await within(a).findByRole('button', { name: 'Quittung eintragen für Nord' });
    stand.befehle = [
      befehl(6, { ...ERSETZT, verteiler: verteiler(false) }),
      befehl(7, { version: 2, vorgaenger_id: 6 }),
    ];
    await druecke(a, 'Quittung eintragen für Nord');
    expect(await within(a).findByRole('alert')).toHaveTextContent('Eine neuere Fassung');
    await within(a).findByRole('button', { name: 'Fassung 2 öffnen' });
  });

  it('eine Fortschreibung, die noch Entwurf ist, ersetzt nichts', async () => {
    const a = await open({}, befehl(7, { ...ENTWURF, version: 2, vorgaenger_id: 6 }));
    await within(a).findByRole('button', { name: 'Alle quittieren' });
    expect(within(a).queryByRole('button', { name: /öffnen/ })).toBeNull();
  });
});

describe('Wege zur Vollseite', () => {
  it('Entwurf: Bearbeiten führt hin, quittieren geht nicht', async () => {
    const a = await open(ENTWURF);
    expect(within(a).queryByRole('button', { name: /quittieren|^Quittung/ })).toBeNull();
    await druecke(a, 'Bearbeiten und freigeben');
    expect(ort()).toBe('auftraege/befehle/6');
  });

  it('freigegeben: über „Mehr“, und der Rückweg der Vollseite führt zur Akte', async () => {
    const a = await open();
    await druecke(a, 'Mehr');
    await userEvent.click(
      await screen.findByRole('menuitem', { name: 'Fortschreiben, senden, drucken' }),
    );
    expect(ort()).toBe('auftraege/befehle/6');
    // So lautet der Link dort (`pages/BefehlDetailPage.tsx`).
    act(() => stand.geh('/einsaetze/7/auftraege?befehl=6&reiter=befehle'));
    await akte('Befehl, Fassung 1');
    await waitFor(() => expect(ort()).toBe('auftraege?befehl=6'));
  });

  it('am Handy steht „Mehr“ im Kopf der Akte', async () => {
    amHandy();
    const a = await open();
    await druecke(a, 'Mehr');
    expect(
      await screen.findByRole('menuitem', { name: 'Fortschreiben, senden, drucken' }),
    ).toBeInTheDocument();
    expect(fuss()).toEqual(['Alle quittieren']);
  });
});

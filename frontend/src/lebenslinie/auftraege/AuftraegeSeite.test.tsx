import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auftrag } from '../../api/types';
import { setzeOnline } from '../../test/utils';
import { meldung, SOFORT } from '../meldungen/meldungFixture';
import { akte, gruppen, ort, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import {
  ABGENOMMEN,
  AUFGEHOBEN,
  auftrag,
  befehl,
  empfaenger,
  ENTWURF,
  LAEUFT,
  VOLLZOGEN,
} from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => {
  setzeOnline(true);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const steht = (text: string | RegExp) => screen.findByText(text);
const taste = (name: string | RegExp) => screen.findByRole('button', { name });
const suche = () => screen.getByRole('textbox', { name: /Suche/ });
/** Eine Zustandszeile, „Aufträge: nicht geladen“. */
const meldet = (text: string) =>
  waitFor(() => expect(screen.getAllByRole('status').map((z) => z.textContent)).toContain(text));
const zeigt = (...erwartet: string[]) => waitFor(() => expect(gruppen()).toEqual(erwartet));

describe('Liste', () => {
  it('zeigt je Schritt eine Gruppe, die abgeschlossenen nur auf Frage', async () => {
    stand.auftraege = [
      auftrag(1),
      auftrag(2, LAEUFT),
      auftrag(3, VOLLZOGEN),
      auftrag(4, ABGENOMMEN),
      auftrag(5, AUFGEHOBEN),
    ];
    stand.befehle = [befehl(6), befehl(7, ENTWURF), befehl(8, { is_quittierbar: false })];
    stand.meldungen = [meldung(9, SOFORT), meldung(10)];
    renderSeite();
    await zeigt(
      'Auftrag fehlt 1: meldung-9',
      'Quittung fehlt 2: auftrag-1, befehl-6',
      'Abnahme fehlt 1: auftrag-3',
      'Läuft 1: auftrag-2',
      'Entwürfe 1: befehl-7',
    );
    expect(screen.getByTestId('titel')).toHaveTextContent('Aufträge');
    await userEvent.click(await taste('abgeschlossen 3'));
    expect(ort()).toBe('auftraege?frage=abgeschlossen');
    await zeigt('Abgeschlossen 3: auftrag-4, auftrag-5, befehl-8');
    await userEvent.click(await taste('Abnahme fehlt 1'));
    await zeigt('Abnahme fehlt 1: auftrag-3');
    await userEvent.click(await taste('Abnahme fehlt 1'));
    expect(ort()).toBe('auftraege');
  });

  it('wird ohne Frist von selbst dringend, auch wenn sonst nichts geschieht', async () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T10:14:00Z'), shouldAdvanceTime: true });
    stand.auftraege = [auftrag(1)];
    renderSeite();
    await zeigt('Quittung fehlt 1: auftrag-1');
    const dringend = () => document.querySelector('#auftrag-1 .ll-stand[data-art="beachten"]');
    expect(dringend()).toBeNull();
    act(() => void vi.advanceTimersByTime(60_000));
    expect(dringend()).toHaveTextContent(/^Quittung fehlt/);
  });

  it('führt von einer Sofortmeldung auf deren Seite', async () => {
    stand.meldungen = [meldung(9, SOFORT)];
    renderSeite();
    await userEvent.click(await taste(/Wortlaut 9/));
    expect(ort()).toBe('meldungen?meldung=9');
  });

  it('sagt, bei wem ein Auftrag liegt', async () => {
    stand.uebernahmen = [
      {
        id: 90,
        mine: false,
        reference_id: 1,
        reference_type: 'auftrag',
        role: 'S3',
        since: '2026-01-01 11:00:00',
        until: '2099-01-01 12:00:00',
        user_name: 'M. Beispiel',
      },
    ];
    renderSeite();
    expect(await steht('Auftrag 1, bei S3')).toBeInTheDocument();
  });

  it('zeigt ohne Freigabe der Meldungen keine Sofortmeldung und fragt nicht nach ihnen', async () => {
    stand.freigaben = { meldungen: { zugriff: false } };
    stand.meldungen = [meldung(9, SOFORT)];
    renderSeite();
    await zeigt('Quittung fehlt 1: auftrag-1');
    expect(await taste(/^Auftrag fehlt/)).toHaveAttribute('aria-disabled', 'true');
    expect(stand.abrufe.filter((a) => a.startsWith('/reports'))).toEqual([]);
  });
});

describe('Links anderer Seiten', () => {
  it('sagt, was „überfällig“ eingrenzt, und hebt es auf', async () => {
    stand.auftraege = [
      auftrag(1, { ist_ueberfaellig: true, quittierfrist_ueberschritten: true }),
      auftrag(2),
      auftrag(3, { ...VOLLZOGEN, ist_ueberfaellig: true }),
    ];
    renderSeite('auftraege?nur=ueberfaellig');
    expect(await steht('1 von 3, nur überfällige')).toBeInTheDocument();
    expect(gruppen()).toEqual(['Quittung fehlt 1: auftrag-1']);
    await userEvent.click(await taste('aufheben'));
    expect(ort()).toBe('auftraege');
    await zeigt('Quittung fehlt 2: auftrag-1, auftrag-2', 'Abnahme fehlt 1: auftrag-3');
  });

  it('nennt den Empfänger, auf den ein Link eingrenzt, auch über eine Frage hinweg', async () => {
    stand.auftraege = [
      auftrag(1),
      auftrag(2),
      auftrag(3, { ...ABGENOMMEN }),
      auftrag(4, ABGENOMMEN),
    ];
    renderSeite('auftraege?empf=einheit:1');
    expect(await steht('1 von 2, nur an Trupp 1')).toBeInTheDocument();
    stand.auftraege[2] = { ...stand.auftraege[2], empfaenger: [empfaenger(1)] };
    await act(() => stand.client.invalidateQueries());
    await userEvent.click(await taste('abgeschlossen 1'));
    expect(ort()).toBe('auftraege?empf=einheit:1&frage=abgeschlossen');
    expect(await steht('1 von 2, nur an Trupp 1')).toBeInTheDocument();
    await zeigt('Abgeschlossen 1: auftrag-3');
  });

  it('liest den Reiter der Befehle als Eingrenzung und zeigt auch die fertigen', async () => {
    stand.befehle = [befehl(6), befehl(7, ENTWURF), befehl(8, { is_quittierbar: false })];
    renderSeite('auftraege?reiter=befehle');
    await zeigt('Quittung fehlt 1: befehl-6', 'Entwürfe 1: befehl-7', 'Abgeschlossen 1: befehl-8');
    await waitFor(() => expect(ort()).toBe('auftraege?art=befehle'));
    expect(await steht('3 von 4, nur Befehle')).toBeInTheDocument();
  });

  it('öffnet den Befehl aus der Adresse und zeigt seine Zeile als offen', async () => {
    stand.befehle = [befehl(6), befehl(8)];
    renderSeite('auftraege?reiter=befehle&befehl=8');
    expect(await taste(/Befehl 8.*Fassung 1/)).toHaveAttribute('aria-current', 'true');
    await akte('Befehl, Fassung 1');
    await waitFor(() => expect(ort()).toBe('auftraege?befehl=8'));
  });
});

describe('Suche', () => {
  it('sucht in dem, was dasteht, zählt und schreibt sich in die Adresse', async () => {
    stand.auftraege = [auftrag(1, { auftrag_text: 'Deich sichern' }), auftrag(2)];
    renderSeite();
    await steht('Deich sichern');
    await userEvent.type(suche(), 'deich');
    expect(gruppen()).toEqual(['Quittung fehlt 1: auftrag-1']);
    expect(await steht('1 von 2')).toBeInTheDocument();
    await waitFor(() => expect(ort()).toBe('auftraege?q=deich'));
    await userEvent.type(suche(), 'xx');
    expect(await steht('kein Treffer')).toBeInTheDocument();
  });

  it('sucht in den abgeschlossenen am Server und zählt vollzogene nicht mit', async () => {
    stand.auftraege = [
      auftrag(1, { ...ABGENOMMEN, auftrag_text: 'Deich sichern' }),
      auftrag(2, { ...VOLLZOGEN, auftrag_text: 'Deich räumen' }),
      auftrag(3, ABGENOMMEN),
    ];
    renderSeite('auftraege?frage=abgeschlossen&q=deich');
    await zeigt('Abgeschlossen 1: auftrag-1');
    expect(await steht('1 von 2')).toBeInTheDocument();
    expect(stand.abrufe).toContain('/tasks?phase=abgeschlossen&q=deich&limit=100');
  });
});

describe('Zustände', () => {
  it('steht beim Laden schon mit Fragen da', async () => {
    stand.stoerung = { offen: 'nie' };
    renderSeite();
    await meldet('Aufträge: lädt');
    expect(screen.getByRole('button', { name: /^Quittung fehlt/ })).toBeInTheDocument();
  });

  it('zeigt die Aufträge, auch wenn eine andere Quelle noch lädt oder scheitert', async () => {
    stand.stoerung = { vollzogen: 'nie', befehle: 500 };
    renderSeite();
    await meldet('Befehle: nicht geladen');
    await meldet('Vollzogene Aufträge: lädt');
    // Ohne die Befehle ist auch die Zahl der fehlenden Quittungen nicht bekannt.
    expect(gruppen()).toEqual(['Quittung fehlt —: auftrag-1', 'Abnahme fehlt —:', 'Entwürfe —:']);
    stand.stoerung = {};
    stand.befehle = [befehl(6)];
    await userEvent.click(await taste('Erneut laden'));
    await waitFor(() => expect(gruppen()[0]).toBe('Quittung fehlt 2: auftrag-1, befehl-6'));
  });

  it('nennt den Fehler der Aufträge und zeigt das Übrige', async () => {
    stand.stoerung = { offen: 500 };
    stand.befehle = [befehl(6)];
    renderSeite();
    await meldet('Aufträge: nicht geladen');
    expect(await steht('Störung am Server')).toBeInTheDocument();
    // Wie viele Quittungen fehlen, weiß ohne die Aufträge niemand.
    await zeigt('Quittung fehlt —: befehl-6');
    stand.stoerung = {};
    await userEvent.click(await taste('Erneut laden'));
    await zeigt('Quittung fehlt 2: auftrag-1, befehl-6');
  });

  it('nennt auch unter der Frage keine Zahl, solange die Aufträge fehlen', async () => {
    stand.stoerung = { offen: 500 };
    stand.befehle = [befehl(6)];
    renderSeite('auftraege?frage=quittung');
    await meldet('Aufträge: nicht geladen');
    await zeigt('Quittung fehlt —: befehl-6');
  });

  it('sagt „keine Freigabe“, wenn der Server ablehnt', async () => {
    stand.stoerung = { offen: 403, vollzogen: 403, befehle: 403, zahlen: 403 };
    renderSeite();
    await meldet('Aufträge: keine Freigabe');
    await zeigt();
  });

  it('nennt ohne Netz den Stand und bietet kein Laden an', async () => {
    renderSeite();
    await zeigt('Quittung fehlt 1: auftrag-1');
    act(() => setzeOnline(false));
    expect(await steht(/Stand \d{4}, ohne Netz/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Erneut laden' })).toBeNull();
  });

  it('unterscheidet „noch keiner“ von „nichts offen“', async () => {
    stand.auftraege = [];
    renderSeite();
    expect(await steht(/^Noch kein Auftrag\./)).toBeInTheDocument();
    stand.auftraege = [auftrag(4, ABGENOMMEN)];
    await act(() => stand.client.invalidateQueries());
    expect(await steht('Hier steht nichts offen.')).toBeInTheDocument();
    await userEvent.click(await taste('Abgeschlossene zeigen'));
    await zeigt('Abgeschlossen 1: auftrag-4');
  });

  it.each([
    ['ohne Suche', '', 'Noch nichts abgeschlossen.'],
    ['mit Suche', '&q=text', /^Aufträge: /],
  ])(
    '%s: Ist in den geladenen keiner abgenommen, behauptet die Seite nicht, es gebe keinen',
    async (_, q, sonst) => {
      stand.auftraege = [
        auftrag(1, { ...ABGENOMMEN, abgenommen_at: '2026-01-01 08:00:00' }),
        ...Array.from({ length: 100 }, (_, i) => auftrag(i + 2, VOLLZOGEN)),
      ];
      renderSeite(`auftraege?frage=abgeschlossen${q}`);
      expect(await steht('Unter den geladenen ist keiner abgenommen.')).toBeInTheDocument();
      expect(screen.queryByText(sonst)).toBeNull();
      await userEvent.click(await taste('Ältere laden'));
      await waitFor(() => expect(gruppen().join()).toContain('auftrag-1'));
      expect(screen.queryByText('Unter den geladenen ist keiner abgenommen.')).toBeNull();
    },
  );

  it('sagt „Noch nichts abgeschlossen“ nur, wenn es keine weiteren gibt', async () => {
    renderSeite('auftraege?frage=abgeschlossen');
    expect(await steht('Noch nichts abgeschlossen.')).toBeInTheDocument();
  });

  it('lädt ältere nach und zeigt keinen doppelt', async () => {
    const um = (id: number) =>
      auftrag(id, {
        ...AUFGEHOBEN,
        aufgehoben_at: `2026-01-01 10:${`${id % 60}`.padStart(2, '0')}:00`,
      });
    stand.auftraege = Array.from({ length: 130 }, (_, i) => um(i + 1));
    renderSeite('auftraege?frage=abgeschlossen');
    await waitFor(() => expect(document.querySelectorAll('.ll-zeilen-zeile')).toHaveLength(100));
    // Während jemand liest, kommt einer dazu: Der Server zählt ab dem letzten, den die Seite kennt.
    stand.auftraege = [...stand.auftraege, um(131)];
    await userEvent.click(await taste('Ältere laden'));
    await waitFor(() =>
      expect(document.querySelectorAll('.ll-zeilen-zeile').length).toBeGreaterThan(100),
    );
    const ids = [...document.querySelectorAll('.ll-zeilen-zeile')].map((z) => z.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(screen.queryByRole('button', { name: 'Ältere laden' })).toBeNull();
  });
});

describe('Stillhalten', () => {
  const trifftEin = async (...neu: Auftrag[]) => {
    stand.auftraege = [...stand.auftraege, ...neu];
    await act(() => stand.client.invalidateQueries());
  };

  it('lässt Neues warten, solange jemand zielt, nicht aber eine Sofortmeldung', async () => {
    renderSeite();
    await zeigt('Quittung fehlt 1: auftrag-1');
    fireEvent.pointerMove(await taste(/Auftragstext 1/));
    stand.meldungen = [meldung(9, SOFORT)];
    await trifftEin(auftrag(2, { prioritaet: 'sofort' }));
    await taste('1 neuer Auftrag, 1 neue Sofortmeldung');
    expect(gruppen()).toEqual(['Auftrag fehlt 1: meldung-9', 'Quittung fehlt 2: auftrag-1']);
    fireEvent.pointerMove(document.querySelector('.ll-fragen')!);
    await zeigt('Auftrag fehlt 1: meldung-9', 'Quittung fehlt 2: auftrag-2, auftrag-1');
  });

  it('lässt eine Zeile stehen, wenn ihr Auftrag dabei fertig wird, und sagt es', async () => {
    renderSeite();
    fireEvent.pointerMove(await taste(/Auftragstext 1/));
    stand.auftraege = [auftrag(1, ABGENOMMEN)];
    await act(() => stand.client.invalidateQueries());
    await waitFor(() =>
      expect(document.getElementById('auftrag-1')).toHaveTextContent('abgeschlossen'),
    );
    fireEvent.pointerMove(document.querySelector('.ll-fragen')!);
    expect(await steht('Hier steht nichts offen.')).toBeInTheDocument();
  });

  it('meldet selbst Erteiltes nicht als neu', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 5000, 300, 60),
    );
    renderSeite();
    await zeigt('Quittung fehlt 1: auftrag-1');
    await trifftEin(auftrag(2, { erstellt_von_id: 1 }));
    await waitFor(() => expect(gruppen()).toEqual(['Quittung fehlt 2: auftrag-1, auftrag-2']));
    expect(screen.queryByRole('button', { name: /neue/ })).toBeNull();
    await trifftEin(auftrag(3));
    expect(await taste('1 neuer Auftrag')).toBeInTheDocument();
  });

  it('meldet nicht als neu, was nur später geladen ist', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 5000, 300, 60),
    );
    stand.befehle = [befehl(3, ENTWURF)];
    stand.stoerung = { befehle: 500 };
    renderSeite();
    await steht('Störung am Server');
    stand.stoerung = {};
    await act(() => stand.client.invalidateQueries());
    await zeigt('Quittung fehlt 1: auftrag-1', 'Entwürfe 1: befehl-3');
    expect(screen.queryByRole('button', { name: /neue/ })).toBeNull();
  });
});

describe('Akte aus der Adresse', () => {
  it('öffnet sich aus der Zeile und geht zur Liste zurück', async () => {
    renderSeite('auftraege?q=text');
    await userEvent.click(await taste(/Auftragstext 1/));
    expect(ort()).toBe('auftraege?q=text&auftrag=1');
    expect(within(await akte('Auftrag 1')).getByText('Auftragstext 1')).toBeInTheDocument();
    await userEvent.click(await taste('Schließen'));
    expect(ort()).toBe('auftraege?q=text');
  });

  it('holt einen abgeschlossenen einzeln, einen geladenen nicht', async () => {
    stand.auftraege = [auftrag(1), auftrag(4, ABGENOMMEN)];
    renderSeite('auftraege?auftrag=4');
    await akte('Auftrag 4');
    expect(stand.abrufe).toContain('/tasks/4');
    act(() => stand.geh('/einsaetze/7/auftraege?auftrag=1'));
    await akte('Auftrag 1');
    expect(stand.abrufe).not.toContain('/tasks/1');
  });

  it.each(['99', 'abc'])('sagt, wenn es den Auftrag nicht gibt: %s', async (id) => {
    renderSeite(`auftraege?auftrag=${id}`);
    expect(await steht('Diesen Auftrag gibt es in diesem Einsatz nicht.')).toBeInTheDocument();
    await userEvent.click(await taste('Hinweis schließen'));
    expect(ort()).toBe('auftraege');
  });

  it('nennt den Fehler des Einzelabrufs und lädt erneut', async () => {
    stand.auftraege = [auftrag(4, ABGENOMMEN)];
    stand.stoerung = { einzeln: 500 };
    renderSeite('auftraege?auftrag=4');
    const a = await akte('Auftrag');
    await within(a).findByText('Störung am Server');
    stand.stoerung = {};
    await userEvent.click(within(a).getByRole('button', { name: 'Erneut laden' }));
    await akte('Auftrag 4');
  });

  it('bleibt offen und gefüllt, wenn jemand anders den Auftrag abnimmt', async () => {
    stand.auftraege = [auftrag(1, VOLLZOGEN)];
    renderSeite('auftraege?auftrag=1');
    const a = await akte('Auftrag 1');
    stand.auftraege = [auftrag(1, ABGENOMMEN)];
    await act(() => stand.client.invalidateQueries());
    expect(await within(a).findByText('Abgenommen')).toBeInTheDocument();
  });
});

import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import type { NeuerEintrag } from '../../api/etb';
import { setzeEtbOrdnung } from '../../etb/ordnungStore';
import {
  abgelehntLaden,
  queueAblehnen,
  queueEinreihen,
  queueLaden,
  queueLeerenFuerTests,
} from '../../offline/queue';
import { rollGedaechtnisRaeumen } from '../../routing/rollGedaechtnis';
import { server } from '../../test/server';
import { setzeOnline } from '../../test/utils';
import { setzeViewportBreite } from '../../test/viewport';
import { legeHinterDenRand, offene, renderSeite, resetStand, stand, texte } from './etbUmgebung';

const GRUND = 'Zeit liegt in der Zukunft';
const user = userEvent.setup();

const lehneAb = async (inhalt: string, teil: Partial<NeuerEintrag> = {}) => {
  await queueEinreihen(1, 7, { typ: 'meldung', inhalt, client_id: `alt-${inhalt}`, ...teil });
  const [eingereiht] = await queueLaden(1, 7);
  await queueAblehnen(1, eingereiht, GRUND);
};
/** Die ganze Zeile samt dem, was darunter steht. */
const eintragMit = (text: string) =>
  screen.findByText(text, { selector: '.ll-etb-text' }).then((el) => el.closest('li')!);
const tasten = (li: HTMLElement) =>
  within(within(li).getByRole('group', { name: 'Abgelehnter Eintrag' }))
    .getAllByRole('button')
    .map((t) => t.textContent);
const press = async (text: string, name: string) =>
  user.click(within(await eintragMit(text)).getByRole('button', { name }));
const eingetragen = () => stand.gesendet.filter((g) => g.weg === 'etb').map((g) => g.rumpf);
const inhalte = () => eingetragen().map((r) => r.inhalt);

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  rollGedaechtnisRaeumen();
  await queueLeerenFuerTests();
  setzeEtbOrdnung('nr');
  setzeViewportBreite(390);
  resetStand();
  window.scrollTo = vi.fn() as typeof window.scrollTo;
  Element.prototype.scrollIntoView = vi.fn();
});

describe('Abgelehntes', () => {
  it('trägt Grund und Tasten an der geschlossenen Zeile', async () => {
    await lehneAb('Zu früh');
    renderSeite();
    const li = await eintragMit('Zu früh');
    expect(offene()).toEqual([]);
    expect(li).toHaveTextContent(`abgelehnt: ${GRUND}`);
    expect(tasten(li)).toEqual(['Erneut senden', 'Verwerfen']);
  });

  it('sendet mit neuer Kennung, räumt die Zeile und nennt die Nummer', async () => {
    await lehneAb('Zu früh');
    renderSeite();
    await press('Zu früh', 'Erneut senden');
    expect(await screen.findByText(/^Nr\. 5 eingetragen, /)).toBeInTheDocument();
    expect(eingetragen()).toEqual([expect.objectContaining({ inhalt: 'Zu früh' })]);
    expect(eingetragen()[0].client_id).not.toBe('alt-Zu früh');
    await waitFor(async () => expect(await abgelehntLaden(1, 7)).toEqual([]));
    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Abgelehnter Eintrag' })).toBeNull(),
    );
    expect(texte().filter((t) => t === 'Zu früh')).toHaveLength(1);
  });

  it('protokolliert nur, wo er in den Meldungseingang sollte', async () => {
    await lehneAb('Mit Eingang', { in_meldungseingang: true });
    renderSeite();
    expect(tasten(await eintragMit('Mit Eingang'))).toEqual([
      'Erneut senden',
      'Nur protokollieren',
      'Verwerfen',
    ]);
    await press('Mit Eingang', 'Nur protokollieren');
    await screen.findByText(/^Nr\. 5 eingetragen, /);
    expect(eingetragen()).toEqual([expect.objectContaining({ in_meldungseingang: false })]);
  });

  it('nennt den neuen Grund im Wortlaut neben dem alten und bleibt stehen', async () => {
    await lehneAb('Zu früh');
    stand.ablehnung.etb = 'Die Zeit fehlt';
    renderSeite();
    await press('Zu früh', 'Erneut senden');
    expect(await screen.findByText('Wieder abgelehnt: Die Zeit fehlt')).toHaveAttribute(
      'role',
      'alert',
    );
    const li = await eintragMit('Zu früh');
    expect(li).toHaveTextContent(`abgelehnt: ${GRUND}`);
    expect(await abgelehntLaden(1, 7)).toHaveLength(1);
    // Und lässt sich noch einmal senden.
    stand.ablehnung = {};
    await press('Zu früh', 'Erneut senden');
    await screen.findByText(/^Nr\. 5 eingetragen, /);
  });

  it('der neue Grund kommt ins Bild, aber nicht, wenn jemand inzwischen weiter liest', async () => {
    await lehneAb('Zu früh');
    stand.ablehnung.etb = 'Die Zeit fehlt';
    renderSeite();
    const li = await eintragMit('Zu früh');
    const gerolltBei = async (dazwischen: () => void) => {
      let los!: () => void;
      stand.haltSenden = new Promise((r) => (los = r));
      await press('Zu früh', 'Erneut senden');
      const gerollt = legeHinterDenRand(li);
      dazwischen();
      los();
      await screen.findByText('Wieder abgelehnt: Die Zeit fehlt');
      return gerollt();
    };
    expect(await gerolltBei(() => {})).toBe(100);
    expect(await gerolltBei(() => fireEvent.wheel(window))).toBe(0);
  });

  it('sendet einmal, auch wenn jemand dazwischen die Seite verlässt', async () => {
    await lehneAb('Zu früh');
    let los!: () => void;
    stand.haltSenden = new Promise((r) => (los = r));
    renderSeite();
    await press('Zu früh', 'Erneut senden');
    await press('Zu früh', 'Erneut senden');
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    act(() => stand.geh(-1));
    await press('Zu früh', 'Erneut senden');
    los();
    await waitFor(async () => expect(await abgelehntLaden(1, 7)).toEqual([]));
    expect(inhalte()).toEqual(['Zu früh']);
  });

  it('kommt die Ablehnung nach dem Verlassen, steht sie in der Quittung', async () => {
    await lehneAb('Zu früh');
    stand.ablehnung.etb = 'Die Zeit fehlt';
    let los!: () => void;
    stand.haltSenden = new Promise((r) => (los = r));
    renderSeite();
    await press('Zu früh', 'Erneut senden');
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
    los();
    expect(await screen.findByText('Wieder abgelehnt: Die Zeit fehlt')).toBeInTheDocument();
  });

  it('trifft beim zweiten Druck nicht die Zeile, die nachrückt', async () => {
    await lehneAb('Erstes');
    await lehneAb('Zweites');
    renderSeite();
    await eintragMit('Zweites');
    const warte = () => act(() => new Promise((r) => setTimeout(r, UNGEWOEHNLICH_SPERRE_MS + 50)));
    // Eben erst erschienen, nehmen sie noch nichts an.
    await warte();
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    await press('Erstes', 'Erneut senden');
    await waitFor(() => expect(screen.getAllByText('Erneut senden')).toHaveLength(1));
    await press('Zweites', 'Erneut senden');
    expect(inhalte()).toEqual(['Erstes']);
    await warte();
    await press('Zweites', 'Erneut senden');
    await waitFor(() => expect(inhalte()).toEqual(['Erstes', 'Zweites']));
  });

  it('verwirft erst nach der Rückfrage', async () => {
    await lehneAb('Zu früh');
    renderSeite();
    await press('Zu früh', 'Verwerfen');
    expect(await abgelehntLaden(1, 7)).toHaveLength(1);
    expect(screen.getByText('Eintrag verwerfen?')).toBeVisible();
    await press('Zu früh', 'Verwerfen');
    await waitFor(async () => expect(await abgelehntLaden(1, 7)).toEqual([]));
    await waitFor(() => expect(texte()).not.toContain('Zu früh'));
    expect(eingetragen()).toEqual([]);
  });

  it('abgeschlossen: Senden sagt vorher, warum es nicht geht, Verwerfen bleibt', async () => {
    await lehneAb('Zu früh');
    stand.einsatz = { ...stand.einsatz, status: 'abgeschlossen' };
    stand.hasEintragen = false;
    renderSeite();
    const li = await eintragMit('Zu früh');
    await waitFor(() =>
      expect(within(li).getByRole('button', { name: 'Erneut senden' })).toHaveAccessibleDescription(
        'Einsatz abgeschlossen',
      ),
    );
    expect(li).toHaveTextContent(`abgelehnt: ${GRUND}`);
    expect(within(li).getByRole('button', { name: 'Verwerfen' })).not.toHaveAttribute(
      'aria-disabled',
    );
  });

  it('ohne Recht am Tagebuch bleibt nur Verwerfen', async () => {
    await lehneAb('Zu früh');
    stand.einsatz = { ...stand.einsatz, meine_rechte: ['module:etb:read'] };
    stand.hasEintragen = false;
    renderSeite();
    await waitFor(async () => expect(tasten(await eintragMit('Zu früh'))).toEqual(['Verwerfen']));
  });

  it('ohne Netz merkt erneutes Senden vor', async () => {
    await lehneAb('Zu früh');
    renderSeite();
    await waitFor(async () => expect(tasten(await eintragMit('Zu früh'))).toHaveLength(2));
    act(() => setzeOnline(false));
    server.use(http.post('/api/incidents/7/etb', () => HttpResponse.error()));
    await press('Zu früh', 'Erneut senden');
    expect(await screen.findByText('Vorgemerkt, noch nicht gesendet')).toBeInTheDocument();
    const li = await eintragMit('Zu früh');
    expect(li).toHaveTextContent('vorgemerkt');
    expect(within(li).queryByRole('button', { name: 'Erneut senden' })).toBeNull();
  });
});

describe('Abgelehntes, dessen Kennung schon im Buch steht', () => {
  // Zwei Fenster am selben Entwurf: Eins trug ihn ein, das andere änderte den Text und sendete später.
  beforeEach(() => lehneAb('Deich gesichert, Nordseite offen', { client_id: 'c-4' }));
  const TEXT = 'Deich gesichert, Nordseite offen';

  it('steht mit Grund und Tasten da und geht für sich auf', async () => {
    renderSeite();
    const li = await eintragMit(TEXT);
    const imBuch = await eintragMit('Deich gesichert');
    expect(li).toHaveTextContent(`abgelehnt: ${GRUND}`);
    expect(tasten(li)).toEqual(['Erneut senden', 'Verwerfen']);
    expect(li.dataset.zeile).not.toBe(imBuch.dataset.zeile);
    await user.click(within(imBuch).getAllByRole('button')[0]);
    expect(offene()).toEqual(['Deich gesichert']);
    await user.click(within(li).getAllByRole('button')[0]);
    expect(offene()).toEqual([TEXT]);
  });

  it('geht mit neuer Kennung hinaus, und die Zeile ist danach weg', async () => {
    renderSeite();
    await press(TEXT, 'Erneut senden');
    expect(await screen.findByText(/^Nr\. 5 eingetragen, /)).toBeInTheDocument();
    expect(eingetragen()).toEqual([expect.objectContaining({ inhalt: TEXT })]);
    expect(eingetragen()[0].client_id).not.toBe('c-4');
    await waitFor(() => expect(texte().filter((t) => t === TEXT)).toHaveLength(1));
    expect(screen.queryByRole('group', { name: 'Abgelehnter Eintrag' })).toBeNull();
    expect(await abgelehntLaden(1, 7)).toEqual([]);
    expect(texte()).toContain('Deich gesichert');
  });
});

describe('Vorgemerktes', () => {
  it('bleibt offen, wenn der Server es ablehnt', async () => {
    await queueEinreihen(1, 7, { typ: 'meldung', inhalt: 'Wartet', client_id: 'w-2' });
    setzeOnline(false);
    renderSeite();
    await user.click(within(await eintragMit('Wartet')).getByRole('button'));
    const [eingereiht] = await queueLaden(1, 7);
    await act(() => queueAblehnen(1, eingereiht, GRUND));
    await waitFor(async () =>
      expect(await eintragMit('Wartet')).toHaveTextContent(`abgelehnt: ${GRUND}`),
    );
    expect(offene()).toEqual(['Wartet']);
  });

  it('sagt offen, dass es von selbst hinausgeht, und hat nichts zu drücken', async () => {
    await queueEinreihen(1, 7, { typ: 'meldung', inhalt: 'Wartet', client_id: 'w-1' });
    setzeOnline(false);
    renderSeite();
    const li = await eintragMit('Wartet');
    await user.click(within(li).getByRole('button'));
    expect(li).toHaveTextContent('Es hat noch keine Nummer und wird von selbst gesendet.');
    expect(within(li).getAllByRole('button')).toHaveLength(1);
  });
});

import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Meldung } from '../../api/types';
import { BEI_MIR, erledigt, meldung, PFLICHT_OFFEN, vorschlag } from './meldungFixture';
import { gruppen, lageVon, renderSeite, resetStand, stand } from './meldungenUmgebung';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => vi.useRealTimers());

const zeile = (name: RegExp) => screen.findByRole('button', { name });
/** So trifft etwas ein, während die Seite steht. */
const trifftEin = async (...neu: Meldung[]) => {
  stand.meldungen = [...stand.meldungen, ...neu];
  await act(() => stand.client.invalidateQueries());
};
/** Der Zeiger steht über der Liste; jsdom kennt keine `pointerType`. */
const ziele = async (name: RegExp) => fireEvent.pointerMove(await zeile(name));
const weg = () => fireEvent.pointerMove(document.querySelector('.ll-fragen')!);
/** jsdom hat kein Bild: Jede Zeile liegt weit unter der unteren Leiste. */
const legeUnterDasBild = () =>
  vi
    .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
    .mockReturnValue(new DOMRect(0, 5000, 300, 60));
afterEach(() => vi.restoreAllMocks());

describe('beim Zielen', () => {
  it('wartet Neues, die Zahl nicht, und danach steht alles da', async () => {
    renderSeite();
    await ziele(/Trupp 1/);
    await trifftEin(meldung(3), meldung(4), meldung(5));
    await zeile(/^3 neue Meldungen$/);
    expect(gruppen()).toEqual(['Neu 4: Trupp 1', 'Gelesen, ohne Bearbeiter 1: Trupp 2']);
    expect(screen.getByRole('button', { name: 'neu 4' })).toBeVisible();
    weg();
    expect(gruppen()[0]).toBe('Neu 4: Trupp 1, Trupp 3, Trupp 4, Trupp 5');
  });

  it('zeigt ein Druck auf die Zeile alles, auch wenn der Zeiger noch dort steht', async () => {
    legeUnterDasBild();
    renderSeite();
    await ziele(/Trupp 1/);
    await trifftEin(meldung(3));
    // Der Riegel: Was eben erst unter dem Zeiger erschien, nimmt noch nichts an.
    await new Promise((r) => setTimeout(r, 450));
    await userEvent.click(await zeile(/^1 neue Meldung$/), { pointerEventsCheck: 0 });
    expect(gruppen()[0]).toBe('Neu 2: Trupp 1, Trupp 3');
    expect(await zeile(/Trupp 3/)).toHaveFocus();
  });

  it('wächst „Zuerst“ sofort', async () => {
    renderSeite();
    await ziele(/Trupp 1/);
    await trifftEin(meldung(3, { ...PFLICHT_OFFEN, ist_ueberfaellig: true }), meldung(4));
    await waitFor(() =>
      expect(gruppen()).toEqual([
        'Zuerst 1: Trupp 3',
        'Neu 2: Trupp 1',
        'Gelesen, ohne Bearbeiter 1: Trupp 2',
      ]),
    );
  });

  it('bleibt eine Zeile stehen, die jemand anders erledigt, und sagt es', async () => {
    renderSeite();
    await ziele(/Trupp 1/);
    stand.meldungen = [meldung(1, erledigt('11:00')), meldung(2, BEI_MIR)];
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(document.getElementById('meldung-1')).toHaveTextContent(/erledigt/));
    expect(gruppen()).toEqual(['Neu 0: Trupp 1', 'Gelesen, ohne Bearbeiter 0: Trupp 2']);
    weg();
    expect(gruppen()).toEqual(['In Arbeit 1: Trupp 2']);
  });

  it('steht nach einem Filterwechsel alles da, ohne dass sich der Zeiger bewegt', async () => {
    renderSeite();
    await ziele(/Trupp 1/);
    await trifftEin(meldung(3));
    await zeile(/^1 neue Meldung$/);
    fireEvent.click(screen.getByRole('button', { name: 'neu 2' }));
    expect(gruppen()).toEqual(['Neu 2: Trupp 1, Trupp 3']);
  });

  it('kommt Wartendes nach 10 s herein, wenn die Maus nur liegt', async () => {
    renderSeite();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await ziele(/Trupp 1/);
    await trifftEin(meldung(3));
    await zeile(/^1 neue Meldung$/);
    expect(gruppen()[0]).toBe('Neu 2: Trupp 1');
    act(() => void vi.advanceTimersByTime(10_000));
    await waitFor(() => expect(gruppen()[0]).toBe('Neu 2: Trupp 1, Trupp 3'));
    fireEvent.pointerMove(await zeile(/Trupp 1/), { clientX: 5 });
    await trifftEin(meldung(4));
    await zeile(/^1 neue Meldung$/);
    expect(gruppen()[0]).toBe('Neu 3: Trupp 1, Trupp 3');
  });

  it('hält auch ein Finger, bis kurz nach dem Loslassen', async () => {
    renderSeite();
    const liste = await zeile(/Trupp 1/);
    fireEvent.touchStart(liste, { touches: [{ identifier: 1, target: liste }] });
    await trifftEin(meldung(3));
    expect(gruppen()[0]).toBe('Neu 2: Trupp 1');
    // Solange er liegt, taucht nichts unter ihm auf.
    expect(screen.queryByRole('button', { name: /neue Meldung/ })).toBeNull();
    fireEvent.touchEnd(liste, { touches: [] });
    expect(gruppen()[0]).toBe('Neu 2: Trupp 1');
    await waitFor(() => expect(gruppen()[0]).toBe('Neu 2: Trupp 1, Trupp 3'));
  });

  it('hält auch gleich nach dem Rollen, aber nicht länger als 2 s', async () => {
    renderSeite();
    await zeile(/Trupp 1/);
    fireEvent.scroll(document);
    await trifftEin(meldung(3));
    expect(gruppen()[0]).toBe('Neu 2: Trupp 1');
    await waitFor(() => expect(gruppen()[0]).toBe('Neu 2: Trupp 1, Trupp 3'), { timeout: 3000 });
  });

  it('lässt „Alle … verwerfen“ aus, was niemand sieht', async () => {
    stand.vorschlaege = [vorschlag(1), vorschlag(2)];
    renderSeite();
    await ziele(/Funktext 1/);
    await screen.findByRole('button', { name: 'Alle 2 von „Brücke Nord“ verwerfen' });
    stand.vorschlaege = [...stand.vorschlaege, vorschlag(3)];
    await act(() => stand.client.invalidateQueries());
    await zeile(/^1 neuer Eingang$/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Diese 2 von „Brücke Nord“ verwerfen' }),
    );
    expect(await screen.findByText('2 Eingänge von „Brücke Nord“ verwerfen?')).toBeVisible();
  });

  it('sind Eingänge, die erst jetzt geladen sind, nicht neu, warten aber auch', async () => {
    stand.vorschlaege = [vorschlag(1)];
    stand.stoerung = { vorschlaege: 500 };
    renderSeite();
    await waitFor(() => expect(document.body).toHaveTextContent('Eingänge: nicht geladen'));
    await ziele(/Trupp 1/);
    stand.stoerung = {};
    await act(() => stand.client.invalidateQueries());
    await zeile(/^1 weiterer Eingang$/);
    weg();
    await zeile(/Funktext 1/);
    expect(screen.queryByRole('button', { name: /Eingang$/ })).toBeNull();
  });

  it('gilt in der Sicht „Lage“ genauso', async () => {
    stand.lagemeldungen = [lageVon(meldung(1))];
    renderSeite('lagemeldungen');
    await ziele(/Trupp 1/);
    stand.lagemeldungen = [...stand.lagemeldungen, lageVon(meldung(3)), lageVon(meldung(4))];
    await act(() => stand.client.invalidateQueries());
    await zeile(/^2 neue Lagemeldungen$/);
    expect(gruppen()).toEqual(['Noch einarbeiten 3: Trupp 1']);
    // Eine steht da: Für sie genügt die Akte.
    expect(screen.queryByRole('button', { name: 'Bis hier eingearbeitet' })).toBeNull();
    weg();
    expect(gruppen()).toEqual(['Noch einarbeiten 3: Trupp 1, Trupp 3, Trupp 4']);
  });
});

describe('ohne zu zielen', () => {
  it('steht Neues gleich da; außerhalb des Bilds nennt es die Zeile, bis es im Bild war', async () => {
    const bild = legeUnterDasBild();
    renderSeite();
    await zeile(/Trupp 1/);
    await trifftEin(meldung(3), meldung(4));
    await waitFor(() => expect(gruppen()[0]).toBe('Neu 3: Trupp 1, Trupp 3, Trupp 4'));
    await zeile(/^2 neue Meldungen$/);
    bild.mockReturnValue(new DOMRect(0, 200, 300, 60));
    fireEvent(window, new Event('resize'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /neue Meldung/ })).toBeNull());
  });

  it('zählt nicht als neu, was dieselbe Person erfasst hat, auch wenn es erst jetzt gesendet wurde', async () => {
    legeUnterDasBild();
    renderSeite();
    await zeile(/Trupp 1/);
    await trifftEin(meldung(3, { erfasst_von_id: 1 }), meldung(4));
    await waitFor(() => expect(gruppen()[0]).toBe('Neu 3: Trupp 1, Trupp 3, Trupp 4'));
    await zeile(/^1 neue Meldung$/);
  });

  it('zählt es auch in der Sicht „Lage“ nicht', async () => {
    legeUnterDasBild();
    stand.lagemeldungen = [lageVon(meldung(1))];
    renderSeite('lagemeldungen');
    await zeile(/Trupp 1/);
    stand.lagemeldungen = [
      ...stand.lagemeldungen,
      lageVon(meldung(3, { erfasst_von_id: 1 })),
      lageVon(meldung(4)),
    ];
    await act(() => stand.client.invalidateQueries());
    await waitFor(() =>
      expect(gruppen()).toEqual(['Noch einarbeiten 3: Trupp 1, Trupp 3, Trupp 4']),
    );
    await zeile(/^1 neue Lagemeldung$/);
  });

  it('liest es einmal vor, nicht je Meldung', async () => {
    legeUnterDasBild();
    renderSeite();
    await zeile(/Trupp 1/);
    const ansage = document.querySelector('.ll-listenseite-neues [role="status"]')!;
    const gesagt: string[] = [];
    new MutationObserver(() => gesagt.push(ansage.textContent ?? '')).observe(ansage, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    await trifftEin(meldung(3));
    await trifftEin(meldung(4));
    await trifftEin(meldung(5));
    await waitFor(() => expect(gesagt).toEqual(['3 neue Meldungen']), { timeout: 3500 });
  });
});

describe('„erledigt“ nachladen', () => {
  const viele = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      meldung(i + 1, erledigt(`${10 + Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}`)),
    );
  const zeilen = () => [...document.querySelectorAll('.ll-zeilen-zeile')].map((z) => z.id);
  const aeltere = () => screen.findByRole('button', { name: 'Ältere laden' });

  it('zeigt keine zweimal, auch wenn sie sich zwischen den Seiten verschob', async () => {
    stand.meldungen = viele(130);
    renderSeite('meldungen?frage=erledigt');
    await zeile(/Trupp 130/);
    stand.meldungen = stand.meldungen.map((m) =>
      m.id === 129 ? { ...m, erledigt_at: '2026-01-01 10:05:30' } : m,
    );
    await userEvent.click(await aeltere());
    await waitFor(() => expect(zeilen()).toContain('meldung-1'));
    expect(new Set(zeilen()).size).toBe(zeilen().length);
    expect(zeilen()).toHaveLength(130);
  });

  it('hält höchstens fünf Seiten und führt zu den neuesten zurück', async () => {
    stand.meldungen = viele(580);
    renderSeite('meldungen?frage=erledigt');
    await zeile(/Trupp 580/);
    for (let n = 2; n <= 6; n++) {
      // Der Riegel: Die Taste steht nach dem Laden gleich wieder da.
      await new Promise((r) => setTimeout(r, 450));
      await userEvent.click(await aeltere());
      await waitFor(
        () => expect(zeilen().pop()).toBe(`meldung-${Math.max(1, 580 - n * 100 + 1)}`),
        // 500 Zeilen brauchen in jsdom ihre Zeit.
        { timeout: 10_000 },
      );
    }
    expect(zeilen()[0]).toBe('meldung-480');
    await userEvent.click(screen.getByRole('button', { name: 'Zu den neuesten' }));
    await waitFor(() => expect(zeilen()[0]).toBe('meldung-580'), { timeout: 10_000 });
    expect(zeilen()).toHaveLength(100);
    expect(screen.queryByRole('button', { name: 'Zu den neuesten' })).toBeNull();
  }, 60_000);
});

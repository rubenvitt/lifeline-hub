import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { LESEN } from '../../test/rechte';
import { akte, gruppen, ort, quittung, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import { auftrag, befehl, ENTWURF } from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => setzeUngewoehnlichSperre(0));

const [NORD, SUED] = befehl(1).verteiler;
const zeile = (ziel: string) =>
  waitFor(() => {
    const e = document.getElementById(ziel);
    expect(e).not.toBeNull();
    return e!.closest('li')!;
  });
/** Ohne die, die nur in den Spalten der breiten Liste stehen (`Spaltenschritt.test.tsx`). */
const tasten = async (ziel: string) =>
  [...(await zeile(ziel)).querySelectorAll('.ll-zeilen-neben:not([data-nur-spalten]) button')].map(
    (b) => b.textContent,
  );

describe('Befehl in der Liste', () => {
  it('steht in denselben Gruppen, sagt Art und Fassung und bei wem die Quittung fehlt', async () => {
    stand.auftraege = [auftrag(1)];
    stand.befehle = [befehl(6, { version: 2 }), befehl(7, ENTWURF)];
    renderSeite();
    await waitFor(() =>
      expect(gruppen()).toEqual(['Quittung fehlt 2: auftrag-1, befehl-6', 'Entwürfe 1: befehl-7']),
    );
    const sechs = await zeile('befehl-6');
    expect(sechs).toHaveTextContent('Einsatzbefehl, Fassung 2');
    expect(sechs).toHaveTextContent('Quittung fehlt, Nord und Süd');
    expect(await zeile('befehl-7')).toHaveTextContent('Einsatzbefehl, Fassung 1');
  });

  it('trägt die Quittung ein, wenn genau einer fehlt, sonst führt die Zeile in die Akte', async () => {
    stand.befehle = [
      befehl(6),
      befehl(7, { verteiler: [{ ...NORD, quittiert_at: '2026-01-01 10:04:00' }, SUED] }),
    ];
    renderSeite();
    await waitFor(async () =>
      expect(await tasten('befehl-7')).toEqual(['Quittung eintragen an Befehl „Befehl 7“']),
    );
    expect(await tasten('befehl-6')).toEqual([]);
    await userEvent.click(
      within(await zeile('befehl-7')).getByRole('button', { name: /^Quittung eintragen/ }),
    );
    await waitFor(() => expect(quittung()).toContain('Befehl „Befehl 7“, Süd quittiert'));
    expect(stand.schritte).toEqual(['quittiereBefehl 7/2']);
    expect(ort()).toBe('auftraege');
  });

  it('ein Doppeltipp trifft nicht die Zeile, die nachrückt', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    stand.auftraege = [];
    stand.befehle = [befehl(6, { verteiler: [NORD] }), befehl(7, { verteiler: [NORD] })];
    renderSeite();
    await waitFor(async () => expect(await tasten('befehl-6')).toHaveLength(1));
    await userEvent.click(
      within(await zeile('befehl-6')).getByRole('button', { name: /^Quittung eintragen/ }),
    );
    await waitFor(() => expect(quittung()).toContain('Befehl „Befehl 6“'));
    act(() =>
      (document.querySelector('#befehl-7 ~ .ll-zeilen-neben button') as HTMLElement).click(),
    );
    act(() => document.getElementById('befehl-7')!.click());
    await act(() => new Promise((r) => setTimeout(r, 150)));
    expect(stand.schritte).toEqual(['quittiereBefehl 6/1']);
    expect(ort()).toBe('auftraege');
  });

  it('eine Ablehnung steht im Rahmen und in der Akte', async () => {
    stand.befehle = [befehl(6, { verteiler: [NORD] })];
    stand.ablehnung = { quittiereBefehl: 'Störung am Server' };
    renderSeite();
    await userEvent.click(
      await within(await zeile('befehl-6')).findByRole('button', { name: /^Quittung/ }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Befehl „Befehl 6“, Nord nicht quittiert: Störung am Server',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));
    const a = await akte('Befehl, Fassung 1');
    expect(await within(a).findByRole('alert')).toHaveTextContent('Störung am Server');
  });

  it('ein Entwurf führt mit einem Griff auf die Vollseite, seine Zeile in die Akte', async () => {
    stand.befehle = [befehl(7, ENTWURF)];
    renderSeite();
    await userEvent.click(
      await within(await zeile('befehl-7')).findByRole('button', { name: /^Bearbeiten/ }),
    );
    expect(ort()).toBe('auftraege/befehle/7');
    act(() => stand.geh('/einsaetze/7/auftraege'));
    await userEvent.click(await screen.findByRole('button', { name: /Befehl 7.*Fassung 1/ }));
    await akte('Befehl, Fassung 1');
  });

  it('ohne Schreibrecht fehlen die Tasten', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: LESEN };
    stand.befehle = [befehl(6, { verteiler: [NORD] }), befehl(7, ENTWURF)];
    renderSeite();
    await zeile('befehl-7');
    expect(await tasten('befehl-6')).toEqual([]);
    expect(await tasten('befehl-7')).toEqual([]);
  });

  it('die Suche trifft Aufträge und Befehle', async () => {
    stand.auftraege = [auftrag(1, { auftrag_text: 'Deich sichern' }), auftrag(2)];
    stand.befehle = [befehl(6, { titel: 'Deich Nacht' }), befehl(7)];
    renderSeite('auftraege?q=deich');
    await waitFor(() => expect(gruppen()).toEqual(['Quittung fehlt 2: auftrag-1, befehl-6']));
  });
});

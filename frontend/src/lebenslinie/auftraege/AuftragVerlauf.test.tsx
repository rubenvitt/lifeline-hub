import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Auftrag } from '../../api/types';
import { akte, fuss, quittung, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import { ABGENOMMEN, AUFGEHOBEN, auftrag, LAEUFT, VOLLZOGEN } from './auftragFixture';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const open = async (teil: Partial<Auftrag>) => {
  stand.auftraege = [auftrag(1, teil)];
  renderSeite('auftraege?auftrag=1');
  const a = await akte('Auftrag 1');
  await waitFor(() => expect(a.querySelector('.ll-akte-fuss')).not.toBeNull());
  return within(a).findByRole('list', { name: 'Verlauf' });
};
const IN_ARBEIT = {
  ...LAEUFT,
  bearbeitungsstatus: 'in_arbeit',
  in_arbeit_at: '2026-01-01 10:20:00',
} as const;

describe('Verlauf', () => {
  it.each([
    ['die Abnahme', ABGENOMMEN, 'Abgenommen', 'undoAbnahme 1'],
    ['den Vollzug', { ...VOLLZOGEN, vollzugsmeldung: 'x' }, 'Vollzogen', 'undoVollzug 1'],
    ['die Bearbeitung', IN_ARBEIT, 'In Arbeit', 'undoBeginn 1'],
  ])('nimmt %s dauerhaft zurück, nur am letzten Schritt', async (_, teil, was, schritt) => {
    const verlauf = await open(teil);
    const taste = await within(verlauf).findByRole('button', { name: 'Zurücknehmen' });
    expect(taste.closest('li')).toHaveTextContent(was);
    await userEvent.click(taste);
    await waitFor(() => expect(stand.schritte).toEqual([schritt]));
    await waitFor(() => expect(quittung()).toContain('Zurückgenommen: Auftrag 1'));
  });

  it('sagt beim Vollzug danach, dass der Text weg ist', async () => {
    const verlauf = await open({ ...VOLLZOGEN, vollzugsmeldung: 'Deich hält' });
    await userEvent.click(await within(verlauf).findByRole('button', { name: 'Zurücknehmen' }));
    await waitFor(() =>
      expect(quittung()).toContain('Der Vollzugstext ist weg, der Eintrag im Tagebuch bleibt.'),
    );
  });

  it('nennt je Zeile dieselbe Taste nur einmal, solange sie oben steht', async () => {
    const verlauf = await open(VOLLZOGEN);
    await userEvent.click(
      [...document.querySelectorAll<HTMLElement>('.ll-akte-fuss button')].find(
        (b) => b.textContent === 'Abnehmen',
      )!,
    );
    await waitFor(() => expect(fuss()).toEqual(['Mehr']));
    const a = verlauf.closest<HTMLElement>('.ll-akte')!;
    expect(within(a).getAllByRole('button', { name: 'Zurücknehmen' })).toHaveLength(1);
  });

  it('bietet an einem aufgehobenen nichts an', async () => {
    const verlauf = await open(AUFGEHOBEN);
    expect(verlauf).toHaveTextContent('Aufgehoben, M. Beispiel');
    expect(within(verlauf).queryByRole('button')).toBeNull();
  });
});

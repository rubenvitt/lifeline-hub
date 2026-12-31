import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Zeilen } from './Zeilen';

beforeAll(() => applyLebenslinieCss('Zeilen'));

const gruppe = (key: string, titel: string, ...nummern: number[]) => ({
  key,
  titel,
  zahl: nummern.length,
  zeilen: nummern.map((nr) => ({ key: nr, id: `z-${nr}`, inhalt: <span>Zeile {nr}</span> })),
});
const ZWEI = [gruppe('zuerst', 'Zuerst', 1, 2), gruppe('neu', 'Neu', 3)];

function renderZeilen(props: Partial<Parameters<typeof Zeilen<number>>[0]> = {}, hand?: 'hand') {
  const onWahl = vi.fn();
  const ui = (mehr: typeof props) => (
    <LebenslinieWurzel hand={hand}>
      <button type="button">davor</button>
      <Zeilen<number> gruppen={ZWEI} aktiv={null} onWahl={onWahl} {...props} {...mehr} />
      <button type="button">danach</button>
    </LebenslinieWurzel>
  );
  const { rerender } = render(ui({}));
  return { onWahl, rerender: (mehr: typeof props) => rerender(ui(mehr)) };
}
const zeile = (nr: number) => screen.getByRole('button', { name: `Zeile ${nr}` });

describe('Zeilen', () => {
  it('stellt die Zeilen unter ihre Gruppe mit deren Zahl', () => {
    renderZeilen({ unten: <p>Ältere</p> });
    const neu = screen.getByRole('region', { name: 'Neu 1' });
    expect(within(neu).getByRole('heading', { name: 'Neu 1' })).toBeVisible();
    expect(within(neu).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('region', { name: 'Zuerst 2' })).toBeVisible();
    expect(screen.getByText('Ältere')).toBeVisible();
  });

  it('schreibt eine unbekannte Zahl als Strich', () => {
    renderZeilen({ gruppen: [{ ...ZWEI[1], zahl: null }] });
    expect(screen.getByRole('heading', { name: 'Neu —' })).toBeVisible();
  });

  it('was für eine Gruppe gilt, steht in ihr, auch wenn sie keine Zeile hat', () => {
    renderZeilen({
      gruppen: [{ ...gruppe('zuerst', 'Zuerst'), unten: <p>nicht geladen</p> }, ZWEI[1]],
    });
    expect(
      within(screen.getByRole('region', { name: 'Zuerst 0' })).getByText('nicht geladen'),
    ).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Neu 1' })).queryByText('nicht geladen'),
    ).toBeNull();
  });

  it('meldet Druck, Enter und Leertaste und trägt die Kennung der Zeile', async () => {
    const { onWahl } = renderZeilen();
    await userEvent.click(zeile(2));
    zeile(3).focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(onWahl.mock.calls).toEqual([[2], [3], [3]]);
    expect(zeile(2)).toHaveAttribute('id', 'z-2');
  });

  it('kennzeichnet nur die offene Zeile', () => {
    renderZeilen({ aktiv: 2 });
    expect(zeile(2)).toHaveAttribute('aria-current', 'true');
    expect(zeile(1)).not.toHaveAttribute('aria-current');
  });

  it('ist ein Halt für Tab, zuerst an der offenen Zeile, Pfeile gehen über die Gruppen', async () => {
    const { onWahl } = renderZeilen({ aktiv: 2 });
    screen.getByRole('button', { name: 'davor' }).focus();
    await userEvent.tab();
    expect(zeile(2)).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(zeile(3)).toHaveFocus();
    // Am Ende bleibt der Fokus stehen: In einer langen Liste spränge das Bild sonst nach oben.
    await userEvent.keyboard('{ArrowDown}');
    expect(zeile(3)).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(zeile(1)).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(zeile(1)).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(zeile(3)).toHaveFocus();
    expect(onWahl).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'danach' })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(zeile(2)).toHaveFocus();
  });

  it('lässt Pfeile mit Alt, Strg oder Cmd dem Browser', async () => {
    renderZeilen();
    zeile(1).focus();
    await userEvent.keyboard('{Alt>}{ArrowDown}{/Alt}{Control>}{End}{/Control}');
    expect(zeile(1)).toHaveFocus();
  });

  it('behält den Fokus, wenn die Zeile in eine andere Gruppe wandert', () => {
    const { rerender } = renderZeilen();
    zeile(3).focus();
    rerender({ gruppen: [gruppe('zuerst', 'Zuerst', 1, 2), gruppe('arbeit', 'In Arbeit', 3)] });
    expect(zeile(3)).toHaveFocus();
  });

  it('bleibt mit Tab erreichbar, wenn die Zeile mit dem Fokus verschwindet', () => {
    const { rerender } = renderZeilen();
    zeile(3).focus();
    rerender({ gruppen: [gruppe('zuerst', 'Zuerst', 1, 2)] });
    expect(zeile(1)).toHaveAttribute('tabindex', '0');
  });

  it.each([
    ['maus', '36px'],
    ['hand', '48px'],
    ['handschuh', '72px'],
  ] as const)('ist mit %s als Ganzes mindestens %s hoch', (hand, hoehe) => {
    render(
      <LebenslinieWurzel hand={hand}>
        <Zeilen<number> gruppen={ZWEI} aktiv={null} onWahl={() => {}} />
      </LebenslinieWurzel>,
    );
    expect(getComputedStyle(zeile(1)).minHeight).toBe(hoehe);
    expect(getComputedStyle(zeile(1)).width).toBe('100%');
  });

  it('nennt seine Spalten und stellt die Taste in ihre', () => {
    const [erste, zweite] = ZWEI[0].zeilen;
    renderZeilen({
      spalten: ['Ding', 'Begonnen', 'Fertig'],
      gruppen: [
        {
          ...ZWEI[0],
          zeilen: [
            { ...erste, neben: <button>Beenden</button>, spalte: 2 },
            { ...zweite, neben: <button>Nur dort</button>, spalte: 1, isNurInSpalte: true },
          ],
        },
      ],
    });
    // Vorgelesen wird jeder Wert mit seinem Namen in der Zeile.
    const kopf = screen.getByText('Begonnen').parentElement!;
    expect(kopf).toHaveAttribute('aria-hidden', 'true');
    expect(kopf).not.toBeVisible();
    const neben = screen.getByRole('button', { name: 'Beenden' }).parentElement!;
    expect(neben.parentElement!.style.getPropertyValue('--ll-spalte-nr')).toBe('3');
    expect(neben).toBeVisible();
    expect(screen.getByText('Nur dort')).not.toBeVisible();
  });

  it('eine Taste neben der Zeile öffnet sie nicht, und die Pfeile gehen an ihr vorbei', async () => {
    const onWahl = vi.fn();
    const onNeben = vi.fn();
    const zeilen = (hasNeben: boolean) => (
      <Zeilen
        gruppen={[
          {
            key: 'zuerst',
            titel: 'Zuerst',
            zahl: 2,
            zeilen: [
              {
                key: 1,
                inhalt: 'eins',
                neben: hasNeben && <button onClick={onNeben}>Bestätigen</button>,
              },
              { key: 2, inhalt: 'zwei' },
            ],
          },
        ]}
        aktiv={null}
        onWahl={onWahl}
      />
    );
    const { rerender } = render(zeilen(true));
    const neben = screen.getByRole('button', { name: 'Bestätigen' });
    expect(neben.closest('.ll-zeilen-zeile')).toBeNull();
    await userEvent.click(neben);
    expect(onNeben).toHaveBeenCalledOnce();
    expect(onWahl).not.toHaveBeenCalled();
    await userEvent.keyboard('{ArrowDown}');
    expect(neben).toHaveFocus();
    // Ist getan, wozu sie da war, geht sie; der Fokus bleibt an ihrer Zeile.
    rerender(zeilen(false));
    expect(screen.getByRole('button', { name: 'eins' })).toHaveFocus();
  });
});

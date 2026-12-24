import { afterEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { Menue } from './Menue';

const drucken = vi.fn();
const aufloesen = vi.fn();
const probe = (
  <>
    <Menue
      punkte={[
        { text: 'Drucken', onWahl: drucken },
        { text: 'Auflösen', onWahl: aufloesen, gesperrt: 'Ohne Verbindung' },
        { text: 'Meldeblatt', onWahl: vi.fn() },
      ]}
    />
    <button type="button">danach</button>
  </>
);

const mehr = () => screen.getByRole('button', { name: 'Mehr' });
const punkt = (name: RegExp) => screen.getByRole('menuitem', { name });

afterEach(() => {
  vi.restoreAllMocks();
  drucken.mockClear();
  aufloesen.mockClear();
});

describe('Menue', () => {
  test('Klick öffnet, eine Wahl schließt und gibt den Fokus zurück', async () => {
    render(probe);
    expect(mehr()).toHaveAttribute('aria-haspopup', 'menu');
    expect(mehr()).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(mehr());
    expect(mehr()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Mehr' })).toBeVisible();
    expect(punkt(/Drucken/)).toHaveFocus();
    drucken.mockImplementationOnce(() => expect(mehr()).toHaveFocus());
    await userEvent.click(punkt(/Drucken/));
    expect(drucken).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(mehr()).toHaveFocus();
  });

  test('Tastatur: Pfeile laufen um, Pos1 und Ende springen, ein Buchstabe sucht', async () => {
    render(probe);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowUp}');
    expect(punkt(/Meldeblatt/)).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(punkt(/Drucken/)).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(punkt(/Meldeblatt/)).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(punkt(/Drucken/)).toHaveFocus();
    await userEvent.keyboard('m');
    expect(punkt(/Meldeblatt/)).toHaveFocus();
    await userEvent.keyboard('{Escape}{ArrowDown}');
    expect(punkt(/Drucken/)).toHaveFocus();
  });

  test('Esc schließt nur das Menü, Tab schließt und geht weiter', async () => {
    const aussen = vi.fn();
    render(<div onKeyDown={(e) => e.key === 'Escape' && aussen()}>{probe}</div>);
    await userEvent.click(mehr());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(mehr()).toHaveFocus();
    expect(aussen).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'danach' })).toHaveFocus();
  });

  test('ein gesperrter Punkt nennt den Grund, ist erreichbar und tut nichts', async () => {
    render(probe);
    await userEvent.click(mehr());
    await userEvent.keyboard('{ArrowDown}');
    expect(punkt(/Auflösen/)).toHaveFocus();
    expect(punkt(/Auflösen/)).toHaveAttribute('aria-disabled', 'true');
    expect(punkt(/Auflösen/)).toHaveTextContent('Ohne Verbindung');
    await userEvent.keyboard('{Enter}');
    expect(aufloesen).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeVisible();
  });

  test('ein Klick daneben schließt', async () => {
    render(probe);
    await userEvent.click(mehr());
    await userEvent.click(screen.getByRole('button', { name: 'danach' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  test('Doppelklick und gehaltenes Enter öffnen nur', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    render(probe);
    await userEvent.dblClick(mehr());
    expect(punkt(/Drucken/)).toHaveFocus();
    await userEvent.keyboard('{Enter>3/}');
    expect(drucken).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeVisible();
  });
});

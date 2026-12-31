import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EtbBaustein } from '../../api/types';
import { SchreibBausteine } from './SchreibBausteine';

const bausteine: EtbBaustein[] = [
  { id: 1, label: 'Lage unverändert', typ: 'lage', inhalt: 'Lage unverändert.', sortier: 1 },
  { id: 2, label: 'Kräfte frei', typ: 'meldung', inhalt: 'Kräfte frei.', sortier: 2 },
];
const taste = () => screen.getByRole('button', { name: 'Textbaustein' });

describe('SchreibBausteine', () => {
  it('klappt auf, die Wahl setzt ein und klappt zu', async () => {
    const onWahl = vi.fn();
    render(<SchreibBausteine bausteine={bausteine} isFehler={false} onWahl={onWahl} />);
    expect(screen.queryByRole('group')).toBeNull();
    await userEvent.click(taste());
    await userEvent.click(screen.getByRole('button', { name: 'Kräfte frei' }));
    expect(onWahl).toHaveBeenCalledExactlyOnceWith(bausteine[1]);
    expect(taste()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('group')).toBeNull();
  });

  it.each([
    [[], false, 'Keine Textbausteine angelegt'],
    [undefined, false, 'Wird geladen'],
    [undefined, true, 'Textbausteine nicht geladen'],
  ])('ohne Bausteine steht da, warum (%#)', async (liste, isFehler, satz) => {
    render(<SchreibBausteine bausteine={liste} isFehler={isFehler} onWahl={() => undefined} />);
    await userEvent.click(taste());
    expect(screen.getByRole('group')).toHaveTextContent(satz);
  });
});

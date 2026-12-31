import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SchreibDateien } from './SchreibDateien';

type Dateien = Parameters<typeof SchreibDateien>[0]['dateien'];
const datei = (name: string) => new File(['abc'], name, { lastModified: 1 });

function renderDateien(over: Partial<Dateien> = {}) {
  const dateien: Dateien = {
    liste: [],
    isErlaubt: true,
    grund: null,
    choose: vi.fn(),
    add: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    fehlen: [],
    halt: null,
    omit: vi.fn(),
    ...over,
  };
  render(
    <SchreibDateien
      dateien={dateien}
      taste={() => undefined}
      onFocus={() => undefined}
      onBlur={() => undefined}
    />,
  );
  return dateien;
}
const wahl = () => screen.getByRole('button', { name: 'Datei wählen' });

describe('SchreibDateien', () => {
  it('die Taste öffnet die Auswahl', async () => {
    const dateien = renderDateien();
    await userEvent.click(wahl());
    expect(dateien.choose).toHaveBeenCalledOnce();
  });

  it('gesperrt steht der Grund an der Taste, und sie öffnet nichts; Entfernen geht weiter', async () => {
    const dateien = renderDateien({
      isErlaubt: false,
      grund: 'Braucht Netz',
      liste: [datei('a.jpg'), datei('b.jpg')],
    });
    await userEvent.click(wahl());
    expect(dateien.choose).not.toHaveBeenCalled();
    expect(wahl()).toHaveAccessibleDescription('Braucht Netz');
    await userEvent.click(screen.getByRole('button', { name: 'Entfernen b.jpg' }));
    expect(dateien.remove).toHaveBeenCalledWith(1);
    expect(wahl()).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Alle entfernen' }));
    expect(dateien.clear).toHaveBeenCalledOnce();
  });

  it('was sich nicht nehmen ließ, steht daneben, ohne die Wahl zu sperren', () => {
    renderDateien({ grund: 'gross.jpg ist zu groß (25 MiB erlaubt)', liste: [datei('a.jpg')] });
    expect(screen.getByRole('status')).toHaveTextContent('gross.jpg ist zu groß (25 MiB erlaubt)');
    expect(wahl()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByRole('button', { name: 'Alle entfernen' })).toBeNull();
  });
});

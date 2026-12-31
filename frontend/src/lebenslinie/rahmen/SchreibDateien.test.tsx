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
const eingabe = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

describe('SchreibDateien', () => {
  it('die Taste öffnet die Auswahl, mehrere auf einmal gehen in einem Zug hinein', async () => {
    const dateien = renderDateien();
    const click = vi.spyOn(eingabe(), 'click');
    await userEvent.click(wahl());
    expect(click).toHaveBeenCalledOnce();
    await userEvent.upload(eingabe(), [datei('a.jpg'), datei('b.jpg')]);
    expect(vi.mocked(dateien.add).mock.calls[0][0]).toEqual([
      expect.objectContaining({ name: 'a.jpg' }),
      expect.objectContaining({ name: 'b.jpg' }),
    ]);
    // Sonst ließe sich dieselbe nach dem Entfernen nicht wieder wählen.
    expect(eingabe().value).toBe('');
  });

  it('gesperrt steht der Grund an der Taste, und sie öffnet nichts; Entfernen geht weiter', async () => {
    const dateien = renderDateien({
      isErlaubt: false,
      grund: 'Braucht Netz',
      liste: [datei('a.jpg'), datei('b.jpg')],
    });
    const click = vi.spyOn(eingabe(), 'click');
    await userEvent.click(wahl());
    expect(click).not.toHaveBeenCalled();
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

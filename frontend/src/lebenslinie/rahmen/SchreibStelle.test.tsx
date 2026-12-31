import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { SchreibStelle } from './SchreibStelle';

type Stelle = Parameters<typeof SchreibStelle>[0]['stelle'];

function renderStelle(over: Partial<Stelle> = {}) {
  const stelle: Stelle = {
    wert: 'ELW 1',
    isGeaendert: false,
    isOffen: false,
    anAbweichend: null,
    gesperrt: null,
    laeuft: false,
    fehler: null,
    change: vi.fn(),
    reset: vi.fn(),
    save: vi.fn(() => Promise.resolve(true)),
    ...over,
  };
  const onUebernommen = vi.fn();
  const onTaste = vi.fn();
  render(
    <div onKeyDown={onTaste}>
      <SchreibStelle
        stelle={stelle}
        vorschlaege="namen"
        onUebernommen={onUebernommen}
        feld={{
          ref: () => undefined,
          className: 'll-feld-eingabe',
          autoComplete: 'off',
          'aria-invalid': undefined,
          'aria-describedby': undefined,
          onFocus: () => undefined,
          onBlur: () => undefined,
        }}
      />
    </div>,
  );
  return { stelle, onUebernommen, onTaste, feld: screen.getByLabelText('Eigene Stelle') };
}
const uebernehmen = () => screen.queryByRole('button', { name: 'Übernehmen' });

describe('SchreibStelle', () => {
  it('Enter gehört ihr: unverändert geht es weiter, geändert übernimmt es, nie trägt es ein', async () => {
    const fest = renderStelle();
    expect(uebernehmen()).toBeNull();
    fireEvent.keyDown(fest.feld, { key: 'Enter' });
    expect(fest.onUebernommen).toHaveBeenCalledOnce();
    expect(fest.stelle.save).not.toHaveBeenCalled();
    expect(fest.onTaste).not.toHaveBeenCalled();
  });

  it('erst wenn sie gilt, geht es im Text weiter', async () => {
    const { stelle, onUebernommen, feld } = renderStelle({
      wert: 'ELW 2',
      isOffen: true,
      isGeaendert: true,
      save: vi.fn(() => Promise.resolve(false)),
    });
    fireEvent.keyDown(feld, { key: 'Enter', repeat: true });
    expect(stelle.save).not.toHaveBeenCalled();
    await userEvent.type(feld, '{Enter}');
    await userEvent.click(uebernehmen()!);
    expect(stelle.save).toHaveBeenCalledTimes(2);
    expect(onUebernommen).not.toHaveBeenCalled();
  });

  it('Esc nimmt nur Getipptes zurück; sonst schließt es, was außen steht', () => {
    const offen = renderStelle({ isOffen: true, isGeaendert: true });
    fireEvent.keyDown(offen.feld, { key: 'Escape' });
    expect(offen.stelle.reset).toHaveBeenCalledOnce();
    expect(offen.onTaste).not.toHaveBeenCalled();
  });

  it('ohne Netz ist sie zu lesen, nicht zu ändern', () => {
    const { feld } = renderStelle({ gesperrt: 'Braucht Netz', isOffen: true });
    expect(feld).toHaveAttribute('readonly');
    expect(feld).toHaveAccessibleDescription('Braucht Netz');
    expect(uebernehmen()).toBeNull();
  });
});

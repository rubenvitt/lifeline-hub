import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useBlattTasten } from './useBlattTasten';

const onSchliessen = vi.fn();
beforeEach(() => onSchliessen.mockClear());

function Probe() {
  const blatt = useRef<HTMLDivElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  useBlattTasten(blatt, knopf, onSchliessen);
  return (
    <>
      <button ref={knopf}>Knopf</button>
      <button>Nachbar</button>
      <div ref={blatt}>
        <button>Im Blatt</button>
        <button>Ende</button>
      </div>
      <button>Seite</button>
      {createPortal(
        <div role="dialog">
          <button>Fenster 1</button>
          <button>Fenster 2</button>
        </div>,
        document.body,
      )}
    </>
  );
}
const focus = (name: string) => screen.getByRole('button', { name }).focus();

describe('Tasten am offenen Blatt', () => {
  it('Tab führt vom Knopf ins Blatt und zurück, auch an Nachbarn vorbei; Tab hinaus schließt', async () => {
    render(<Probe />);
    focus('Knopf');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Im Blatt' })).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Knopf' })).toHaveFocus();
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Ende' })).toHaveFocus();
    expect(onSchliessen).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Seite' })).toHaveFocus();
    expect(onSchliessen).toHaveBeenCalledOnce();
  });

  it('Tab in einem Fenster darüber lässt das Blatt offen', async () => {
    render(<Probe />);
    focus('Fenster 1');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Fenster 2' })).toHaveFocus();
    expect(onSchliessen).not.toHaveBeenCalled();
  });

  it('nach einem Druck mit dem Finger zählt ein früheres Tab nicht mehr', async () => {
    render(<Probe />);
    focus('Im Blatt');
    // Ein Tab ohne neues Ziel (letztes Element, Browserleiste) lässt die Marke sonst stehen.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Fenster 1' }));
    expect(onSchliessen).not.toHaveBeenCalled();
  });
});

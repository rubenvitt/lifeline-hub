import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RAHMEN_OBEN_VAR } from '../../components/rahmenOben';
import { nextWeg, useWeichen, WEG_VAR } from './useWeichen';

describe('nextWeg', () => {
  it.each([
    ['nach unten rückt sie um denselben Weg hinter den Kopf', 0, 0, 30, 30],
    ['höchstens um ihre Höhe', 40, 100, 400, 52],
    ['nach oben kommt sie um denselben Weg wieder', 52, 400, 380, 32],
    ['höchstens ganz', 10, 400, 100, 0],
    ['ohne Weg bleibt sie', 25, 300, 300, 25],
  ])('%s', (_, weg, von, nach, soll) => {
    expect(nextWeg({ weg, von, nach, hoehe: 52 })).toBe(soll);
  });
});

function Zeile({ aktiv = true, isStatt = false }) {
  const zeile = useRef<HTMLDivElement>(null);
  useWeichen(zeile, aktiv, isStatt);
  return (
    <>
      <button>Kopf</button>
      <div ref={zeile} data-testid="zeile">
        <button>Titel</button>
      </div>
      <button>Inhalt</button>
    </>
  );
}

const zeile = () => screen.getByTestId('zeile');
const root = () => document.documentElement.style;
const rolle = (y: number) =>
  act(() => {
    window.scrollY = y;
    window.dispatchEvent(new Event('scroll'));
  });

describe('useWeichen', () => {
  beforeEach(() => {
    window.scrollY = 0;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(52);
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.scrollY = 0;
  });

  it('weicht beim Rollen nach unten und kommt beim Rollen nach oben wieder', () => {
    render(<Zeile />);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 0px)');
    rolle(30);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 30px)');
    rolle(900);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
    rolle(880);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 32px)');
  });

  it('was unter ihr klebt, hängt an ihrem sichtbaren Teil; der Fokusabstand rechnet sie immer ganz', () => {
    const { unmount } = render(<Zeile />);
    rolle(900);
    expect([root().getPropertyValue(RAHMEN_OBEN_VAR), root().getPropertyValue(WEG_VAR)]).toEqual([
      '0px',
      '52px',
    ]);
    rolle(880);
    expect([root().getPropertyValue(RAHMEN_OBEN_VAR), root().getPropertyValue(WEG_VAR)]).toEqual([
      '20px',
      '32px',
    ]);
    unmount();
    expect([root().getPropertyValue(RAHMEN_OBEN_VAR), root().getPropertyValue(WEG_VAR)]).toEqual([
      '0px',
      '',
    ]);
  });

  it('mit der Tastatur erreicht, steht sie ganz da und bleibt, solange der Fokus in ihr steht', async () => {
    render(<Zeile />);
    rolle(900);
    screen.getByRole('button', { name: 'Kopf' }).focus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Titel' })).toHaveFocus();
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 0px)');
    rolle(960);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 0px)');
    await userEvent.tab();
    rolle(1100);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
  });

  it('ein Nachfedern am Ende der Seite holt sie nicht hervor', () => {
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800);
    render(<Zeile />);
    rolle(4200);
    rolle(4260);
    rolle(4200);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
  });

  it('steht eine Akte statt der Liste, legt sie sich nicht über deren Kopf und steht danach wie vorher', () => {
    const { rerender } = render(<Zeile />);
    rolle(900);
    rolle(880);
    rerender(<Zeile isStatt />);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
    // Sie kommt dort auch nicht hervor: Der Kopf der Akte gilt sonst als verdeckt, und das Fenster rollt.
    expect(root().getPropertyValue(WEG_VAR)).toBe('0px');
    rolle(300);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
    window.scrollY = 880;
    rerender(<Zeile />);
    rolle(880);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 32px)');
  });

  it('am Tablet und am Rechner rollt sie mit wie bisher', () => {
    render(<Zeile aktiv={false} />);
    rolle(900);
    expect(zeile().style.top).toBe('');
    expect(root().getPropertyValue(WEG_VAR)).toBe('');
  });
});

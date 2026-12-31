import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RAHMEN_OBEN_VAR, useRahmenOben } from '../../components/rahmenOben';
import { nextWeg, SICHT_VAR, useWeichen, WEG_VAR } from './useWeichen';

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

function Zeile({ aktiv = true, isStatt = false, hasHinweis = false }) {
  const zeile = useRef<HTMLDivElement>(null);
  useWeichen(zeile, aktiv, isStatt, hasHinweis);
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

  it('bleibt ganz da, solange ein Hinweis in ihr steht, und weicht danach erst beim nächsten Rollen', () => {
    const { rerender } = render(<Zeile />);
    rolle(900);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
    rerender(<Zeile hasHinweis />);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 0px)');
    rolle(1500);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 0px)');
    rerender(<Zeile />);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 0px)');
    rolle(1600);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
    // Unter einer Akte bleibt sie weg.
    rerender(<Zeile hasHinweis isStatt />);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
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

  const hoehen = () =>
    [RAHMEN_OBEN_VAR, SICHT_VAR, WEG_VAR].map((name) => root().getPropertyValue(name));

  it('was unter ihr klebt, steht unter ihr, solange etwas von ihr zu sehen ist; der Fokusabstand rechnet sie immer ganz', () => {
    const { unmount } = render(<Zeile />);
    rolle(30);
    expect(hoehen()).toEqual(['52px', '52px', '0px']);
    rolle(900);
    expect(hoehen()).toEqual(['0px', '0px', '52px']);
    rolle(880);
    expect(hoehen()).toEqual(['52px', '52px', '0px']);
    unmount();
    expect(hoehen()).toEqual(['0px', '', '']);
  });

  it('meldet nur, wenn sie ganz weg ist oder wieder vorkommt, nicht je Rollschritt', () => {
    let gezeichnet = 0;
    const Leser = () => {
      useRahmenOben();
      gezeichnet += 1;
      return null;
    };
    render(
      <>
        <Zeile />
        <Leser />
      </>,
    );
    const start = gezeichnet;
    const setProperty = vi.spyOn(root(), 'setProperty');
    for (const y of [10, 20, 30, 40, 50]) rolle(y);
    expect([gezeichnet - start, setProperty.mock.calls.length]).toEqual([0, 0]);
    for (const y of [60, 70, 80]) rolle(y);
    expect(gezeichnet - start).toBe(1);
    for (const y of [70, 60, 50]) rolle(y);
    expect(gezeichnet - start).toBe(2);
  });

  it('verschiebt der Browser den Rollstand, weil darüber etwas wächst, bleibt sie, wie sie ist', () => {
    const beobachtet = new Map<Element, () => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly melde: () => void;
        constructor(melde: () => void) {
          this.melde = melde;
        }
        observe(e: Element) {
          beobachtet.set(e, this.melde);
        }
        disconnect() {}
      },
    );
    render(<Zeile />);
    rolle(900);
    rolle(880);
    // Erst rechnet der Browser den Rollstand nach, dann melden sich die Beobachter, dann das Rollen.
    const verschiebe = (y: number) => {
      window.scrollY = y;
      act(() => beobachtet.get(zeile().parentElement!)?.());
      rolle(y);
    };
    verschiebe(1180);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 32px)');
    verschiebe(1000);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 32px)');
    rolle(1010);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 42px)');
    vi.unstubAllGlobals();
  });

  it('auch wenn das Rollen vor den Beobachtern ankommt: Er rollt genau um so viel, wie die Seite wuchs', () => {
    const seite = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000);
    render(<Zeile />);
    rolle(900);
    seite.mockReturnValue(4900);
    rolle(800);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 52px)');
    rolle(780);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 32px)');
    // Wächst sie anderswo, etwa im Zeilenfenster einer langen Tabelle, zählt das Rollen.
    seite.mockReturnValue(4937);
    rolle(770);
    expect(zeile().style.top).toBe('calc(var(--lfh-kopf-oben, 0px) - 22px)');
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

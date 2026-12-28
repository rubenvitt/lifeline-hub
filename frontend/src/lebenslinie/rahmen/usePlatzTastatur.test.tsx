import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePlatzTastatur } from './usePlatzTastatur';

let vv: EventTarget & { height: number; offsetTop: number; scale: number };
const rollt = vi.fn();
const scrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  vv = Object.assign(new EventTarget(), { height: innerHeight, offsetTop: 0, scale: 1 });
  vi.stubGlobal('visualViewport', vv);
  Element.prototype.scrollIntoView = rollt;
  rollt.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  Element.prototype.scrollIntoView = scrollIntoView;
});

function Platz({ aktiv = true }: { aktiv?: boolean }) {
  const bahn = useRef<HTMLDivElement>(null);
  usePlatzTastatur(bahn, aktiv);
  return (
    <div ref={bahn} data-testid="bahn">
      <div className="ll-feld">
        <input aria-label="Text" />
      </div>
      <input type="checkbox" aria-label="Haken" />
      <button type="button">Speichern</button>
    </div>
  );
}

const show = (verdeckt: number, ereignis = 'resize') =>
  act(() => {
    vv.height = innerHeight - verdeckt;
    vv.dispatchEvent(new Event(ereignis));
  });
const versatz = () => screen.getByTestId('bahn').style.getPropertyValue('--ll-platz-tastatur');
const focus = (e: HTMLElement) => act(() => e.focus());
const text = () => screen.getByRole('textbox', { name: 'Text' });

describe('Der Platz über der Bildschirmtastatur', () => {
  it('endet über ihr, solange jemand tippt, und zeigt das Feld', () => {
    render(<Platz />);
    focus(text());
    expect(rollt).not.toHaveBeenCalled();
    show(300);
    expect(versatz()).toBe('300px');
    expect(screen.getByTestId('bahn')).toHaveAttribute('data-tastatur');
    expect(rollt).toHaveBeenCalledOnce();
    // Wer danach selbst rollt, wird nicht zurückgeholt.
    show(300, 'scroll');
    expect(rollt).toHaveBeenCalledOnce();
    show(0);
    expect(versatz()).toBe('0px');
    expect(screen.getByTestId('bahn')).not.toHaveAttribute('data-tastatur');
  });

  it('wächst nicht ohne Textfeld: Eine Taste mit Fokus rückt nicht, bis die Tastatur fort ist', () => {
    render(<Platz />);
    focus(screen.getByRole('checkbox'));
    show(300);
    expect(versatz()).toBe('0px');
    focus(text());
    expect(versatz()).toBe('300px');
    focus(screen.getByRole('button', { name: 'Speichern' }));
    expect(versatz()).toBe('300px');
    show(120);
    expect(versatz()).toBe('120px');
    show(300);
    expect(versatz()).toBe('120px');
  });

  it('meldet, wenn über ihr zu wenig Höhe bleibt, und nimmt es zurück', () => {
    render(<Platz />);
    focus(text());
    show(innerHeight - 379);
    expect(screen.getByTestId('bahn')).toHaveAttribute('data-tastatur', 'eng');
    show(innerHeight - 380);
    expect(screen.getByTestId('bahn')).toHaveAttribute('data-tastatur', '');
  });

  it('zählt eine mit zwei Fingern vergrößerte Seite nicht als Tastatur', () => {
    render(<Platz />);
    focus(text());
    vv.scale = 2;
    show(400);
    expect(versatz()).toBe('0px');
  });

  it('holt das Feld nicht zurück, wenn jemand bei offener Tastatur rollt und der Ausschnitt wandert', () => {
    render(<Platz />);
    focus(text());
    show(300);
    expect(rollt).toHaveBeenCalledOnce();
    // iOS verschiebt den sichtbaren Ausschnitt, bis zum Anschlag: Nichts ist dann mehr verdeckt.
    for (const offsetTop of [40, 120, 300, 180, 0]) {
      vv.offsetTop = offsetTop;
      show(300, 'scroll');
      expect(versatz()).toBe(`${300 - offsetTop}px`);
      expect(screen.getByTestId('bahn')).toHaveAttribute('data-tastatur');
    }
    expect(rollt).toHaveBeenCalledOnce();
    // Eine höhere Tastatur (Vorschläge) verdeckt wirklich mehr.
    show(340);
    expect(rollt).toHaveBeenCalledTimes(2);
  });

  describe('verkleinert das System das Fenster selbst (Android)', () => {
    const { innerWidth: breite, innerHeight: hoehe } = window;
    const setFenster = (b: number, h: number) =>
      act(() => {
        Object.assign(window, { innerWidth: b, innerHeight: h });
        vv.height = h;
        window.dispatchEvent(new Event('resize'));
      });
    beforeEach(() => setFenster(360, 640));
    afterEach(() => setFenster(breite, hoehe));
    const bahn = () => screen.getByTestId('bahn');

    it('weicht der Kopf nach der Höhe, die bleibt, ohne Versatz, bis das Fenster wieder wächst', () => {
      render(<Platz />);
      focus(text());
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      setFenster(360, 340);
      expect(versatz()).toBe('0px');
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      expect(rollt).toHaveBeenCalledOnce();
      focus(screen.getByRole('button', { name: 'Speichern' }));
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      setFenster(360, 640);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      setFenster(360, 340);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
    });

    it('auch wenn die Akte erst über der Tastatur aufgeht', () => {
      setFenster(360, 340);
      render(<Platz />);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      focus(text());
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
    });

    it('bleibt genug Höhe, weicht nur die Lage', () => {
      setFenster(390, 844);
      render(<Platz />);
      focus(text());
      setFenster(390, 508);
      expect(bahn()).toHaveAttribute('data-tastatur', '');
    });

    it('gilt nicht für die Adresszeile und nicht für ein niedriges Fenster quer', () => {
      render(<Platz />);
      focus(text());
      setFenster(360, 584);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      // Gedreht: 390 px hoch ist es auch ohne Tastatur, und „zurück“ bleibt.
      setFenster(844, 390);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      setFenster(844, 200);
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
    });
  });

  it('räumt auf, sobald der Platz zu ist', () => {
    const { rerender } = render(<Platz />);
    focus(text());
    show(300);
    rerender(<Platz aktiv={false} />);
    expect(versatz()).toBe('');
    expect(screen.getByTestId('bahn')).not.toHaveAttribute('data-tastatur');
  });
});

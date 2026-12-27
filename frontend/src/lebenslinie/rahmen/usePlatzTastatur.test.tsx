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
    show(innerHeight - 329);
    expect(screen.getByTestId('bahn')).toHaveAttribute('data-tastatur', 'eng');
    show(innerHeight - 330);
    expect(screen.getByTestId('bahn')).toHaveAttribute('data-tastatur', '');
  });

  it('zählt eine mit zwei Fingern vergrößerte Seite nicht als Tastatur', () => {
    render(<Platz />);
    focus(text());
    vv.scale = 2;
    show(400);
    expect(versatz()).toBe('0px');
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

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createZielen, type Zielen } from './zielen';

let zielen: Zielen;
let liste: HTMLElement;
let end: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML =
    '<p>daneben</p><div class="ll-zeilen-liste"><li><button class="ll-zeilen-zeile" id="meldung-1">Trupp 1</button></li></div>';
  liste = document.querySelector<HTMLElement>('.ll-zeilen-liste')!;
  zielen = createZielen();
  end = zielen.start(() => liste);
});
afterEach(() => {
  end();
  vi.useRealTimers();
});

const zeiger = (art: string, x: number, wo: Element = document.getElementById('meldung-1')!) =>
  wo.dispatchEvent(new PointerEvent(art, { bubbles: true, clientX: x, clientY: 200 }));

describe('ruhender Mauszeiger', () => {
  it('zielt nach 10 s ohne Bewegung nicht mehr, auch wenn er auf der Zeile liegt', () => {
    const melde = vi.fn();
    zielen.subscribe(melde);
    zeiger('pointermove', 50);
    vi.advanceTimersByTime(9_900);
    expect(zielen.isZielend()).toBe(true);
    expect(zielen.getGriff()).toBe('meldung-1');
    melde.mockClear();
    vi.advanceTimersByTime(100);
    expect(zielen.isZielend()).toBe(false);
    expect(zielen.getGriff()).toBeNull();
    expect(melde).toHaveBeenCalled();
  });

  it('zielt weiter, solange er sich bewegt, und wieder mit der nächsten Bewegung', () => {
    for (let x = 0; x < 5; x++) {
      zeiger('pointermove', x);
      vi.advanceTimersByTime(6_000);
    }
    expect(zielen.isZielend()).toBe(true);
    vi.advanceTimersByTime(10_000);
    expect(zielen.isZielend()).toBe(false);
    zeiger('pointermove', 50);
    expect(zielen.isZielend()).toBe(true);
    expect(zielen.getGriff()).toBe('meldung-1');
  });

  it('beginnt nicht von selbst neu, wenn sich die Liste unter ihm verschiebt', () => {
    zeiger('pointermove', 50);
    vi.advanceTimersByTime(10_000);
    // Manche Browser melden dann eine Bewegung auf der Stelle.
    zeiger('pointerover', 50);
    zeiger('pointermove', 50);
    expect(zielen.isZielend()).toBe(false);
  });

  it('hält nicht länger an, wenn der Zeiger inzwischen daneben steht', () => {
    zeiger('pointermove', 50);
    zeiger('pointermove', 50, document.querySelector('p')!);
    expect(zielen.isZielend()).toBe(false);
    vi.advanceTimersByTime(10_000);
    expect(zielen.isZielend()).toBe(false);
  });
});

it('ein ruhender Finger zielt, bis er loslässt, und die Tastatur, bis sie weg ist', () => {
  const finger = (art: string, touches: unknown[]) => {
    const e = new Event(art, { bubbles: true });
    Object.assign(e, { touches });
    document.getElementById('meldung-1')!.dispatchEvent(e);
  };
  finger('touchstart', [{}]);
  vi.advanceTimersByTime(60_000);
  expect(zielen.isZielend()).toBe(true);
  finger('touchend', []);
  vi.advanceTimersByTime(500);
  expect(zielen.isZielend()).toBe(false);

  const zeile = document.getElementById('meldung-1')!;
  zeile.focus();
  zeile.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }));
  vi.advanceTimersByTime(60_000);
  expect(zielen.isZielend()).toBe(true);
});

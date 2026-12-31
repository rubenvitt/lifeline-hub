import { fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDateiwahlOffen, openDateiwahl } from './dateiwahl';

const felder = () => [...document.querySelectorAll<HTMLInputElement>('input[type="file"]')];
const choose = (feld: HTMLInputElement, ...namen: string[]) => {
  Object.defineProperty(feld, 'files', { value: namen.map((n) => new File(['a'], n)) });
  fireEvent.change(feld);
};

afterEach(() => {
  fireEvent.pointerDown(document.body);
  for (const feld of felder()) feld.remove();
});

describe('Dateiwahl', () => {
  it('ist offen, bis gewählt ist, und liefert alle auf einmal', () => {
    const onWahl = vi.fn();
    const click = vi.spyOn(HTMLInputElement.prototype, 'click');
    openDateiwahl(onWahl);
    expect(click).toHaveBeenCalledOnce();
    expect(isDateiwahlOffen()).toBe(true);
    const [feld] = felder();
    expect([feld.multiple, feld.accept.includes('pdf')]).toEqual([true, true]);
    choose(feld, 'a.jpg', 'b.jpg');
    expect(onWahl.mock.calls[0][0].map((d: File) => d.name)).toEqual(['a.jpg', 'b.jpg']);
    expect(isDateiwahlOffen()).toBe(false);
    expect(felder()).toEqual([]);
  });

  it('endet auch abgebrochen', () => {
    const onWahl = vi.fn();
    openDateiwahl(onWahl);
    fireEvent(felder()[0], new Event('cancel', { bubbles: true }));
    expect(isDateiwahlOffen()).toBe(false);
    expect(onWahl).not.toHaveBeenCalled();
    expect(felder()).toEqual([]);
  });

  it.each([
    ['Druck', () => fireEvent.pointerDown(document.body)],
    ['Taste', () => fireEvent.keyDown(document.body, { key: 'a' })],
  ])(
    'ohne Meldung des Browsers endet sie mit dem nächsten %s, eine späte Wahl kommt an',
    (_, bediene) => {
      const onWahl = vi.fn();
      openDateiwahl(onWahl);
      const [feld] = felder();
      bediene();
      expect(isDateiwahlOffen()).toBe(false);
      choose(feld, 'a.jpg');
      expect(onWahl).toHaveBeenCalledOnce();
    },
  );

  it('eine zweite Wahl lässt kein altes Feld stehen', () => {
    openDateiwahl(vi.fn());
    fireEvent.pointerDown(document.body);
    openDateiwahl(vi.fn());
    expect(felder()).toHaveLength(1);
    expect(isDateiwahlOffen()).toBe(true);
  });
});

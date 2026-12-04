import { afterEach, describe, expect, it } from 'vitest';
import { installiereEnterBleibt } from './enterBleibt';

/** jsdom kennt keine Standardwirkung von Enter; geprüft wird, ob das `keypress` sie verliert. */
function taste(ziel: Element, typ: 'keydown' | 'keypress' | 'keyup', key = 'Enter') {
  const e = new KeyboardEvent(typ, { key, bubbles: true, cancelable: true });
  ziel.dispatchEvent(e);
  return e;
}

describe('Ein Enter wirkt nur dort, wo es gedrückt wurde (LLH-2439)', () => {
  let abbauen: () => void = () => {};
  afterEach(() => {
    abbauen();
    document.body.innerHTML = '';
  });

  function aufbau() {
    document.body.innerHTML = '<button id="menue">Menü</button><input id="feld" />';
    abbauen = installiereEnterBleibt();
    return {
      menue: document.getElementById('menue')!,
      feld: document.getElementById('feld') as HTMLInputElement,
    };
  }

  it('wechselt der Fokus zwischen keydown und keypress, verliert das keypress seine Wirkung', () => {
    const { menue, feld } = aufbau();
    menue.focus();
    taste(menue, 'keydown');
    feld.focus(); // der Dialog setzt den Fokus in sein erstes Feld
    expect(taste(feld, 'keypress').defaultPrevented).toBe(true);
    taste(feld, 'keyup');
  });

  it('das nächste Enter im neuen Feld wirkt wie immer', () => {
    const { menue, feld } = aufbau();
    menue.focus();
    taste(menue, 'keydown');
    feld.focus();
    taste(feld, 'keypress');
    taste(feld, 'keyup');

    taste(feld, 'keydown');
    expect(taste(feld, 'keypress').defaultPrevented).toBe(false);
  });

  it('bleibt der Fokus stehen, wirkt Enter wie immer', () => {
    const { feld } = aufbau();
    feld.focus();
    taste(feld, 'keydown');
    expect(taste(feld, 'keypress').defaultPrevented).toBe(false);
  });

  it('andere Tasten bleiben unberührt', () => {
    const { menue, feld } = aufbau();
    menue.focus();
    taste(menue, 'keydown', 'a');
    feld.focus();
    expect(taste(feld, 'keypress', 'a').defaultPrevented).toBe(false);
  });
});

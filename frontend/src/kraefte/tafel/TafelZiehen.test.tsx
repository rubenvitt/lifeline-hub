import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { TafelZiehen, useZiehbar } from './TafelZiehen';
import type { ZiehDaten } from './umgliedernKern';

/**
 * LLH-2682: Die Tafel gab dnd-kit nur bei `aktiv` einen Sensor, sonst eine leere Liste. dnd-kit
 * hängt die Sensoren als Abhängigkeitsliste an einen `useEffect`; wechselte `aktiv` (Tablet-Form
 * ↔ volle Form, `ziehbar` nach dem Laden), meldete React „The final argument passed to useEffect
 * changed size between renders“. Die Liste bleibt jetzt gleich lang, ob gezogen werden darf,
 * sagen die Ziehbaren selbst (`disabled`).
 */

const KARTE: ZiehDaten = { art: 'karte', eid: 7, name: 'SEG Betreuung', von: null };

function Griff() {
  const { ref, griff } = useZiehbar(KARTE);
  return (
    <div ref={ref} {...griff}>
      SEG Betreuung
    </div>
  );
}

function Aufbau({ aktiv, onLaeuft }: { aktiv: boolean; onLaeuft: (l: boolean) => void }) {
  return (
    <TafelZiehen aktiv={aktiv} fahrzeugZiele={false} onZug={() => {}} onLaeuft={onLaeuft}>
      <Griff />
    </TafelZiehen>
  );
}

const maus = { isPrimary: true, button: 0, pointerId: 1, pointerType: 'mouse' };

function fasse(art: string = 'mouse') {
  fireEvent.pointerDown(screen.getByText('SEG Betreuung'), {
    ...maus,
    pointerType: art,
    clientX: 0,
    clientY: 0,
  });
}
function bewege(x: number) {
  act(() => {
    fireEvent.pointerMove(document, { ...maus, clientX: x, clientY: 0 });
  });
}
function lasseLos(x: number) {
  act(() => {
    fireEvent.pointerUp(document, { ...maus, clientX: x, clientY: 0 });
  });
}

let fehler: MockInstance<typeof console.error>;
beforeEach(() => {
  fehler = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  fehler.mockRestore();
});

const groessenMeldung = () =>
  fehler.mock.calls.filter((args) => String(args[0]).includes('changed size between renders'));

describe('TafelZiehen (LLH-2682)', () => {
  it('meldet beim Wechsel von aktiv keine geänderte Abhängigkeitsliste', () => {
    const { rerender } = render(<Aufbau aktiv={false} onLaeuft={() => {}} />);
    rerender(<Aufbau aktiv onLaeuft={() => {}} />);
    rerender(<Aufbau aktiv={false} onLaeuft={() => {}} />);
    rerender(<Aufbau aktiv onLaeuft={() => {}} />);
    expect(groessenMeldung()).toEqual([]);
  });

  it('zieht nach dem Einschalten mit der Maus erst ab 5 px', () => {
    const onLaeuft = vi.fn();
    const { rerender } = render(<Aufbau aktiv={false} onLaeuft={onLaeuft} />);
    rerender(<Aufbau aktiv onLaeuft={onLaeuft} />);

    fasse();
    bewege(3);
    expect(onLaeuft).not.toHaveBeenCalled();
    bewege(40);
    expect(onLaeuft).toHaveBeenCalledWith(true, KARTE);
    lasseLos(40);
    expect(onLaeuft).toHaveBeenLastCalledWith(false);
  });

  it('zieht nach dem Ausschalten nicht mehr', () => {
    const onLaeuft = vi.fn();
    const { rerender } = render(<Aufbau aktiv onLaeuft={onLaeuft} />);
    rerender(<Aufbau aktiv={false} onLaeuft={onLaeuft} />);

    fasse();
    bewege(40);
    lasseLos(40);
    expect(onLaeuft).not.toHaveBeenCalled();
  });

  it('lässt den Finger rollen, statt zu ziehen', () => {
    const onLaeuft = vi.fn();
    render(<Aufbau aktiv onLaeuft={onLaeuft} />);

    fasse('touch');
    bewege(40);
    lasseLos(40);
    expect(onLaeuft).not.toHaveBeenCalled();
  });
});

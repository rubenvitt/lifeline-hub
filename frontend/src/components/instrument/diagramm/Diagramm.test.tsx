import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Diagramm, { ablesungsText } from './Diagramm';
import { bandAn } from './ablesung';

const WERTE = [3, 5, 2, 8];

function Probe() {
  return (
    <Diagramm
      aussage="Vier Stunden, höchstens 8"
      hoehe={100}
      ersatzBreite={400}
      anzahl={WERTE.length}
      stelleAn={(x, _y, f) => bandAn(x, f.breite, WERTE.length)}
      anker={(i, f) => ({ x: (i + 0.5) * (f.breite / WERTE.length), y: 50 })}
      ablesung={(i) => ({
        kopf: `${10 + i} Uhr`,
        wert: String(WERTE[i]),
        zeilen: [{ wort: 'Verletzung', wert: String(WERTE[i]), farbe: 'red' }],
      })}
    >
      {({ breite, aktiv }) => (
        <>
          <rect data-testid="feld" width={breite} height={100} />
          {aktiv != null && <rect data-testid="markierung" x={aktiv * 100} />}
        </>
      )}
    </Diagramm>
  );
}

const box = () => document.querySelector('[data-lfh="diagramm-ablesung"]');
const live = () => document.querySelector('[aria-live="polite"]')!.textContent;

function zeigerFlaeche(svg: Element) {
  vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 800,
    height: 200,
    right: 800,
    bottom: 200,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  } as DOMRect);
}

describe('<Diagramm>', () => {
  it('ist EIN Bild mit Aussage und EIN Tab-Stopp; die Zeichnung ist aria-hidden', () => {
    render(<Probe />);
    const svg = screen.getByRole('img', { name: 'Vier Stunden, höchstens 8' });
    expect(svg.tagName.toLowerCase()).toBe('svg');
    expect(svg.getAttribute('tabindex')).toBe('0');
    expect(svg.querySelector('g')!.getAttribute('aria-hidden')).toBe('true');
    // Ohne Messung (jsdom) zeichnet es in der Ersatzbreite, in Pixeln statt skaliert.
    expect(svg.getAttribute('width')).toBe('400');
    expect(svg.getAttribute('viewBox')).toBe('0 0 400 100');
  });

  it('der Rahmen zählt als Raster- oder Flex-Kind nicht mit der Breite seines Bilds (LLH-2561)', () => {
    render(<Probe />);
    // Ohne min-width: 0 hielte das <svg> der Ersatzbreite seine Spur offen: Der Rahmen maß die
    // eigene Startbreite, bestätigte sie, und die letzte Säule ragte ins Nachbarpaneel.
    const rahmen = screen.getByRole('img').parentElement!;
    expect(rahmen.style.minWidth).toBe('0px');
    expect(rahmen.style.width).toBe('100%');
  });

  it('der Zeiger liest ab (Maßstab aus der gezeigten Größe), die Box nennt Kopf, Wert und Zeilen', () => {
    render(<Probe />);
    const svg = screen.getByRole('img');
    // Absichtlich doppelt so breit wie gezeichnet: ein falscher Maßstab fiele auf.
    zeigerFlaeche(svg);
    fireEvent.pointerMove(svg, { clientX: 650, clientY: 100 });
    expect(box()).toHaveTextContent('13 Uhr8Verletzung8');
    expect(screen.getByTestId('markierung').getAttribute('x')).toBe('300');
    // Rechts der Mitte steht die Box links vom Zeiger.
    expect((box() as HTMLElement).style.right).not.toBe('');
    // Der Zeiger sagt nichts an.
    expect(live()).toBe('');
    fireEvent.pointerLeave(svg);
    expect(box()).toBeNull();
    expect(screen.queryByTestId('markierung')).toBeNull();
  });

  it('Pfeiltasten wandern, die live-Zeile sagt die Ablesung an, Esc beendet', () => {
    render(<Probe />);
    const svg = screen.getByRole('img');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(live()).toBe('13 Uhr: 8 · Verletzung 8');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(live()).toBe('12 Uhr: 2 · Verletzung 2');
    fireEvent.keyDown(svg, { key: 'Home' });
    expect(live()).toBe('10 Uhr: 3 · Verletzung 3');
    expect((box() as HTMLElement).style.left).not.toBe('');
    fireEvent.keyDown(svg, { key: 'Escape' });
    expect(box()).toBeNull();
    expect(live()).toBe('');
  });

  it('Verlassen des Fokus beendet die Ablesung', () => {
    render(<Probe />);
    const svg = screen.getByRole('img');
    fireEvent.keyDown(svg, { key: 'ArrowRight' });
    expect(box()).not.toBeNull();
    fireEvent.blur(svg);
    expect(box()).toBeNull();
  });

  it('andere Tasten gehören dem Browser', () => {
    render(<Probe />);
    const svg = screen.getByRole('img');
    const ereignis = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    svg.dispatchEvent(ereignis);
    expect(ereignis.defaultPrevented).toBe(false);
  });
});

describe('ablesungsText', () => {
  it('eigener Text vor Kopf, Wert und Zeilen', () => {
    expect(ablesungsText({ kopf: '14 Uhr', wert: '9' })).toBe('14 Uhr: 9');
    expect(ablesungsText({ kopf: '1405', text: '3,12 m um 1405' })).toBe('3,12 m um 1405');
  });
});

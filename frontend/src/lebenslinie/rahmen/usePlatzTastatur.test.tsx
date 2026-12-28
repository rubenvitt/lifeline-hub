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
      <input aria-label="Zeit" />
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
const zeit = () => screen.getByRole('textbox', { name: 'Zeit' });
const taste = () => screen.getByRole('button', { name: 'Speichern' });
/** Finger oder Maus drückt oder lässt los. */
const point = (art: 'pointerdown' | 'pointerup', ziel: HTMLElement) =>
  act(() => void ziel.dispatchEvent(new Event(art, { bubbles: true })));
/** Der Griff mit allem, was der Browser dabei meldet, ist vorbei. */
const settle = () => act(() => new Promise<void>((fertig) => void setTimeout(fertig, 5)));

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

  describe('ist das Fenster von sich aus niedrig', () => {
    const { innerWidth: breite, innerHeight: hoehe } = window;
    const setFenster = (b: number, h: number) =>
      act(() => {
        Object.assign(window, { innerWidth: b, innerHeight: h });
        vv.height = h;
        window.dispatchEvent(new Event('resize'));
      });
    afterEach(() => setFenster(breite, hoehe));
    const bahn = () => screen.getByTestId('bahn');
    /** Der Kopf des Rahmens steht darüber. */
    const setOben = (oben: number) =>
      vi
        .spyOn(bahn().firstElementChild!, 'getBoundingClientRect')
        .mockReturnValue({ top: oben } as DOMRect);

    it('steht der Kopf wieder da, sobald niemand mehr tippt (360×400, geteilter Bildschirm)', async () => {
      setFenster(360, 400);
      render(<Platz />);
      setOben(52);
      focus(text());
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      act(() => text().blur());
      await settle();
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      focus(text());
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
    });

    it('rückt nichts, solange der Finger auf der Taste liegt, danach steht der Kopf wieder da', async () => {
      setFenster(360, 400);
      render(<Platz />);
      setOben(52);
      focus(text());
      point('pointerdown', taste());
      focus(taste());
      await settle();
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      point('pointerup', taste());
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      await settle();
      expect(bahn()).not.toHaveAttribute('data-tastatur');
    });

    it('rückt auch nichts, wenn der Fokus erst nach dem Loslassen wandert, wie beim Antippen', async () => {
      setFenster(360, 400);
      render(<Platz />);
      setOben(52);
      focus(text());
      point('pointerdown', taste());
      point('pointerup', taste());
      focus(taste());
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      await settle();
      expect(bahn()).not.toHaveAttribute('data-tastatur');
    });

    it('flackert der Kopf nicht von Feld zu Feld, auch nicht über das Etikett', async () => {
      setFenster(360, 400);
      render(<Platz />);
      setOben(52);
      focus(text());
      const nimmtWeg = vi.spyOn(bahn(), 'removeAttribute');
      focus(zeit());
      await settle();
      // Ein Druck auf das Etikett nimmt dem Feld den Fokus und gibt ihn erst beim Loslassen weiter.
      point('pointerdown', bahn());
      act(() => zeit().blur());
      await settle();
      point('pointerup', bahn());
      focus(text());
      await settle();
      expect(nimmtWeg).not.toHaveBeenCalled();
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
    });

    it('schließt die Tastatur, steht der Kopf wieder da, auch mit dem Fokus im Feld (375×553, iOS)', async () => {
      setFenster(375, 553);
      render(<Platz />);
      setOben(180);
      focus(text());
      show(260);
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      show(0);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      // Danach zählt nur, was wirklich verdeckt: Das nächste Feld nimmt den Kopf nicht vorab weg.
      focus(zeit());
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      show(260);
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      // Eine Taste nimmt den Fokus: Bis die Tastatur fort ist, bleibt alles stehen.
      focus(taste());
      await settle();
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      show(0);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
    });

    it('ebenso, wenn das System dafür das Fenster verkleinert (360×400, Android)', () => {
      setFenster(360, 400);
      render(<Platz />);
      setOben(52);
      focus(text());
      setFenster(360, 200);
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      setFenster(360, 400);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      setFenster(360, 200);
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
    });

    it('zählt ein Fenster, das jemand ohne zu tippen verkleinert hat, nicht als Tastatur', async () => {
      setFenster(844, 700);
      render(<Platz />);
      setFenster(844, 390);
      focus(text());
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      // Während jemand tippt, sieht es aus wie die Tastatur, aber nur so lange.
      setFenster(844, 250);
      expect(bahn()).toHaveAttribute('data-tastatur', 'eng');
      act(() => text().blur());
      await settle();
      expect(bahn()).not.toHaveAttribute('data-tastatur');
    });

    it('merkt sich die volle Höhe, wenn die Tastatur für ein Feld daneben aufging', () => {
      setFenster(844, 390);
      render(
        <>
          <Platz />
          <input aria-label="Daneben" />
        </>,
      );
      focus(screen.getByRole('textbox', { name: 'Daneben' }));
      setFenster(844, 200);
      expect(bahn()).not.toHaveAttribute('data-tastatur');
      focus(text());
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

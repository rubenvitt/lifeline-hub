import { afterEach, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { Menue } from './Menue';

const drucken = vi.fn();
const aufloesen = vi.fn();
const probe = (
  <>
    <Menue
      punkte={[
        { text: 'Drucken', onWahl: drucken },
        { text: 'Auflösen', onWahl: aufloesen, gesperrt: 'Ohne Verbindung' },
        { text: 'Meldeblatt', onWahl: vi.fn() },
      ]}
    />
    <button type="button">danach</button>
  </>
);

const mehr = () => screen.getByRole('button', { name: 'Mehr' });
const punkt = (name: RegExp) => screen.getByRole('menuitem', { name });

afterEach(() => {
  vi.restoreAllMocks();
  drucken.mockClear();
  aufloesen.mockClear();
});

describe('Menue', () => {
  test('Klick öffnet, eine Wahl schließt und gibt den Fokus zurück', async () => {
    render(probe);
    expect(mehr()).toHaveAttribute('aria-haspopup', 'menu');
    expect(mehr()).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(mehr());
    expect(mehr()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Mehr' })).toBeVisible();
    expect(punkt(/Drucken/)).toHaveFocus();
    drucken.mockImplementationOnce(() => expect(mehr()).toHaveFocus());
    await userEvent.click(punkt(/Drucken/));
    expect(drucken).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(mehr()).toHaveFocus();
  });

  test('Tastatur: Pfeile laufen um, Pos1 und Ende springen, ein Buchstabe sucht', async () => {
    render(probe);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowUp}');
    expect(punkt(/Meldeblatt/)).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(punkt(/Drucken/)).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(punkt(/Meldeblatt/)).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(punkt(/Drucken/)).toHaveFocus();
    await userEvent.keyboard('m');
    expect(punkt(/Meldeblatt/)).toHaveFocus();
    await userEvent.keyboard('{Escape}{ArrowDown}');
    expect(punkt(/Drucken/)).toHaveFocus();
  });

  test('Esc schließt nur das Menü, Tab schließt und geht weiter', async () => {
    const aussen = vi.fn();
    render(<div onKeyDown={(e) => e.key === 'Escape' && aussen()}>{probe}</div>);
    await userEvent.click(mehr());
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(mehr()).toHaveFocus();
    expect(aussen).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'danach' })).toHaveFocus();
  });

  test('ein gesperrter Punkt nennt den Grund, ist erreichbar und tut nichts', async () => {
    render(probe);
    await userEvent.click(mehr());
    await userEvent.keyboard('{ArrowDown}');
    expect(punkt(/Auflösen/)).toHaveFocus();
    expect(punkt(/Auflösen/)).toHaveAttribute('aria-disabled', 'true');
    expect(punkt(/Auflösen/)).toHaveTextContent('Ohne Verbindung');
    await userEvent.keyboard('{Enter}');
    expect(aufloesen).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeVisible();
  });

  test('ein Klick daneben schließt', async () => {
    render(probe);
    await userEvent.click(mehr());
    await userEvent.click(screen.getByRole('button', { name: 'danach' }));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  test('Doppelklick und gehaltenes Enter öffnen nur', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    render(probe);
    await userEvent.dblClick(mehr());
    expect(punkt(/Drucken/)).toHaveFocus();
    await userEvent.keyboard('{Enter>3/}');
    expect(drucken).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeVisible();
  });

  describe('klappt zur Seite mit Platz', () => {
    /** Die Tafel ist 300 × 200 groß, das Menü 150 × 100. `x`, `y`: Lage der Taste (40 × 40) darin. */
    async function openAt(x: number, y: number, fenster = 1000, unten?: number) {
      // Mit Leiste ist sie doppelt so hoch: Sonst schnitte sie das Menü selbst ab.
      const hoch = unten === undefined ? 200 : 400;
      const kasten = (links: number, oben: number, breite: number, hoehe: number) =>
        new DOMRect(links, oben, breite, hoehe);
      vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(fenster);
      vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(fenster);
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: Element,
      ) {
        if (this.getAttribute('data-testid') === 'tafel') return kasten(100, 100, 300, hoch);
        if (this.className === 'll-rahmen-unten') return kasten(0, unten!, fenster, 100);
        if (this.getAttribute('role') === 'menu') return kasten(100 + x, 144 + y, 150, 100);
        return kasten(100 + x, 100 + y, 40, 40);
      });
      const { unmount } = render(
        <>
          <div data-testid="tafel" style={{ overflowX: 'auto', overflowY: 'auto' }}>
            <div>{probe}</div>
          </div>
          {unten !== undefined && <div className="ll-rahmen-unten" />}
        </>,
      );
      const tafel = screen.getByTestId('tafel');
      vi.spyOn(tafel, 'clientWidth', 'get').mockReturnValue(300);
      vi.spyOn(tafel, 'clientHeight', 'get').mockReturnValue(hoch);
      await userEvent.click(mehr());
      const menue = screen.getByRole('menu');
      const seiten = ['data-rechts', 'data-oben'].filter((s) => menue.hasAttribute(s));
      unmount();
      vi.restoreAllMocks();
      return seiten;
    }

    test('in der Fläche, die rollt, nicht im Fenster', async () => {
      expect(await openAt(0, 0)).toEqual([]);
      expect(await openAt(200, 0)).toEqual(['data-rechts']);
      expect(await openAt(0, 150)).toEqual(['data-oben']);
    });

    test('nicht hinter die Leisten, die unten im Rahmen kleben', async () => {
      expect(await openAt(0, 150, 1000, 390)).toEqual(['data-oben']);
      expect(await openAt(0, 150, 1000, 394)).toEqual([]);
    });

    test('das Fenster gilt weiter, wenn es enger ist', async () => {
      expect(await openAt(130, 0, 350)).toEqual(['data-rechts']);
    });

    test('ohne Platz auf der anderen Seite bleibt es, dort lässt sich hinrollen', async () => {
      expect(await openAt(200, 0, 340)).toEqual(['data-rechts']);
      expect(await openAt(0, 60)).toEqual([]);
      expect(await openAt(60, 0, 240)).toEqual([]);
    });
  });
});

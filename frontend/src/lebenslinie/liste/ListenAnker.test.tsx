import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ListenAnker } from './ListenAnker';
import type { Zielen } from './zielen';

// jsdom rechnet kein Layout: Alles steht hier unter jedem `data-hoch`, das vor ihm kommt. Im Browser
// prüft es `e2e/lebenslinie-liste.spec.ts`.

let gerollt = 0;
const hoeheVon = (e: Element) => Number(e.getAttribute('data-hoch') ?? 0);

beforeEach(() => {
  gerollt = 0;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const davor = [...document.querySelectorAll('[data-hoch]')]
      .filter((e) => e.compareDocumentPosition(this) === Node.DOCUMENT_POSITION_FOLLOWING)
      .reduce((summe, e) => summe + hoeheVon(e), 0);
    return new DOMRect(0, davor + (this.matches('li') ? 100 : 0) - gerollt, 300, 60);
  });
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => gerollt);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const zielen = {
  start: () => () => undefined,
  check: () => undefined,
  hasFinger: () => false,
  getStelle: () => document.querySelector('li'),
  rolle: (um: number) => {
    gerollt += um;
  },
} as unknown as Zielen;

const Seite = ({ zeile, hoch = 46, n = 1 }: { zeile: boolean; hoch?: number; n?: number }) => (
  <>
    {zeile && <p data-hoch={hoch}>Offline</p>}
    <main className="ll-seite-inhalt">
      <div data-lfh="filter" data-hoch={0} />
      <ListenAnker zielen={zielen} isZielend ansicht="">
        <ul className="ll-zeilen-liste">
          <li>Trupp {n}</li>
        </ul>
      </ListenAnker>
    </main>
  </>
);
const oben = () => document.querySelector('li')!.getBoundingClientRect().top;

describe('eine Zeile über der Liste', () => {
  it('geht, ohne dass die Liste neu zeichnet: Die Seite rollt vor dem nächsten Bild mit', async () => {
    const { container } = render(<Seite zeile={false} />);
    const zeile = document.createElement('p');
    zeile.dataset.hoch = '46';
    await act(async () => container.prepend(zeile));
    expect(gerollt).toBe(46);
    const vorher = oben();
    await act(async () => zeile.remove());
    expect(gerollt).toBe(0);
    expect(oben()).toBe(vorher);
  });

  it('bricht um, während die Liste neu zeichnet: Der Unterschied geht nicht verloren', () => {
    const { rerender } = render(<Seite zeile />);
    const vorher = oben();
    // Der Rahmen zeichnet zuerst; das meldet die Höhe der Seite erst ein Bild später.
    document.querySelector('p')!.setAttribute('data-hoch', '110');
    rerender(<Seite zeile hoch={110} n={2} />);
    expect(gerollt).toBe(64);
    expect(oben()).toBe(vorher);
  });

  it('bricht um: Die Seite rollt ein Bild später mit', () => {
    const melder: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(melde: () => void) {
          melder.push(melde);
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('requestAnimationFrame', (tu: () => void) => {
      tu();
      return 1;
    });
    render(<Seite zeile />);
    document.querySelector('p')!.setAttribute('data-hoch', '110');
    for (const melde of melder) melde();
    expect(gerollt).toBe(64);
  });
});

it('klappt über ihr in der Seite selbst etwas auf, etwa „Filter“, rollt nichts: Es stünde sonst unter dem Kopf', async () => {
  const { container } = render(<Seite zeile={false} />);
  document.querySelector('[data-lfh="filter"]')!.setAttribute('data-hoch', '58');
  await act(async () => container.append(document.createElement('i')));
  expect(gerollt).toBe(0);
});

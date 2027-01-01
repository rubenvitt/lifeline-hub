import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRahmenObenAnteil } from '../../components/rahmenOben';
import { SICHT_VAR, WEG_VAR } from '../rahmen/useWeichen';
import { useInsBild, zeigeEintrag } from './zeigeEintrag';

/*
 * jsdom legt nicht aus: Ein Fenster von 400 px, oben die Ortszeile mit 70 px, unten die Leiste mit 60 px.
 * Ob es im Browser stimmt, misst `e2e/lebenslinie-etb.spec.ts`.
 */
const ORT = 70;
const UNTEN = 340;
const ortszeile = Symbol('ort');
let rollen: ReturnType<typeof vi.fn>;

const setOrt = (isDa: boolean) => {
  const { style } = document.documentElement;
  style.setProperty(SICHT_VAR, isDa ? `${ORT}px` : '0px');
  style.setProperty(WEG_VAR, isDa ? '0px' : `${ORT}px`);
  setRahmenObenAnteil(ortszeile, isDa ? ORT : 0);
};

beforeEach(() => {
  vi.stubGlobal('innerHeight', 400);
  document.documentElement.style.setProperty('--lfh-rahmen-unten', '60px');
  setOrt(true);
  rollen = vi.fn();
  window.scrollBy = rollen as unknown as typeof window.scrollBy;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setRahmenObenAnteil(ortszeile, null);
  document.documentElement.removeAttribute('style');
});

const stelle = (el: HTMLElement, top: number, bottom: number) => {
  el.getBoundingClientRect = () => new DOMRect(0, top, 400, bottom - top);
  return el;
};
const eintrag = (top: number, bottom: number) => stelle(document.createElement('li'), top, bottom);
const gerolltUm = () => rollen.mock.calls.map(([o]) => (o as ScrollToOptions).top);

describe('ein Eintrag kommt ins Bild', () => {
  it('passt er hinein, rollt er so wenig wie nötig, nie weich', () => {
    zeigeEintrag(eintrag(200, 420));
    expect(rollen).toHaveBeenCalledExactlyOnceWith({ top: 80, behavior: 'instant' });
  });

  it('steht er ganz da, rollt nichts', () => {
    zeigeEintrag(eintrag(ORT, UNTEN));
    expect(rollen).not.toHaveBeenCalled();
  });

  it('ging er über dem Kopf zu, kommt er unter ihn, auch wenn beim Hochrollen die Ortszeile kommt', () => {
    zeigeEintrag(eintrag(-100, -40));
    setOrt(false);
    zeigeEintrag(eintrag(-100, -40));
    expect(gerolltUm()).toEqual([-170, -170]);
  });

  it('steht sein Ende da und sein Kopf nicht, kommt er nur so weit, dass das Ende stehen bleibt', () => {
    zeigeEintrag(eintrag(-20, 300));
    zeigeEintrag(eintrag(-20, UNTEN));
    expect(gerolltUm()).toEqual([-40]);
  });

  it('passt er nur ohne die Ortszeile, rollt er nach unten, und sie weicht', () => {
    zeigeEintrag(eintrag(150, 450));
    expect(gerolltUm()).toEqual([110]);
    expect(rollen).toHaveBeenCalledWith(expect.objectContaining({ behavior: 'instant' }));
  });

  it('ist er höher, liegt höchstens sein Kopf oben an', () => {
    zeigeEintrag(eintrag(150, 900));
    expect(gerolltUm()).toEqual([150]);
  });

  it('steht sein Kopf schon halb hinter der Ortszeile, gehen die Tasten vor', () => {
    zeigeEintrag(eintrag(65, 365));
    expect(gerolltUm()).toEqual([25]);
  });

  it('passt er auch ohne sie nicht, kommt der halb verdeckte Kopf', () => {
    zeigeEintrag(eintrag(65, 600));
    expect(gerolltUm()).toEqual([-5]);
  });

  it('deckt sie den Kopf erst nach dem Rollen, rollt er weiter, bis sie weg ist', () => {
    zeigeEintrag(eintrag(75, 355));
    expect(gerolltUm()).toEqual([ORT]);
  });

  it('liegt der Kopf schon darüber und das Ende darunter, kommt der Kopf', () => {
    setOrt(false);
    zeigeEintrag(eintrag(-20, 600));
    expect(gerolltUm()).toEqual([-90]);
  });
});

describe('eine Meldung nach einem Druck kommt ins Bild', () => {
  let druecke: () => void;
  const hinterDerLeiste = (el: HTMLElement | null) => void (el && stelle(el, 200, 400));
  function Probe({ meldung }: { meldung: string | null }) {
    const bild = useInsBild(meldung);
    druecke = bild.merkeDruck;
    return (
      <ul>
        <li data-zeile="1" ref={hinterDerLeiste}>
          <div ref={bild.ref}>
            <button type="button">Erneut senden</button>
            {meldung && <p role="alert">{meldung}</p>}
          </div>
        </li>
        <li data-zeile="2">
          <button type="button">daneben</button>
        </li>
      </ul>
    );
  }
  const show = () => {
    const { rerender } = render(<Probe meldung={null} />);
    return (meldung: string | null) => rerender(<Probe meldung={meldung} />);
  };

  it('samt der Zeile, zu der sie gehört', () => {
    const melde = show();
    act(() => druecke());
    melde('Wieder abgelehnt');
    expect(gerolltUm()).toEqual([60]);
  });

  it('ohne zurückzurollen, wenn der Kopf der Zeile schon oben hinaus ist', () => {
    const melde = show();
    const tasten = screen.getByRole('button', { name: 'Erneut senden' }).parentElement!;
    stelle(tasten.closest('li')!, -200, 380);
    stelle(tasten, 250, 380);
    act(() => druecke());
    melde('Wieder abgelehnt');
    expect(gerolltUm()).toEqual([40]);
  });

  it('nicht ohne Druck, etwa wenn sie beim Zurückkommen noch dasteht', () => {
    show()('Wieder abgelehnt');
    expect(rollen).not.toHaveBeenCalled();
  });

  it.each([
    ['rollt', () => fireEvent.wheel(screen.getByRole('button', { name: 'Erneut senden' }))],
    ['wischt', () => fireEvent.touchMove(screen.getByRole('button', { name: 'Erneut senden' }))],
    ['drückt', () => fireEvent.pointerDown(screen.getByRole('button', { name: 'daneben' }))],
    ['tippt', () => fireEvent.keyDown(screen.getByRole('button', { name: 'daneben' }))],
  ])('nicht, wenn die Person inzwischen woanders %s', (_, tu) => {
    const melde = show();
    act(() => druecke());
    tu();
    melde('Wieder abgelehnt');
    expect(rollen).not.toHaveBeenCalled();
  });

  it('auch nach einem zweiten Druck auf dieselbe Taste, und jede neue Meldung wieder', () => {
    const melde = show();
    act(() => druecke());
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Erneut senden' }));
    melde('Wieder abgelehnt');
    expect(rollen).toHaveBeenCalledTimes(1);
    act(() => druecke());
    melde(null);
    melde('Wieder abgelehnt');
    expect(rollen).toHaveBeenCalledTimes(2);
  });
});

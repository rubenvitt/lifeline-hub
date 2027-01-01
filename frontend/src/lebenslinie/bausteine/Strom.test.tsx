import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setRahmenObenAnteil } from '../../components/rahmenOben';
import { rollGedaechtnisRaeumen } from '../../routing/rollGedaechtnis';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { PlatzProvider } from '../rahmen/PlatzContext';
import { Strom, type StromProps } from './Strom';

/*
 * jsdom legt nicht aus. Hier steht jede Zeile 50 px hoch untereinander, das Fenster ist 300 px hoch,
 * `scrollTo`, `scrollBy` und `scrollIntoView` schreiben `y`. Ob es im Browser stimmt, misst
 * `e2e/lebenslinie-strom.spec.ts`.
 */
const ZEILE = 50;
const FENSTER = 300;
let y = 0;
/** Oberkante dessen, was der Rahmen über seine Leiste hinaus deckt. */
let blattOben: number | null = null;
/** So hoch steht die Leiste des Rahmens unter der Spalte; geht sie, wird die Seite kürzer. */
let leiste = 0;
/** So viel höher ist der letzte Eintrag, etwa weil er offen ist. */
let offenMehr = 0;

const alleZeilen = () => [...document.querySelectorAll<HTMLElement>('[data-zeile]')];
const letzteZeile = () => alleZeilen()[alleZeilen().length - 1];
const hoehe = () => alleZeilen().length * ZEILE + offenMehr;
const deckt = () =>
  parseFloat(document.documentElement.style.getPropertyValue('--ll-strom-verdeckt')) || 0;
const seitenhoehe = () => hoehe() + deckt() + leiste;
const klemme = (ziel: number) => Math.max(0, Math.min(ziel, Math.max(0, seitenhoehe() - FENSTER)));

beforeAll(() => applyLebenslinieCss('Strom', 'Taste'));
beforeEach(() => {
  y = 0;
  blattOben = null;
  leiste = 0;
  offenMehr = 0;
  Object.defineProperties(document.documentElement, {
    scrollHeight: { configurable: true, get: seitenhoehe },
    clientHeight: { configurable: true, get: () => FENSTER },
  });
  rollGedaechtnisRaeumen();
  vi.stubGlobal('innerHeight', FENSTER);
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  window.scrollTo = vi.fn((arg: ScrollToOptions | number, oben?: number) => {
    y = klemme(typeof arg === 'number' ? (oben ?? 0) : (arg.top ?? y));
  }) as typeof window.scrollTo;
  window.scrollBy = vi.fn((arg: ScrollToOptions) => {
    y = klemme(y + (arg.top ?? 0));
  }) as typeof window.scrollBy;
  Element.prototype.scrollIntoView = vi.fn(function (this: Element, arg?: ScrollIntoViewOptions) {
    const oben = alleZeilen().indexOf(this as HTMLElement) * ZEILE;
    if (arg?.block === 'start') y = klemme(oben);
    else if (arg?.block === 'center') y = klemme(oben - FENSTER / 2);
    else y = klemme(Math.min(Math.max(y, oben + ZEILE - FENSTER), oben));
  }) as typeof Element.prototype.scrollIntoView;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const kasten = (top: number, height: number) => new DOMRect(0, top, 400, height);
    if (this.classList.contains('ll-strom-spalte')) return kasten(-y, hoehe());
    if (this.classList.contains('ll-blatt-fuss') && blattOben !== null)
      return kasten(blattOben, FENSTER - blattOben);
    const nr = alleZeilen().indexOf(this as HTMLElement);
    const isLetzte = nr === alleZeilen().length - 1;
    return nr < 0 ? kasten(0, 0) : kasten(nr * ZEILE - y, ZEILE + (isLetzte ? offenMehr : 0));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  Reflect.deleteProperty(document.documentElement, 'scrollHeight');
  Reflect.deleteProperty(document.documentElement, 'clientHeight');
  document.documentElement.style.removeProperty('--lfh-rahmen-unten');
});

interface Eintrag {
  key: string;
  tag: string;
  isEigen?: boolean;
}
const eintrag = (nr: number, mehr: Partial<Eintrag> = {}): Eintrag => ({
  key: String(nr),
  tag: '30.12.2026',
  ...mehr,
});
const reihe = (von: number, bis: number) =>
  Array.from({ length: bis - von + 1 }, (_, i) => eintrag(von + i));

const keyVon = (e: Eintrag) => e.key;
const kopfVon = (e: Eintrag) => e.tag;
const ZWANZIG = reihe(1, 20);
const nichtsOffen = () => false;
const isEigen = (e: Eintrag) => e.isEigen === true;
const zeileVon = (e: Eintrag) => <span>Eintrag {e.key}</span>;
const offenVon = (e: Eintrag) => (
  <label>
    Notiz zu {e.key}
    <input />
  </label>
);

type Angaben = Partial<StromProps<Eintrag>>;

function show(start: Angaben = {}) {
  const onOeffnen = vi.fn();
  // Außerhalb der Seite: Wer sie verlässt und zurückkommt, findet dieselben Einträge vor.
  let props = start;
  let melde: (props: Angaben) => void = () => {};
  function Probe() {
    const [mehr, setMehr] = useState(props);
    melde = setMehr;
    return (
      <LebenslinieWurzel>
        <button type="button">davor</button>
        <PlatzProvider>
          <Strom<Eintrag>
            eintraege={ZWANZIG}
            keyVon={keyVon}
            kopfVon={kopfVon}
            zeile={zeileVon}
            offen={offenVon}
            isOffen={nichtsOffen}
            onOeffnen={onOeffnen}
            isEigen={isEigen}
            {...mehr}
          />
        </PlatzProvider>
      </LebenslinieWurzel>
    );
  }
  const router = createMemoryRouter(
    [
      { path: '/', element: <p>Übersicht</p> },
      { path: '/strom', element: <Probe /> },
      { path: '/auftrag', element: <p>Auftrag</p> },
    ],
    { initialEntries: ['/', '/strom'], initialIndex: 1 },
  );
  render(<RouterProvider router={router} />);
  return {
    onOeffnen,
    router,
    update: (mehr: Angaben) => {
      props = { ...props, ...mehr };
      act(() => melde(props));
    },
  };
}

const bild = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
const rolleVonHand = async (ziel: number) => {
  // Das erste Bild nach dem Öffnen gehört noch dem Startlauf.
  await bild();
  fireEvent.wheel(window);
  y = klemme(ziel);
  fireEvent.scroll(window);
  await bild();
};
const zeile = (nr: number) => screen.getByRole('button', { name: `Eintrag ${nr}` });
const queryZeile = (nr: number) => screen.queryByRole('button', { name: `Eintrag ${nr}` });
const neue = () => screen.queryByRole('button', { name: /neuen? zeigen$/ })?.textContent ?? null;
const ENDE = (zeilen: number) => zeilen * ZEILE - FENSTER;

describe('Strom: was dasteht', () => {
  it('zeigt Älteres oben, Neueres unten, je Tag eine Liste mit ihrem Kopf', () => {
    show({
      eintraege: [eintrag(1, { tag: '29.12.2026' }), eintrag(2, { tag: '29.12.2026' }), eintrag(3)],
    });
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual([
      '29.12.2026',
      '30.12.2026',
    ]);
    const gestern = screen.getByRole('region', { name: '29.12.2026' });
    expect(within(gestern).getAllByRole('listitem')).toHaveLength(2);
    expect(alleZeilen().map((z) => z.dataset.zeile)).toEqual(['1', '2', '3']);
  });

  it('Vorgemerktes steht nach dem letzten Eintrag, unter eigenem Kopf', () => {
    const zeileMitLage: StromProps<Eintrag>['zeile'] = (e, { isVorgemerkt }) =>
      isVorgemerkt ? `wartet auf Netz ${e.key}` : `Eintrag ${e.key}`;
    show({ vorgemerkt: [eintrag(99)], zeile: zeileMitLage });
    const unten = screen.getByRole('region', { name: 'Vorgemerkt' });
    expect(within(unten).getByRole('button', { name: 'wartet auf Netz 99' })).toBeVisible();
    expect(letzteZeile()).toContainElement(within(unten).getByRole('button'));
  });

  it('ein Druck öffnet an der Stelle, der offene Teil steht unter der Zeile', async () => {
    const { onOeffnen, update } = show();
    expect(zeile(20)).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(zeile(20));
    expect(onOeffnen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: '20' }));
    update({ isOffen: (e) => e.key === '20' });
    expect(zeile(20)).toHaveAttribute('aria-expanded', 'true');
    const feld = screen.getByRole('textbox', { name: 'Notiz zu 20' });
    expect(letzteZeile()).toContainElement(feld);
    expect(zeile(20)).not.toContainElement(feld);
  });

  it('geht ein Eintrag auf, der nur ohne die Ortszeile passt, weicht sie, und er steht ganz da', () => {
    const ortszeile = Symbol('ort');
    document.documentElement.style.setProperty('--ll-ort-sicht', '60px');
    setRahmenObenAnteil(ortszeile, 60);
    try {
      const { update } = show();
      offenMehr = 220;
      update({ isOffen: (e) => e.key === '20' });
      expect(letzteZeile().getBoundingClientRect().bottom).toBe(FENSTER);
    } finally {
      setRahmenObenAnteil(ortszeile, null);
      document.documentElement.style.removeProperty('--ll-ort-sicht');
    }
  });

  it('„Neu seit“ steht als Zeile vor dem ersten ungelesenen, gelesen wird nur von Hand', async () => {
    const onTaste = vi.fn();
    show({
      ungelesenAb: '18',
      neuSeit: { text: 'Neu seit 2134', taste: 'Als gelesen merken', onTaste },
    });
    const linie = screen.getByText('Neu seit 2134').closest('li')!;
    expect(linie.nextElementSibling).toBe(alleZeilen()[17]);
    await rolleVonHand(0);
    await rolleVonHand(ENDE(20));
    expect(onTaste).not.toHaveBeenCalled();
    await userEvent.click(within(linie).getByRole('button', { name: 'Als gelesen merken' }));
    expect(onTaste).toHaveBeenCalledOnce();
  });

  it('bewegt nichts von selbst weich', () => {
    show();
    expect(getComputedStyle(zeile(3)).transitionDuration).toMatch(/^(0s)?$/);
    for (const [arg] of vi.mocked(window.scrollBy).mock.calls)
      expect(arg).toMatchObject({ behavior: 'instant' });
  });
});

describe('Strom: mitlaufen', () => {
  it('beginnt am Ende und läuft dort mit', () => {
    const { update } = show();
    expect(y).toBe(ENDE(20));
    update({ eintraege: reihe(1, 23) });
    expect(zeile(23)).toBeVisible();
    expect(neue()).toBeNull();
    expect(y).toBe(ENDE(23));
  });

  it('eine neue Ansicht beginnt wieder am Ende, was darin steht, ist nicht neu', async () => {
    const { update } = show({ ansicht: 'nummer' });
    await rolleVonHand(0);
    update({ ansicht: 'zeit', eintraege: reihe(5, 40) });
    expect(neue()).toBeNull();
    expect(y).toBe(ENDE(36));
  });

  it('wächst die Fläche unten, während man am Ende steht, bleibt der letzte Eintrag frei', async () => {
    const rahmen = document.createElement('div');
    rahmen.className = 'll-rahmen-unten';
    document.body.append(rahmen);
    try {
      show();
      expect(y).toBe(ENDE(20));
      blattOben = 180;
      rahmen.innerHTML = '<div class="ll-blatt-fuss"></div>';
      await bild();
      await bild();
      expect(y).toBe(ENDE(20) + 120);
      expect(letzteZeile().getBoundingClientRect().bottom).toBe(180);
    } finally {
      rahmen.remove();
    }
  });

  describe('rückt der Rahmen unten, ohne dass jemand rollt', () => {
    const LEISTE = 60;
    let rahmen: HTMLElement;
    const setLeiste = (px: number) => {
      leiste = px;
      document.documentElement.style.setProperty('--lfh-rahmen-unten', `${px}px`);
    };
    beforeEach(() => {
      rahmen = document.createElement('div');
      rahmen.className = 'll-rahmen-unten';
      document.body.append(rahmen);
      setLeiste(LEISTE);
    });
    afterEach(() => rahmen.remove());
    const openBlatt = async (oben: number) => {
      blattOben = oben;
      rahmen.innerHTML = '<div class="ll-blatt-fuss"></div>';
      await bild();
      await bild();
    };

    it('bleibt das Ende das Ende: die Leiste geht kurz aus der Seite, der Browser klemmt', async () => {
      const { update } = show();
      await rolleVonHand(ENDE(20) + LEISTE);
      // Das Blatt füllt den Schirm: Die Leiste fehlt, ihre gemessene Höhe steht noch da.
      leiste = 0;
      y = klemme(y);
      expect(y).toBe(ENDE(20));
      fireEvent.scroll(window);
      await bild();
      // Sie kommt zurück, ohne dass etwas rollt; zwischendurch zeichnet die Seite neu.
      setLeiste(LEISTE);
      update({});
      await openBlatt(200);
      expect(letzteZeile().getBoundingClientRect().bottom).toBe(200);
    });

    it('bleibt stehen, wer vorher hochgerollt hat', async () => {
      show();
      await rolleVonHand(ENDE(20) + LEISTE);
      await rolleVonHand(ENDE(20) - 100);
      await openBlatt(200);
      expect(y).toBe(ENDE(20) - 100);
    });

    it('bleibt stehen, wer langsam hochgerollt hat', async () => {
      show();
      const ende = ENDE(20) + LEISTE;
      await rolleVonHand(ende);
      for (let um = 45; um <= 55; um++) await rolleVonHand(ende - um);
      await openBlatt(200);
      expect(y).toBe(ende - 55);
    });

    it('bleibt stehen, wer den letzten Eintrag geöffnet hat und ihn liest', async () => {
      show();
      await rolleVonHand(ENDE(20) + LEISTE);
      offenMehr = 200;
      fireEvent(window, new Event('resize'));
      await bild();
      await openBlatt(200);
      expect(y).toBe(ENDE(20) + LEISTE);
    });
  });
});

describe('Strom: Neues wartet', () => {
  it('hochgerollt wartet Fremdes, die Taste zählt es und führt zum ersten', async () => {
    const { update } = show();
    await rolleVonHand(200);
    update({ eintraege: reihe(1, 21) });
    expect(neue()).toBe('1 neuen zeigen');
    update({ eintraege: reihe(1, 40) });
    expect(neue()).toBe('20 neue zeigen');
    expect(queryZeile(21)).toBeNull();
    expect(y).toBe(200);
    await userEvent.click(screen.getByRole('button', { name: '20 neue zeigen' }));
    expect(neue()).toBeNull();
    expect(alleZeilen()[20].getBoundingClientRect().top).toBe(0);
  });

  it('mit der Tastatur gezeigt, steht der Fokus auf dem ersten Neuen', async () => {
    const { update } = show();
    await rolleVonHand(200);
    update({ eintraege: reihe(1, 23) });
    screen.getByRole('button', { name: '3 neue zeigen' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(zeile(21)).toHaveFocus();
  });

  it('steht der Fokus in einer Zeile, wartet Neues auch am Ende, bis er sie verlässt', () => {
    const { update } = show();
    act(() => zeile(20).focus());
    update({ eintraege: reihe(1, 22) });
    expect(neue()).toBe('2 neue zeigen');
    expect(y).toBe(ENDE(20));
    act(() => screen.getByRole('button', { name: 'davor' }).focus());
    expect(neue()).toBeNull();
    expect(zeile(22)).toBeVisible();
    expect(y).toBe(ENDE(22));
  });

  it('der Fokus gilt auch, wenn das Fenster ihn nur abgibt', () => {
    const { update } = show();
    act(() => zeile(20).focus());
    // Ein anderes Programm liegt vorn: Der Browser meldet das Verlassen, `activeElement` bleibt.
    fireEvent.focusOut(zeile(20), { relatedTarget: null });
    update({ eintraege: reihe(1, 21) });
    expect(neue()).toBe('1 neuen zeigen');
  });

  it('solange ein Eintrag offen ist, wartet Neues', () => {
    const { update } = show({ isOffen: (e) => e.key === '20' });
    update({ eintraege: reihe(1, 22) });
    expect(neue()).toBe('2 neue zeigen');
    update({ isOffen: nichtsOffen });
    expect(neue()).toBeNull();
    expect(zeile(22)).toBeVisible();
  });

  it('bekommt Vorgemerktes Tasten, kommen sie ins Bild, solange jemand am Ende steht und nichts liest', async () => {
    const darunter = (e: Eintrag) => <p>abgelehnt {e.key}</p>;
    const unterkante = async (vorher: () => Promise<unknown> | void, mehr: Angaben = {}) => {
      offenMehr = 0;
      const { update } = show({ vorgemerkt: [eintrag(99)], ...mehr });
      await vorher();
      offenMehr = 50;
      update({ darunter });
      const { bottom } = letzteZeile().getBoundingClientRect();
      cleanup();
      return bottom;
    };
    expect(await unterkante(() => {})).toBe(FENSTER);
    expect(await unterkante(() => rolleVonHand(0))).toBeGreaterThan(FENSTER);
    expect(await unterkante(() => act(() => zeile(19).focus()))).toBe(FENSTER + 50);
    expect(await unterkante(() => {}, { isOffen: (e) => e.key === '19' })).toBe(FENSTER + 50);
  });

  it('ein eigener Eintrag mitten im Verlauf kommt vor die Leiste, auch wenn der Fokus im Rahmen steht', async () => {
    const { update } = show();
    await rolleVonHand(0);
    const mitten = [...reihe(1, 9), eintrag(99, { isEigen: true }), ...reihe(10, 20)];
    document.documentElement.style.setProperty('--lfh-rahmen-unten', '60px');
    update({ eintraege: mitten });
    const { bottom } = zeile(99).closest('li')!.getBoundingClientRect();
    expect(bottom).toBe(FENSTER - 60);
  });

  it('was immer unter einer Zeile steht, hält Neues nicht auf', () => {
    const { update } = show({
      vorgemerkt: [{ ...eintrag(99), key: 'abgelehnt' }],
      darunter: (e) => e.key === 'abgelehnt' && <button type="button">Erneut senden</button>,
    });
    expect(screen.getAllByRole('button', { name: 'Erneut senden' })).toHaveLength(1);
    update({ eintraege: reihe(1, 21) });
    expect(neue()).toBeNull();
    expect(zeile(21)).toBeVisible();
  });

  it('wer wieder ans Ende rollt, bekommt das Wartende, vom ersten an', async () => {
    const { update } = show();
    await rolleVonHand(200);
    update({ eintraege: reihe(1, 60) });
    await rolleVonHand(ENDE(20));
    expect(neue()).toBeNull();
    expect(alleZeilen()[20].getBoundingClientRect().top).toBe(0);
  });

  it('nach Zeit geordnet wartet auch, was mitten hinein gehört', async () => {
    const { update } = show();
    await rolleVonHand(300);
    update({ eintraege: [...reihe(1, 4), eintrag(500), ...reihe(5, 20)] });
    expect(neue()).toBe('1 neuen zeigen');
    expect(y).toBe(300);
  });
});

describe('Strom: Eigenes', () => {
  it('erscheint sofort und wird angesteuert, Fremdes wartet weiter und zählt allein', async () => {
    const { update } = show();
    await rolleVonHand(200);
    update({ eintraege: reihe(1, 22) });
    update({ eintraege: [...reihe(1, 22), eintrag(23, { isEigen: true })] });
    expect(zeile(23)).toBeVisible();
    expect(zeile(23).closest('li')!.getBoundingClientRect().bottom).toBe(FENSTER);
    expect(queryZeile(22)).toBeNull();
    expect(neue()).toBe('2 neue zeigen');
    // Am Ende angekommen ist sie nur, weil sie hingerollt wurde.
    update({
      eintraege: [...reihe(1, 22), eintrag(23, { isEigen: true }), eintrag(24)],
    });
    expect(neue()).toBe('3 neue zeigen');
  });

  it('Vorgemerktes steuert an; gesendet ist es derselbe Eintrag und bewegt nichts mehr', async () => {
    const { update } = show();
    await rolleVonHand(200);
    update({ vorgemerkt: [eintrag(77)] });
    expect(y).toBe(ENDE(21));
    await rolleVonHand(100);
    update({ vorgemerkt: [], eintraege: [...reihe(1, 20), eintrag(77)] });
    expect(zeile(77)).toBeVisible();
    expect(neue()).toBeNull();
    expect(y).toBe(100);
  });
});

describe('Strom: abgelehnt', () => {
  it('holt niemanden von seiner Stelle, auch wenn es als neue Zeile dazukommt', async () => {
    const { update } = show({ vorgemerkt: [eintrag(77)] });
    await rolleVonHand(200);
    update({ vorgemerkt: [eintrag(78)], darunter: () => <button type="button">Erneut</button> });
    expect(zeile(78)).toBeVisible();
    expect(y).toBe(200);
  });
});

describe('Strom: nachladen', () => {
  it('Älteres steht sofort da, zählt nicht als neu und verschiebt die gelesene Zeile nicht', async () => {
    const onAeltere = vi.fn();
    const { update } = show({ eintraege: reihe(101, 120), onAeltere });
    await rolleVonHand(60);
    const vorher = zeile(103).closest('li')!.getBoundingClientRect().top;
    await userEvent.click(screen.getByRole('button', { name: 'Ältere laden' }));
    expect(onAeltere).toHaveBeenCalledOnce();
    update({ eintraege: reihe(51, 120), onAeltere: undefined });
    expect(neue()).toBeNull();
    expect(zeile(51)).toBeVisible();
    expect(zeile(103).closest('li')!.getBoundingClientRect().top).toBe(vorher);
    expect(screen.queryByRole('button', { name: 'Ältere laden' })).toBeNull();
  });

  it('Neueres im tiefen Fenster ebenso, auch wenn oben eine Seite herausfällt', async () => {
    const onNeuere = vi.fn();
    const { update } = show({ eintraege: reihe(1, 40), onNeuere });
    await rolleVonHand(1500);
    const vorher = zeile(33).closest('li')!.getBoundingClientRect().top;
    // Mit der letzten Seite ist der Kopf wieder im Fenster, `onNeuere` fällt im selben Zug weg.
    update({ eintraege: reihe(21, 60), onNeuere: undefined });
    expect(neue()).toBeNull();
    expect(zeile(60)).toBeVisible();
    expect(zeile(33).closest('li')!.getBoundingClientRect().top).toBe(vorher);
  });

  it('am Ende eines tiefen Fensters läuft nichts mit', () => {
    const { update } = show({ eintraege: reihe(1, 20), onNeuere: vi.fn() });
    const vorher = y;
    update({ eintraege: reihe(1, 40) });
    expect(y).toBe(vorher);
    expect(neue()).toBeNull();
  });

  it('solange es lädt, sagt es die Taste', () => {
    show({ onAeltere: vi.fn(), laedt: 'aeltere' });
    expect(screen.getByRole('button', { name: 'Ältere laden' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
});

describe('Strom: Tastatur', () => {
  it('ist ein Halt für Tab, am Ende bei der jüngsten Zeile', async () => {
    show();
    screen.getByRole('button', { name: 'davor' }).focus();
    await userEvent.tab();
    expect(zeile(20)).toHaveFocus();
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });

  it('hochgerollt hält Tab bei der obersten Zeile im Bild', async () => {
    show();
    await rolleVonHand(200);
    screen.getByRole('button', { name: 'davor' }).focus();
    await waitFor(() => expect(zeile(5)).toHaveAttribute('tabindex', '0'));
    await userEvent.tab();
    expect(zeile(5)).toHaveFocus();
  });

  it('Pfeile, Pos1 und Ende gehen zeilenweise, auch zum Vorgemerkten; Enter öffnet', async () => {
    const { onOeffnen } = show({ vorgemerkt: [eintrag(99)] });
    act(() => zeile(20).focus());
    await userEvent.keyboard('{ArrowUp}');
    expect(zeile(19)).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(zeile(99)).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(zeile(1)).toHaveFocus();
    expect(y).toBe(0);
    await userEvent.keyboard('{Enter}');
    expect(onOeffnen).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ key: '1' }));
  });

  it('im offenen Teil gehören die Pfeile seinen Feldern', async () => {
    show({ isOffen: (e) => e.key === '19' });
    const feld = screen.getByRole('textbox', { name: 'Notiz zu 19' });
    act(() => feld.focus());
    await userEvent.keyboard('{ArrowUp}{Home}');
    expect(feld).toHaveFocus();
  });

  it('geht die Zeile unter dem Fokus in einer anderen auf, steht er auf der davor', () => {
    const { update } = show();
    act(() => zeile(20).focus());
    update({ eintraege: reihe(1, 19) });
    expect(zeile(19)).toHaveFocus();
  });

  it('schließt der Eintrag unter dem Fokus, steht er auf seiner Zeile', () => {
    const { update } = show({ isOffen: (e) => e.key === '19' });
    act(() => screen.getByRole('textbox', { name: 'Notiz zu 19' }).focus());
    update({ isOffen: nichtsOffen });
    expect(zeile(19)).toHaveFocus();
  });
});

describe('Strom: Zurück', () => {
  it('hält die Zeile, auch wenn inzwischen Neues kam und oben etwas nachlud', async () => {
    const { router, update } = show({ eintraege: reihe(101, 140) });
    await rolleVonHand(620);
    const vorher = zeile(114).closest('li')!.getBoundingClientRect().top;
    await act(() => router.navigate('/auftrag'));
    y = 0;
    update({ eintraege: reihe(51, 150) });
    await act(() => router.navigate(-1));
    expect(zeile(114).closest('li')!.getBoundingClientRect().top).toBe(vorher);
  });

  it('hält die Zeile auch, wenn es auf derselben Seite weiterging', async () => {
    const { router } = show({ eintraege: reihe(101, 140) });
    await rolleVonHand(620);
    const vorher = zeile(114).closest('li')!.getBoundingClientRect().top;
    await act(() => router.navigate('/strom?eintrag=1'));
    await rolleVonHand(1200);
    await act(() => router.navigate('/auftrag'));
    y = 0;
    await act(() => router.navigate(-2));
    expect(zeile(114).closest('li')!.getBoundingClientRect().top).toBe(vorher);
  });

  it('wer am Ende stand, steht wieder am Ende', async () => {
    const { router, update } = show();
    await act(() => router.navigate('/auftrag'));
    update({ eintraege: reihe(1, 30) });
    await act(() => router.navigate(-1));
    expect(y).toBe(ENDE(30));
  });

  it('neu geöffnet beginnt es am Ende', async () => {
    const { router } = show();
    await rolleVonHand(100);
    await act(() => router.navigate('/auftrag'));
    await act(() => router.navigate('/strom'));
    expect(y).toBe(ENDE(20));
  });
});

describe('Strom: Sprungziel', () => {
  it('zeigt den Eintrag, statt ans Ende zu gehen, auch wenn er sonst wartete', async () => {
    const { update } = show({ eintraege: reihe(1, 40), ziel: '10' });
    expect(zeile(10).closest('li')!.getBoundingClientRect().top).toBe(150);
    update({ eintraege: reihe(1, 60), ziel: '55' });
    expect(zeile(55)).toBeVisible();
    expect(zeile(55).closest('li')!.getBoundingClientRect().top).toBe(150);
  });
});

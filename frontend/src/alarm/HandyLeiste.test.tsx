import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  entferneUntereLeiste,
  meldeUntereLeiste,
  useAlsUntereLeiste,
} from '../components/untereLeiste';
import { FOKUSABSTAND_HANDY_LEISTE, HANDY_LEISTE_RESERVE } from '../components/fokusabstandUnten';
import { setzeViewportBreite, VIEWPORT_STANDARD } from '../test/viewport';
import { zoneSetzen, type ZonenEintrag } from './alarmZoneSpeicher';
import { EINGAENGE_OEFFNEN_EVENT } from './eingaenge';
import HandyLeiste, { LEISTE_HOEHE } from './HandyLeiste';

/** Spec `benachrichtigungen`, „Eine Leiste am Handschirm“ (LLH-1738, design.md D5). */

const BESITZER = Symbol('test');

function alarm(schluessel: string, titel = 'Auftrag überfällig'): ZonenEintrag {
  return {
    schluessel,
    stufe: 'alarm',
    titel,
    beschreibung: 'Auftrag #12 an S2',
    name: titel,
    pfad: '/einsaetze/1/auftraege',
    einsatzId: 7,
    nummer: { laden: 0, nr: 0 },
    seit: '2026-10-21 12:05:00',
    oeffnen: vi.fn(),
    gelesen: vi.fn(),
    ausblenden: vi.fn(),
  };
}

function leiste(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-lfh="handy-leiste"]');
}

function Probe({
  eingaenge,
  ungelesen,
  ausblenden = vi.fn(),
}: {
  eingaenge: number;
  ungelesen?: number;
  ausblenden?: () => void;
}) {
  return (
    <>
      <input aria-label="Wortlaut" />
      <HandyLeiste
        einsatzId={1}
        eingaenge={eingaenge}
        ungelesen={ungelesen}
        eingaengeAusblenden={ausblenden}
      />
    </>
  );
}

function hinweis(schluessel: string): ZonenEintrag {
  return { ...alarm(schluessel, 'Neuer Einsatz'), stufe: 'hinweis' };
}

afterEach(() => setzeViewportBreite(VIEWPORT_STANDARD));

describe('HandyLeiste (LLH-1738)', () => {
  it('ohne Alarm und Eingang steht keine Leiste', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={0} />);
    expect(leiste()).toBeNull();
  });

  it('nennt Alarme und Eingänge in einer Zeile; ein Tipp öffnet das Blatt', async () => {
    setzeViewportBreite(390);
    const geoeffnet = vi.fn();
    window.addEventListener(EINGAENGE_OEFFNEN_EVENT, geoeffnet);
    render(<Probe eingaenge={3} />);
    act(() => zoneSetzen(BESITZER, [alarm('b-1')]));
    const l = leiste()!;
    expect(l).toHaveTextContent('1 Alarm · 3 Eingänge');
    expect(LEISTE_HOEHE).toBeLessThanOrEqual(48);
    await userEvent.click(within(l).getByRole('button', { name: /1 Alarm · 3 Eingänge/ }));
    expect(geoeffnet).toHaveBeenCalledOnce();
    expect((geoeffnet.mock.calls[0][0] as CustomEvent).detail).toEqual({ einsatzId: 1 });
    window.removeEventListener(EINGAENGE_OEFFNEN_EVENT, geoeffnet);
  });

  it('Mehrzahl: „2 Alarme“, ein Eingang „1 Eingang“', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={1} />);
    act(() => zoneSetzen(BESITZER, [alarm('b-1'), alarm('b-2')]));
    expect(leiste()).toHaveTextContent('2 Alarme · 1 Eingang');
  });

  it('beim Tippen ohne Alarm klappt sie ein und kommt nach dem Feld wieder', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={3} />);
    expect(leiste()).not.toBeNull();
    act(() => screen.getByLabelText('Wortlaut').focus());
    expect(leiste()).toBeNull();
    act(() => (document.activeElement as HTMLElement).blur());
    expect(leiste()).not.toBeNull();
  });

  it('beim Tippen mit Alarm bleibt eine Zeile mit dem jüngsten Alarm', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={3} />);
    act(() => zoneSetzen(BESITZER, [alarm('b-1'), alarm('b-2', 'Bestätigung ausstehend · RTW 2')]));
    act(() => screen.getByLabelText('Wortlaut').focus());
    const l = leiste()!;
    expect(l).toHaveTextContent('2 Alarme');
    expect(l).toHaveTextContent('Bestätigung ausstehend · RTW 2');
    expect(l).not.toHaveTextContent('Eingänge');
  });

  it('nur Eingänge: ✕ blendet sie aus', async () => {
    setzeViewportBreite(390);
    const ausblenden = vi.fn();
    render(<Probe eingaenge={2} ausblenden={ausblenden} />);
    await userEvent.click(
      within(leiste()!).getByRole('button', { name: 'Ausblenden, ohne zu quittieren' }),
    );
    expect(ausblenden).toHaveBeenCalledOnce();
  });

  it('mit Alarm kein ✕: ein Alarm geht nur über das Blatt', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={2} />);
    act(() => zoneSetzen(BESITZER, [alarm('b-1')]));
    expect(within(leiste()!).queryByRole('button', { name: /Ausblenden/ })).toBeNull();
  });

  it('ab md steht keine Leiste', () => {
    setzeViewportBreite(1024);
    render(<Probe eingaenge={3} />);
    act(() => zoneSetzen(BESITZER, [alarm('b-1')]));
    expect(leiste()).toBeNull();
  });

  it('kommt der Eingang erst nach der unteren Leiste, rückt sie trotzdem darüber', () => {
    setzeViewportBreite(390);
    const untere = document.createElement('div');
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: 844,
    });
    const kasten = vi
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: Element) {
        const k =
          this === untere
            ? { top: 780, bottom: 844, left: 0, right: 390, height: 64 }
            : this.getAttribute('data-lfh') === 'handy-leiste'
              ? { top: 0, bottom: 48, left: 0, right: 390, height: 48 }
              : {};
        return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, ...k } as DOMRect;
      });
    try {
      act(() => meldeUntereLeiste(untere));
      const { rerender } = render(<Probe eingaenge={0} />);
      expect(leiste()).toBeNull();
      rerender(<Probe eingaenge={2} />);
      // Über der Oberkante der unteren Leiste (844 − 780).
      expect(Number(leiste()!.dataset.abstandUnten)).toBe(64);
    } finally {
      act(() => entferneUntereLeiste(untere));
      kasten.mockRestore();
      delete (document.documentElement as { clientHeight?: number }).clientHeight;
    }
  });

  it('nennt die Zahl des Verlaufs, nicht nur das Neue (eine Zahl für Eingänge)', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={1} ungelesen={4} />);
    expect(leiste()).toHaveTextContent('4 Eingänge');
  });

  it('ohne Neues steht sie auch bei ungelesenen Eingängen nicht', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={0} ungelesen={4} />);
    expect(leiste()).toBeNull();
  });

  it('ein Hinweis der Organisation ist kein Alarm: „1 Hinweis“, nicht rot, klappt beim Tippen ein', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={0} />);
    act(() => zoneSetzen(BESITZER, [hinweis('b-7')]));
    const l = leiste()!;
    expect(l).toHaveTextContent('1 Hinweis');
    expect(l).not.toHaveTextContent('Alarm');
    expect(l.dataset.alarm).toBe('nein');
    act(() => screen.getByLabelText('Wortlaut').focus());
    expect(leiste()).toBeNull();
  });

  it('Alarm und Hinweis: beide gezählt, rot wegen des Alarms', () => {
    setzeViewportBreite(390);
    render(<Probe eingaenge={2} />);
    act(() => zoneSetzen(BESITZER, [hinweis('b-7'), alarm('b-8')]));
    const l = leiste()!;
    expect(l).toHaveTextContent('1 Alarm · 1 Hinweis · 2 Eingänge');
    expect(l.dataset.alarm).toBe('ja');
  });

  describe('Fokusabstand (LLH-2521)', () => {
    const abstand = () =>
      document.documentElement.style.getPropertyValue(FOKUSABSTAND_HANDY_LEISTE);

    it('hält ihre Höhe frei, solange sie etwas hat, auch eingeklappt beim Tippen', () => {
      setzeViewportBreite(390);
      const { unmount } = render(<Probe eingaenge={3} />);
      expect(abstand()).toBe(`${LEISTE_HOEHE}px`);
      // Eingeklappt bleibt der Abstand: tabbt man vom Feld auf einen Knopf, rollt der Browser den
      // Knopf, bevor die Leiste wieder steht.
      act(() => screen.getByLabelText('Wortlaut').focus());
      expect(leiste()).toBeNull();
      expect(abstand()).toBe(`${LEISTE_HOEHE}px`);
      unmount();
      expect(abstand()).toBe('');
    });

    it('ohne Neues und ab md setzt sie nichts', () => {
      setzeViewportBreite(390);
      const { rerender, unmount } = render(<Probe eingaenge={0} />);
      expect(abstand()).toBe('');
      rerender(<Probe eingaenge={2} />);
      expect(abstand()).toBe(`${LEISTE_HOEHE}px`);
      rerender(<Probe eingaenge={0} />);
      expect(abstand()).toBe('');
      unmount();
      setzeViewportBreite(1024);
      render(<Probe eingaenge={3} />);
      expect(abstand()).toBe('');
    });
  });

  /**
   * LLH-2614: Platz am Seitenende über einer Fußleiste der Seite, und „Nach oben“ rückt über die
   * Leiste statt umgekehrt. Kästen gestellt: Fenster 844, Fußleiste 780–844, ein schwebender
   * Knopf („Nach oben“) 740–780 über ihr.
   */
  describe('Seitenende und Schwebende (LLH-2614)', () => {
    const reserve = () => document.documentElement.style.getPropertyValue(HANDY_LEISTE_RESERVE);

    function Schwebend({ el }: { el: HTMLElement }) {
      const melden = useAlsUntereLeiste();
      useEffect(() => melden(el), [melden, el]);
      return null;
    }

    function mitKaesten(kaesten: Map<Element, Partial<DOMRect>>, lauf: () => void) {
      Object.defineProperty(document.documentElement, 'clientHeight', {
        configurable: true,
        value: 844,
      });
      const kasten = vi
        .spyOn(Element.prototype, 'getBoundingClientRect')
        .mockImplementation(function (this: Element) {
          const k =
            kaesten.get(this) ??
            (this.getAttribute('data-lfh') === 'handy-leiste'
              ? { top: 0, bottom: 48, left: 0, right: 390, height: 48 }
              : {});
          return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, ...k } as DOMRect;
        });
      try {
        lauf();
      } finally {
        kasten.mockRestore();
        delete (document.documentElement as { clientHeight?: number }).clientHeight;
      }
    }

    it('über einer Fußleiste der Seite reserviert sie ihre Höhe am Seitenende, sonst nichts', () => {
      setzeViewportBreite(390);
      const fuss = document.createElement('div');
      mitKaesten(
        new Map([[fuss, { top: 780, bottom: 844, left: 0, right: 390, height: 64 }]]),
        () => {
          const { unmount } = render(<Probe eingaenge={1} />);
          expect(reserve()).toBe('');
          act(() => meldeUntereLeiste(fuss));
          expect(Number(leiste()!.dataset.abstandUnten)).toBe(64);
          expect(reserve()).toBe(`${LEISTE_HOEHE}px`);
          act(() => entferneUntereLeiste(fuss));
          unmount();
          expect(reserve()).toBe('');
        },
      );
    });

    it('rückt nicht über „Nach oben“: ein schwebender Knopf über der Fußleiste ändert ihre Lage nicht', () => {
      setzeViewportBreite(390);
      const fuss = document.createElement('div');
      const nachOben = document.createElement('button');
      mitKaesten(
        new Map<Element, Partial<DOMRect>>([
          [fuss, { top: 780, bottom: 844, left: 0, right: 390, height: 64 }],
          [nachOben, { top: 740, bottom: 780, left: 280, right: 380, height: 40 }],
        ]),
        () => {
          act(() => meldeUntereLeiste(fuss));
          try {
            render(
              <>
                <Probe eingaenge={1} />
                <Schwebend el={nachOben} />
              </>,
            );
            // Über der Fußleiste (844 − 780), nicht über dem Knopf (844 − 740).
            expect(Number(leiste()!.dataset.abstandUnten)).toBe(64);
            expect(document.documentElement.style.getPropertyValue(FOKUSABSTAND_HANDY_LEISTE)).toBe(
              `${LEISTE_HOEHE + 64}px`,
            );
          } finally {
            act(() => entferneUntereLeiste(fuss));
          }
        },
      );
    });
  });
});

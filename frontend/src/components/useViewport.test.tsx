import { describe, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { act, render, renderHook, screen } from '@testing-library/react';
import { abBreiteAus, useViewport } from './useViewport';
import Zeitachseneintrag from './instrument/Zeitachseneintrag';
import {
  erfassteQueries,
  hoererAnzahl,
  sendeBreitenAenderung,
  sendeZeigerAenderung,
  setzeViewportBreite,
  setzeViewportHoehe,
  setzeZeigerGrob,
} from '../test/viewport';

/**
 * Breiten- und Zeigerachse des Viewport-Hooks (LFH-329 · B1/H24).
 *
 * Die Breite wird jeweils VOR dem Render gesetzt: antds Beobachter ruft seinen Zuhörer
 * beim Abonnieren synchron auf und liest dabei nur `matches` — ein nachträglich gefeuertes
 * Ereignis erreicht ihn nicht mehr.
 */

describe('useViewport (LFH-329 · H24)', () => {
  it('useViewport: bei 390 px ist istSchmal wahr, bei 1024 px nicht', () => {
    setzeViewportBreite(390);
    const schmal = renderHook(() => useViewport());
    expect(schmal.result.current.istSchmal).toBe(true);
    expect(schmal.result.current.abBreite('md')).toBe(false);
    expect(schmal.result.current.abBreite('lg')).toBe(false);

    setzeViewportBreite(1024);
    const breit = renderHook(() => useViewport());
    expect(breit.result.current.istSchmal).toBe(false);
    expect(breit.result.current.abBreite('md')).toBe(true);
    expect(breit.result.current.abBreite('lg')).toBe(true);
  });

  it("useViewport: bei 800 px greift abBreite('md'), abBreite('lg') aber nicht", () => {
    // Der Punkt, der die Achsen trennt: Navigationsrahmen und Kopfzeile schalten bei < lg (992),
    // die Verwaltungsseiten bei < md (768).
    setzeViewportBreite(800);
    const { result } = renderHook(() => useViewport());

    expect(result.current.abBreite('md')).toBe(true);
    expect(result.current.abBreite('lg')).toBe(false);
    expect(result.current.istSchmal).toBe(false);
  });

  it('useViewport: die rohe Screens-Karte kommt unverändert mit', () => {
    setzeViewportBreite(1024);
    const { result } = renderHook(() => useViewport());

    expect(result.current.screens.md).toBe(true);
    expect(result.current.screens.lg).toBe(true);
    expect(result.current.screens.xl).toBe(false);
  });

  it('abBreiteAus: eine leere Screens-Map gilt als breit', () => {
    // `Grid.useBreakpoint()` liefert auf dem ERSTEN Render `{}`. Wäre „unbekannt" gleich „schmal",
    // blitzte im Primärkontext Fükw für einen Frame das Handy-Layout auf.
    expect(abBreiteAus({}, 'md')).toBe(true);
    expect(abBreiteAus({}, 'lg')).toBe(true);

    expect(abBreiteAus({ md: false }, 'md')).toBe(false);
    expect(abBreiteAus({ md: true }, 'md')).toBe(true);
  });

  it("abBreite nimmt 'xs' gar nicht erst entgegen", () => {
    // `xs` ist als EINZIGER antd-Breakpoint eine max-width-Abfrage: abBreite('xs') läse sich als
    // „schmaler als xs". Der Typ verhindert den Aufruf; diese Zeile wird rot, sobald er doch
    // typecheckt.
    // @ts-expect-error 'xs' ist aus AbBreitePunkt ausgeschlossen
    expect(() => abBreiteAus({}, 'xs')).toBeTypeOf('function');
  });

  it('useViewport: fragt (pointer: coarse) und nicht (any-pointer: coarse)', () => {
    // Sonst wäre ein stiller Wechsel auf any-pointer folgenlos — und der erzwänge am Fükw-Laptop mit
    // Touchscreen dauerhaft Berührungs-Trefflächen.
    renderHook(() => useViewport());

    expect(erfassteQueries()).toContain('(pointer: coarse)');
    expect(erfassteQueries()).not.toContain('(any-pointer: coarse)');
  });

  it('useViewport: istBeruehrung folgt der Zeigerart beim Render', () => {
    const fein = renderHook(() => useViewport());
    expect(fein.result.current.istBeruehrung).toBe(false);

    setzeZeigerGrob(true);
    const grob = renderHook(() => useViewport());
    expect(grob.result.current.istBeruehrung).toBe(true);
  });

  it('useViewport: eine Zeigerart-Änderung schlägt durch und feuert nach unmount nicht mehr', () => {
    // Belegt, dass der Zuhörer-Effekt keine tote Zeile ist: ohne Ereignis sähe ein Effekt ohne
    // Wirkung grün aus.
    const { result, unmount } = renderHook(() => useViewport());
    expect(result.current.istBeruehrung).toBe(false);

    act(() => {
      expect(sendeZeigerAenderung(true)).toBe(1);
    });
    expect(result.current.istBeruehrung).toBe(true);

    unmount();
    expect(sendeZeigerAenderung(false)).toBe(0);
  });
});

describe('useViewport — ein Satz Hörer je Seite (LFH-947)', () => {
  function Liste({ anzahl }: { anzahl: number }) {
    return (
      <div>
        {Array.from({ length: anzahl }, (_, i) => (
          <Zeitachseneintrag key={i} zeit="10:00" typwort="Meldung" data-testid="zeile">
            Eintrag {i}
          </Zeitachseneintrag>
        ))}
      </div>
    );
  }

  it('100 Zeitachseneinträge hängen höchstens 16 Hörer an (Breiten, Rechner, Zeiger, sieben Höhen), nach dem Aushängen keinen', () => {
    const { unmount } = render(<Liste anzahl={100} />);
    expect(screen.getAllByTestId('zeile')).toHaveLength(100);
    expect(hoererAnzahl()).toBeGreaterThan(0);
    expect(hoererAnzahl()).toBeLessThanOrEqual(16);
    unmount();
    expect(hoererAnzahl()).toBe(0);
  });

  it('fragt nach einer Fensterhöhe', () => {
    setzeViewportHoehe(719);
    const { result } = renderHook(() => useViewport());
    expect(result.current.istNiedrigerAls(720)).toBe(true);
    expect(result.current.istNiedrigerAls(500)).toBe(false);
  });

  it('ein Breiten- und ein Zeigerwechsel erreichen jeden Fragenden', () => {
    setzeViewportBreite(1024);
    const a = renderHook(() => useViewport());
    const b = renderHook(() => useViewport());
    expect(a.result.current.istSchmal).toBe(false);

    act(() => {
      sendeBreitenAenderung(390);
    });
    expect(a.result.current.istSchmal).toBe(true);
    expect(b.result.current.istSchmal).toBe(true);

    act(() => {
      sendeZeigerAenderung(true);
    });
    expect(a.result.current.istBeruehrung).toBe(true);
    expect(b.result.current.istBeruehrung).toBe(true);
  });

  it('ohne Änderung bleibt der Zustand dieselbe Referenz', () => {
    const { result, rerender } = renderHook(() => useViewport());
    const vorher = result.current;
    rerender();
    expect(result.current).toBe(vorher);
  });
});

describe('useViewport ohne Fenster (Server-Rendering, LLH-1973)', () => {
  it('rendert auf dem Server und meldet dort die breite Ansicht', () => {
    function Anzeige() {
      const { istSchmal, abBreite, istBeruehrung } = useViewport();
      return <span>{`${istSchmal}/${abBreite('xl')}/${istBeruehrung}`}</span>;
    }
    expect(renderToString(<Anzeige />)).toContain('false/true/false');
  });
});

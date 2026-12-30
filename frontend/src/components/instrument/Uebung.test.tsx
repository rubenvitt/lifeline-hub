import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readRahmenOben } from '../rahmenOben';
import { UebungsBand, UebungsMarke } from './Uebung';
import { grossMass } from '../grossbild/grossMass';

const UEBUNG = { einsatzart: 'uebung' as const };
const REAL = { einsatzart: 'realeinsatz' as const };

describe('UebungsMarke (LLH-1725, Spec `uebungsmarke`)', () => {
  it('zeigt bei einer Übung das Wort ÜBUNG', () => {
    render(<UebungsMarke einsatz={UEBUNG} />);
    expect(screen.getByText('Übung')).toBeInTheDocument();
    // Versalien sind CSS: Vorleser lesen „Übung“, nicht „Ü-B-U-N-G“.
    expect(screen.getByText('Übung')).toHaveStyle({ textTransform: 'uppercase' });
  });

  it.each([
    ['Realeinsatz', REAL],
    ['ladender Einsatz', undefined],
  ])('steht bei %s nicht da', (_fall, einsatz) => {
    const { container } = render(<UebungsMarke einsatz={einsatz} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('wächst im Großbild mit dem Fenster (LLH-1747)', () => {
    render(<UebungsMarke einsatz={UEBUNG} groesse="grossbild" />);
    expect(screen.getByText('Übung').style.fontSize).toBe(grossMass(28));
  });

  it('trägt auf dem Lagemonitor mindestens 28 px', () => {
    render(<UebungsMarke einsatz={UEBUNG} groesse="monitor" />);
    const px = Number.parseFloat(getComputedStyle(screen.getByText('Übung')).fontSize);
    expect(px).toBeGreaterThanOrEqual(28);
  });
});

describe('UebungsBand (LLH-1725, Spec `uebungsmarke`)', () => {
  it('zeigt bei einer Übung das Band mit dem Wort ÜBUNG', () => {
    render(<UebungsBand einsatz={UEBUNG} />);
    const band = document.querySelector('[data-lfh="uebung-band"]');
    expect(band).not.toBeNull();
    expect(band).toHaveTextContent('Übung');
  });

  it.each([
    ['Realeinsatz', REAL],
    ['ladender Einsatz', undefined],
  ])('steht bei %s nicht da, auch kein Platzhalter', (_fall, einsatz) => {
    const { container } = render(<UebungsBand einsatz={einsatz} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('nennt eine unbekannte Einsatzart, statt still nichts zu zeigen (LLH-1725)', () => {
    render(<UebungsBand einsatz={undefined} unbekannt klebend={false} />);
    const hinweis = document.querySelector('[data-lfh="uebung-unbekannt"]');
    expect(hinweis).toHaveTextContent('Einsatzart nicht geladen');
    // Kein Übungsband: die Art ist unbekannt, nicht „Übung“.
    expect(document.querySelector('[data-lfh="uebung-band"]')).toBeNull();
  });

  it('im neuen Rahmen steht es in jeder Dichte gleich hoch, am Handy flacher', () => {
    const hoehe = () =>
      document.querySelector<HTMLElement>('[data-lfh="uebung-band"]')!.style.height;
    const { rerender } = render(<UebungsBand einsatz={UEBUNG} flach="breit" />);
    expect(hoehe()).toBe('24px');
    rerender(<UebungsBand einsatz={UEBUNG} flach="handy" />);
    expect(hoehe()).toBe('18px');
  });

  it('mit bekannter Art zählt die Art, nicht der Merker „unbekannt“', () => {
    render(<UebungsBand einsatz={REAL} unbekannt klebend={false} />);
    expect(document.querySelector('[data-lfh="uebung-unbekannt"]')).toBeNull();
  });

  /**
   * jsdom misst keine Höhe: `offsetHeight` am Prototyp gestubbt, damit „meldet sich“ und „meldet
   * sich nicht“ unterscheidbar sind. Das gerenderte Kleben misst e2e/rahmen-stehen-bleiben.spec.ts.
   */
  describe('als Quelle des Rahmens', () => {
    beforeEach(() => {
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(24);
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('klebt und meldet seine Höhe (Einsatzrahmen)', () => {
      const { unmount } = render(<UebungsBand einsatz={UEBUNG} />);
      const band = document.querySelector<HTMLElement>('[data-lfh="uebung-band"]')!;
      expect(band.style.position).toBe('sticky');
      expect(band.style.top).toBe('0px');
      expect(readRahmenOben()).toBe(24);
      unmount();
      expect(readRahmenOben()).toBe(0);
    });

    it('nicht klebend steht es im Fluss und meldet keine Höhe (Gerätehülle, D7)', () => {
      render(<UebungsBand einsatz={UEBUNG} klebend={false} />);
      const band = document.querySelector<HTMLElement>('[data-lfh="uebung-band"]')!;
      expect(band.style.position).toBe('');
      expect(readRahmenOben()).toBe(0);
    });
  });

  describe('mit Übungsuhr (LLH-2715)', () => {
    const START = Date.parse('2026-12-28T12:00:00.000Z');
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(START + 754_000);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const mit = (exercise: object) => ({ ...UEBUNG, exercise }) as never;

    it('`ohneTrenner`: der Abstand trennt, kein Mittelpunkt (nj8658vv)', () => {
      const einsatz = mit({ id: 1, state: 'pausiert', exercise_time_ms: 754_000 });
      const { rerender, container } = render(<UebungsBand klebend={false} einsatz={einsatz} />);
      expect(container).toHaveTextContent('Übung·T+12:34·angehalten');
      rerender(<UebungsBand klebend={false} einsatz={einsatz} ohneTrenner />);
      expect(container).toHaveTextContent('ÜbungT+12:34angehalten');
    });

    it('läuft: ÜBUNG · T+12:34, sekündlich nach der Serveruhr', () => {
      render(
        <UebungsBand
          klebend={false}
          einsatz={mit({
            id: 1,
            state: 'laeuft',
            exercise_time_ms: 0,
            running_since: '2026-12-28T12:00:00.000Z',
          })}
        />,
      );
      const uhr = document.querySelector<HTMLElement>('[data-lfh="uebung-uhr"]')!;
      expect(uhr).toHaveTextContent('T+12:34');
      expect(uhr).toHaveStyle({ fontVariantNumeric: 'tabular-nums' });
      act(() => {
        vi.advanceTimersByTime(2_000);
      });
      expect(uhr).toHaveTextContent('T+12:36');
      expect(screen.queryByText('angehalten')).toBeNull();
    });

    it('angehalten: Stand und „angehalten“', () => {
      render(
        <UebungsBand
          klebend={false}
          einsatz={mit({ id: 1, state: 'pausiert', exercise_time_ms: 3_723_000 })}
        />,
      );
      expect(document.querySelector('[data-lfh="uebung-uhr"]')).toHaveTextContent('T+1:02:03');
      expect(screen.getByText('angehalten')).toBeInTheDocument();
    });

    it('vorbereitet: nur das Wort', () => {
      render(
        <UebungsBand
          klebend={false}
          einsatz={mit({ id: 1, state: 'vorbereitet', exercise_time_ms: 0 })}
        />,
      );
      expect(document.querySelector('[data-lfh="uebung-band"]')).toHaveTextContent(/^Übung$/);
      expect(document.querySelector('[data-lfh="uebung-uhr"]')).toBeNull();
    });
  });
});

import { beforeEach, vi } from 'vitest';

/** Mitten in einer Viertelstunde und fern jeder Tagesgrenze der Anzeigezone. */
export const MITTEN_IN_DER_VIERTELSTUNDE = new Date('2026-10-22T10:07:30Z');

/**
 * Stellt `Date` für den umgebenden `describe` auf einen festen Zeitpunkt. Für Tests, die zählen,
 * welche Zeilen der `Datensicht` neu zeichnen (LFH-949): der Wechsel der Viertelstunde zeichnet
 * absichtlich alles neu (`viertelstunde()` in der Garnitur). Mit echter Uhr fiel er gelegentlich
 * zwischen Render und Rerender, und „nur die geänderte Zeile“ sah alle (LLH-2623: CI um 13:00:00).
 * Nur `Date` ist gefälscht, damit `userEvent`, MSW und antds Animationen auf echten Timern laufen.
 */
export function mitStehenderUhr(zeitpunkt: Date = MITTEN_IN_DER_VIERTELSTUNDE): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(zeitpunkt);
    return () => {
      vi.useRealTimers();
    };
  });
}

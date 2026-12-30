import { describe, expect, it } from 'vitest';
import { readWarnstand, type WarnstandLage } from './warnstand';

const JETZT = Date.parse('2026-12-25T12:00:00Z');
const vor = (stunden: number) => new Date(JETZT - stunden * 3_600_000).toISOString();

const TEILE = {
  nie: undefined,
  frisch: { zustand: 'ok', abgerufen_at: vor(0.1), daten: [] },
  alt: { zustand: 'ok', abgerufen_at: vor(7), daten: [] },
  ausfall: { zustand: 'ausfall' },
  kein_ort: { zustand: 'kein_ort' },
  abgeschaltet: { zustand: 'abgeschaltet' },
} satisfies Record<string, WarnstandLage['teil']>;

const [L, U, B, A] = ['laedt', 'unbekannt', 'bekannt', 'abgeschaltet'] as const;

/**
 * Jede Lage genau ein Warnstand. Je Teil zwei Spalten: ohne und mit wiederholt gescheitertem Abruf.
 * Dass gerade wieder gefragt wird, ist absichtlich keine Angabe: Es ändert nichts.
 */
const TABELLE = {
  //           nie     frisch  alt     ausfall kein_ort abgeschaltet (LLH-2680)
  frei: /*  */ [L, U, /**/ B, U, /**/ U, U, /**/ U, U, /**/ B, U, /**/ A, U],
  laedt: /* */ [L, L, /**/ L, L, /**/ L, L, /**/ L, L, /**/ L, L, /**/ L, L],
  gescheitert: [U, U, /**/ U, U, /**/ U, U, /**/ U, U, /**/ U, U, /**/ U, U],
  gesperrt: /**/ [B, B, /**/ B, B, /**/ B, B, /**/ B, B, /**/ B, B, /**/ B, B],
} satisfies Record<WarnstandLage['modul'], unknown>;

describe('readWarnstand', () => {
  it.each(
    Object.entries(TABELLE).flatMap(([modul, zeile]) =>
      Object.keys(TEILE).flatMap((teil, i) =>
        [false, true].map(
          (isGescheitert, j) => [modul, teil, isGescheitert, zeile[2 * i + j]] as const,
        ),
      ),
    ),
  )('Modul %s, Stand %s, gescheitert %s: %s', (modul, teil, isGescheitert, erwartet) => {
    expect(
      readWarnstand(
        {
          modul: modul as WarnstandLage['modul'],
          teil: TEILE[teil as keyof typeof TEILE],
          isGescheitert,
        },
        JETZT,
      ),
    ).toBe(erwartet);
  });
});

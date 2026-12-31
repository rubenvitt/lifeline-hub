import { describe, expect, it } from 'vitest';
import type { EinsatzAnzeige } from '../api/types';
import { einsatzFixture } from '../test/fixtures';
import { rechteFuer } from '../test/rechte';
import { darfBerichtigen } from './berichtigen';

const rolle = (r: Parameters<typeof rechteFuer>[0], over: Partial<EinsatzAnzeige> = {}) =>
  einsatzFixture({ id: 7, meine_rechte: rechteFuer(r), ...over });
const eintrag = (erfasser_id: number, meldung_in_lage = false) => ({
  erfasser_id,
  meldung_in_lage,
});

describe('darfBerichtigen', () => {
  it('mit Schreibrecht jeden Eintrag', () => {
    expect(darfBerichtigen(rolle('fuehrungspersonal'), eintrag(2, true), 1)).toBe(true);
  });

  it('Mitarbeit nur den eigenen, und nicht, wenn er als Meldung in der Lage steht', () => {
    expect(darfBerichtigen(rolle('mitarbeit'), eintrag(1), 1)).toBe(true);
    expect(darfBerichtigen(rolle('mitarbeit'), eintrag(1, true), 1)).toBe(false);
    expect(darfBerichtigen(rolle('mitarbeit'), eintrag(2), 1)).toBe(false);
    expect(darfBerichtigen(rolle('mitarbeit'), eintrag(2), null)).toBe(false);
  });

  it('ohne Erfassungsrecht und im abgeschlossenen Einsatz niemand', () => {
    expect(darfBerichtigen(rolle('fuehrungspersonal', { meine_rechte: [] }), eintrag(1), 1)).toBe(
      false,
    );
    expect(
      darfBerichtigen(rolle('fuehrungspersonal', { status: 'abgeschlossen' }), eintrag(1), 1),
    ).toBe(false);
  });
});

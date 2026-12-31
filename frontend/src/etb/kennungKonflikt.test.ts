import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { isKennungKonflikt, KENNUNG_KONFLIKT } from './kennungKonflikt';

describe('Die Kennung steht schon für einen anderen Eintrag', () => {
  it('erkennt den Satz, den der Server schickt', () => {
    const repo = readFileSync('../crates/lifeline-einsatz/src/etb/repo.rs', 'utf8');
    expect(repo).toContain(`CLIENT_ID_KONFLIKT: &str = "${KENNUNG_KONFLIKT}`);
  });

  it.each([
    [new ApiError(409, `${KENNUNG_KONFLIKT}: dieser Wortlaut ist nicht erfasst.`), true],
    [new ApiError(409, 'Einsatz ist abgeschlossen'), false],
    [new ApiError(400, KENNUNG_KONFLIKT), false],
    [new Error(KENNUNG_KONFLIKT), false],
  ])('%s: %s', (fehler, erwartet) => expect(isKennungKonflikt(fehler)).toBe(erwartet));
});

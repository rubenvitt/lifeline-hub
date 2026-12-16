import { describe, expect, it } from 'vitest';
import { EINSATZ_KEYS, einsatzKeys } from '../api/queryKeys';
import type { FernmeldeFassung } from '../api/types';
import { fassungenImVorhalt } from './fassungenVorhalt';

const JETZT = Date.parse('2026-12-16T12:00:00Z');

function fassung(nummer: number, gueltig_ab: string, ausschnitt: string | null = null) {
  return { nummer, gueltig_ab, ausschnitt } as FernmeldeFassung;
}
const liste = (einsatz: number, fassungen: FernmeldeFassung[]) => ({
  queryKey: einsatzKeys.fernmeldewesenFassungen(einsatz),
  state: { data: fassungen },
});
const dokument = (einsatz: number, nummer: number) => ({
  queryKey: einsatzKeys.fernmeldewesenFassung(einsatz, nummer),
  state: { data: { nummer, daten: {} } },
});
const nummern = (eintraege: { queryKey: readonly unknown[] }[]) =>
  eintraege
    .filter((e) => e.queryKey.length === 4 && e.queryKey[2] === 'fassungen')
    .map((e) => `${String(e.queryKey[1])}:${String(e.queryKey[3])}`);

describe('Fassungen ohne Netz: nur geltende und kommende (LLH-2606)', () => {
  it('behält die geltende und die kommende, nicht die abgelöste', () => {
    const e = [
      liste(7, [
        fassung(3, '2026-12-17 06:00:00'),
        fassung(2, '2026-12-16 10:00:00'),
        fassung(1, '2026-12-15 10:00:00'),
      ]),
      dokument(7, 1),
      dokument(7, 2),
      dokument(7, 3),
    ];
    expect(nummern(fassungenImVorhalt(e, JETZT))).toEqual(['7:2', '7:3']);
  });

  it('rechnet je Ausschnitt', () => {
    const e = [
      liste(7, [
        fassung(3, '2026-12-16 11:00:00', 'ab-4'),
        fassung(2, '2026-12-16 10:00:00'),
        fassung(1, '2026-12-15 10:00:00', 'ab-4'),
      ]),
      dokument(7, 1),
      dokument(7, 2),
      dokument(7, 3),
    ];
    expect(nummern(fassungenImVorhalt(e, JETZT))).toEqual(['7:2', '7:3']);
  });

  it('nimmt ohne Liste oder ohne Eintrag darin kein Dokument', () => {
    const e = [dokument(7, 1), liste(8, [fassung(1, '2026-12-15 10:00:00')]), dokument(8, 2)];
    expect(nummern(fassungenImVorhalt(e, JETZT))).toEqual([]);
  });

  it('trennt die Einsätze', () => {
    const e = [
      liste(7, [fassung(1, '2026-12-15 10:00:00')]),
      liste(8, [fassung(1, '2026-12-15 10:00:00'), fassung(2, '2026-12-15 11:00:00')]),
      dokument(7, 1),
      dokument(8, 1),
      dokument(8, 2),
    ];
    expect(nummern(fassungenImVorhalt(e, JETZT))).toEqual(['7:1', '8:2']);
  });

  it('lässt alle anderen Einträge und die Liste stehen, in ihrer Reihenfolge', () => {
    const andere = [
      { queryKey: einsatzKeys.fernmeldewesenSkizze(7), state: { data: {} } },
      { queryKey: [EINSATZ_KEYS.einsatz, 7], state: { data: {} } },
    ];
    const l = liste(7, []);
    expect(fassungenImVorhalt([andere[0], l, dokument(7, 1), andere[1]], JETZT)).toEqual([
      andere[0],
      l,
      andere[1],
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { alarmZiel } from './alarmZiel';

const FREI = undefined;

describe('alarmZiel: Kräfte (LLH-2241)', () => {
  it('eine Einheit: ihr Seitenblick in der Kräfteübersicht', () => {
    expect(alarmZiel({ art: 'ausfall', bezug: [7] }, 5, FREI)).toBe(
      '/einsaetze/5/kraefteuebersicht?einheit=7',
    );
  });

  it('mehrere Einheiten: die Sicht „Aufmerksamkeit“', () => {
    expect(alarmZiel({ art: 'rueckmeldung', bezug: [7, 8] }, 5, FREI)).toBe(
      '/einsaetze/5/kraefteuebersicht?sicht=aufmerksamkeit',
    );
  });
});

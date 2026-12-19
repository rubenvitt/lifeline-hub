import { describe, expect, it } from 'vitest';
import type { WetterWarnungsverlauf } from '../../api/types';
import { wetterwarnungsZeilen } from './wetterwarnungsZeilen';

/** LLH-2621: Texte je Fassung im Kapitel Amtliche Wetterwarnungen. */
const z = (s: string) => `<${s}>`;

function verlauf(eintraege: WetterWarnungsverlauf['eintraege']): WetterWarnungsverlauf {
  return { warnzelle_einsatzort: 'Musterstadt', eintraege };
}

const basis = {
  stufe: 'extrem' as const,
  ereignis: 'ORKANBÖEN',
  ueberschrift: 'Amtliche WARNUNG vor EXTREMEN ORKANBÖEN',
  warnzelle: 'Musterstadt',
};

describe('wetterwarnungsZeilen', () => {
  it('nennt Stufe, Zeitraum und Ende-Art je Fassung', () => {
    const zeilen = wetterwarnungsZeilen(
      verlauf([
        {
          warnung: { ...basis, beginn: 'B', ende: 'E', kennung: 'a' },
          ende_art: 'aufgehoben',
          beendet_at: 'A',
        },
        { warnung: { ...basis, kennung: 'b' }, ende_art: 'galt_bei_abschluss' },
      ]),
      z,
    );
    expect(zeilen[0]).toMatchObject({
      stufeLabel: 'Extremes Unwetter',
      zeitraum: '<B> – <E>',
      ende: 'aufgehoben <A>',
      warnzelle: null,
      beschreibung: null,
    });
    expect(zeilen[1]).toMatchObject({
      zeitraum: 'ab Ausgabe – ohne Ende',
      ende: 'galt bei Abschluss noch',
    });
  });

  it('nennt eine Warnzelle nur, wenn sie vom Einsatzort abweicht', () => {
    const [zeile] = wetterwarnungsZeilen(
      verlauf([
        {
          warnung: { ...basis, warnzelle: 'Beispielheim', kennung: 'a' },
          ende_art: 'abgelaufen',
          beendet_at: 'E',
        },
      ]),
      z,
    );
    expect(zeile?.warnzelle).toBe('Beispielheim');
    expect(zeile?.ende).toBe('abgelaufen');
  });
});

import { describe, expect, it } from 'vitest';
import type { Einsatzperiode, SchichtplanGrenzwerte } from '../../api/types';
import { buildDienstQuelle } from '../../lage/alarmZeile';
import { buildEinstufungen } from '../zeitachse';
import { werteFragen } from '../tafel/fragen';
import { hinweiseDerEinheit, type Hinweis } from './hinweise';
import { testZeile } from './testZeile';

/**
 * Gleichlauf (LLH-2501, ADR-0161): am selben Stand nennt die Alarmzeile unter „zu lang“ und „Ruhe
 * zu kurz“ genau die Einheiten, die die Frage „Ablösung fällig“ der Kräfte-Tafel trifft (LLH-2540,
 * früher die Sicht „Aufmerksamkeit“).
 */
const VORGABE: SchichtplanGrenzwerte = {
  max_dienst_minuten: 720,
  min_ruhe_minuten: 480,
  max_dienst_eigen: false,
  min_ruhe_eigen: false,
};
const w = (uhr: string) => `2026-12-06 ${uhr}:00`;
const offen = (beginn: string): Einsatzperiode => ({ beginn_at: w(beginn), anker: 'alarmierung' });
const zu = (beginn: string, ende: string): Einsatzperiode => ({
  beginn_at: w(beginn),
  anker: 'alarmierung',
  ende_at: w(ende),
  ende_art: 'entlassung',
});
const JETZT = Date.parse('2026-12-06T18:30:00Z');

describe('Alarmzeile und Frage „Ablösung fällig“ laufen gleich (LLH-2501, LLH-2540)', () => {
  it('genau die Einheiten mit „zu lang“ oder „Ruhe zu kurz“, aufgelöste nirgends', () => {
    const einheiten = [
      { id: 1, name: 'Zu lang', sortier: 1 },
      { id: 2, name: 'Ruhe kurz', sortier: 2 },
      { id: 3, name: 'Ruhig', sortier: 3 },
      { id: 4, name: 'Aufgelöst', sortier: 4, aufgeloest_at: w('17:00') },
    ];
    const perioden = [
      { einheit_id: 1, perioden: [offen('06:10')] },
      { einheit_id: 2, perioden: [zu('08:00', '14:00'), offen('16:00')] },
      { einheit_id: 3, perioden: [offen('17:00')] },
      { einheit_id: 4, perioden: [offen('05:00')] },
    ];
    const einstufungen = buildEinstufungen(einheiten, perioden, VORGABE, JETZT);

    const alarm = buildDienstQuelle(einheiten, einstufungen);
    const alarmIds = new Set([...alarm.zuLang, ...alarm.ruheZuKurz].map((b) => b.id));

    // Das Raster kennt keine aufgelösten Einheiten.
    const raster = [1, 2, 3].map((id) =>
      testZeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, children: [] }),
    );
    const hinweise = new Map<string, readonly Hinweis[]>();
    for (const z of raster) {
      const h = hinweiseDerEinheit(z, undefined, einstufungen.get(z.einheitId!));
      if (h.length > 0) hinweise.set(z.key, h);
    }
    const fragen = werteFragen({
      raster,
      einheitenZustand: 'daten',
      personal: { zustand: 'daten', liste: [] },
      rueckmeldung: { zustand: 'daten', jeZeile: new Map() },
      hinweise,
      dienstZustand: 'daten',
      erwartet: { zustand: 'daten', zeilen: [] },
      auftraegeZustand: 'daten',
      zeit: (utc) => utc,
    });

    expect(alarmIds).toEqual(new Set([1, 2]));
    expect(new Set(fragen.abloesung.einheitIds)).toEqual(alarmIds);
    expect(fragen.abloesung.zahl).toBe(alarmIds.size);
  });
});

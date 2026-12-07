import { describe, expect, it } from 'vitest';
import type { ModulFreigaben } from '../api/types';
import { alarmZiel } from './alarmZiel';
import { ALARM_FOLGE, type AlarmArt } from './alarmZeile';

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

describe('alarmZiel: jeder Eintrag führt auf seine Betroffenen (LLH-2428)', () => {
  // Als Record über alle Arten: eine neue Art ohne erwartetes Ziel bricht den Typcheck.
  const ZIEL_OHNE_BEZUG: Record<AlarmArt, string> = {
    sofort: '/einsaetze/5/meldungen?nur=sofort',
    bestaetigung: '/einsaetze/5/meldungen?nur=bestaetigung',
    vermisst: '/einsaetze/5/personen?filter=vermisst',
    kritisch: '/einsaetze/5/einsatzabschnitte?nur=kritisch',
    rueckmeldung: '/einsaetze/5/kraefteuebersicht?sicht=aufmerksamkeit',
    ausfall: '/einsaetze/5/kraefteuebersicht?sicht=aufmerksamkeit',
    auftrag: '/einsaetze/5/auftraege?nur=ueberfaellig',
    dringend: '/einsaetze/5/meldungen?nur=dringend',
    erinnerung: '/einsaetze/5/erinnerungen?nur=faellig',
    nachforderung: '/einsaetze/5/nachforderungen?nur=ueberfaellig',
    zu_lang: '/einsaetze/5/kraefteuebersicht?sicht=aufmerksamkeit',
    ruhe_zu_kurz: '/einsaetze/5/kraefteuebersicht?sicht=aufmerksamkeit',
  };

  it.each(ALARM_FOLGE)('%s ohne einzelnen Bezug', (art) => {
    expect(alarmZiel({ art, bezug: [] }, 5, FREI)).toBe(ZIEL_OHNE_BEZUG[art]);
  });

  it('genau ein kritischer Abschnitt: der Abschnitt selbst', () => {
    expect(alarmZiel({ art: 'kritisch', bezug: [3] }, 5, FREI)).toBe(
      '/einsaetze/5/einsatzabschnitte?abschnitt=3',
    );
  });

  it('mehrere kritische Abschnitte: die auf sie eingegrenzte Gliederung', () => {
    expect(alarmZiel({ art: 'kritisch', bezug: [3, 4] }, 5, FREI)).toBe(
      '/einsaetze/5/einsatzabschnitte?nur=kritisch',
    );
  });

  it('ein gesperrtes Zielmodul bekommt keinen Link', () => {
    const freigaben = { meldungen: { zugriff: false } } as unknown as ModulFreigaben;
    expect(alarmZiel({ art: 'sofort', bezug: [] }, 5, freigaben)).toBeUndefined();
    expect(alarmZiel({ art: 'auftrag', bezug: [] }, 5, freigaben)).toBe(
      '/einsaetze/5/auftraege?nur=ueberfaellig',
    );
  });
});

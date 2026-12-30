import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { Einstufung } from '../kraefte/zeitachse';
import { buildDienstQuelle, buildAlarmZeile, type AlarmQuellen } from './alarmZeile';

dayjs.extend(utc);

const JETZT = dayjs.utc('2026-11-16 14:10:00');

/** Ruhige Lage, alle Quellen geladen. */
function ruhig(): AlarmQuellen {
  return {
    meldungen: {
      zustand: 'daten',
      wert: { sofort_offen: 0, dringend_offen: 0, bestaetigung_ueberfaellig: 0 },
    },
    auftraege: { zustand: 'daten', wert: { ueberfaellig: 0 } },
    erinnerungen: { zustand: 'daten', wert: { faellig: 0 } },
    nachforderungen: { zustand: 'daten', wert: { ueberfaellig: 0 } },
    vermisst: { zustand: 'daten', wert: 0 },
    kritisch: { zustand: 'daten', wert: [] },
    rueckmeldung: { zustand: 'daten', wert: [] },
    ausfall: { zustand: 'daten', wert: [] },
    dienst: { zustand: 'daten', wert: { zuLang: [], ruheZuKurz: [] } },
  };
}

const texte = (q: AlarmQuellen) => buildAlarmZeile(q, JETZT).eintraege.map((e) => e.text);

describe('buildAlarmZeile (Spec lage-alarmzeile)', () => {
  it('ruhige Lage: keine Einträge, vollständig', () => {
    expect(buildAlarmZeile(ruhig(), JETZT)).toEqual({
      eintraege: [],
      stand: 'vollstaendig',
      fehlend: [],
      gesperrt: [],
    });
  });

  it('setzt den Trenner der Oberfläche, die Namen bleiben, wie sie sind', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      rueckmeldung: { zustand: 'daten', wert: [{ id: 1, name: 'Trupp · Nord', seitMin: 40 }] },
    };
    expect(buildAlarmZeile(q, JETZT, { trenner: ', ' }).eintraege[0]!.text).toBe(
      'Rückmeldung überfällig: Trupp · Nord, längste 40 min',
    );
  });

  it('vermisste Person steht in der Alarmrolle', () => {
    const q = { ...ruhig(), vermisst: { zustand: 'daten', wert: 1 } } as const;
    const [e] = buildAlarmZeile(q, JETZT).eintraege;
    expect(e).toMatchObject({ art: 'vermisst', rolle: 'alarm', text: '1 vermisst' });
  });

  it('frische Sofortmeldung ab Eingang, mit Alter der ältesten', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      meldungen: {
        zustand: 'daten',
        wert: {
          sofort_offen: 1,
          sofort_aelteste_at: '2026-11-16 14:09:00',
          dringend_offen: 0,
          bestaetigung_ueberfaellig: 0,
        },
      },
    };
    expect(buildAlarmZeile(q, JETZT).eintraege).toEqual([
      {
        art: 'sofort',
        rolle: 'alarm',
        text: '1 Sofortmeldung · älteste 1 min',
        voll: '1 Sofortmeldung · älteste 1 min',
        bezug: [],
      },
    ]);
  });

  it('Rückmeldung überfällig: längste zuerst, mit Dauer', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      rueckmeldung: {
        zustand: 'daten',
        wert: [
          { id: 2, name: 'Sanitätszug', seitMin: 12 },
          { id: 1, name: 'Logistiktrupp', seitMin: 47 },
        ],
      },
    };
    const [e] = buildAlarmZeile(q, JETZT).eintraege;
    expect(e.text).toBe('Rückmeldung überfällig: Logistiktrupp, Sanitätszug · längste 47 min');
    expect(e.bezug).toEqual([1, 2]);
  });

  it('nennt lange Wartezeiten in Stunden und die erste Minute „< 1 min“ (LLH-1750)', () => {
    const mit = (seitMin: number): AlarmQuellen => ({
      ...ruhig(),
      rueckmeldung: { zustand: 'daten', wert: [{ id: 1, name: 'Logistiktrupp', seitMin }] },
    });
    expect(buildAlarmZeile(mit(301), JETZT).eintraege[0].text).toMatch(/· längste 5 h 01 min$/);
    expect(buildAlarmZeile(mit(1565), JETZT).eintraege[0].text).toMatch(/· längste 26 h 05 min$/);
    expect(buildAlarmZeile(mit(0), JETZT).eintraege[0].text).toMatch(/· längste < 1 min$/);
  });

  it('höchstens zwei Namen, der Rest als „+n“, der volle Wortlaut nennt alle', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      ausfall: {
        zustand: 'daten',
        wert: [
          { id: 1, name: 'A' },
          { id: 2, name: 'B' },
          { id: 3, name: 'C' },
        ],
      },
    };
    const [e] = buildAlarmZeile(q, JETZT).eintraege;
    expect(e.text).toBe('Ausfall: A, B +1');
    expect(e.voll).toBe('Ausfall: A, B, C');
    expect(e.bezug).toEqual([1, 2, 3]);
  });

  it('kritischer Abschnitt mit Namen, Achtung-Arten in der Achtungsrolle', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      kritisch: { zustand: 'daten', wert: [{ id: 4, name: 'UHS Turnhalle' }] },
      erinnerungen: { zustand: 'daten', wert: { faellig: 1 } },
      nachforderungen: { zustand: 'daten', wert: { ueberfaellig: 2 } },
      meldungen: {
        zustand: 'daten',
        wert: { sofort_offen: 0, dringend_offen: 1, bestaetigung_ueberfaellig: 0 },
      },
    };
    expect(buildAlarmZeile(q, JETZT).eintraege.map((e) => [e.text, e.rolle])).toEqual([
      ['kritisch: UHS Turnhalle', 'alarm'],
      ['1 dringend', 'achtung'],
      ['1 Erinnerung fällig', 'achtung'],
      ['2 Nachforderungen überfällig', 'achtung'],
    ]);
  });

  it('Rot vor Gelb: überfälliger Auftrag vor fälliger Erinnerung', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      erinnerungen: { zustand: 'daten', wert: { faellig: 1 } },
      auftraege: { zustand: 'daten', wert: { ueberfaellig: 1 } },
    };
    expect(texte(q)).toEqual(['1 Auftrag überfällig', '1 Erinnerung fällig']);
  });

  it('feste Folge in der Alarmrolle: Sofort, vermisst, Auftrag', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      auftraege: { zustand: 'daten', wert: { ueberfaellig: 2 } },
      vermisst: { zustand: 'daten', wert: 1 },
      meldungen: {
        zustand: 'daten',
        wert: { sofort_offen: 3, dringend_offen: 0, bestaetigung_ueberfaellig: 2 },
      },
    };
    expect(texte(q)).toEqual([
      '3 Sofortmeldungen',
      '2 Bestätigungen überfällig',
      '1 vermisst',
      '2 Aufträge überfällig',
    ]);
  });

  it('alle zwölf Arten in der Folge der Spec', () => {
    const q: AlarmQuellen = {
      meldungen: {
        zustand: 'daten',
        wert: { sofort_offen: 1, dringend_offen: 1, bestaetigung_ueberfaellig: 1 },
      },
      auftraege: { zustand: 'daten', wert: { ueberfaellig: 1 } },
      erinnerungen: { zustand: 'daten', wert: { faellig: 1 } },
      nachforderungen: { zustand: 'daten', wert: { ueberfaellig: 1 } },
      vermisst: { zustand: 'daten', wert: 1 },
      kritisch: { zustand: 'daten', wert: [{ id: 1, name: 'EA' }] },
      rueckmeldung: { zustand: 'daten', wert: [{ id: 1, name: 'T', seitMin: 5 }] },
      ausfall: { zustand: 'daten', wert: [{ id: 1, name: 'T' }] },
      dienst: {
        zustand: 'daten',
        wert: { zuLang: [{ id: 1, name: 'T' }], ruheZuKurz: [{ id: 2, name: 'U' }] },
      },
    };
    expect(buildAlarmZeile(q, JETZT).eintraege.map((e) => e.art)).toEqual([
      'sofort',
      'bestaetigung',
      'vermisst',
      'kritisch',
      'rueckmeldung',
      'ausfall',
      'auftrag',
      'dringend',
      'erinnerung',
      'nachforderung',
      'zu_lang',
      'ruhe_zu_kurz',
    ]);
  });

  it('Dienstzeiten in der Rolle Achtung, mit Namen (LLH-2277)', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      dienst: {
        zustand: 'daten',
        wert: { zuLang: [{ id: 3, name: 'Florian 1' }], ruheZuKurz: [] },
      },
    };
    const [e] = buildAlarmZeile(q, JETZT).eintraege;
    expect(e).toMatchObject({ art: 'zu_lang', rolle: 'achtung', text: 'zu lang: Florian 1' });
    expect(e.bezug).toEqual([3]);
  });

  it('gescheiterte Quelle: unvollständig, nie Ruhe', () => {
    const q: AlarmQuellen = { ...ruhig(), rueckmeldung: { zustand: 'fehler' } };
    expect(buildAlarmZeile(q, JETZT)).toEqual({
      eintraege: [],
      stand: 'unvollstaendig',
      fehlend: ['Rückmeldungen'],
      gesperrt: [],
    });
  });

  it('unterbrochene Live-Verbindung: nie Ruhe, auch nicht beim Laden; Einträge bleiben', () => {
    expect(buildAlarmZeile(ruhig(), JETZT, { liveUnterbrochen: true })).toEqual({
      eintraege: [],
      stand: 'unvollstaendig',
      fehlend: ['Live-Verbindung'],
      gesperrt: [],
    });
    const q: AlarmQuellen = {
      ...ruhig(),
      vermisst: { zustand: 'daten', wert: 2 },
      meldungen: { zustand: 'laden' },
      rueckmeldung: { zustand: 'fehler' },
    };
    const z = buildAlarmZeile(q, JETZT, { liveUnterbrochen: true });
    expect(z.stand).toBe('unvollstaendig');
    expect(z.fehlend).toEqual(['Live-Verbindung', 'Rückmeldungen']);
    expect(z.eintraege.map((e) => e.art)).toEqual(['vermisst']);
  });

  it('ladende Quelle: lädt', () => {
    const q: AlarmQuellen = { ...ruhig(), meldungen: { zustand: 'laden' } };
    expect(buildAlarmZeile(q, JETZT).stand).toBe('laedt');
  });

  it('nicht erlaubtes Modul: ohne Eintrag, Stand vollständig, als gesperrt genannt (LLH-2277)', () => {
    const q: AlarmQuellen = {
      ...ruhig(),
      auftraege: { zustand: 'gesperrt' },
      meldungen: { zustand: 'gesperrt' },
    };
    expect(buildAlarmZeile(q, JETZT)).toEqual({
      eintraege: [],
      stand: 'vollstaendig',
      fehlend: [],
      gesperrt: ['Meldungen', 'Aufträge'],
    });
  });

  it('Quelle, die es nicht gibt (Monitor an älterem Server), zählt nicht als unvollständig', () => {
    const q: AlarmQuellen = { ...ruhig(), ausfall: null };
    expect(buildAlarmZeile(q, JETZT).stand).toBe('vollstaendig');
  });
});

describe('buildDienstQuelle (LLH-2501)', () => {
  const stufe = (wort: Einstufung['wort']): Einstufung => ({
    wort,
    streckeBeginnAt: '2026-11-16 01:00:00',
    streckeMinuten: 800,
    ruheMinuten: null,
  });
  it('ordnet nach sortier und trennt zu lang von Ruhe zu kurz', () => {
    const einheiten = [
      { id: 1, name: 'B', sortier: 2 },
      { id: 2, name: 'A', sortier: 1 },
      { id: 3, name: 'C', sortier: 3 },
      { id: 4, name: 'D', sortier: 0 },
    ];
    const m = new Map([
      [1, stufe('zu_lang')],
      [2, stufe('zu_lang')],
      [3, stufe('ruhe_zu_kurz')],
    ]);
    expect(buildDienstQuelle(einheiten, m)).toEqual({
      zuLang: [
        { id: 2, name: 'A' },
        { id: 1, name: 'B' },
      ],
      ruheZuKurz: [{ id: 3, name: 'C' }],
    });
  });
});

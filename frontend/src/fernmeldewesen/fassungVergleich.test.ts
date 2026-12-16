import { describe, expect, it } from 'vitest';
import { abschnitt, daten, einheit, fs, quellen, sg, stelle } from '../test/fernmeldenetz';
import {
  AENDERUNG_MAX,
  AENDERUNGEN_MAX,
  abschnittName,
  aenderungenSeit,
  stellenStand,
  zeilenFuerDieFassung,
} from './fassungVergleich';

const TMO = sg(1, 'TMO', 'TMO 311_F_EL');
const DMO = sg(2, 'DMO', 'DMO 505');

describe('abschnittName', () => {
  it('stellt die Kurzbezeichnung vor den Namen, wie der ETB-Text des Servers', () => {
    expect(abschnittName({ name: 'Sanitätsdienst', kurzbezeichnung: 'EA 1' })).toBe(
      'EA 1 Sanitätsdienst',
    );
    expect(abschnittName({ name: 'Sanitätsdienst', kurzbezeichnung: ' ' })).toBe('Sanitätsdienst');
  });
});

describe('aenderungenSeit', () => {
  const alt = quellen({
    abschnitte: daten([
      abschnitt(4, { name: 'Personensuche', kurzbezeichnung: 'EA 4', sprechgruppen: [DMO] }),
    ]),
    einheiten: daten([einheit(9, { name: 'Sanitätstrupp', funkrufname: 'Rotkreuz 1-83-1' })]),
  });

  it('ohne Änderung keine Zeile', () => {
    expect(aenderungenSeit(alt, alt)).toEqual([]);
  });

  it('nennt hinzu, weg und geänderte Angaben je Stelle in der Reihenfolge des Plans', () => {
    const neu = quellen({
      fuehrungsstelle: fs({ rufname: 'Rotkreuz Musterstadt 10' }),
      abschnitte: daten([
        abschnitt(4, { name: 'Personensuche', kurzbezeichnung: 'EA 4', sprechgruppen: [TMO] }),
      ]),
      einheiten: daten([einheit(12, { name: 'Logistiktrupp', funkrufname: 'Musterstadt 93-1' })]),
      stellen: daten([stelle(3, 'leitstelle', { bezeichnung: 'ILS Musterstadt' })]),
    });
    expect(aenderungenSeit(alt, neu)).toEqual([
      '+ Führungsstelle · Rufname Rotkreuz Musterstadt 10',
      '~ EA 4 Personensuche · Sprechgruppe DMO 505 → TMO 311_F_EL',
      '+ Logistiktrupp · Rufname Musterstadt 93-1',
      '− Sanitätstrupp',
      '+ ILS Musterstadt',
    ]);
  });

  it('nennt Rufname, Leitung, Abschnitt und Verbindung einzeln', () => {
    const neu = quellen({
      abschnitte: alt.abschnitte,
      einheiten: daten([
        einheit(9, {
          name: 'Sanitätstrupp',
          funkrufname: 'Rotkreuz 1-83-2',
          fuehrer_name: 'Truppführer A',
          abschnitt_id: 4,
          verbindungen: [{ id: 1, mittel: 'mobil', wert: '0170 000000' }],
        }),
      ]),
    });
    expect(aenderungenSeit(alt, neu)).toEqual([
      '~ Sanitätstrupp · Rufname Rotkreuz 1-83-1 → Rotkreuz 1-83-2',
      '~ Sanitätstrupp · Leitung — → Truppführer A',
      '~ Sanitätstrupp · Abschnitt — → EA 4 Personensuche',
      '~ Sanitätstrupp · Verbindung — → Mobil 0170 000000',
    ]);
  });

  it('eine umbenannte Stelle bleibt dieselbe (Schlüssel, nicht Name)', () => {
    const neu = quellen({
      abschnitte: alt.abschnitte,
      einheiten: daten([einheit(9, { name: 'San-Trupp 1', funkrufname: 'Rotkreuz 1-83-1' })]),
    });
    expect(aenderungenSeit(alt, neu)).toEqual(['~ Sanitätstrupp · Name → San-Trupp 1']);
  });

  it('fehlt eine Quelle auf einer Seite, gibt es keinen Vergleich statt „alle weg“', () => {
    const neu = quellen({ einheiten: { zustand: 'gesperrt', daten: [] } });
    expect(aenderungenSeit(alt, neu)).toBeNull();
    expect(aenderungenSeit(neu, alt)).toBeNull();
  });

  it('vergleicht nur die Stellen des Ausschnitts', () => {
    const neu = quellen({
      abschnitte: daten([
        abschnitt(4, { name: 'Personensuche', kurzbezeichnung: 'EA 4', sprechgruppen: [TMO] }),
      ]),
      einheiten: daten([einheit(12, { name: 'Logistiktrupp' })]),
    });
    const nur = new Set(['ab-4']);
    expect(aenderungenSeit(alt, neu, { alt: nur, neu: nur })).toEqual([
      '~ EA 4 Personensuche · Sprechgruppe DMO 505 → TMO 311_F_EL',
    ]);
  });
});

describe('stellenStand', () => {
  it('benennt eine Stelle des Kommunikationsplans nach Bezeichnung, sonst nach Art', () => {
    const s = stellenStand(
      quellen({
        stellen: daten([
          { ...stelle(1, 'behoerde', { kanaele: [[TMO, 'bestehend']] }), bezeichnung: null },
        ]),
      }),
    );
    expect(s?.get('ks-1')).toMatchObject({ name: 'Behörde', sprechgruppen: ['TMO 311_F_EL'] });
  });

  it('eine nicht erfasste Führungsstelle ist keine Stelle', () => {
    expect(stellenStand(quellen({ fuehrungsstelle: fs() }))?.has('fs')).toBe(false);
  });
});

describe('zeilenFuerDieFassung', () => {
  it('kürzt lange Zeilen und fasst den Überhang in der letzten Zeile zusammen', () => {
    const lang = 'x'.repeat(AENDERUNG_MAX + 10);
    expect([...zeilenFuerDieFassung([lang])[0]!]).toHaveLength(AENDERUNG_MAX);
    const viele = Array.from({ length: AENDERUNGEN_MAX + 5 }, (_, i) => `+ Stelle ${i}`);
    const z = zeilenFuerDieFassung(viele);
    expect(z).toHaveLength(AENDERUNGEN_MAX);
    expect(z[z.length - 1]).toBe('und 6 weitere Änderungen');
  });
});

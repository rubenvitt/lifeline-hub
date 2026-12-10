import { describe, expect, it } from 'vitest';
import {
  bilanzAblesung,
  bilanzAussage,
  bilanzFehler,
  bilanzSaeulen,
  bilanzWert,
  type Bilanzschritt,
} from './bilanzKern';

type K = 'zugang' | 'ab' | 'uhs' | 'unterwegs' | 'bestand';

const SCHRITTE: Bilanzschritt<K>[] = [
  { art: 'start', schluessel: 'zugang', wort: 'erfasst', wert: 10 },
  { art: 'ab', schluessel: 'ab', wort: 'entlassen', wert: 4 },
  { art: 'ab', schluessel: 'ab', wort: 'verstorben', wert: 0 },
  { art: 'ab', schluessel: 'ab', wort: 'übergeben', wert: 3 },
  {
    art: 'ende',
    schluessel: 'bestand',
    wort: 'in Versorgung',
    wert: 3,
    teile: [
      { schluessel: 'uhs', wort: 'in UHS', wert: 2 },
      { schluessel: 'unterwegs', wort: 'unterwegs', wert: 1 },
    ],
  },
];

describe('bilanzSaeulen', () => {
  it('Start und Ende auf der Grundlinie, Abgänge schweben über dem Stand danach', () => {
    const b = bilanzSaeulen(SCHRITTE);
    expect(b.sockel).toEqual([0, 6, 6, 3, 0]);
    expect(b.baender[0]).toMatchObject({ zugang: 10 });
    expect(b.baender[1]).toMatchObject({ ab: 4 });
    expect(b.baender[2]).toMatchObject({ ab: 0 });
    // Die Endsäule stapelt ihre Teile in deren Folge.
    expect(b.baender[4]).toMatchObject({ uhs: 2, unterwegs: 1, bestand: 0 });
    expect(b.folge).toEqual(['zugang', 'ab', 'uhs', 'unterwegs', 'bestand']);
    // Stand nach jeder Säule: daran hängen die Verbindungslinien.
    expect(b.staende).toEqual([10, 6, 6, 3, 3]);
    expect(b.hoechster).toBe(10);
  });

  it('ohne Teile trägt die Endsäule ihren eigenen Ton', () => {
    const b = bilanzSaeulen<K>([
      { art: 'start', schluessel: 'zugang', wort: 'geführt', wert: 5 },
      { art: 'ab', schluessel: 'ab', wort: 'entlassen', wert: 2 },
      { art: 'ende', schluessel: 'bestand', wort: 'im Einsatz', wert: 3 },
    ]);
    expect(b.baender[2]).toMatchObject({ bestand: 3 });
  });
});

describe('bilanzFehler', () => {
  it('eine stimmige Bilanz hat keinen Fehler', () => {
    expect(bilanzFehler(SCHRITTE)).toBeNull();
  });

  it('Start − Abgänge ≠ Ende ist ein Fehler, keine stille Korrektur', () => {
    const falsch = SCHRITTE.map((s) => (s.art === 'ende' ? { ...s, wert: 4 } : s));
    expect(bilanzFehler(falsch)).toMatch(/ergibt 3, Ende 4/);
  });

  it('Teile, die nicht das Ende ergeben, sind ein Fehler', () => {
    const falsch = SCHRITTE.map((s) =>
      s.art === 'ende'
        ? { ...s, teile: [{ schluessel: 'uhs' as const, wort: 'in UHS', wert: 1 }] }
        : s,
    );
    expect(bilanzFehler(falsch)).toMatch(/Teile/);
  });

  it('Start zuerst, Ende zuletzt', () => {
    expect(bilanzFehler(SCHRITTE.slice(1))).toMatch(/Start/);
    expect(bilanzFehler(SCHRITTE.slice(0, -1))).toMatch(/Ende/);
  });
});

describe('Wort und Zahl', () => {
  it('Abgänge tragen ein Minus, eine 0 bleibt 0', () => {
    expect(SCHRITTE.map(bilanzWert)).toEqual(['10', '−4', '0', '−3', '3']);
  });

  it('Aussage nennt jeden Schritt mit Wort und Zahl', () => {
    expect(bilanzAussage('Betroffene', SCHRITTE)).toBe(
      'Betroffene: erfasst 10, entlassen 4, verstorben 0, übergeben 3, ergibt in Versorgung 3.',
    );
  });

  it('Ablesung der Endsäule zählt ihre Teile auf', () => {
    expect(bilanzAblesung(SCHRITTE[4])).toEqual({
      kopf: 'in Versorgung',
      wert: '3',
      zeilen: [
        { wort: 'in UHS', wert: '2', schluessel: 'uhs' },
        { wort: 'unterwegs', wert: '1', schluessel: 'unterwegs' },
      ],
    });
    expect(bilanzAblesung(SCHRITTE[1])).toEqual({ kopf: 'entlassen', wert: '−4', zeilen: [] });
  });
});

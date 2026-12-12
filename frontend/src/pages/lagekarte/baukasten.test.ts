import { describe, expect, it } from 'vitest';
import { drawAnySpec, parseAnySpec } from '@einsatzzeichen/core/exact';
import type { AnySpec, SymbolSpec } from '@einsatzzeichen/schema';
import { wortkatalog } from '../../zeichen/wortkatalog';
import {
  ARTEN,
  FAHRZEUGE,
  aufgabeOptionen,
  aufgabeVon,
  artVon,
  fahrzeugVon,
  farbOptionen,
  funktionOptionen,
  funktionVon,
  grundformOptionen,
  mitArt,
  mitAufgabe,
  mitFahrzeug,
  mitFarbe,
  mitFunktion,
  mitGrundform,
  mitOrganisation,
  mitStaerke,
  mitZustand,
  mitBoxSymbol,
  boxSymbolOptionen,
  organisationOptionen,
  organisationVon,
  staerkeOptionen,
  staerkeVon,
  zustandOptionen,
  type Art,
} from './baukasten';

function zeichnet(spec: AnySpec | null): boolean {
  if (!spec) return false;
  try {
    drawAnySpec(spec);
    return true;
  } catch {
    return false;
  }
}

/** Jede Wahl, die an einem Entwurf angeboten wird, mit ihrer Wirkung. */
function angebote(spec: AnySpec): { schritt: string; wert: string; neu: AnySpec | null }[] {
  const liste: { schritt: string; wert: string; neu: AnySpec | null }[] = [];
  const art = artVon(spec);
  if (art === 'fahrzeug') {
    for (const f of FAHRZEUGE)
      liste.push({ schritt: 'fahrzeug', wert: f.wert, neu: mitFahrzeug(spec, f.wert) });
  }
  if (art === 'fuehrung') {
    for (const o of funktionOptionen(spec)) {
      liste.push({ schritt: 'funktion', wert: o.wert, neu: mitFunktion(spec, o.wert) });
    }
  }
  for (const o of aufgabeOptionen(spec)) {
    liste.push({ schritt: 'aufgabe', wert: o.wert, neu: mitAufgabe(spec, o.wert) });
  }
  for (const o of organisationOptionen(spec)) {
    liste.push({ schritt: 'organisation', wert: o.wert, neu: mitOrganisation(spec, o.wert) });
  }
  for (const o of staerkeOptionen(spec)) {
    liste.push({ schritt: 'staerke', wert: o.wert, neu: mitStaerke(spec, o.wert) });
  }
  for (const o of zustandOptionen(spec)) {
    liste.push({ schritt: 'zustand', wert: o.wert, neu: mitZustand(spec, o.wert) });
  }
  for (const o of boxSymbolOptionen(spec)) {
    liste.push({ schritt: 'box', wert: o.wert, neu: mitBoxSymbol(spec, o.wert) });
  }
  for (const o of farbOptionen(spec)) {
    liste.push({ schritt: 'farbe', wert: o.wert, neu: mitFarbe(spec, o.wert) });
  }
  return liste;
}

const START_ARTEN = ARTEN.map((a) => a.wert).filter(
  (a): a is Exclude<Art, 'symbol'> => a !== 'symbol',
);

describe('Baukasten: Abbildung der Wörter (LLH-2578)', () => {
  it('jede Art aus Schritt 1 außer „nur Symbol“ beginnt mit einem Zeichen, das zeichnet, und liest sich zurück', () => {
    for (const art of START_ARTEN) {
      const spec = mitArt(null, art);
      expect(zeichnet(spec), art).toBe(true);
      expect(artVon(spec), art).toBe(art);
    }
    expect(mitArt(null, 'symbol')).toBeNull();
  });

  it('Wächter: kein angebotener Wert an einer Art ergibt ein Zeichen, das nicht zeichnet', () => {
    const fehler: string[] = [];
    for (const art of START_ARTEN) {
      const start = mitArt(null, art)!;
      for (const { schritt, wert, neu } of angebote(start)) {
        if (!zeichnet(neu)) fehler.push(`${art} · ${schritt} · ${wert}`);
      }
    }
    expect(fehler).toEqual([]);
  }, 120_000);

  it('Wächter: kein angebotener Wert an einer Katalogvorlage ergibt ein Zeichen, das nicht zeichnet', () => {
    const fehler: string[] = [];
    for (const e of wortkatalog()) {
      const start = parseAnySpec(e.zeichenSpec);
      for (const { schritt, wert, neu } of angebote(start)) {
        if (!zeichnet(neu)) fehler.push(`${e.kuerzel} · ${schritt} · ${wert}`);
      }
    }
    expect(fehler).toEqual([]);
  }, 120_000);

  it('Wechsel der Art behält, was die neue Art zeichnet, und lässt die Führung zurück', () => {
    const einheit = mitOrganisation(mitArt(null, 'einheit'), 'hilfsorganisation')!;
    const fahrzeug = mitArt(einheit, 'fahrzeug') as SymbolSpec;
    expect(fahrzeug.kind).toBe('vehicle-land');
    expect(fahrzeug.organization).toBe('hilfsorganisation');

    const el = mitFunktion(mitArt(null, 'fuehrung'), 'einsatzleiter')!;
    const person = mitArt(el, 'person') as SymbolSpec;
    expect(person.functionRole).toBeUndefined();
    expect(person.organization).toBeUndefined();
    expect(artVon(person)).toBe('person');
  });

  it('Akzeptanz: Wasserrettungstrupp HiOrg aus Einheit · Wasserrettung · HiOrg · Trupp', () => {
    let spec: AnySpec | null = mitArt(null, 'einheit');
    expect(aufgabeOptionen(spec!).some((o) => o.wert === 'water-rescue' && o.haeufig)).toBe(true);
    spec = mitAufgabe(spec!, 'water-rescue');
    expect(organisationOptionen(spec).map((o) => o.label)).toContain('HiOrg');
    spec = mitOrganisation(spec, 'hilfsorganisation');
    expect(staerkeOptionen(spec).map((o) => o.label)).toContain('Trupp');
    spec = mitStaerke(spec, 'strength:trupp');
    expect(spec).toEqual({
      kind: 'formation',
      organization: 'hilfsorganisation',
      strength: 'trupp',
      bodyMarks: ['water-rescue'],
    });
    expect(zeichnet(spec)).toBe(true);
  });

  it('liest den RTW aus dem Katalog zurück: Fahrzeug, Kfz, Sanität, HiOrg', () => {
    const rtw = parseAnySpec(wortkatalog().find((e) => e.id === 'rtw')!.zeichenSpec);
    expect(artVon(rtw)).toBe('fahrzeug');
    expect(fahrzeugVon(rtw)).toBe('kfz');
    expect(aufgabeVon(rtw)).toBe('medical-service');
    expect(organisationVon(rtw)).toBe('hilfsorganisation');
    expect(staerkeVon(rtw)).toBeNull();
  });

  it('liest Einsatzleiter und Abschnitt als Führung mit Funktion', () => {
    const katalog = (id: string) =>
      parseAnySpec(wortkatalog().find((e) => e.id === id)!.zeichenSpec);
    expect(artVon(katalog('abschnitt'))).toBe('fuehrung');
    expect(funktionVon(katalog('abschnitt'))).toBe('abschnitt');
    const el = mitFunktion(mitArt(null, 'fuehrung'), 'einsatzleiter')!;
    expect(artVon(el)).toBe('fuehrung');
    expect(funktionVon(el)).toBe('einsatzleiter');
  });

  it('bietet die Stärke nur, wo das Zeichen eine trägt', () => {
    expect(staerkeOptionen(mitArt(null, 'einheit')!).length).toBeGreaterThan(0);
    expect(staerkeOptionen(mitArt(null, 'person')!).length).toBeGreaterThan(0);
    expect(staerkeOptionen(mitArt(null, 'fahrzeug')!)).toEqual([]);
    expect(staerkeOptionen(mitArt(null, 'gefahr')!)).toEqual([]);
  });

  it('die häufigen Aufgaben stehen vorn, in fester Reihenfolge, mit Hub-Wörtern', () => {
    const haeufig = aufgabeOptionen(mitArt(null, 'einheit')!).filter((o) => o.haeufig);
    expect(haeufig.map((o) => o.label)).toEqual([
      'Sanität',
      'Arzt',
      'Betreuung',
      'Brandbekämpfung',
      'Technische Hilfe',
      'Bergung',
      'Wasserrettung',
      'ABC',
      'Pumpen',
      'Logistik',
    ]);
  });

  it('Logistik ist das Fußband und ersetzt eine Fachaufgabe', () => {
    const san = mitAufgabe(mitArt(null, 'einheit')!, 'medical-service');
    const logistik = mitAufgabe(san, 'logistik') as SymbolSpec;
    expect(logistik.bodyVariant).toBe('foot-band');
    expect(logistik.bodyMarks).toBeUndefined();
    expect(aufgabeVon(logistik)).toBe('logistik');
    const zurueck = mitAufgabe(logistik, 'care') as SymbolSpec;
    expect(zurueck.bodyVariant).toBeUndefined();
    expect(aufgabeVon(zurueck)).toBe('care');
  });

  it('null hebt eine Wahl wieder auf', () => {
    const spec = mitStaerke(
      mitOrganisation(mitAufgabe(mitArt(null, 'einheit')!, 'care'), 'thw'),
      'strength:zug',
    );
    expect(aufgabeVon(mitAufgabe(spec, null))).toBeNull();
    expect(organisationVon(mitOrganisation(spec, null))).toBeNull();
    expect(staerkeVon(mitStaerke(spec, null))).toBeNull();
  });

  it('Grundform führt jede der Bibliothek, auch die ohne Wort in Schritt 1', () => {
    const formen = grundformOptionen().map((o) => o.wert);
    expect(formen).toContain('swap-loader-vehicle');
    const wechsellader = mitGrundform(mitArt(null, 'einheit')!, 'swap-loader-vehicle');
    expect(zeichnet(wechsellader)).toBe(true);
    expect(artVon(wechsellader)).toBeNull();
  });

  it('ein Verband wandert nicht zu Fahrzeug, Gefahr oder Grundform ohne Stärke (Review)', () => {
    const verband = mitStaerke(mitArt(null, 'einheit'), 'unitGrouping:verband-i');
    expect(staerkeVon(verband)).toBe('unitGrouping:verband-i');
    for (const art of ['fahrzeug', 'gefahr', 'gebaeude'] as Art[]) {
      expect(staerkeVon(mitArt(verband, art)), art).toBeNull();
    }
    expect(staerkeVon(mitGrundform(verband, 'vehicle-land'))).toBeNull();
    expect(staerkeVon(mitArt(mitArt(verband, 'fahrzeug'), 'einheit'))).toBeNull();
  });

  it('eine Organisation kippt die Art nicht um (Review)', () => {
    const wasser = mitAufgabe(mitArt(null, 'einheit'), 'water-rescue');
    const fuehrungOrg = mitOrganisation(wasser, 'fuehrung-leitung');
    expect(artVon(fuehrungOrg)).toBe('einheit');
    expect(aufgabeVon(fuehrungOrg)).toBe('water-rescue');
    // Führungstrupp bleibt Einheit, auch wenn die Organisation nach der Stärke kommt.
    const trupp = mitOrganisation(
      mitStaerke(mitArt(null, 'einheit'), 'strength:trupp'),
      'fuehrung-leitung',
    );
    expect(artVon(trupp)).toBe('einheit');
    // Bei „Führung“ bietet der Baukasten keine Organisation an.
    expect(organisationOptionen(mitArt(null, 'fuehrung'))).toEqual([]);
  });
});

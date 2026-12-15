import { describe, expect, it } from 'vitest';
import {
  LUECKE_ATTRIBUT,
  lueckenAnsage,
  lueckenImDom,
  lueckenSchluessel,
  naechsteLuecke,
  teileLueckenSchluessel,
} from './lueckenFolge';

/** Folge der Lücken im Kopf der Pläne (LLH-2603): ‹ › umlaufend, Schlüssel `<element>:<art>`. */

describe('naechsteLuecke', () => {
  it('ohne Stand: vorwärts die erste, rückwärts die letzte', () => {
    expect(naechsteLuecke(3, null, 1)).toBe(0);
    expect(naechsteLuecke(3, null, -1)).toBe(2);
  });

  it('läuft am Ende wieder vorn an und umgekehrt', () => {
    expect(naechsteLuecke(3, 0, 1)).toBe(1);
    expect(naechsteLuecke(3, 2, 1)).toBe(0);
    expect(naechsteLuecke(3, 0, -1)).toBe(2);
  });

  it('erreicht jede Lücke genau einmal je Runde', () => {
    let i: number | null = null;
    const besucht: number[] = [];
    for (let n = 0; n < 5; n += 1) {
      i = naechsteLuecke(5, i, 1);
      besucht.push(i!);
    }
    expect(besucht).toEqual([0, 1, 2, 3, 4]);
  });

  it('ohne Lücken kein Ziel; ein veralteter Stand beginnt neu', () => {
    expect(naechsteLuecke(0, null, 1)).toBeNull();
    expect(naechsteLuecke(2, 7, 1)).toBe(0);
  });
});

describe('Schlüssel', () => {
  it('hin und zurück, auch mit Doppelpunkt im Element', () => {
    expect(lueckenSchluessel('eh-10', 'ohne-telefon')).toBe('eh-10:ohne-telefon');
    expect(teileLueckenSchluessel('eh-10:ohne-telefon')).toEqual({
      element: 'eh-10',
      art: 'ohne-telefon',
    });
    expect(teileLueckenSchluessel('sg-2~eh-10:ein-teilnehmer')).toEqual({
      element: 'sg-2~eh-10',
      art: 'ein-teilnehmer',
    });
    expect(teileLueckenSchluessel('eh-10:unbekannt')).toBeNull();
    expect(teileLueckenSchluessel(':leitstelle')).toBeNull();
  });
});

describe('lueckenImDom', () => {
  it('DOM-Folge, je Schlüssel das erste Vorkommen', () => {
    const wurzel = document.createElement('div');
    wurzel.innerHTML = `
      <span ${LUECKE_ATTRIBUT}="ab-1:ohne-sprechgruppe">a</span>
      <span ${LUECKE_ATTRIBUT}="eh-10:ohne-telefon">b</span>
      <span ${LUECKE_ATTRIBUT}="ab-1:ohne-sprechgruppe">doppelt</span>
      <span>keine</span>`;
    expect(lueckenImDom(wurzel).map((el) => el.textContent)).toEqual(['a', 'b']);
  });
});

describe('lueckenAnsage', () => {
  it('Position ab 1, Name dahinter', () => {
    expect(lueckenAnsage(2, 7, ' EA 4, kein Telefon ')).toBe('Lücke 3 von 7: EA 4, kein Telefon');
    expect(lueckenAnsage(0, 1, '')).toBe('Lücke 1 von 1');
  });
});

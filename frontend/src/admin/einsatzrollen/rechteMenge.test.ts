import { describe, expect, it } from 'vitest';
import { MODUL_KEYS, istModulAusblendbar } from '../../einsatz/modulRegistry';
import { umschalten, zusammenfassung, zustand } from './rechteMenge';

const ETB_LESEN = 'module:etb:read';
const ETB_ERFASSEN = 'module:etb:record';
const ETB_SCHREIBEN = 'module:etb:write';
const LAGEKARTE_LESEN = 'module:lagekarte:read';
const LAGEKARTE = 'module:lagekarte:write';
const LAGEBERICHTE_LESEN = 'module:lageberichte:read';
const LAGEBERICHTE = 'module:lageberichte:write';

/** Lesen in allen Modulen: die Menge, mit der „Neue Rolle“ beginnt (LLH-2526). */
const ALLES_LESEN = MODUL_KEYS.filter(istModulAusblendbar).map((m) => `module:${m}:read`);

/** Eine Gruppe wie die Kopfzeile „Lage · Schreiben“ der Matrix. */
const LAGE = { rechte: [LAGEKARTE, LAGEBERICHTE] };

describe('rechteMenge', () => {
  it('Gruppe an schaltet alle ihre Rechte an, mit Lesen', () => {
    const menge = umschalten(LAGE, new Set());
    expect([...menge].sort()).toEqual([
      LAGEBERICHTE_LESEN,
      LAGEBERICHTE,
      LAGEKARTE_LESEN,
      LAGEKARTE,
    ]);
    expect(zustand(LAGE, menge)).toBe('an');
  });

  it('eine volle Gruppe schaltet aus, eine teilweise an', () => {
    const voll = new Set([LAGEKARTE_LESEN, LAGEKARTE, LAGEBERICHTE_LESEN, LAGEBERICHTE]);
    expect([...umschalten(LAGE, voll)].sort()).toEqual([LAGEBERICHTE_LESEN, LAGEKARTE_LESEN]);
    expect([...umschalten(LAGE, new Set([LAGEKARTE_LESEN, LAGEKARTE]))].sort()).toEqual([
      LAGEBERICHTE_LESEN,
      LAGEBERICHTE,
      LAGEKARTE_LESEN,
      LAGEKARTE,
    ]);
  });

  it('ein Recht ab macht die Gruppe zu „teil“', () => {
    const voll = new Set([LAGEKARTE_LESEN, LAGEKARTE, LAGEBERICHTE_LESEN, LAGEBERICHTE]);
    expect(zustand(LAGE, umschalten(LAGEBERICHTE, voll))).toBe('teil');
    expect(zustand(LAGE, new Set())).toBe('aus');
  });

  it('Schreiben an setzt Erfassen und Lesen mit', () => {
    expect([...umschalten(ETB_SCHREIBEN, new Set())].sort()).toEqual([
      ETB_LESEN,
      ETB_ERFASSEN,
      ETB_SCHREIBEN,
    ]);
  });

  it('Erfassen an setzt Lesen mit', () => {
    expect([...umschalten(ETB_ERFASSEN, new Set())].sort()).toEqual([ETB_LESEN, ETB_ERFASSEN]);
  });

  it('Erfassen ab nimmt Schreiben mit, Lesen bleibt', () => {
    expect([
      ...umschalten(ETB_ERFASSEN, new Set([ETB_LESEN, ETB_ERFASSEN, ETB_SCHREIBEN])),
    ]).toEqual([ETB_LESEN]);
  });

  it('Lesen ab nimmt Erfassen und Schreiben mit', () => {
    expect(umschalten(ETB_LESEN, new Set([ETB_LESEN, ETB_ERFASSEN, ETB_SCHREIBEN])).size).toBe(0);
    expect(umschalten(LAGEKARTE_LESEN, new Set([LAGEKARTE_LESEN, LAGEKARTE])).size).toBe(0);
  });

  it('Schreiben in einem Modul ohne Erfassen setzt nur Schreiben und Lesen', () => {
    expect([...umschalten(LAGEKARTE, new Set())].sort()).toEqual([LAGEKARTE_LESEN, LAGEKARTE]);
  });

  it('eine Spalte Schreiben an setzt Erfassen und Lesen in denselben Modulen', () => {
    const spalte = { rechte: [ETB_SCHREIBEN, 'module:chat:write'] };
    expect([...umschalten(spalte, new Set())].sort()).toEqual([
      'module:chat:read',
      'module:chat:record',
      'module:chat:write',
      ETB_LESEN,
      ETB_ERFASSEN,
      ETB_SCHREIBEN,
    ]);
  });

  it('lässt die übergebene Menge unverändert', () => {
    const menge = new Set([LAGEKARTE_LESEN, LAGEKARTE]);
    umschalten(LAGEKARTE, menge);
    expect([...menge]).toEqual([LAGEKARTE_LESEN, LAGEKARTE]);
  });

  it('fasst die Menge in einer Zeile zusammen wie der Server', () => {
    expect(ALLES_LESEN).toHaveLength(32);
    expect(zusammenfassung(new Set(ALLES_LESEN))).toBe('liest nur');
    expect(zusammenfassung(new Set())).toBe('liest kein Modul');
    expect(zusammenfassung(new Set(ALLES_LESEN.slice(0, 5)))).toBe('liest 5 von 32 Modulen');
    expect(zusammenfassung(new Set([...ALLES_LESEN, LAGEKARTE]))).toBe('schreibt in 1 Modul');
    expect(
      zusammenfassung(
        new Set([
          ...ALLES_LESEN,
          LAGEKARTE,
          ETB_ERFASSEN,
          'module:chat:record',
          'incident:edit',
          'incident:members',
          'incident:leadership',
        ]),
      ),
    ).toBe(
      'schreibt in 1 Modul; erfasst in 2 Modulen; verwaltet Kopfdaten, Zugriff; gehört zur Führung',
    );
  });
});

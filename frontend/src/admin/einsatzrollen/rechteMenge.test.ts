import { describe, expect, it } from 'vitest';
import { umschalten, zusammenfassung, zustand } from './rechteMenge';

const ETB_ERFASSEN = 'module:etb:record';
const ETB_SCHREIBEN = 'module:etb:write';
const LAGEKARTE = 'module:lagekarte:write';
const LAGEBERICHTE = 'module:lageberichte:write';

/** Eine Gruppe wie die Kopfzeile „Lage · Schreiben“ der Matrix. */
const LAGE = { rechte: [LAGEKARTE, LAGEBERICHTE] };

describe('rechteMenge', () => {
  it('Gruppe an schaltet alle ihre Rechte an', () => {
    const menge = umschalten(LAGE, new Set());
    expect([...menge].sort()).toEqual([LAGEBERICHTE, LAGEKARTE]);
    expect(zustand(LAGE, menge)).toBe('an');
  });

  it('eine volle Gruppe schaltet aus, eine teilweise an', () => {
    expect(umschalten(LAGE, new Set([LAGEKARTE, LAGEBERICHTE])).size).toBe(0);
    expect([...umschalten(LAGE, new Set([LAGEKARTE]))].sort()).toEqual([LAGEBERICHTE, LAGEKARTE]);
  });

  it('ein Recht ab macht die Gruppe zu „teil“', () => {
    const menge = umschalten(LAGEBERICHTE, new Set([LAGEKARTE, LAGEBERICHTE]));
    expect(zustand(LAGE, menge)).toBe('teil');
    expect(zustand(LAGE, new Set())).toBe('aus');
  });

  it('Schreiben an setzt Erfassen mit', () => {
    expect([...umschalten(ETB_SCHREIBEN, new Set())].sort()).toEqual([ETB_ERFASSEN, ETB_SCHREIBEN]);
  });

  it('Erfassen ab nimmt Schreiben mit', () => {
    expect(umschalten(ETB_ERFASSEN, new Set([ETB_ERFASSEN, ETB_SCHREIBEN])).size).toBe(0);
  });

  it('Schreiben in einem Modul ohne Erfassen setzt nur Schreiben', () => {
    expect([...umschalten(LAGEKARTE, new Set())]).toEqual([LAGEKARTE]);
  });

  it('eine Spalte Schreiben an setzt Erfassen in denselben Modulen', () => {
    const spalte = { rechte: [ETB_SCHREIBEN, 'module:chat:write'] };
    expect([...umschalten(spalte, new Set())].sort()).toEqual([
      'module:chat:record',
      'module:chat:write',
      ETB_ERFASSEN,
      ETB_SCHREIBEN,
    ]);
  });

  it('lässt die übergebene Menge unverändert', () => {
    const menge = new Set([LAGEKARTE]);
    umschalten(LAGEKARTE, menge);
    expect([...menge]).toEqual([LAGEKARTE]);
  });

  it('fasst die Menge in einer Zeile zusammen wie der Server', () => {
    expect(zusammenfassung(new Set())).toBe('liest nur');
    expect(zusammenfassung(new Set([LAGEKARTE]))).toBe('schreibt in 1 Modul');
    expect(
      zusammenfassung(
        new Set([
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

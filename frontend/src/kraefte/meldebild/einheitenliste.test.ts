import { describe, expect, it } from 'vitest';
import type { RasterZeile } from '../meldebildRaster';
import { testZeile } from './testZeile';
import { funkrufKurz, istFrei } from './einheitenliste';

const zeile = testZeile;

const fahrzeug = (id: number, kategorie: RasterZeile['kategorie'] = 'gebunden') =>
  zeile({
    key: `ef-${id}`,
    art: 'fahrzeug',
    bezeichnung: `Rotkreuz Musterstadt 83-${id}`,
    status: { ton: 'normal', wort: 'Am Einsatzort', code: 'S4' },
    kategorie,
  });
const einheit = (id: number, kinder: RasterZeile[] = [], teil: Partial<RasterZeile> = {}) =>
  zeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, children: kinder, ...teil });

describe('funkrufKurz', () => {
  it('das letzte Wort', () => {
    expect(funkrufKurz('Rotkreuz Musterstadt 83-1')).toBe('83-1');
    expect(funkrufKurz('ELW')).toBe('ELW');
    expect(funkrufKurz('  Florian  1 ')).toBe('1');
  });
});

describe('istFrei', () => {
  it('Einheitenstatus verfügbar (Hand)', () => {
    const z = einheit(1, [], {
      einheitStatus: {
        quelle: 'hand',
        verteilung: [],
        status: { status_id: 2, label: 'Frei', kategorie: 'verfuegbar', sortier: 2 },
      },
    });
    expect(istFrei(z)).toBe(true);
  });

  it('ein freies Fahrzeug in einer gemischten Einheit', () => {
    expect(istFrei(einheit(1, [fahrzeug(1), fahrzeug(2, 'verfuegbar')]))).toBe(true);
  });

  it('nur gebunden: nicht frei; Fahrzeug einer Untereinheit zählt nicht', () => {
    expect(istFrei(einheit(1, [fahrzeug(1), einheit(2, [fahrzeug(2, 'verfuegbar')])]))).toBe(false);
  });
});

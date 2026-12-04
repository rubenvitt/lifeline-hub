import { describe, expect, it } from 'vitest';
import { schreibweiseQuery } from './schreibweise';
import { schreibweiseVarianten } from '../components/schreibweiseVarianten';

/** LLH-2435: die Schreibweise einer Ausgabe vom Server auf dem Draht. */
describe('schreibweiseQuery', () => {
  it('„Einsatz“ schickt nichts, eine feste Schreibweise ihren Wert', () => {
    expect(schreibweiseQuery('einsatz')).toBe('');
    expect(schreibweiseQuery('taktisch')).toBe('?time_notation=taktisch');
    expect(schreibweiseQuery('datum_uhrzeit')).toBe('?time_notation=datum_uhrzeit');
  });
});

describe('schreibweiseVarianten', () => {
  it('bietet die beiden festen Schreibweisen und nennt den Weg', () => {
    const gewaehlt: string[] = [];
    const v = schreibweiseVarianten('der Excel-Mappe', (w) => gewaehlt.push(w));
    expect(v.name).toBe('Schreibweise der Excel-Mappe');
    expect(v.eintraege.map((e) => e.label)).toEqual(['Taktisch', 'Datum und Uhrzeit']);
    v.eintraege.forEach((e) => e.onWahl());
    expect(gewaehlt).toEqual(['taktisch', 'datum_uhrzeit']);
  });
});

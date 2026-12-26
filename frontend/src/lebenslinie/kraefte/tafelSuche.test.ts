import { describe, expect, it } from 'vitest';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import { testZeile } from '../../kraefte/meldebild/testZeile';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { findTreffer } from './tafelSuche';

const eh = (id: number, name: string, teil: Partial<RasterZeile> = {}) =>
  testZeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, bezeichnung: name, ...teil });
const fahrzeug = (id: number, name: string, zusatz = 'RTW', children?: RasterZeile[]) =>
  testZeile({
    key: `ef-${id}`,
    art: 'fahrzeug',
    mittelId: id,
    bezeichnung: name,
    zusatz,
    children,
  });
const person = (id: number, name: string) =>
  testZeile({ key: `ep-${id}`, art: 'person', mittelId: id, bezeichnung: name });

const tafel = {
  ohne: {
    karten: [eh(3, 'Logistiktrupp', { funkrufname: 'Florian 93' })],
    nichtUebernommen: [eh(4, 'Vorauskommando')],
    nichtEingeteilt: testZeile({
      key: 'ohne',
      art: 'einheit',
      children: [person(9, 'Müller, Alex')],
    }),
    staerke: null,
  },
  spalten: [
    {
      gruppen: [
        {
          karten: [
            eh(1, 'San-Zug', {
              children: [
                fahrzeug(1, 'Rotkreuz 83-1', 'RTW', [person(1, 'Mueller, Kim')]),
                eh(2, 'Rettungsstaffel', { children: [person(2, 'Beispiel, Jo')] }),
              ],
            }),
          ],
        },
      ],
    },
  ],
} as unknown as Tafel;
const erwartet = [
  { schluessel: 'nf-4', nachforderung: { id: 4 }, titel: '1× KTW', wer: ['Rotkreuz 85-9'] },
] as unknown as ErwarteteZeile[];

const finde = (text: string) => findTreffer(tafel, erwartet, text);
const keys = (text: string) => finde(text)?.map((t) => t.key);

describe('findTreffer', () => {
  it('findet Einheiten nach Namen und Funkrufnamen, ohne auf Groß und Klein zu achten', () => {
    expect(keys('san')).toEqual(['eh-1']);
    expect(keys('florian 93')).toEqual(['eh-3']);
  });

  it('findet Fahrzeug und Person bei ihrer Einheit und nennt sie', () => {
    expect(finde('RTW 83')).toEqual([{ key: 'eh-1', namen: ['Rotkreuz 83-1'] }]);
    expect(finde('beispiel')).toEqual([{ key: 'eh-2', namen: ['Beispiel, Jo'] }]);
  });

  it('nennt die Treffer in der Folge der Tafel, auch Nicht Eingeteilte und Erwartete', () => {
    expect(finde('müller')).toEqual([
      { key: 'ohne', namen: ['Müller, Alex'] },
      { key: 'eh-1', namen: ['Mueller, Kim'] },
    ]);
    expect(keys('rotkreuz')).toEqual(['nf-4', 'eh-1']);
  });

  it('sucht ab zwei Zeichen', () => {
    expect(finde('')).toBeNull();
    expect(finde(' s ')).toBeNull();
    expect(finde('xy')).toEqual([]);
  });
});

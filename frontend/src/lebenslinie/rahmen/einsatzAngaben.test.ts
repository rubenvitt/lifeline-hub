import { describe, expect, it } from 'vitest';
import { einsatzFixture } from '../../test/fixtures';
import { nameNebenMarke } from './einsatzAngaben';

const uebung = (bezeichnung: string) =>
  nameNebenMarke(einsatzFixture({ bezeichnung, einsatzart: 'uebung' }));

describe('Name neben der Marke „ÜBUNG“', () => {
  it.each([' ', ': ', ', ', ' - ', ' – ', ' — ', '/', ' / ', ' | ', '. '])(
    'das Wort davor fällt samt Trenner „%s“ weg',
    (trenner) => expect(uebung(`Übung${trenner}Starkregen`)).toBe('Starkregen'),
  );

  it.each(['Übungslage Nord', 'Übung', 'Starkregen / Übung'])('„%s“ bleibt ganz', (name) =>
    expect(uebung(name)).toBe(name),
  );

  it('ein echter Einsatz behält seinen Namen ganz', () => {
    const echt = einsatzFixture({ bezeichnung: 'Übung / Nord', einsatzart: 'realeinsatz' });
    expect(nameNebenMarke(echt)).toBe('Übung / Nord');
  });
});

import { describe, expect, it } from 'vitest';
import type { HinweisEintrag } from './hinweise';
import { hinweisSchluessel, merkeHalt, plaetzeImHalten } from './aufmerksamkeitPlaetze';

const eintrag = (id: number, teil: Partial<HinweisEintrag> = {}): HinweisEintrag => ({
  einheitId: id,
  einheitKey: `eh-${id}`,
  einheit: `Einheit ${id}`,
  art: 'ausfall_fahrzeug',
  rolle: 'alarm',
  text: `KTW 85-${id} nicht einsatzbereit`,
  mittelKey: `ef-${id}`,
  ...teil,
});

const arten = (r: ReturnType<typeof plaetzeImHalten>) => r.plaetze.map((p) => p.art);

describe('aufmerksamkeitPlaetze (LLH-2246)', () => {
  it('der Schlüssel ist Einheit, Grund und Mittel', () => {
    expect(hinweisSchluessel(eintrag(1))).toBe('eh-1-ausfall_fahrzeug-ef-1');
    expect(
      hinweisSchluessel(eintrag(2, { art: 'rueckmeldung_keine', mittelKey: null })),
    ).toBe('eh-2-rueckmeldung_keine-');
  });

  it('Inhalt frisch auf dem gemerkten Platz, in der gemerkten Folge', () => {
    const halt = merkeHalt([eintrag(1), eintrag(2)]);
    const r = plaetzeImHalten(halt, [eintrag(2, { text: 'neu formuliert' }), eintrag(1)]);
    expect(r.neu).toBe(0);
    expect(
      r.plaetze.map((p) => (p.art === 'eintrag' ? [p.eintrag.einheitId, p.eintrag.text] : p.art)),
    ).toEqual([
      [1, 'KTW 85-1 nicht einsatzbereit'],
      [2, 'neu formuliert'],
    ]);
  });

  it('Erledigtes lässt seinen Platz frei', () => {
    const halt = merkeHalt([eintrag(1), eintrag(2), eintrag(3)]);
    const r = plaetzeImHalten(halt, [eintrag(1), eintrag(3)]);
    expect(arten(r)).toEqual(['eintrag', 'frei', 'eintrag']);
    expect(r.plaetze[1]).toEqual({ art: 'frei', schluessel: hinweisSchluessel(eintrag(2)) });
    expect(r.neu).toBe(0);
  });

  it('Neues wartet und wird gezählt', () => {
    const halt = merkeHalt([eintrag(1)]);
    const r = plaetzeImHalten(halt, [eintrag(1), eintrag(4), eintrag(5)]);
    expect(arten(r)).toEqual(['eintrag']);
    expect(r.neu).toBe(2);
  });

  it('verborgene Einträge beim Halten zählen nicht als neu', () => {
    const acht = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => eintrag(i));
    const halt = merkeHalt(acht);
    expect(halt.plaetze).toHaveLength(6);
    const r = plaetzeImHalten(halt, acht);
    expect(r.plaetze).toHaveLength(6);
    expect(r.neu).toBe(0);
  });

  it('ein Eintrag, der zwischendurch fehlte, steht wieder auf seinem Platz', () => {
    const halt = merkeHalt([eintrag(1), eintrag(2)]);
    expect(arten(plaetzeImHalten(halt, [eintrag(2)]))).toEqual(['frei', 'eintrag']);
    const zurueck = plaetzeImHalten(halt, [eintrag(1), eintrag(2)]);
    expect(arten(zurueck)).toEqual(['eintrag', 'eintrag']);
    expect(zurueck.neu).toBe(0);
  });

  it('ein leeres Paneel beim Halten hat keine Plätze', () => {
    const r = plaetzeImHalten(merkeHalt([]), [eintrag(1)]);
    expect(r.plaetze).toEqual([]);
    expect(r.neu).toBe(1);
  });
});

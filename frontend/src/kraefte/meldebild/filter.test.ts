import { describe, expect, it } from 'vitest';
import { aktiveFilterChips, LEERER_FILTER } from './filter';

describe('aktiveFilterChips', () => {
  const name = () => 'Abschnitt Nord';

  it('ist leer, solange nichts gesetzt ist', () => {
    expect(aktiveFilterChips(LEERER_FILTER, name)).toEqual([]);
  });

  it('führt jeden gesetzten Filter mit sprechendem Etikett, in fester Reihenfolge', () => {
    const chips = aktiveFilterChips(
      {
        abschnittId: 10,
        traeger: 'FF Musterstadt',
        kategorie: 'verfuegbar',
        sicht: 'aufmerksamkeit',
        suche: '  HLF  ',
      },
      name,
    );
    expect(chips.map((c) => c.label)).toEqual([
      'Abschnitt: Abschnitt Nord',
      'Träger: FF Musterstadt',
      'Status: verfügbar',
      'Suche: „HLF"',
    ]);
    expect(chips.map((c) => c.schluessel)).toEqual([
      'abschnittId',
      'traeger',
      'kategorie',
      'suche',
    ]);
  });

  it('die Sicht ist keine Marke: die Segmentleiste zeigt sie', () => {
    expect(aktiveFilterChips({ ...LEERER_FILTER, sicht: 'frei' }, name)).toEqual([]);
  });

  it('wertet eine Suche aus lauter Leerzeichen NICHT als gesetzten Filter', () => {
    expect(aktiveFilterChips({ ...LEERER_FILTER, suche: '   ' }, name)).toEqual([]);
  });
});

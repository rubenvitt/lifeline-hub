import { describe, expect, it } from 'vitest';
import type { FrageSchluessel, FrageWert } from '../../kraefte/tafel/fragen';
import { buildFragen, zeigtText } from './tafelFragen';

const wert = (teil: Partial<FrageWert> = {}): FrageWert => ({
  zustand: 'daten',
  grund: null,
  zahl: 0,
  zahlText: '0',
  zusatz: null,
  ton: 'neutral',
  einheitIds: new Set(),
  personalIds: new Set(),
  nachforderungIds: new Set(),
  mittelKeys: new Set(),
  ...teil,
});
const werte = (teil: Partial<Record<FrageSchluessel, FrageWert>> = {}) => ({
  da: wert({ zahl: 19 }),
  frei: wert({ zahl: 1 }),
  ohne_auftrag: wert({ zahl: 6 }),
  rueckmeldung: wert({ zahl: 2 }),
  abloesung: wert(),
  ausfall: wert({ zahl: 1 }),
  erwartet: wert({ zahl: 1 }),
  ...teil,
});

describe('buildFragen', () => {
  it('stellt die Fragen der Tafel mit ihrer Zahl, „da“ nur aus der Adresse', () => {
    expect(buildFragen(werte(), null, []).map((f) => `${f.text} ${f.zahl}`)).toEqual([
      'frei 1',
      'ohne Auftrag 6',
      'ohne Rückmeldung 2',
      'Ablösung fällig 0',
      'Ausfall 1',
      'erwartet 1',
    ]);
    expect(buildFragen(werte(), 'da', [])[6]).toMatchObject({ key: 'da', zahl: 19 });
  });

  it('sperrt ohne Leserecht, trennt davon Laden und Fehler', () => {
    const fragen = buildFragen(
      werte({
        ohne_auftrag: wert({ zustand: 'gesperrt', zahl: null }),
        rueckmeldung: wert({ zustand: 'laden', zahl: null }),
        abloesung: wert({ zustand: 'fehler', zahl: null }),
      }),
      null,
      [],
    );
    expect(fragen[1]).toMatchObject({ zahl: null, gesperrt: 'keine Freigabe' });
    expect(fragen[2]).toMatchObject({ zahl: null, laedt: true });
    expect(fragen[3]).toMatchObject({ zahl: null, gesperrt: 'nicht geladen' });
  });

  it('sagt ohne Fahrzeuge nicht „Ausfall 0“', () => {
    const ausfall = (zahl: number, zustand: 'gesperrt' | 'laden') =>
      buildFragen(werte({ ausfall: wert({ zahl }) }), null, [['Fahrzeuge', zustand]])[4];
    expect(ausfall(0, 'gesperrt')).toMatchObject({
      zahl: null,
      gesperrt: 'Fahrzeuge: keine Freigabe',
    });
    expect(ausfall(0, 'laden')).toMatchObject({ zahl: null, laedt: true });
    expect(ausfall(2, 'gesperrt')).toMatchObject({ zahl: 2 });
  });
});

describe('zeigtText', () => {
  const treffer = wert({ einheitIds: new Set([1]), nachforderungIds: new Set([4]) });
  const alle = { einheiten: 11, erwartet: 2, hasNichtEingeteilt: false, isNichtEingeteilt: false };

  it('zählt Einheiten, bei „erwartet“ die Erwarteten', () => {
    expect(zeigtText(new Set(['frei']), treffer, alle)).toBe('Zeigt 1 von 11');
    expect(zeigtText(new Set(['erwartet']), treffer, alle)).toBe('Zeigt 1 von 2');
  });

  it('zählt „Nicht eingeteilt“ als Block mit', () => {
    const mit = { ...alle, hasNichtEingeteilt: true };
    expect(zeigtText(new Set(['frei']), treffer, mit)).toBe('Zeigt 1 von 12');
    expect(zeigtText(new Set(['frei']), treffer, { ...mit, isNichtEingeteilt: true })).toBe(
      'Zeigt 2 von 12',
    );
  });

  it('nennt mehrere Fragen eines alten Links', () => {
    expect(zeigtText(new Set(['rueckmeldung', 'ausfall']), treffer, alle)).toBe(
      'Mit Hinweisen: zeigt 1 von 11',
    );
  });
});

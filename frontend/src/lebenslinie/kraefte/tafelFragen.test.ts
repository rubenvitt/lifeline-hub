import { describe, expect, it } from 'vitest';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import { testZeile } from '../../kraefte/meldebild/testZeile';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { FrageSchluessel, FrageTreffer, FrageWert } from '../../kraefte/tafel/fragen';
import { buildFragen, buildFrageStaende, zeigtText, type MittelStand } from './tafelFragen';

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
const ids = (...werte: number[]) => new Set(werte);
/** Die Zahlen der Fragezeile zählen Mittel und Restmengen, die der Tafel ihre Blöcke. */
const werte = (teil: Partial<Record<FrageSchluessel, FrageWert>> = {}) => ({
  da: wert({ zahl: 19, einheitIds: ids(1, 2, 3) }),
  frei: wert({ zahl: 4, einheitIds: ids(1), personalIds: ids(7, 8, 9) }),
  ohne_auftrag: wert({ zahl: 2, einheitIds: ids(1, 2) }),
  rueckmeldung: wert({ zahl: 2, einheitIds: ids(1, 2) }),
  abloesung: wert(),
  ausfall: wert({ zahl: 3, einheitIds: ids(2), mittelKeys: new Set(['ef-9']) }),
  erwartet: wert({ zahl: 3, nachforderungIds: ids(4) }),
  ...teil,
});
const ALLES_DA: MittelStand = { Fahrzeuge: 'daten', Personal: 'daten', Material: 'daten' };
/** Wie auf der Seite: Unter „Nicht eingeteilt“ steht hier das Fahrzeug 9, keine Person. */
const passtOhne = (t: FrageTreffer) => t.mittelKeys.has('ef-9');
const fragen = (
  teil: Partial<Record<FrageSchluessel, FrageWert>> = {},
  mittel: Partial<MittelStand> = {},
  aktiv: FrageSchluessel | null = null,
) => buildFragen(buildFrageStaende(werte(teil), { ...ALLES_DA, ...mittel }, passtOhne), aktiv);

describe('buildFragen', () => {
  it('zählt je Frage die Blöcke, die passen, „da“ nur aus der Adresse', () => {
    expect(fragen().map((f) => `${f.text} ${f.zahl}`)).toEqual([
      'frei 1',
      'ohne Auftrag 2',
      'ohne Rückmeldung 2',
      'Ablösung fällig 0',
      'Ausfall 2',
      'erwartet 1',
    ]);
    expect(fragen({}, {}, 'da')[6]).toMatchObject({ key: 'da', zahl: 3 });
  });

  it('sperrt ohne Leserecht, trennt davon Laden und Fehler', () => {
    const alle = fragen({
      ohne_auftrag: wert({ zustand: 'gesperrt', zahl: null }),
      rueckmeldung: wert({ zustand: 'laden', zahl: null }),
      abloesung: wert({ zustand: 'fehler', zahl: null }),
    });
    expect(alle[1]).toMatchObject({ zahl: null, gesperrt: 'keine Freigabe' });
    expect(alle[2]).toMatchObject({ zahl: null, laedt: true });
    expect(alle[3]).toMatchObject({ zahl: null, gesperrt: 'nicht geladen' });
  });

  it.each([
    ['frei', 0, 'Fahrzeuge'],
    ['frei', 0, 'Personal'],
    ['ausfall', 4, 'Fahrzeuge'],
    ['ausfall', 4, 'Personal'],
    ['ausfall', 4, 'Material'],
  ] as const)('sagt bei „%s“ keine 0 und keine ganze Zahl, wenn %s %s fehlt', (key, i, liste) => {
    const frage = (teil: Partial<FrageWert>, zustand: 'gesperrt' | 'fehler' | 'laden') =>
      fragen({ [key]: wert(teil) }, { [liste]: zustand })[i];
    expect(frage({}, 'gesperrt')).toMatchObject({
      zahl: null,
      gesperrt: `${liste}: keine Freigabe`,
    });
    expect(frage({}, 'fehler')).toMatchObject({ zahl: null, gesperrt: `${liste}: nicht geladen` });
    expect(frage({}, 'laden')).toMatchObject({ zahl: null, laedt: true });
    const teilweise = frage({ einheitIds: ids(1, 2) }, 'gesperrt');
    expect(teilweise).toMatchObject({ zahl: 2, unvollstaendig: `${liste}: keine Freigabe` });
    expect(teilweise.gesperrt).toBeUndefined();
    expect(frage({ einheitIds: ids(1, 2) }, 'laden')).toMatchObject({ zahl: null, laedt: true });
  });

  it('kennt „frei“ auch ohne Material ganz', () => {
    expect(fragen({}, { Material: 'gesperrt' })[0]).toEqual({ key: 'frei', text: 'frei', zahl: 1 });
  });
});

describe('zeigtText', () => {
  const eh = (id: number, children: RasterZeile[] = []) =>
    testZeile({ key: `eh-${id}`, art: 'einheit', einheitId: id, children });
  const buildTafel = (karten: RasterZeile[], nichtEingeteilt: RasterZeile | null = null) => ({
    ohne: { karten, nichtUebernommen: [], nichtEingeteilt, staerke: null },
    spalten: [],
  });
  const treffer = wert({ einheitIds: new Set([1, 9]), nachforderungIds: new Set([4]) });
  const alle = {
    // Einheit 9 passt auch, wartet aber noch hinter „1 Änderung übernehmen“.
    tafel: buildTafel([eh(1), eh(2, [eh(3)])]),
    erwartet: [4, 5].map((id) => ({ nachforderung: { id } }) as ErwarteteZeile),
    isNichtEingeteilt: false,
  };

  it('zählt die Einheiten, die dastehen, samt Untereinheiten; bei „erwartet“ die Erwarteten', () => {
    expect(zeigtText(new Set(['frei']), treffer, alle)).toBe('Zeigt 1 von 3');
    expect(zeigtText(new Set(['erwartet']), treffer, alle)).toBe('Zeigt 1 von 2');
  });

  it('zählt „Nicht eingeteilt“ als Block mit', () => {
    const mit = {
      ...alle,
      tafel: buildTafel([eh(1), eh(2)], testZeile({ key: 'ohne', art: 'einheit' })),
    };
    expect(zeigtText(new Set(['frei']), treffer, mit)).toBe('Zeigt 1 von 3');
    expect(zeigtText(new Set(['frei']), treffer, { ...mit, isNichtEingeteilt: true })).toBe(
      'Zeigt 2 von 3',
    );
  });

  it('nennt mehrere Fragen eines alten Links', () => {
    expect(zeigtText(new Set(['rueckmeldung', 'ausfall']), treffer, alle)).toBe(
      'Mit Hinweisen: zeigt 1 von 3',
    );
  });
});

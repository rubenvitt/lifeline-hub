import { describe, expect, it } from 'vitest';
import { istKnapp } from '../../kraefte/materialPosten';
import {
  ausfallInhalt,
  istNachschubVorschlag,
  nachschubInhalt,
  nachschubReihenfolge,
  nachschubZeile,
  stelleImText,
  zieheInhaltNach,
  type NachschubPosten,
} from './nachschub';

const posten = (ueber: Partial<NachschubPosten>): NachschubPosten => ({
  id: 1,
  art: 'verbrauchsgut',
  bezeichnung: 'Rettungsdecken',
  kategorie: 'Sanität',
  menge: 50,
  ausgegeben: 0,
  status: 'einsatzbereit',
  bestandsnummer: null,
  ...ueber,
});

const decken = posten({ id: 1, bezeichnung: 'Rettungsdecken', ausgegeben: 15 });
const paeckchen = posten({ id: 2, bezeichnung: 'Verbandpäckchen groß', menge: 40, ausgegeben: 33 });
const kompressen = posten({ id: 3, bezeichnung: 'Kühlkompressen', menge: 20, ausgegeben: 20 });
const pumpe = posten({
  id: 4,
  art: 'geraet',
  bezeichnung: 'Absaugpumpe',
  menge: 1,
  status: 'defekt',
  bestandsnummer: 'A-7',
});

describe('istKnapp (Entwurf LLH-2298: Rest ≤ 20 %, fest)', () => {
  it('ab 20 % Rest knapp, darüber nicht, aufgebraucht nicht mehr', () => {
    expect(istKnapp(posten({ menge: 50, ausgegeben: 40 }))).toBe(true);
    expect(istKnapp(posten({ menge: 50, ausgegeben: 39 }))).toBe(false);
    expect(istKnapp(posten({ menge: 50, ausgegeben: 50 }))).toBe(false);
    expect(istKnapp(posten({ menge: 0, ausgegeben: 0 }))).toBe(false);
  });

  it('ein Gerät ist nie knapp', () => {
    expect(istKnapp(posten({ art: 'geraet', menge: 1, ausgegeben: 1 }))).toBe(false);
  });
});

describe('Vorschlag und Reihenfolge (LLH-2538)', () => {
  it('schlägt knappe und aufgebrauchte Verbrauchsgüter vor, kein Gerät', () => {
    expect([decken, paeckchen, kompressen, pumpe].map(istNachschubVorschlag)).toEqual([
      false,
      true,
      true,
      false,
    ]);
  });

  it('erst die Vorschläge, dann der Rest, je nach Kategorie und Bezeichnung', () => {
    expect(
      nachschubReihenfolge([decken, pumpe, paeckchen, kompressen]).map((p) => p.bezeichnung),
    ).toEqual(['Kühlkompressen', 'Verbandpäckchen groß', 'Absaugpumpe', 'Rettungsdecken']);
  });
});

describe('Inhalt der Meldung', () => {
  it('nennt Rest, aufgebraucht und den Status eines Geräts', () => {
    expect(nachschubZeile(paeckchen)).toBe('Verbandpäckchen groß: Rest 7 von 40');
    expect(nachschubZeile(kompressen)).toBe('Kühlkompressen: aufgebraucht (0 von 20)');
    expect(nachschubZeile(pumpe)).toBe('Absaugpumpe (Nr. A-7): defekt');
  });

  it('Nachschub mit Stelle als Kopf, eine Zeile je Posten', () => {
    expect(nachschubInhalt('UHS Turnhalle', [paeckchen, kompressen])).toBe(
      'Nachschub UHS Turnhalle:\n– Verbandpäckchen groß: Rest 7 von 40\n– Kühlkompressen: aufgebraucht (0 von 20)',
    );
    expect(nachschubInhalt('BR Festwiese', [])).toBe('Nachschub BR Festwiese:');
  });

  it('Ausfall nennt Gerät und Status', () => {
    expect(ausfallInhalt('UHS Nord', pumpe)).toBe('Ausfall UHS Nord: Absaugpumpe (Nr. A-7) defekt');
  });

  it('nennt die Art der Stelle ohne Dopplung', () => {
    expect(stelleImText('uhs', 'Turnhalle Musterstadt')).toBe('UHS Turnhalle Musterstadt');
    expect(stelleImText('uhs', 'UHS Nord')).toBe('UHS Nord');
    expect(stelleImText('br', 'BR Sportplatz')).toBe('BR Sportplatz');
    expect(stelleImText('br', 'Sportplatz')).toBe('BR Sportplatz');
  });
});

describe('zieheInhaltNach: der Inhalt folgt der Auswahl, nicht über eigenen Wortlaut', () => {
  it('ersetzt den unveränderten erzeugten Text', () => {
    expect(zieheInhaltNach('A', 'A', 'B')).toBe('B');
    expect(zieheInhaltNach('', 'A', 'B')).toBe('B');
  });

  it('behält, was hinter dem erzeugten Text ergänzt wurde', () => {
    expect(zieheInhaltNach('A\nbitte bis 14 Uhr', 'A', 'B')).toBe('B\nbitte bis 14 Uhr');
  });

  it('lässt einen umgeschriebenen Text stehen', () => {
    expect(zieheInhaltNach('eigener Text', 'A', 'B')).toBe('eigener Text');
  });
});

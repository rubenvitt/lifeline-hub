import type { RasterZeile } from '../meldebildRaster';

/** Eine Rasterzeile für Tests der Kräfteübersicht: leere Vorgaben, nur das Nötige gesetzt. */
export function testZeile(
  teil: Partial<RasterZeile> & Pick<RasterZeile, 'key' | 'art'>,
): RasterZeile {
  return {
    einheitId: null,
    bezeichnung: teil.key,
    zusatz: null,
    abgestelltAus: null,
    funkrufname: null,
    abschnitt: null,
    staerke: null,
    verteilung: null,
    status: null,
    einheitStatus: null,
    handStatus: false,
    seit: null,
    auftrag: null,
    tz: null,
    mittelId: null,
    fahrzeugTz: null,
    besatzung: null,
    person: null,
    gruppe: null,
    materialAusfall: 0,
    isNichtUebernommen: false,
    kategorie: null,
    ausfall: false,
    pause: false,
    ...teil,
  };
}

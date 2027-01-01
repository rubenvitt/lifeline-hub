import { describe, expect, it } from 'vitest';
import { isAlteBetroffeneAnsicht } from './betroffeneWeiche';

describe('isAlteBetroffeneAnsicht', () => {
  it.each([
    // Die Liste, auch mit allem, was alte Links ihr mitgeben.
    ['/einsaetze/7/personen', '', false],
    ['/einsaetze/7/personen/', '', false],
    ['/einsaetze/7/personen', '?ansicht=raster&filter=alle', false],
    ['/einsaetze/7/personen', '?ansicht=zeilen&filter=vermisst', false],
    ['/einsaetze/7/personen', '?ansicht=zeilen&luecken=1&f.verbleib=offen', false],
    ['/einsaetze/7/personen', '?neu=1', false],
    ['/einsaetze/7/personen', '?person=4', false],
    ['/einsaetze/7/personen', '?ansicht=quatsch', false],
    // Noch nicht umgebaut.
    ['/einsaetze/7/personen', '?ansicht=karte', true],
    ['/einsaetze/7/personen', '?filter=alle&ansicht=anmeldung', true],
    ['/einsaetze/7/personen', '?liste=bisher&filter=vermisst', true],
    ['/einsaetze/7/personen/aufnahme', '', true],
    ['/einsaetze/7/personen/aufnahme', '?uhs=3', true],
    ['/einsaetze/7/personen/4', '', true],
    ['/einsaetze/7/personen/4/druck', '', true],
    ['/einsaetze/7/personen/druck', '', true],
    ['/einsaetze/7/personen/pass-druck', '', true],
    ['/einsaetze/7/personen/anmeldung-druck', '', true],
    // Andere Seiten und die Gerätehülle gehen sie nichts an.
    ['/einsaetze/7/meldungen', '?ansicht=karte', false],
    ['/einsaetze/7/kraefteuebersicht', '?ansicht=personen', false],
    ['/geraet/patienten/4', '', false],
    ['/geraet/betroffene/4', '', false],
  ])('%s%s: %s', (pfad, suche, isAlt) => {
    expect(isAlteBetroffeneAnsicht(pfad, suche)).toBe(isAlt);
  });
});

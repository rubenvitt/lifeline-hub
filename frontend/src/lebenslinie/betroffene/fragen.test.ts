import { describe, expect, it } from 'vitest';
import { buildFragen, buildListe, OHNE_SICHTUNG, readEingrenzung } from './fragen';
import { gesichtet, kuerzeFuerPlatte, person } from './personFixture';

const ALLE = [
  person(1, { ...gesichtet('sk1'), aktuelle_uhs_id: 1, antreff_ort: 'Halle', name: 'Muster' }),
  person(2, { antreff_ort: 'Bahnhof', vorname: 'Ida', pat_nummer: 'PAT-77' }),
  person(3, { status: 'vermisst', name: 'Wolf' }),
  person(4, { ...gesichtet('sk1'), versorgung: 'abgeschlossen', name: 'Fertig' }),
  person(5, { aktuelle_uhs_id: 1 }),
  person(6, { ...gesichtet('sk2'), storniert_at: '2026-12-31 18:10:00' }),
];
const liste = (adresse: string, mehr: { sichtung?: string; suche?: string } = {}) => {
  const { gezeigt, ...rest } = buildListe(ALLE, {
    eingrenzung: readEingrenzung(new URLSearchParams(adresse)),
    sichtung: mehr.sichtung ?? null,
    suche: mehr.suche ?? '',
  });
  return { ...rest, gezeigt: gezeigt.map((p) => p.registrier_nr) };
};

describe('buildListe', () => {
  it('zeigt ohne Filter alle außer Abgeschlossenen und sagt, wie viele fehlen', () => {
    expect(liste('')).toMatchObject({
      gezeigt: [1, 2, 3, 5],
      gesamt: 4,
      hinweis: null,
      abgeschlossene: 1,
    });
  });

  it.each([
    ['filter=vermisst', [3], '1 von 4: Vermisst'],
    ['ansicht=zeilen&filter=betroffen', [1, 2, 5], '3 von 4: Betroffen'],
    ['filter=alle&ansicht=raster', [1, 2, 3, 5], null],
    ['filter=quatsch', [1, 2, 3, 5], null],
    // Fundort fehlt an 5, Verbleib offen an 2.
    ['luecken=1', [2, 5], '2 von 4: Verbleib offen oder Fundort fehlt'],
    ['luecken=1&f.verbleib=offen', [2], '1 von 4: Verbleib offen'],
    ['filter=verstorben&luecken=1&f.verbleib=offen', [], '0 von 4: Verstorben, Verbleib offen'],
  ])('bildet die alte Adresse ?%s ab', (adresse, gezeigt, hinweis) => {
    expect(liste(adresse)).toMatchObject({ gezeigt, hinweis });
  });

  it('zeigt Abgeschlossene, wenn die Adresse es sagt, und zählt sie dann mit', () => {
    expect(liste('abgeschlossen=1')).toMatchObject({
      gezeigt: [1, 2, 3, 4, 5],
      gesamt: 5,
      hinweis: null,
      abgeschlossene: 1,
    });
  });

  it('zählt als nicht gezeigt nur Abgeschlossene, die der Filter und die Suche treffen', () => {
    expect(liste('filter=vermisst').abgeschlossene).toBe(0);
    expect(liste('', { suche: 'fertig' })).toMatchObject({ gezeigt: [], abgeschlossene: 1 });
    expect(liste('', { sichtung: 'sk1' })).toMatchObject({ gezeigt: [1], abgeschlossene: 1 });
    expect(liste('', { sichtung: 'sk2' }).abgeschlossene).toBe(0);
  });

  it('zeigt unter „nicht gesichtet“ keine Vermissten', () => {
    expect(liste('', { sichtung: OHNE_SICHTUNG }).gezeigt).toEqual([2, 5]);
  });

  it.each([
    ['muster', [1]],
    ['ida', [2]],
    ['R-002', [2]],
    ['2', [2]],
    ['pat-77', [2]],
    ['bahnhof', [2]],
    ['halle muster', [1]],
    ['niemand', []],
  ])('sucht „%s“ in Nummern, Name und Fundort', (suche, gezeigt) => {
    expect(liste('', { suche }).gezeigt).toEqual(gezeigt);
  });

  it('behauptet nichts über einen Fundort, der nicht auf der Platte liegt', () => {
    const personen = [person(1, { aktuelle_uhs_id: 1, antreff_ort: 'Halle' })].map(
      kuerzeFuerPlatte,
    );
    const { gezeigt, hinweis, isFundortGeladen } = buildListe(personen, {
      eingrenzung: readEingrenzung(new URLSearchParams('luecken=1')),
      sichtung: null,
      suche: '',
    });
    expect(gezeigt).toEqual([]);
    expect(hinweis).toBe('0 von 1: Verbleib offen, Fundort nicht geladen');
    expect(isFundortGeladen).toBe(false);
  });
});

describe('buildFragen', () => {
  const texte = (...args: Parameters<typeof buildFragen>) =>
    buildFragen(...args).map(({ text, zahl, laedt, gesperrt }) =>
      [text, laedt ? 'lädt' : (gesperrt ?? zahl)].join(' '),
    );

  it('beginnt mit „nicht gesichtet“ und zählt Abgeschlossene nur, wenn sie gezeigt werden', () => {
    expect(texte(liste('').zahlen, 'daten')).toEqual([
      'nicht gesichtet 2',
      'SK I 1',
      'SK II 0',
      'SK III 0',
      'SK IV 0',
      'tot 0',
      'unverletzt 0',
    ]);
    expect(texte(liste('abgeschlossen=1').zahlen, 'daten')[1]).toBe('SK I 2');
  });

  it('zählt gleich, was auch gesucht und eingegrenzt ist', () => {
    expect(liste('filter=vermisst', { suche: 'x' }).zahlen).toEqual(liste('').zahlen);
  });

  it('nennt ohne Daten nie eine Null', () => {
    expect(new Set(texte(null, 'laden').map((t) => t.split(' ').pop()))).toEqual(new Set(['lädt']));
    expect(texte(null, 'fehler')[0]).toBe('nicht gesichtet nicht geladen');
    expect(texte(null, 'gesperrt')[1]).toBe('SK I keine Freigabe');
  });
});

import { describe, expect, it } from 'vitest';
import type { EinheitStatus, StatusKategorie } from '../../api/types';
import { lagewort } from './lagewort';

const sw = (id: number, label: string, kategorie: StatusKategorie, fms: number | null) => ({
  status_id: id,
  label,
  kategorie,
  fms_anker: fms,
  sortier: id,
});
const S2 = sw(2, '2 – Frei auf Wache', 'verfuegbar', 2);
const S3 = sw(3, '3 – Auf Anfahrt', 'gebunden', 3);
const S4 = sw(4, '4 – Am Einsatzort', 'gebunden', 4);
const S6 = sw(6, '6 – Nicht einsatzbereit', 'nicht_verfuegbar', 6);

const gemischt = (...anteile: [number, ReturnType<typeof sw> | null][]): EinheitStatus => ({
  quelle: 'gemischt',
  kategorie: null,
  verteilung: anteile.map(([anzahl, status]) => ({ anzahl, status })),
});

describe('lagewort', () => {
  it('fahrzeuge: das Statuswort ohne Zusatz', () => {
    expect(lagewort({ quelle: 'fahrzeuge', status: S4, verteilung: [] })).toMatchObject({
      wort: 'Am Einsatzort',
      zusatz: null,
    });
  });

  it('hand: das Statuswort ohne Zusatz', () => {
    expect(lagewort({ quelle: 'hand', status: S2, verteilung: [] })).toMatchObject({
      wort: 'Frei auf Wache',
      zusatz: null,
    });
  });

  it('gemischt: der häufigste Status führt, der Rest steht gezählt dahinter', () => {
    expect(lagewort(gemischt([2, S4], [1, S3]))).toMatchObject({
      wort: 'Am Einsatzort',
      zusatz: '1 Fz auf Anfahrt',
    });
  });

  it('gemischt, Gleichstand: gebunden vor frei', () => {
    expect(lagewort(gemischt([1, S2], [1, S3]))).toMatchObject({
      wort: 'Auf Anfahrt',
      zusatz: '1 Fz frei auf Wache',
    });
  });

  it('gemischt, Gleichstand unter Gebundenen: die höhere FMS-Ziffer', () => {
    expect(lagewort(gemischt([1, S3], [1, S4]))).toMatchObject({
      wort: 'Am Einsatzort',
      zusatz: '1 Fz auf Anfahrt',
    });
  });

  it('gemischt: mehrere übrige Status mit Komma, häufigere zuerst', () => {
    expect(lagewort(gemischt([3, S4], [1, S3], [2, S2]))).toMatchObject({
      wort: 'Am Einsatzort',
      zusatz: '2 Fz frei auf Wache, 1 Fz auf Anfahrt',
    });
  });

  it('gemischt: nicht verfügbare Fahrzeuge zählen nicht ins Wort', () => {
    expect(lagewort(gemischt([1, S4], [1, S6]))).toMatchObject({
      wort: 'Am Einsatzort',
      zusatz: null,
    });
  });

  it('gemischt: Fahrzeuge ohne Status stehen im Zusatz', () => {
    expect(lagewort(gemischt([1, S4], [1, null]))).toMatchObject({
      wort: 'Am Einsatzort',
      zusatz: '1 Fz ohne Status',
    });
  });

  it('gemischt, alle nicht verfügbar: das Wort des häufigsten nicht verfügbaren Status', () => {
    expect(lagewort(gemischt([2, S6]))).toMatchObject({
      wort: 'Nicht einsatzbereit',
      zusatz: null,
    });
  });

  it('ohne Status oder ohne Angabe: „ohne Status“, neutral', () => {
    expect(lagewort(null)).toEqual({ wort: 'ohne Status', zusatz: null, ton: 'neutral' });
    expect(lagewort({ quelle: 'ohne', verteilung: [] })).toEqual({
      wort: 'ohne Status',
      zusatz: null,
      ton: 'neutral',
    });
  });
});

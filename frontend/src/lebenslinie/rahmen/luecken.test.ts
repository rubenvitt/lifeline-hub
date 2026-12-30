import { describe, expect, it } from 'vitest';
import type { EtbBaustein } from '../../api/types';
import { DEFAULT_KONVENTIONEN } from '../../anzeige/format';
import { einsatzFixture } from '../../test/fixtures';
import { fillBaustein, findLuecken, getLueckenNamen, insertText } from './luecken';

const einsatz = einsatzFixture({ bezeichnung: 'Starkregen', leitstellen_nr: null });
const baustein: EtbBaustein = {
  id: 1,
  label: 'Eingetroffen',
  typ: 'lage',
  inhalt: '{einheit} an {ort}, {einsatz} {einsatznr}, {freie_betten} frei.',
  veranlassung: 'Rückmeldung an {einheit}',
  sortier: 1,
};

describe('Lücken eines Textbausteins', () => {
  it('Bekanntes ist ausgefüllt, der Rest steht als Lücke im Text, auch was dem Einsatz fehlt', () => {
    expect(fillBaustein(baustein, einsatz, DEFAULT_KONVENTIONEN)).toMatchObject({
      typ: 'lage',
      inhalt: '[Einheit] an [Ort], Starkregen [Einsatznr], [Freie betten] frei.',
      veranlassung: 'Rückmeldung an [Einheit]',
    });
  });

  it('findet nur Lücken aus Bausteinen, keine Klammern von Hand', () => {
    const namen = getLueckenNamen([baustein], einsatz, DEFAULT_KONVENTIONEN);
    const text = 'Pegel [sic] bei [Ort], [Einheit] da';
    const luecken = findLuecken(text, namen);
    expect(luecken.map((l) => l.name)).toEqual(['Ort', 'Einheit']);
    expect(luecken.map((l) => text.slice(l.start, l.end))).toEqual(['[Ort]', '[Einheit]']);
    expect(findLuecken(text, new Set())).toEqual([]);
  });

  it('setzt ein, ohne dass Wörter aneinander kleben oder etwas wegfällt', () => {
    expect(insertText('', { start: 0, end: 0 }, 'X.')).toEqual({ text: 'X.', start: 0 });
    expect(insertText('Damm hält.', { start: 10, end: 10 }, 'X.')).toEqual({
      text: 'Damm hält. X.',
      start: 11,
    });
    expect(insertText('Damm /x hält', { start: 5, end: 7 }, 'X')).toEqual({
      text: 'Damm X hält',
      start: 5,
    });
    expect(insertText('Damm /xhält', { start: 5, end: 7 }, 'X').text).toBe('Damm X hält');
  });
});

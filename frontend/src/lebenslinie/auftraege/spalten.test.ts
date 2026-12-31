import { describe, expect, it } from 'vitest';
import {
  ABGENOMMEN,
  auftrag,
  AUFGEHOBEN,
  befehl,
  empfaenger,
  ENTWURF,
  LAEUFT,
  QUITTIERT,
  VOLLZOGEN,
} from './auftragFixture';
import { buildAuftragSpalten, buildBefehlSpalten } from './spalten';

const zeit = (utc: string) => utc.slice(11, 16).replace(':', '');
const FRIST = { frist_at: '2026-01-01 10:10:00' };

describe('buildAuftragSpalten', () => {
  it.each([
    ['ohne Quittung', auftrag(1), ['1000', 'fehlt', '', '']],
    [
      'halb quittiert',
      auftrag(1, { empfaenger: [empfaenger(1, QUITTIERT), empfaenger(2)] }),
      ['1000', 'fehlt', '', ''],
    ],
    [
      'die letzte Quittung zählt',
      auftrag(1, {
        empfaenger: [
          empfaenger(1, { quittiert_at: '2026-01-01 10:07:00' }),
          empfaenger(2, QUITTIERT),
        ],
      }),
      ['1000', '1007', 'fehlt', ''],
    ],
    ['vollzogen', auftrag(1, { ...LAEUFT, ...VOLLZOGEN }), ['1000', '1004', '1030', 'fehlt']],
    ['vollzogen ohne Quittung', auftrag(1, VOLLZOGEN), ['1000', 'ohne', '1030', 'fehlt']],
    ['abgenommen', auftrag(1, { ...LAEUFT, ...ABGENOMMEN }), ['1000', '1004', '1030', '1040']],
    ['aufgehoben', auftrag(1, { ...LAEUFT, ...AUFGEHOBEN }), ['1000', '1004', '', '']],
    [
      'Quittung überfällig',
      auftrag(1, { ...FRIST, quittierfrist_ueberschritten: true }),
      ['1000', 'überfällig', '', ''],
    ],
    [
      'Vollzug überfällig',
      auftrag(1, { ...LAEUFT, erledigungsfrist_ueberschritten: true }),
      ['1000', '1004', 'überfällig', ''],
    ],
  ])('%s', (_, a, texte) => {
    expect(buildAuftragSpalten(a, zeit).map((s) => s.text)).toEqual(texte);
  });

  it('rot ist nur, was über der Frist noch fehlt', () => {
    const rot = (a: Parameters<typeof buildAuftragSpalten>[0]) =>
      buildAuftragSpalten(a, zeit).map((s) => s.fehlt ?? '');
    expect(rot(auftrag(1, { ...FRIST, quittierfrist_ueberschritten: true }))).toEqual([
      '',
      'handeln',
      '',
      '',
    ]);
    expect(
      rot(auftrag(1, { ...LAEUFT, ...VOLLZOGEN, quittierfrist_ueberschritten: true })),
    ).toEqual(['', '', '', 'ruhig']);
  });
});

describe('buildBefehlSpalten', () => {
  const quittiert = befehl(1).verteiler.map((e) => ({ ...e, ...QUITTIERT }));
  it.each([
    ['ohne Quittung', befehl(1), ['1000', 'fehlt', '', '']],
    ['ganz quittiert', befehl(1, { verteiler: quittiert }), ['1000', '1004', '', '']],
    ['Entwurf', befehl(1, ENTWURF), ['fehlt', '', '', '']],
    ['ersetzt ohne Quittung', befehl(1, { is_quittierbar: false }), ['1000', 'ohne', '', '']],
  ])('%s', (_, b, texte) => {
    expect(buildBefehlSpalten(b, zeit).map((s) => s.text)).toEqual(texte);
  });
});

import { describe, expect, it } from 'vitest';
import {
  ABGENOMMEN,
  AUFGEHOBEN,
  auftrag,
  befehl,
  empfaenger,
  ENTWURF,
  LAEUFT,
  QUITTIERT,
  VOLLZOGEN,
} from './auftragFixture';
import {
  buildAuftragAngaben,
  buildAuftragStand,
  buildBefehlStand,
  joinNamen,
  nenntNeues,
} from './zeilenText';

const JETZT = new Date('2026-01-01T10:22:00Z');
const uhr = {
  jetzt: JETZT,
  zeit: (utc: string) => utc.slice(11, 16).replace(':', ''),
  isInArbeit: false,
};
const an = (...namen: string[]) =>
  namen.map((snap_anzeige, i) => empfaenger(i + 1, { snap_anzeige }));
const zeige = (staende: ReturnType<typeof buildAuftragStand>) =>
  staende.map(({ art, text }) => `${art}: ${text}`);

describe('joinNamen', () => {
  it.each([
    [[], ''],
    [['41-1'], '41-1'],
    [['41-1', '41-2'], '41-1 und 41-2'],
    [['A', 'B', 'C'], 'A, B und C'],
    [['A', 'B', 'C', 'D'], '4 Stellen'],
  ])('%j', (namen, text) => {
    expect(joinNamen(namen)).toBe(text);
  });
});

describe('buildAuftragStand', () => {
  it.each([
    [
      'Quittung mit Frist',
      auftrag(1, { empfaenger: an('41-1', '41-2'), frist_at: '2026-01-01 18:45:00' }),
      ['ruhig: Quittung fehlt, 41-1 und 41-2, bis 1845'],
    ],
    [
      'nennt nur, wer noch nicht quittiert hat',
      auftrag(1, {
        empfaenger: [empfaenger(1, QUITTIERT), empfaenger(2)],
        frist_at: '2026-01-01 18:45:00',
      }),
      ['ruhig: Quittung fehlt, Trupp 2, bis 1845'],
    ],
    [
      'überfällige Quittung',
      auftrag(1, { frist_at: '2026-01-01 10:15:00', quittierfrist_ueberschritten: true }),
      ['handeln: Quittung fehlt, Trupp 1, bis 1015'],
    ],
    ['ohne Frist, lange her', auftrag(1), ['beachten: Quittung fehlt, Trupp 1, seit 22 min']],
    [
      'ohne Frist, eben erst',
      auftrag(1, { erteilt_at: '2026-01-01 10:20:00' }),
      ['ruhig: Quittung fehlt, Trupp 1'],
    ],
    [
      'beides überfällig',
      auftrag(1, {
        frist_at: '2026-01-01 10:15:00',
        quittierfrist_ueberschritten: true,
        erledigungsfrist_at: '2026-01-01 10:20:00',
        erledigungsfrist_ueberschritten: true,
      }),
      ['handeln: Quittung fehlt, Trupp 1, bis 1015', 'handeln: Vollzug fehlt, bis 1020'],
    ],
    [
      'Quittung und noch Zeit für den Vollzug',
      auftrag(1, {
        frist_at: '2026-01-01 10:45:00',
        erledigungsfrist_at: '2026-01-01 19:30:00',
      }),
      ['ruhig: Quittung fehlt, Trupp 1, bis 1045', 'ruhig: erledigen bis 1930'],
    ],
    [
      'abgelehnt',
      auftrag(1, {
        empfaenger: [empfaenger(1, { abgelehnt_at: '2026-01-01 10:10:00' })],
        frist_at: '2026-01-01 10:45:00',
      }),
      ['beachten: abgelehnt von Trupp 1', 'ruhig: Quittung fehlt, Trupp 1, bis 1045'],
    ],
    [
      // Der Server setzt mit der Ablehnung in der Helfer-App auch die Quittung.
      'abgelehnt aus der Helfer-App',
      auftrag(1, {
        empfaenger: [empfaenger(1, { ...QUITTIERT, abgelehnt_at: '2026-01-01 10:10:00' })],
      }),
      ['beachten: abgelehnt von Trupp 1', 'ruhig: Trupp 1'],
    ],
    ['läuft ohne Frist', auftrag(1, LAEUFT), ['ruhig: Trupp 1']],
    [
      'läuft',
      auftrag(1, { ...LAEUFT, erledigungsfrist_at: '2026-01-01 19:30:00' }),
      ['ruhig: Trupp 1, erledigen bis 1930'],
    ],
    [
      'Vollzug überfällig',
      auftrag(1, {
        ...LAEUFT,
        erledigungsfrist_at: '2026-01-01 10:15:00',
        erledigungsfrist_ueberschritten: true,
      }),
      ['handeln: Vollzug fehlt, Trupp 1, bis 1015'],
    ],
    // Nie rot an Vollzogenem, auch wenn der Server die Quittierfrist noch überschritten nennt.
    [
      'vollzogen ohne Quittung',
      auftrag(1, { ...VOLLZOGEN, quittierfrist_ueberschritten: true }),
      ['ruhig: Abnahme fehlt, Trupp 1, vollzogen 1030'],
    ],
    ['abgenommen', auftrag(1, ABGENOMMEN), ['ruhig: Trupp 1, abgenommen 1040']],
    ['aufgehoben', auftrag(1, AUFGEHOBEN), ['ruhig: Trupp 1, aufgehoben 1020']],
    ['ohne Empfänger', auftrag(1, { empfaenger: [] }), []],
  ])('%s', (_, a, erwartet) => {
    expect(zeige(buildAuftragStand(a, uhr))).toEqual(erwartet);
  });

  it.each([
    [
      'überfällige Quittung',
      auftrag(1, { frist_at: '2026-01-01 10:15:00', quittierfrist_ueberschritten: true }),
      ['Quittung überfällig, Trupp 1, seit 1015'],
    ],
    [
      'beides überfällig',
      auftrag(1, {
        frist_at: '2026-01-01 10:15:00',
        quittierfrist_ueberschritten: true,
        erledigungsfrist_at: '2026-01-01 10:20:00',
        erledigungsfrist_ueberschritten: true,
      }),
      ['Quittung überfällig, Trupp 1, seit 1015', 'Vollzug überfällig, seit 1020'],
    ],
    ['vollzogen', auftrag(1, VOLLZOGEN), ['Trupp 1']],
    ['abgenommen', auftrag(1, ABGENOMMEN), ['Trupp 1']],
    // Dafür gibt es keine Spalte.
    ['aufgehoben', auftrag(1, AUFGEHOBEN), ['Trupp 1, aufgehoben 1020']],
    ['Quittung fehlt', auftrag(1), ['Quittung fehlt, Trupp 1, seit 22 min']],
  ])('neben den Spalten wiederholt er nicht, was in ihnen steht: %s', (_, a, erwartet) => {
    expect(buildAuftragStand(a, uhr).map((s) => s.nebenSpalten ?? s.text)).toEqual(erwartet);
  });

  it('ist nur umrandet, wenn jemand sich kümmert', () => {
    const a = auftrag(1, { quittierfrist_ueberschritten: true });
    expect(buildAuftragStand(a, { ...uhr, isInArbeit: true })[0]).toMatchObject({
      art: 'handeln',
      inArbeit: true,
    });
  });
});

describe('buildAuftragAngaben', () => {
  it.each([
    [auftrag(6), undefined, 'Auftrag 6'],
    [auftrag(6, { prioritaet: 'sofort' }), undefined, 'Auftrag 6, sofort'],
    [
      auftrag(6, { prioritaet: 'dringend', richtung: 'extern' }),
      'S3',
      'Auftrag 6, dringend, nach außen, bei S3',
    ],
    [
      auftrag(6, { empfaenger: [empfaenger(1, QUITTIERT), empfaenger(2)] }),
      undefined,
      'Auftrag 6, 1 von 2 quittiert',
    ],
    [
      auftrag(6, { ...LAEUFT, bearbeitungsstatus: 'in_arbeit' }),
      'mir',
      'Auftrag 6, in Arbeit, bei mir',
    ],
    // Erledigt drängt nichts mehr, und niemand kümmert sich noch.
    [auftrag(6, { ...ABGENOMMEN, prioritaet: 'sofort' }), 'S3', 'Auftrag 6'],
  ])('%#', (a, bei, text) => {
    expect(buildAuftragAngaben(a, bei)).toBe(text);
  });
});

describe('buildBefehlStand', () => {
  it.each([
    [befehl(1, ENTWURF), 'ruhig: Stand 0950'],
    [befehl(1, { freigegeben_at: '2026-01-01 10:20:00' }), 'ruhig: Quittung fehlt, Nord und Süd'],
    [befehl(1), 'beachten: Quittung fehlt, Nord und Süd, seit 22 min'],
    [befehl(1, { is_quittierbar: false }), 'ruhig: ersetzt'],
    [befehl(1, { verteiler: [] }), 'ruhig: freigegeben 1000'],
  ])('%#', (b, text) => {
    expect(zeige([buildBefehlStand(b, uhr)])).toEqual([text]);
  });
});

it('nenntNeues zählt je Art', () => {
  expect(nenntNeues(['auftrag-1'], [])).toBe('1 neuer Auftrag');
  expect(nenntNeues(['auftrag-1', 'auftrag-2', 'befehl-1', 'meldung-3'], [])).toBe(
    '2 neue Aufträge, 1 neuer Befehl, 1 neue Sofortmeldung',
  );
  expect(nenntNeues(['befehl-1', 'befehl-2'], ['auftrag-4'])).toBe('2 neue Befehle, 1 weitere');
  expect(nenntNeues([], ['auftrag-4', 'auftrag-5'])).toBe('2 weitere Aufträge');
});

import { describe, expect, it } from 'vitest';
import { meldung, SOFORT } from '../meldungen/meldungFixture';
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
import { buildGruppen, findOhneAuftrag, keepBis, toZiel } from './gruppen';

const LEER = { auftraege: [], befehle: [], sofortmeldungen: [] };
const gruppen = (was: Partial<Parameters<typeof buildGruppen>[0]>) =>
  buildGruppen({ ...LEER, ...was }).map((g) => [g.key, ...g.eintraege.map(toZiel)].join(' '));

describe('buildGruppen', () => {
  it('stellt jedes Ding zu dem Schritt, der fehlt', () => {
    expect(
      gruppen({
        auftraege: [
          auftrag(1, AUFGEHOBEN),
          auftrag(2, ABGENOMMEN),
          auftrag(3, LAEUFT),
          auftrag(4, VOLLZOGEN),
          auftrag(5),
        ],
        befehle: [befehl(6), befehl(7, ENTWURF), befehl(8, { is_quittierbar: false })],
        sofortmeldungen: [meldung(9, SOFORT)],
      }),
    ).toEqual([
      'auftrag_fehlt meldung-9',
      'quittung auftrag-5 befehl-6',
      'abnahme auftrag-4',
      'laeuft auftrag-3',
      'entwurf befehl-7',
      'abgeschlossen auftrag-2 auftrag-1 befehl-8',
    ]);
  });

  it('lässt vollzogene nicht in „Abgeschlossen“, auch wenn der Server sie dort mitliefert', () => {
    expect(gruppen({ auftraege: [auftrag(1, VOLLZOGEN), auftrag(2, ABGENOMMEN)] })).toEqual([
      'abnahme auftrag-1',
      'abgeschlossen auftrag-2',
    ]);
  });

  it('ordnet: sofort vor dringend, dann die Frist, dann das Älteste', () => {
    const um = (zeit: string) => `2026-01-01 ${zeit}:00`;
    expect(
      gruppen({
        auftraege: [
          auftrag(1, { erteilt_at: um('10:10') }),
          auftrag(2, { erteilt_at: um('10:05') }),
          auftrag(3, { erteilt_at: um('10:20'), frist_at: um('11:30') }),
          auftrag(4, { erteilt_at: um('10:30'), frist_at: um('11:00') }),
          auftrag(5, { erteilt_at: um('10:40'), prioritaet: 'dringend' }),
          auftrag(6, { erteilt_at: um('10:50'), prioritaet: 'sofort' }),
        ],
        befehle: [befehl(7, { freigegeben_at: um('10:07') })],
      }),
    ).toEqual(['quittung auftrag-6 auftrag-5 auftrag-4 auftrag-3 auftrag-2 befehl-7 auftrag-1']);
  });

  it('stellt voran, was der Server überfällig nennt, solange das Gemeinte noch fehlt', () => {
    const spaet = { frist_at: '2026-01-01 11:00:00', quittierfrist_ueberschritten: true };
    const quittiert = [empfaenger(1, QUITTIERT)];
    expect(
      gruppen({
        auftraege: [
          auftrag(1, { prioritaet: 'sofort' }),
          auftrag(2, spaet),
          auftrag(3, { ...spaet, prioritaet: 'dringend' }),
          auftrag(4, { erledigungsfrist_ueberschritten: true }),
          auftrag(5, { empfaenger: quittiert, prioritaet: 'sofort' }),
          // Die Quittung kam zu spät; der Merker sagt über das, was noch fehlt, nichts.
          auftrag(6, { ...spaet, empfaenger: quittiert }),
          auftrag(7, { empfaenger: quittiert, erledigungsfrist_ueberschritten: true }),
          auftrag(8, { ...VOLLZOGEN, prioritaet: 'dringend' }),
          auftrag(9, { ...VOLLZOGEN, ...spaet }),
        ],
      }),
    ).toEqual([
      'quittung auftrag-3 auftrag-2 auftrag-4 auftrag-1',
      'abnahme auftrag-8 auftrag-9',
      'laeuft auftrag-7 auftrag-5 auftrag-6',
    ]);
  });

  it('nimmt für die Folge die Frist des Schritts, der fehlt', () => {
    const an = { empfaenger: [empfaenger(1, { quittiert_at: '2026-01-01 10:01:00' })] };
    const frueh = '2026-01-01 11:00:00';
    const spaet = '2026-01-01 12:00:00';
    const beide = [
      auftrag(1, { frist_at: frueh, erledigungsfrist_at: spaet }),
      auftrag(2, { frist_at: spaet, erledigungsfrist_at: frueh }),
    ];
    expect(gruppen({ auftraege: beide })).toEqual(['quittung auftrag-1 auftrag-2']);
    expect(gruppen({ auftraege: beide.map((a) => ({ ...a, ...an })) })).toEqual([
      'laeuft auftrag-2 auftrag-1',
    ]);
  });

  it('zeigt unter „Abgeschlossen“ das zuletzt Abgeschlossene zuerst', () => {
    const um = (zeit: string) => ({ ...ABGENOMMEN, abgenommen_at: `2026-01-01 ${zeit}:00` });
    expect(
      gruppen({
        auftraege: [auftrag(1, um('11:00')), auftrag(2, um('12:00')), auftrag(3, AUFGEHOBEN)],
        befehle: [befehl(4, { is_quittierbar: false, freigegeben_at: '2026-01-01 11:30:00' })],
      }),
    ).toEqual(['abgeschlossen auftrag-2 befehl-4 auftrag-1 auftrag-3']);
  });
});

describe('findOhneAuftrag', () => {
  it.each([
    ['ohne Auftrag', {}, true],
    ['mit Auftrag', { auftrag_id: 5 }, false],
    ['mit aufgehobenem Auftrag', { auftrag_id: 5, is_auftrag_aufgehoben: true }, true],
    ['erledigt', { ist_offen: false, status: 'erledigt' }, false],
    ['nicht sofort', { meldungsart: 'lagemeldung', prioritaet: 'normal' }, false],
  ] as const)('%s', (_, teil, fehlt) => {
    expect(findOhneAuftrag([meldung(1, { ...SOFORT, ...teil })])).toHaveLength(fehlt ? 1 : 0);
  });
});

describe('keepBis', () => {
  it('hält fertige Befehle zurück, solange ältere Aufträge noch nicht geladen sind', () => {
    const alt = befehl(1, { is_quittierbar: false, freigegeben_at: '2026-01-01 08:00:00' });
    const jung = befehl(2, { is_quittierbar: false, freigegeben_at: '2026-01-01 12:00:00' });
    const offen = befehl(3, { freigegeben_at: '2026-01-01 08:00:00' });
    const ids = (letzter: Parameters<typeof keepBis>[1]) =>
      keepBis([alt, jung, offen], letzter).map((b) => b.id);
    expect(ids(auftrag(9, ABGENOMMEN))).toEqual([2, 3]);
    expect(ids(null)).toEqual([1, 2, 3]);
  });
});

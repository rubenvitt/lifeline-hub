import { describe, expect, it } from 'vitest';
import type { Meldung } from '../../api/types';
import { buildGruppen } from './gruppen';
import { BESTAETIGT, erledigt, IN_ARBEIT, meldung, MIT_AUFTRAG, SOFORT } from './meldungFixture';

const JETZT = new Date('2026-01-01T12:00:00Z');
/** „zuerst: 1, 2“ je Gruppe, in ihrer Folge. */
const gruppen = (...meldungen: Meldung[]) =>
  buildGruppen(meldungen, JETZT).map((g) => `${g.key}: ${g.meldungen.map((m) => m.id).join(', ')}`);
const um = (uhr: string) => ({ ereigniszeit: `2026-01-01 ${uhr}:00` });

describe('buildGruppen', () => {
  it('ordnet Zuerst, Neu, Gelesen, In Arbeit, Erledigt und lässt leere weg', () => {
    expect(
      gruppen(
        meldung(1, erledigt('11:00')),
        meldung(2, IN_ARBEIT),
        meldung(3, { status: 'gesichtet' }),
        meldung(4),
        meldung(5, SOFORT),
      ),
    ).toEqual(['zuerst: 5', 'neu: 4', 'gelesen: 3', 'arbeit: 2', 'erledigt: 1']);
    expect(gruppen()).toEqual([]);
    expect(gruppen(meldung(4))).toEqual(['neu: 4']);
  });

  it('lässt eine Sofortmeldung in „Zuerst“, bestätigt und übernommen, bis sie erledigt ist', () => {
    const sofort = { ...SOFORT, ...BESTAETIGT };
    expect(gruppen(meldung(1, sofort))).toEqual(['zuerst: 1']);
    expect(gruppen(meldung(1, { ...sofort, ...IN_ARBEIT }))).toEqual(['zuerst: 1']);
    expect(gruppen(meldung(1, { ...sofort, ...erledigt('11:00') }))).toEqual(['erledigt: 1']);
  });

  it('nimmt eine überfällige Bestätigung in „Zuerst“, auch wenn erst die Uhr sie überfällig macht', () => {
    const pflicht = { bestaetigung_pflicht: true, bestaetigung_frist_at: '2026-01-01 12:03:00' };
    expect(gruppen(meldung(1, pflicht))).toEqual(['neu: 1']);
    expect(gruppen(meldung(1, { ...pflicht, ist_ueberfaellig: true }))).toEqual(['zuerst: 1']);
    expect(gruppen(meldung(1, { ...pflicht, eskaliert: true }))).toEqual(['zuerst: 1']);
    expect(
      gruppen(meldung(1, { ...pflicht, bestaetigung_frist_at: '2026-01-01 11:59:00' })),
    ).toEqual(['zuerst: 1']);
    expect(gruppen(meldung(1, { ...pflicht, ...BESTAETIGT, ist_ueberfaellig: true }))).toEqual([
      'neu: 1',
    ]);
  });

  it('zählt „in Bearbeitung“ ohne Bearbeiter zu „Gelesen, ohne Bearbeiter“', () => {
    expect(gruppen(meldung(1, { status: 'in_bearbeitung' }))).toEqual(['gelesen: 1']);
    expect(gruppen(meldung(1, { ...IN_ARBEIT, status: 'gesichtet' }))).toEqual(['arbeit: 1']);
  });

  it('zählt eine mit geltendem Auftrag zu „In Arbeit“, auch ohne Bearbeiter', () => {
    expect(gruppen(meldung(1, MIT_AUFTRAG))).toEqual(['arbeit: 1']);
    expect(gruppen(meldung(1, { ...MIT_AUFTRAG, status: 'gesichtet' }))).toEqual(['arbeit: 1']);
    expect(gruppen(meldung(1, { ...MIT_AUFTRAG, is_auftrag_aufgehoben: true }))).toEqual([
      'gelesen: 1',
    ]);
    expect(gruppen(meldung(1, { ...MIT_AUFTRAG, status: 'neu' }))).toEqual(['neu: 1']);
    expect(gruppen(meldung(1, { ...MIT_AUFTRAG, ...SOFORT }))).toEqual(['zuerst: 1']);
  });

  it('lässt eine zugewiesene Meldung neu, solange sie niemand gelesen hat', () => {
    expect(gruppen(meldung(1, { ...IN_ARBEIT, status: 'neu' }))).toEqual(['neu: 1']);
  });

  it('stellt dringende voran, sonst die älteste', () => {
    expect(
      gruppen(
        meldung(1, um('10:20')),
        meldung(2, um('10:10')),
        meldung(3, { ...um('10:30'), prioritaet: 'dringend' }),
        meldung(5, um('10:10')),
        meldung(4, { ...um('10:25'), prioritaet: 'dringend' }),
      ),
    ).toEqual(['neu: 4, 3, 2, 5, 1']);
  });

  it('stellt eine Sofortmeldung vor jede andere in „Zuerst“', () => {
    const ueberfaellig = { bestaetigung_pflicht: true, ist_ueberfaellig: true };
    expect(
      gruppen(
        meldung(1, { ...um('10:00'), ...ueberfaellig, prioritaet: 'dringend' }),
        meldung(2, { ...um('11:00'), meldungsart: 'sofortmeldung' }),
      ),
    ).toEqual(['zuerst: 2, 1']);
  });

  it('zeigt zuletzt Erledigtes zuerst', () => {
    expect(
      gruppen(
        meldung(1, erledigt('10:30')),
        meldung(2, { ...erledigt('11:30'), prioritaet: 'normal' }),
        meldung(3, { ...erledigt('10:40'), prioritaet: 'dringend' }),
        // Altbestand ohne Stempel zählt nach seiner Ereigniszeit, wie am Server.
        meldung(4, { ...erledigt('10:00'), erledigt_at: null, ...um('11:00') }),
      ),
    ).toEqual(['erledigt: 2, 4, 3, 1']);
  });

  it('ändert die übergebene Liste nicht', () => {
    const liste = [meldung(1, um('10:20')), meldung(2, um('10:10'))];
    buildGruppen(liste, JETZT);
    expect(liste.map((m) => m.id)).toEqual([1, 2]);
  });
});

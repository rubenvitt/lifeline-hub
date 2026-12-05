import { describe, expect, it } from 'vitest';
import { amBezugGetragen, bezugTraeger, isFaelligUngetragen } from './amBezug';

const alleFrei = () => true;
const auto = (bezug_typ: string, bezug_id: number | null = 7) => ({
  quelle: 'auto_frist',
  bezug_typ,
  bezug_id,
});

describe('amBezugGetragen (LLH-1908)', () => {
  it('trägt die automatische Frist von Meldung, Auftrag und Ablösung am Bezug', () => {
    for (const typ of ['meldung', 'auftrag', 'abloesung', 'abloesung_vorwarnung']) {
      expect(amBezugGetragen(auto(typ), alleFrei), typ).toBe(true);
    }
  });

  it('lässt den Planungshinweis der Ablösung eine Erinnerung', () => {
    expect(amBezugGetragen(auto('abloesung_planung'), alleFrei)).toBe(false);
  });

  it('lässt eine selbst angelegte Erinnerung mit Bezug eine Erinnerung', () => {
    expect(
      amBezugGetragen({ quelle: 'manuell', bezug_typ: 'meldung', bezug_id: 7 }, alleFrei),
    ).toBe(false);
  });

  it('trägt die Frist nur am Bezug, wenn dessen Modul frei ist', () => {
    const ohneMeldungen = (m: string) => m !== 'meldungen';
    expect(amBezugGetragen(auto('meldung'), ohneMeldungen)).toBe(false);
    expect(amBezugGetragen(auto('auftrag'), ohneMeldungen)).toBe(true);
  });

  it('trägt die Frist nur, solange ihr Bezug offen in seinem Modul steht', () => {
    const nurSieben = (_m: string, id: number) => id === 7;
    expect(amBezugGetragen(auto('auftrag', 7), nurSieben)).toBe(true);
    expect(amBezugGetragen(auto('auftrag', 8), nurSieben)).toBe(false);
    expect(amBezugGetragen(auto('auftrag', null), alleFrei)).toBe(false);
  });
});

describe('bezugTraeger (LLH-1908, LLH-2428)', () => {
  it('trägt, was die offene Liste des freien Moduls zeigt', () => {
    const traegt = bezugTraeger({
      meldungen: [{ id: 10 }],
      auftraege: [{ id: 20 }],
      abloesung: true,
    });
    expect(traegt('meldungen', 10)).toBe(true);
    expect(traegt('meldungen', 11)).toBe(false);
    expect(traegt('auftraege', 20)).toBe(true);
    expect(traegt('auftraege', 21)).toBe(false);
    expect(traegt('abloesung', 30)).toBe(true);
  });

  it('ein nicht freies Modul trägt nichts', () => {
    const traegt = bezugTraeger({ meldungen: null, auftraege: null, abloesung: false });
    expect(traegt('meldungen', 10)).toBe(false);
    expect(traegt('auftraege', 20)).toBe(false);
    expect(traegt('abloesung', 30)).toBe(false);
  });

  it('eine ladende Liste trägt vorerst alles, sonst blitzte die Frist auf', () => {
    const traegt = bezugTraeger({ meldungen: undefined, auftraege: undefined, abloesung: true });
    expect(traegt('meldungen', 10)).toBe(true);
    expect(traegt('auftraege', 20)).toBe(true);
  });
});

describe('isFaelligUngetragen: die Menge hinter „n Erinnerungen fällig“ (LLH-2428)', () => {
  type Kandidat = Parameters<typeof isFaelligUngetragen>[0];
  const erinnerung = (felder: Partial<Kandidat> = {}): Kandidat => ({
    status: 'offen',
    ist_faellig: true,
    quelle: 'manuell',
    bezug_typ: null,
    bezug_id: null,
    ...felder,
  });

  it('zählt die offene, fällige Erinnerung', () => {
    expect(isFaelligUngetragen(erinnerung(), alleFrei)).toBe(true);
  });

  it('zählt weder die noch nicht fällige noch die erledigte', () => {
    expect(isFaelligUngetragen(erinnerung({ ist_faellig: false }), alleFrei)).toBe(false);
    expect(isFaelligUngetragen(erinnerung({ status: 'erledigt' }), alleFrei)).toBe(false);
  });

  it('zählt die automatische Frist nur, wenn ihr Bezug sie nicht trägt', () => {
    const frist = erinnerung({ ...auto('meldung') });
    expect(isFaelligUngetragen(frist, alleFrei)).toBe(false);
    expect(isFaelligUngetragen(frist, () => false)).toBe(true);
  });
});

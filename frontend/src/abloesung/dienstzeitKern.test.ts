import { describe, expect, it } from 'vitest';
import type { Einsatzperiode, SchichtplanGrenzwerte } from '../api/types';
import { stufeEin } from '../kraefte/zeitachse';
import {
  dienstzeitAussage,
  dienstzeitZeilen,
  keinerImDienst,
  minutenX,
  restText,
  skalaBis,
  stundenMarken,
} from './dienstzeitKern';

const G: SchichtplanGrenzwerte = {
  max_dienst_minuten: 720,
  min_ruhe_minuten: 480,
  max_dienst_eigen: false,
  min_ruhe_eigen: false,
};
const um = (uhr: string) => Date.parse(`2026-09-30T${uhr}:00Z`);
const w = (uhr: string) => `2026-09-30 ${uhr}:00`;
const offen = (b: string): Einsatzperiode => ({ beginn_at: w(b), anker: 'alarmierung' });
const zu = (b: string, e: string): Einsatzperiode => ({
  beginn_at: w(b),
  anker: 'alarmierung',
  ende_at: w(e),
  ende_art: 'entlassung',
});
const JETZT = um('19:30');

const QUELLEN = [
  { id: 1, name: 'RTW 2', perioden: [offen('09:00')] },
  { id: 2, name: 'ELW 1', perioden: [zu('06:00', '14:00'), offen('15:00')] },
  { id: 3, name: 'KTW 4', perioden: [zu('10:00', '13:00'), offen('17:00')] },
  { id: 4, name: 'GW-San', perioden: [zu('06:00', '10:00')] },
  { id: 5, name: 'Ohne', perioden: undefined },
  { id: 6, name: 'Btl 1', perioden: [offen('17:00')] },
];

describe('dienstzeitZeilen', () => {
  const zeilen = dienstzeitZeilen(QUELLEN, G, JETZT);

  it('nur wer im Dienst ist, längste Strecke zuerst, Gleichstand nach Name', () => {
    expect(zeilen.map((z) => z.name)).toEqual(['ELW 1', 'RTW 2', 'KTW 4', 'Btl 1']);
  });

  it('Gleichstand nach Name', () => {
    const gleich = dienstzeitZeilen(
      [
        { id: 1, name: 'RTW 2', perioden: [offen('09:00')] },
        { id: 2, name: 'NEF 1', perioden: [offen('09:00')] },
      ],
      G,
      JETZT,
    );
    expect(gleich.map((z) => z.name)).toEqual(['NEF 1', 'RTW 2']);
  });

  it('Länge und Wort stimmen mit stufeEin überein', () => {
    for (const z of zeilen) {
      const q = QUELLEN.find((x) => x.id === z.id)!;
      expect(stufeEin(q.perioden, G, JETZT)?.wort ?? null).toBe(z.strecke.wort);
    }
    expect(zeilen[0].strecke).toMatchObject({ streckeMinuten: 810, wort: 'zu_lang' });
    // KTW 4: 4 h Ruhe vor 17:00, Strecke ab 10:00.
    expect(zeilen[2].strecke).toMatchObject({ streckeMinuten: 570, wort: 'ruhe_zu_kurz' });
  });
});

describe('Skala', () => {
  it('volle Stunde über Höchstdienst und längster Strecke', () => {
    expect(skalaBis(dienstzeitZeilen(QUELLEN, G, JETZT), G)).toBe(840);
    expect(skalaBis([], G)).toBe(720);
  });

  it('höchstens sechs Abschnitte', () => {
    expect(stundenMarken(720)).toEqual([0, 120, 240, 360, 480, 600, 720]);
    expect(stundenMarken(840)).toEqual([0, 240, 480, 720]);
    expect(stundenMarken(60)).toEqual([0, 60]);
  });

  it('x bleibt im Feld', () => {
    expect(minutenX(360, 720, 400)).toBe(200);
    expect(minutenX(900, 720, 400)).toBe(400);
    expect(minutenX(-5, 720, 400)).toBe(0);
  });
});

describe('Wortlaut', () => {
  const zeilen = dienstzeitZeilen(QUELLEN, G, JETZT);

  it('Rest bzw. Überschreitung', () => {
    expect(restText(zeilen[0], G)).toBe('1 h 30 min drüber');
    expect(restText(zeilen[1], G)).toBe('noch 1 h 30 min');
    expect(
      restText({ ...zeilen[1], strecke: { ...zeilen[1].strecke, streckeMinuten: 720 } }, G),
    ).toBe('am Höchstwert');
  });

  it('Aussage nennt Zahl, Grenze, Einstufungen und die längste Kraft', () => {
    expect(dienstzeitAussage(zeilen, 'einheiten', G)).toBe(
      'Dienstzeit von 4 Einheiten gegen Höchstdienst 12 h: 1 zu lang, 1 Ruhe zu kurz, längste ELW 1 mit 13 h 30 min.',
    );
    expect(dienstzeitAussage([], 'personen', G)).toBe(
      'Dienstzeit von 0 Personen gegen Höchstdienst 12 h.',
    );
    expect(keinerImDienst('personen')).toBe('Keine Person im Dienst');
  });
});

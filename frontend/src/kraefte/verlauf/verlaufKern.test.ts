import { describe, expect, it } from 'vitest';
import type { EinheitPerioden, Einsatzperiode, PersonPerioden } from '../../api/types';
import { kraftDauern } from '../zeitachse';
import {
  ablesestellen,
  bildeVerlauf,
  einheitenAn,
  hoechststand,
  msWire,
  staerkeAn,
  staerkeStufen,
  stundenSchritt,
  verlaufFenster,
  wireMs,
} from './verlaufKern';

const T = (hhmm: string) => `2026-12-08 ${hhmm}:00`;
const ms = (hhmm: string) => wireMs(T(hhmm))!;
const konv = { zeitzone: 'UTC' };

function periode(
  beginn: string,
  opts: {
    eintreffen?: string;
    ende?: string;
    endeArt?: Einsatzperiode['ende_art'];
    anker?: Einsatzperiode['anker'];
  } = {},
): Einsatzperiode {
  return {
    anker: opts.anker ?? 'alarmierung',
    beginn_at: T(beginn),
    eintreffen_at: opts.eintreffen ? T(opts.eintreffen) : null,
    ende_at: opts.ende ? T(opts.ende) : null,
    ende_art: opts.ende ? (opts.endeArt ?? 'entlassung') : null,
  };
}

const person = (id: number, ...perioden: Einsatzperiode[]): PersonPerioden => ({
  personal_id: id,
  perioden,
});

describe('staerkeStufen', () => {
  it('zählt ab Beginn, vor Ort ab Eintreffen, ein Ende zur Zeit t zählt nicht mehr', () => {
    const stufen = staerkeStufen([
      person(1, periode('08:00', { eintreffen: '08:30', ende: '10:00' })),
      person(2, periode('08:00', { eintreffen: '08:30' })),
      person(3, periode('09:00', { anker: 'eintreffen' })),
    ]);
    expect(staerkeAn(stufen, ms('07:59'))).toEqual({ imEinsatz: 0, vorOrt: 0 });
    expect(staerkeAn(stufen, ms('08:00'))).toEqual({ imEinsatz: 2, vorOrt: 0 });
    expect(staerkeAn(stufen, ms('08:30'))).toEqual({ imEinsatz: 2, vorOrt: 2 });
    expect(staerkeAn(stufen, ms('09:00'))).toEqual({ imEinsatz: 3, vorOrt: 3 });
    expect(staerkeAn(stufen, ms('10:00'))).toEqual({ imEinsatz: 2, vorOrt: 2 });
  });

  it('ein Eintreffen außerhalb der Periode ist keine Zeit vor Ort; leere Periode zählt nicht', () => {
    const stufen = staerkeStufen([
      person(1, periode('08:00', { eintreffen: '11:00', ende: '10:00' })),
      person(2, periode('08:00', { ende: '08:00' })),
    ]);
    expect(staerkeAn(stufen, ms('09:00'))).toEqual({ imEinsatz: 1, vorOrt: 0 });
    expect(stufen.every((s) => s.vorOrt === 0)).toBe(true);
  });

  it('stimmt mit der Kräfte-Zeitachse überein: Personen-Minuten = Summe der Gesamteinsatzzeiten', () => {
    const personen = [
      person(1, periode('08:00', { ende: '09:30' }), periode('11:00', { ende: '12:00' })),
      person(2, periode('08:15', { eintreffen: '08:45' })),
    ];
    const bis = ms('12:30');
    const stufen = staerkeStufen(personen);
    let minuten = 0;
    for (let t = ms('07:00'); t < bis; t += 60_000) minuten += staerkeAn(stufen, t).imEinsatz;
    const zeitachse = personen.reduce(
      (summe, p) => summe + (kraftDauern(p.perioden, bis).gesamtMinuten ?? 0),
      0,
    );
    expect(minuten).toBe(zeitachse);
  });
});

describe('bildeVerlauf', () => {
  const einheiten = [
    { id: 1, name: 'SEG Musterstadt' },
    { id: 2, name: 'RTW 1' },
    { id: 3, name: 'Betreuungszug 1', aufgeloest_at: T('15:00') },
  ];
  const einheitenPerioden: EinheitPerioden[] = [
    {
      einheit_id: 2,
      perioden: [periode('09:00', { eintreffen: '09:20', ende: '13:30', endeArt: 'abloesung' })],
    },
    { einheit_id: 1, perioden: [periode('08:00', { eintreffen: '08:30' })] },
    {
      einheit_id: 3,
      perioden: [
        periode('10:00', { anker: 'eintreffen', ende: '11:00' }),
        periode('12:00', { anker: 'eintreffen', ende: '14:00' }),
      ],
    },
    { einheit_id: 9, perioden: [] },
  ];
  const personen = [
    person(11, periode('08:00', { eintreffen: '08:30' })),
    person(12, periode('08:00', { eintreffen: '08:30' })),
    person(21, periode('09:00', { eintreffen: '09:20', ende: '13:30', endeArt: 'abloesung' })),
    person(22, periode('09:00', { eintreffen: '09:20', ende: '13:30', endeArt: 'abloesung' })),
    person(31, periode('10:00', { anker: 'eintreffen', ende: '11:00' })),
  ];

  it('je Einheit mit Perioden eine Zeile, nach Beginn; Phasen alarmiert und vor Ort; Ende der letzten', () => {
    const v = bildeVerlauf({ einheiten, einheitenPerioden, personen });
    expect(v.zeilen.map((z) => z.name)).toEqual(['SEG Musterstadt', 'RTW 1', 'Betreuungszug 1']);
    const rtw = v.zeilen[1];
    expect(rtw.phasen).toEqual([
      { von: ms('09:00'), bis: ms('09:20'), ton: 'alarmiert' },
      { von: ms('09:20'), bis: ms('13:30'), ton: 'vor_ort' },
    ]);
    expect(rtw.ende).toEqual({ art: 'abloesung', t: ms('13:30') });
    expect(v.zeilen[0].ende).toBeNull();
    expect(v.zeilen[0].phasen[1]).toEqual({ von: ms('08:30'), bis: null, ton: 'vor_ort' });
    // Anker Eintreffen: keine Alarmierungsphase; zwei Perioden in derselben Zeile.
    expect(v.zeilen[2].phasen.map((p) => p.ton)).toEqual(['vor_ort', 'vor_ort']);
    expect(v.zeilen[2].aufgeloest).toBe(true);
    expect(v.beginn).toBe(ms('08:00'));
  });

  it('Ereignisse älteste zuerst, Sprung und Stärke danach aus den Personen', () => {
    const v = bildeVerlauf({ einheiten, einheitenPerioden, personen });
    const kurz = v.ereignisse.map((e) => [
      msWire(e.t).slice(11, 16),
      e.name,
      e.art,
      e.personen,
      e.staerkeDanach,
    ]);
    expect(kurz).toEqual([
      ['08:00', 'SEG Musterstadt', 'alarmierung', 2, 2],
      ['08:30', 'SEG Musterstadt', 'eintreffen', 0, 2],
      ['09:00', 'RTW 1', 'alarmierung', 2, 4],
      ['09:20', 'RTW 1', 'eintreffen', 0, 4],
      ['10:00', 'Betreuungszug 1', 'eintreffen', 1, 5],
      ['11:00', 'Betreuungszug 1', 'entlassung', -1, 4],
      ['12:00', 'Betreuungszug 1', 'eintreffen', 0, 4],
      ['13:30', 'RTW 1', 'abloesung', -2, 2],
      ['14:00', 'Betreuungszug 1', 'entlassung', 0, 2],
    ]);
  });

  it('teilen Ereignisse einen Zeitpunkt, trägt das letzte den Sprung', () => {
    const v = bildeVerlauf({
      einheiten,
      einheitenPerioden: [
        { einheit_id: 1, perioden: [periode('08:00', { anker: 'eintreffen' })] },
        { einheit_id: 2, perioden: [periode('08:00', { anker: 'eintreffen' })] },
      ],
      personen: [
        person(11, periode('08:00', { anker: 'eintreffen' })),
        person(21, periode('08:00', { anker: 'eintreffen' })),
      ],
    });
    expect(v.ereignisse.map((e) => [e.personen, e.staerkeDanach])).toEqual([
      [null, 2],
      [2, 2],
    ]);
  });

  it('ohne Personaldaten keine Stärke und keine Zahlen, nie 0', () => {
    const v = bildeVerlauf({ einheiten, einheitenPerioden, personen: null });
    expect(v.stufen).toBeNull();
    expect(v.ereignisse.every((e) => e.personen === null && e.staerkeDanach === null)).toBe(true);
    expect(v.zeilen).toHaveLength(3);
  });

  it('unbekannte Einheit steht mit Kennung; ohne Perioden kein Beginn', () => {
    const v = bildeVerlauf({
      einheiten: [],
      einheitenPerioden: [{ einheit_id: 7, perioden: [periode('08:00')] }],
      personen: [],
    });
    expect(v.zeilen[0].name).toBe('Einheit 7');
    expect(bildeVerlauf({ einheiten: [], einheitenPerioden: [], personen: [] }).beginn).toBeNull();
  });

  it('Einheiten im Einsatz und Höchststand zur Zeit t', () => {
    const v = bildeVerlauf({ einheiten, einheitenPerioden, personen });
    expect(einheitenAn(v.zeilen, ms('10:30'))).toBe(3);
    expect(einheitenAn(v.zeilen, ms('11:00'))).toBe(2);
    expect(einheitenAn(v.zeilen, ms('14:00'))).toBe(1);
    expect(hoechststand(v.stufen!, ms('16:00'))).toEqual({ wert: 5, t: ms('10:00') });
    expect(hoechststand(v.stufen!, ms('09:59'))).toEqual({ wert: 4, t: ms('09:00') });
    expect(hoechststand([], ms('09:59'))).toBeNull();
  });
});

describe('Fenster und Ablesung', () => {
  it('ganzer Einsatz bis jetzt, mindestens eine Stunde', () => {
    expect(verlaufFenster(ms('08:00'), ms('12:00'))).toEqual({
      von: ms('08:00'),
      bis: ms('12:00'),
    });
    expect(verlaufFenster(ms('08:00'), ms('08:10'))).toEqual({
      von: ms('07:10'),
      bis: ms('08:10'),
    });
    expect(verlaufFenster(null, ms('08:10'))).toBeNull();
  });

  it('Ablesestellen: Beginn, volle Stunden dazwischen, Ende', () => {
    const f = { von: ms('07:40'), bis: ms('10:15') };
    expect(ablesestellen(f, konv).map((t) => msWire(t).slice(11, 16))).toEqual([
      '07:40',
      '08:00',
      '09:00',
      '10:00',
      '10:15',
    ]);
    // Ein Rand auf voller Stunde steht nur einmal.
    const g = { von: ms('08:00'), bis: ms('10:00') };
    expect(ablesestellen(g, konv)).toHaveLength(3);
  });

  it('Stundenschritt hält die Marken auseinander', () => {
    const f = { von: ms('00:00'), bis: ms('00:00') + 48 * 3_600_000 };
    expect(stundenSchritt({ von: ms('08:00'), bis: ms('16:00') }, 800)).toBe(1);
    expect(stundenSchritt(f, 800)).toBe(3);
    expect(stundenSchritt(f, 300)).toBe(12);
  });
});

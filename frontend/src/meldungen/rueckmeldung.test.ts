import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { LetzteRueckmeldung, Rueckmeldungen } from '../api/types';
import {
  istRueckmeldungAlarm,
  letzteImTeilbaum,
  RUECKMELDUNG_ROLLE,
  rueckmeldungJeEinheit,
  rueckmeldungUeberfaelligSeit,
  rueckmeldungZustand,
  seitEintreffenJeEinheit,
} from './rueckmeldung';

dayjs.extend(utc);

function r(
  bezug_id: number,
  ereigniszeit: string,
  faellig_at: string,
  meldung_id = bezug_id * 10,
): LetzteRueckmeldung {
  return {
    bezug_id,
    meldung_id,
    lfd_nr: meldung_id,
    ereigniszeit,
    inhalt: `Meldung ${meldung_id}`,
    meldeweg: 'funk',
    faellig_at,
  };
}

const JETZT = dayjs.utc('2026-09-22 14:20:00');

describe('rueckmeldungZustand', () => {
  it('ohne Rückmeldung und ohne Eintreffen erwartet niemand eine (LLH-2612)', () => {
    expect(rueckmeldungZustand(undefined, JETZT)).toBe('ohne_pflicht');
    expect(rueckmeldungZustand(null, JETZT, null)).toBe('ohne_pflicht');
    expect(RUECKMELDUNG_ROLLE.ohne_pflicht).toBe('neutral');
    expect(istRueckmeldungAlarm('ohne_pflicht')).toBe(false);
    expect(istRueckmeldungAlarm('aktuell')).toBe(false);
    expect(istRueckmeldungAlarm('keine')).toBe(true);
    expect(istRueckmeldungAlarm('ueberfaellig')).toBe(true);
  });

  it('vor der Fälligkeit aktuell, ab der Fälligkeit überfällig', () => {
    // Entwurfsdaten S6 bei Frist 60: 13:30 unauffällig, 13:15 gelb.
    expect(rueckmeldungZustand(r(1, '2026-09-22 13:30:00', '2026-09-22 14:30:00'), JETZT)).toBe(
      'aktuell',
    );
    expect(rueckmeldungZustand(r(1, '2026-09-22 13:15:00', '2026-09-22 14:15:00'), JETZT)).toBe(
      'ueberfaellig',
    );
    // Genau auf der Fälligkeit: überfällig (<=), wie ist_ueberfaellig im Backend.
    expect(rueckmeldungZustand(r(1, '2026-09-22 13:20:00', '2026-09-22 14:20:00'), JETZT)).toBe(
      'ueberfaellig',
    );
  });

  it('eine ruhende Einheit ist nie überfällig und hat keine Überfälligkeitsdauer (LLH-2512)', () => {
    const alt = { ...r(1, '2026-09-22 12:00:00', '2026-09-22 13:00:00'), ruht: true };
    expect(rueckmeldungZustand(alt, JETZT)).toBe('aktuell');
    expect(rueckmeldungUeberfaelligSeit(alt, JETZT)).toBeNull();
    // Gegenprobe: dieselbe Rückmeldung ohne Ruhe ist überfällig.
    expect(rueckmeldungZustand({ ...alt, ruht: false }, JETZT)).toBe('ueberfaellig');
    expect(rueckmeldungUeberfaelligSeit({ ...alt, ruht: false }, JETZT)).toBe(80);
  });

  it('liest die Wire-Zeit als UTC, nicht als Ortszeit', () => {
    // 14:30 UTC liegt nach 14:20 UTC — als Ortszeit gelesen (Berlin, +2) läge es davor.
    const jetztLokal = dayjs('2026-09-22T16:20:00+02:00');
    expect(
      rueckmeldungZustand(r(1, '2026-09-22 13:30:00', '2026-09-22 14:30:00'), jetztLokal),
    ).toBe('aktuell');
  });

  it('überfällig und keine tragen die Alarmrolle, aktuell bleibt neutral (LLH-1741)', () => {
    expect(RUECKMELDUNG_ROLLE.keine).toBe('alarm');
    expect(RUECKMELDUNG_ROLLE.ueberfaellig).toBe('alarm');
    expect(RUECKMELDUNG_ROLLE.aktuell).toBe('neutral');
  });
});

describe('rueckmeldungUeberfaelligSeit', () => {
  it('nennt die ganzen Minuten seit der Fälligkeit', () => {
    // fällig 13:33, jetzt 14:20 → 47 min
    expect(
      rueckmeldungUeberfaelligSeit(r(1, '2026-09-22 12:33:00', '2026-09-22 13:33:00'), JETZT),
    ).toBe(47);
    // 47 min 59 s bleiben 47
    expect(
      rueckmeldungUeberfaelligSeit(r(1, '2026-09-22 12:32:01', '2026-09-22 13:32:01'), JETZT),
    ).toBe(47);
  });

  it('ist 0 genau auf der Fälligkeit und nie negativ', () => {
    expect(
      rueckmeldungUeberfaelligSeit(r(1, '2026-09-22 13:20:00', '2026-09-22 14:20:00'), JETZT),
    ).toBe(0);
    expect(
      rueckmeldungUeberfaelligSeit(r(1, '2026-09-22 13:30:00', '2026-09-22 14:30:00'), JETZT),
    ).toBe(0);
  });

  it('ist null ohne Rückmeldung oder mit ungültiger Fälligkeit', () => {
    expect(rueckmeldungUeberfaelligSeit(null, JETZT)).toBeNull();
    expect(rueckmeldungUeberfaelligSeit(r(1, '2026-09-22 13:30:00', 'kaputt'), JETZT)).toBeNull();
  });
});

const DATEN: Rueckmeldungen = {
  frist_min: 60,
  seit_eintreffen: [],
  einheiten: [
    r(1, '2026-09-22 14:11:00', '2026-09-22 15:11:00'),
    r(2, '2026-09-22 13:15:00', '2026-09-22 14:15:00'),
    r(3, '2026-09-22 14:18:00', '2026-09-22 15:18:00'),
  ],
  abschnitte: [r(100, '2026-09-22 14:14:00', '2026-09-22 15:14:00', 900)],
};

describe('letzteImTeilbaum', () => {
  it('nimmt die jüngste aus Abschnitts- UND Einheitsliste', () => {
    expect(letzteImTeilbaum(DATEN, new Set([100]), new Set([1, 2]))?.meldung_id).toBe(900);
    expect(letzteImTeilbaum(DATEN, new Set([100]), new Set([1, 3]))?.meldung_id).toBe(30);
  });

  it('ignoriert Bezüge außerhalb des Teilbaums', () => {
    expect(letzteImTeilbaum(DATEN, new Set(), new Set([2]))?.bezug_id).toBe(2);
    expect(letzteImTeilbaum(DATEN, new Set([7]), new Set([8]))).toBeNull();
    expect(letzteImTeilbaum(undefined, new Set([100]), new Set([1]))).toBeNull();
  });

  it('entscheidet Gleichstand über die höhere Meldungs-id', () => {
    const gleich: Rueckmeldungen = {
      frist_min: 60,
      seit_eintreffen: [],
      einheiten: [r(1, '2026-09-22 14:00:00', 'x', 5), r(2, '2026-09-22 14:00:00', 'x', 6)],
      abschnitte: [],
    };
    expect(letzteImTeilbaum(gleich, new Set(), new Set([1, 2]))?.meldung_id).toBe(6);
  });
});

describe('rueckmeldungJeEinheit', () => {
  it('rueckmeldungJeEinheit indexiert nach Einheit-id', () => {
    expect(rueckmeldungJeEinheit(DATEN).get(3)?.inhalt).toBe('Meldung 30');
    expect(rueckmeldungJeEinheit(null).size).toBe(0);
  });
});

describe('Frist ab dem Eintreffen (LLH-2277)', () => {
  const seit = {
    einheit_id: 7,
    eintreffen_at: '2026-09-22 13:00:00',
    faellig_at: '2026-09-22 14:00:00',
  };

  it('ohne Rückmeldung nach Ablauf überfällig, davor „keine“', () => {
    expect(rueckmeldungZustand(null, JETZT, seit)).toBe('ueberfaellig');
    expect(rueckmeldungUeberfaelligSeit(null, JETZT, seit)).toBe(20);
    const vorher = dayjs.utc('2026-09-22 13:59:00');
    expect(rueckmeldungZustand(null, vorher, seit)).toBe('keine');
  });

  it('eine Rückmeldung geht vor', () => {
    const frisch = r(7, '2026-09-22 14:10:00', '2026-09-22 15:10:00');
    expect(rueckmeldungZustand(frisch, JETZT, seit)).toBe('aktuell');
  });

  it('seitEintreffenJeEinheit indexiert nach Einheit-id, auch ohne Feld', () => {
    expect(seitEintreffenJeEinheit({ ...DATEN, seit_eintreffen: [seit] }).get(7)).toEqual(seit);
    expect(seitEintreffenJeEinheit(undefined).size).toBe(0);
  });
});

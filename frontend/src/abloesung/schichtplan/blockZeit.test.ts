import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { mitProzessZone } from '../../test/prozessZone';
import {
  blockZeitraum,
  dauerMinutenVon,
  langeDauerGrund,
  langeLaengeGrund,
  zugDauerGrund,
} from './blockZeit';

dayjs.extend(utc);

const BERLIN = 'Europe/Berlin';
const taktisch: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'taktisch' };
const datumUhrzeit: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'datum_uhrzeit' };

/** 04.12.2026 06:00 Europe/Berlin (Winterzeit, UTC+1). */
const VON = dayjs.utc('2026-12-04 05:00:00').valueOf();
const STUNDE = 3_600_000;

describe('Zeitraum eines Blocks (LLH-2424)', () => {
  mitProzessZone('UTC');

  it('unter 24 h stehen nur die Uhrzeiten, auch über Mitternacht', () => {
    expect(blockZeitraum(VON, VON + 8 * STUNDE, taktisch)).toBe('0600–1400');
    expect(blockZeitraum(VON + 16 * STUNDE, VON + 24 * STUNDE, taktisch)).toBe('2200–0600');
    expect(blockZeitraum(VON, VON + 8 * STUNDE, datumUhrzeit)).toBe('06:00–14:00');
  });

  it('ab genau 24 h nennt das Ende den Tag', () => {
    expect(blockZeitraum(VON, VON + 24 * STUNDE, taktisch)).toBe('0600–050600');
    expect(blockZeitraum(VON, VON + 24 * STUNDE, datumUhrzeit)).toBe('06:00–05.12. 06:00');
  });

  it('30 h lesen sich nicht wie 6 h', () => {
    expect(blockZeitraum(VON, VON + 30 * STUNDE, taktisch)).toBe('0600–051200');
    expect(blockZeitraum(VON, VON + 30 * STUNDE, datumUhrzeit)).toBe('06:00–05.12. 12:00');
  });
});

describe('Zeitraum eines Blocks über die Zeitumstellung (LLH-2479)', () => {
  mitProzessZone('UTC');

  /** 27.03.2027 06:00 MEZ; die Nacht danach springt die Uhr von 02:00 auf 03:00. */
  const FRUEHJAHR = dayjs.utc('2027-03-27 05:00:00').valueOf();
  /** 24.10.2026 06:00 MESZ; die Nacht danach springt die Uhr von 03:00 auf 02:00. */
  const HERBST = dayjs.utc('2026-10-24 04:00:00').valueOf();

  it('Frühjahr: 06:00 bis 06:00 am Folgetag dauert 23 h und nennt trotzdem den Tag', () => {
    const bis = FRUEHJAHR + 23 * STUNDE;
    expect(dauerMinutenVon(FRUEHJAHR, bis)).toBe(23 * 60);
    expect(blockZeitraum(FRUEHJAHR, bis, taktisch)).toBe('0600–280600');
    expect(blockZeitraum(FRUEHJAHR, bis, datumUhrzeit)).toBe('06:00–28.03. 06:00');
    // Die Rückfrage hängt weiter nur an der echten Dauer.
    expect(langeDauerGrund(dauerMinutenVon(FRUEHJAHR, bis))).toBeNull();
  });

  it('Frühjahr: ein Ende zur späteren Uhrzeit nennt den Tag', () => {
    expect(blockZeitraum(FRUEHJAHR, FRUEHJAHR + 23.5 * STUNDE, taktisch)).toBe('0600–280630');
  });

  it('Frühjahr: ein Ende vor der Uhrzeit des Beginns bleibt ohne Tag', () => {
    expect(blockZeitraum(FRUEHJAHR, FRUEHJAHR + 22.5 * STUNDE, taktisch)).toBe('0600–0530');
    expect(blockZeitraum(FRUEHJAHR + 16 * STUNDE, FRUEHJAHR + 23 * STUNDE, taktisch)).toBe(
      '2200–0600',
    );
  });

  it('Herbst: 06:00 bis 06:00 am Folgetag dauert 25 h und nennt den Tag', () => {
    const bis = HERBST + 25 * STUNDE;
    expect(blockZeitraum(HERBST, bis, taktisch)).toBe('0600–250600');
    expect(blockZeitraum(HERBST, bis, datumUhrzeit)).toBe('06:00–25.10. 06:00');
    expect(langeDauerGrund(dauerMinutenVon(HERBST, bis))).toBe('dauert 25 h');
  });

  it('Herbst: über 24 h echte Dauer nennt den Tag, auch wenn die Uhrzeit des Endes früher steht', () => {
    expect(blockZeitraum(HERBST, HERBST + 24.5 * STUNDE, taktisch)).toBe('0600–250530');
  });

  it('Herbst: eine Nachtschicht bleibt ohne Tag', () => {
    expect(blockZeitraum(HERBST + 16 * STUNDE, HERBST + 25 * STUNDE, taktisch)).toBe('2200–0600');
  });
});

describe('Grund einer langen Schicht (LLH-2424)', () => {
  it('bis genau 24 h ist die Dauer üblich', () => {
    expect(langeDauerGrund(480)).toBeNull();
    expect(langeDauerGrund(1440)).toBeNull();
  });

  it('über 24 h nennt der Grund die Dauer', () => {
    expect(langeDauerGrund(1445)).toBe('dauert 24 h 05 min');
    expect(langeDauerGrund(1800)).toBe('dauert 30 h');
    expect(langeDauerGrund(3240)).toBe('dauert 54 h');
  });

  it('eine eingegebene Länge fragt nur, wenn die Feldregel sie annimmt', () => {
    expect(langeLaengeGrund(null)).toBeNull();
    expect(langeLaengeGrund(1440)).toBeNull();
    expect(langeLaengeGrund(2880)).toBe('dauert 48 h');
    expect(langeLaengeGrund(10_080)).toBe('dauert 168 h');
    expect(langeLaengeGrund(10_085)).toBeNull();
    expect(langeLaengeGrund(1443)).toBeNull();
  });

  it('ein Zug fragt nur bei einer Dauer über 24 h, die der Block vorher nicht hatte', () => {
    const lang = { von: VON, bis: VON + 30 * STUNDE };
    expect(zugDauerGrund(VON, VON + 30 * STUNDE, null)).toBe('dauert 30 h');
    expect(zugDauerGrund(VON, VON + 30 * STUNDE, { von: VON, bis: VON + 8 * STUNDE })).toBe(
      'dauert 30 h',
    );
    // Verschieben eines schon langen Blocks: die Dauer ist bestätigt.
    expect(zugDauerGrund(VON + STUNDE, VON + 31 * STUNDE, lang)).toBeNull();
    expect(zugDauerGrund(VON, VON + 31 * STUNDE, lang)).toBe('dauert 31 h');
    expect(zugDauerGrund(VON, VON + 24 * STUNDE, lang)).toBeNull();
  });

  it('die Dauer zählt echte Minuten zwischen Beginn und Ende', () => {
    expect(dauerMinutenVon(VON, VON + 30 * STUNDE)).toBe(1800);
  });
});

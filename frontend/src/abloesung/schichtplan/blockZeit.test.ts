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

import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { describe, expect, it } from 'vitest';
import type { Einsatzperiode } from '../api/types';
import faelle from './helferstunden.faelle.json';
import { kraftDauern } from './zeitachse';

dayjs.extend(utc);

/**
 * Helferstunden (LLH-2115): Der Server rechnet die Stundenliste selbst
 * (`crates/lifeline-einsatz/src/helferstunden/mod.rs`), der Einsatzbericht weiter über
 * `kraftDauern`. Beide lesen dieselbe Vorlage und kommen je Person auf dieselbe Summe.
 */
describe('Helferstunden wie der Server', () => {
  const bisMs = dayjs.utc(faelle.closed_at).valueOf();

  it.each(faelle.faelle.map((f) => [f.titel, f] as const))('%s', (_titel, fall) => {
    const perioden = fall.perioden as unknown as Einsatzperiode[];
    expect(kraftDauern(perioden, bisMs).gesamtMinuten).toBe(fall.summe);
  });
});

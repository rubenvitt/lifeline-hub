import { describe, expect, it } from 'vitest';
import { PEGEL_ABRUF_MS } from '../api/pegel';
import type { WetterAnzeige } from '../api/types';
import {
  UNWETTER_NACHFRAGE_MS,
  WARNSTAND_FRIST_MS,
  nachfrageGrund,
  naechsterUnwetterAbruf,
} from './unwetterTakt';

const JETZT = Date.parse('2026-12-28T20:00:00Z');
const teil = (zustand: string, alterMs?: number) =>
  ({
    zustand,
    abgerufen_at: alterMs == null ? undefined : new Date(JETZT - alterMs).toISOString(),
    daten: [],
  }) as unknown as WetterAnzeige['warnungen'];

describe('nachfrageGrund', () => {
  it.each([
    ['frischer Stand', teil('ok', 60_000), null],
    ['Stand genau an der Frist', teil('ok', WARNSTAND_FRIST_MS), null],
    ['alter Stand', teil('ok', WARNSTAND_FRIST_MS + 1_000), 'alt'],
    ['Ausfall', teil('ausfall'), 'ausfall'],
    ['kein Ort', teil('kein_ort'), null],
    ['keine Antwort', undefined, null],
  ])('%s', (_, t, grund) => {
    expect(nachfrageGrund(t, JETZT)).toBe(grund);
  });
});

describe('naechsterUnwetterAbruf', () => {
  const alt = teil('ok', 10 * 60_000);

  it('kurz nur für den Datenstand, an dem der Grund zuerst auftaucht', () => {
    const erst = naechsterUnwetterAbruf(alt, 1, false, undefined, JETZT);
    expect(erst.ms).toBe(UNWETTER_NACHFRAGE_MS);
    // Derselbe Datenstand später ausgewertet: bleibt kurz, auch wenn die Uhr weiterläuft.
    expect(naechsterUnwetterAbruf(alt, 1, false, erst.vermerk, JETZT + 60_000).ms).toBe(
      UNWETTER_NACHFRAGE_MS,
    );
    // Der nächste Datenstand mit demselben Grund: Takt, keine Schleife.
    expect(naechsterUnwetterAbruf(alt, 2, false, erst.vermerk, JETZT).ms).toBe(PEGEL_ABRUF_MS);
  });

  it('ein frischer Stand dazwischen macht den nächsten Grund wieder kurz', () => {
    const erst = naechsterUnwetterAbruf(alt, 1, false, undefined, JETZT);
    const frisch = naechsterUnwetterAbruf(teil('ok', 0), 2, false, erst.vermerk, JETZT);
    expect(frisch.ms).toBe(PEGEL_ABRUF_MS);
    expect(naechsterUnwetterAbruf(alt, 3, false, frisch.vermerk, JETZT).ms).toBe(
      UNWETTER_NACHFRAGE_MS,
    );
  });

  it('ein anderer Grund bekommt seine eigene Nachfrage', () => {
    const erst = naechsterUnwetterAbruf(alt, 1, false, undefined, JETZT);
    expect(naechsterUnwetterAbruf(teil('ausfall'), 2, false, erst.vermerk, JETZT).ms).toBe(
      UNWETTER_NACHFRAGE_MS,
    );
  });

  it('nach einem Fehlversuch gilt der Takt (kein Feuer alle 15 s ohne Leitung)', () => {
    const erst = naechsterUnwetterAbruf(alt, 1, false, undefined, JETZT);
    expect(naechsterUnwetterAbruf(alt, 1, true, erst.vermerk, JETZT).ms).toBe(PEGEL_ABRUF_MS);
  });
});

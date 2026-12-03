import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { AnzeigeKonventionen } from '../anzeige/format';
import type { Abloesung } from '../api/types';
import {
  ausdruecklichGeplant,
  planAbweichungText,
  planungAufhebenBody,
  quelleWort,
  schichtlaengeZeile,
} from './taktgeber';

dayjs.extend(utc);

/** Ein Taktgeber je Schicht (LLH-2418, E1 Variante A): nur der Wortlaut aus dem DTO. */

const KONV: AnzeigeKonventionen = { zeitzone: 'Europe/Berlin', zeitdarstellung: 'taktisch' };
const jetzt = dayjs.utc('2026-10-17 12:00:00');

const schicht = (over: Partial<Abloesung> = {}): Abloesung =>
  ({
    id: 1,
    einheit_id: 11,
    einheit_name: 'Zug 1',
    abschnitt_name: 'Deich',
    rhythmus_minuten: 480,
    rhythmus_quelle: 'einheit',
    faellig_at: '2026-10-17 16:00:00',
    status: 'laufend',
    abloeser: [],
    besatzung_plan: [],
    faellig_laut_plan: false,
    ...over,
  }) as unknown as Abloesung;

describe('taktgeber (LLH-2418)', () => {
  it('nennt die Herkunft der Schichtlänge: eigen, der Abschnitt, Einsatz', () => {
    expect(quelleWort(schicht())).toBe('eigen');
    expect(quelleWort(schicht({ rhythmus_quelle: 'abschnitt' }))).toBe('Deich');
    expect(quelleWort(schicht({ rhythmus_quelle: 'abschnitt', abschnitt_name: undefined }))).toBe(
      'Abschnitt',
    );
    expect(quelleWort(schicht({ rhythmus_quelle: 'einsatz' }))).toBe('Einsatz');
  });

  it('„Schichtlänge 8 h (eigen)“, bei Wechselzeiten des Einsatzes die Uhrzeit statt einer Dauer (A3)', () => {
    expect(schichtlaengeZeile(schicht(), false, KONV, jetzt)).toBe('Schichtlänge 8 h (eigen)');
    expect(
      schichtlaengeZeile(
        schicht({ rhythmus_quelle: 'einsatz', rhythmus_minuten: 266 }),
        true,
        KONV,
        jetzt,
      ),
    ).toBe('Wechselzeit 1800 (Einsatz)');
    // Eine eigene Schichtlänge bleibt eine Dauer, auch wenn der Einsatz Wechselzeiten vorgibt.
    expect(schichtlaengeZeile(schicht(), true, KONV, jetzt)).toBe('Schichtlänge 8 h (eigen)');
  });

  it('ausdrücklich geplant: ablösende Einheiten oder ein Besatzungswechsel', () => {
    expect(ausdruecklichGeplant(schicht())).toBe(false);
    expect(
      ausdruecklichGeplant(
        schicht({ abloeser: [{ einheit_id: 12, einheit_name: 'Zug 2', untereinheiten: [] }] }),
      ),
    ).toBe(true);
    expect(
      ausdruecklichGeplant(
        schicht({ besatzung_plan: [{ personal_id: 3, name: 'Cora' }] } as Partial<Abloesung>),
      ),
    ).toBe(true);
  });

  it('A1: der Plan steht als Abweichung unter der Planung, nur wenn er danach Personen vorsieht', () => {
    const plan = {
      faellig_laut_plan: true,
      plan_folgeblock: {
        id: 40,
        von: '2026-10-17 10:00:00',
        bis: '2026-10-17 16:00:00',
        personen: 2,
      },
    } as Partial<Abloesung>;
    const geplant = { abloeser: [{ einheit_id: 12, einheit_name: 'Zug 2', untereinheiten: [] }] };
    expect(planAbweichungText(schicht({ ...plan, ...geplant }), KONV, jetzt)).toBe(
      'Plan sieht ab 1200 2 Personen vor',
    );
    expect(planAbweichungText(schicht(plan), KONV, jetzt)).toBeNull();
    expect(
      planAbweichungText(
        schicht({
          ...plan,
          ...geplant,
          plan_folgeblock: {
            id: 40,
            von: '2026-10-17 10:00:00',
            bis: '2026-10-17 16:00:00',
            personen: 0,
          },
        }),
        KONV,
        jetzt,
      ),
    ).toBeNull();
  });

  it('„Planung aufheben“ leert nur, was die Schicht trägt', () => {
    expect(
      planungAufhebenBody(
        schicht({ abloeser: [{ einheit_id: 12, einheit_name: 'Zug 2', untereinheiten: [] }] }),
      ),
    ).toEqual({ abloeser_ids: [] });
    expect(
      planungAufhebenBody(
        schicht({ besatzung_plan: [{ personal_id: 3, name: 'Cora' }] } as Partial<Abloesung>),
      ),
    ).toEqual({ besatzung_plan: [] });
  });
});

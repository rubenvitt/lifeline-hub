import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { mitProzessZone } from '../test/prozessZone';
import type { AnzeigeKonventionen } from './format';
import { vorBeginnGrund } from './vorBeginnGrund';

dayjs.extend(utc);

const BERLIN = 'Europe/Berlin';
const taktisch: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'taktisch' };
const datumUhrzeit: AnzeigeKonventionen = { zeitzone: BERLIN, zeitdarstellung: 'datum_uhrzeit' };

/** Einsatzbeginn 18.10.2026 13:30 Europe/Berlin (Sommerzeit, UTC+2). */
const BEGINN = '2026-10-18 11:30:00';
/** Am selben Tag, 14:20 Berlin. */
const JETZT = dayjs.utc('2026-10-18 12:20:00');
/** Uhrzeit am 18.10. in Berlin als Zeitpunkt. */
const um = (hhmm: string) => dayjs.utc(`2026-10-18 ${hhmm}:00`).subtract(2, 'hour');

describe('vorBeginnGrund (LLH-2423)', () => {
  // Prozesszone UTC, Anzeigezone Berlin: so fiele eine Rechnung in der Browserzone auf.
  mitProzessZone('UTC');

  it('nennt den Abstand und den Einsatzbeginn', () => {
    expect(vorBeginnGrund(um('13:10'), BEGINN, datumUhrzeit, JETZT)).toBe(
      'liegt 20 min vor dem Einsatzbeginn (13:30)',
    );
  });

  it('ab dem Einsatzbeginn ist nichts ungewöhnlich', () => {
    expect(vorBeginnGrund(um('13:30'), BEGINN, datumUhrzeit, JETZT)).toBeNull();
    expect(vorBeginnGrund(um('13:45'), BEGINN, datumUhrzeit, JETZT)).toBeNull();
  });

  it('vergleicht auf die Minute: Sekunden des Beginns lösen keine Rückfrage aus', () => {
    const mitSekunden = '2026-10-18 11:30:42';
    expect(vorBeginnGrund(um('13:30'), mitSekunden, datumUhrzeit, JETZT)).toBeNull();
    expect(vorBeginnGrund(um('13:29'), mitSekunden, datumUhrzeit, JETZT)).toBe(
      'liegt 1 min vor dem Einsatzbeginn (13:30)',
    );
  });

  it('nennt ab 24 Stunden Tage', () => {
    const zeit = um('13:30').subtract(2, 'day').subtract(3, 'hour');
    expect(vorBeginnGrund(zeit, BEGINN, datumUhrzeit, JETZT)).toBe(
      'liegt 2 d 03 h vor dem Einsatzbeginn (13:30)',
    );
  });

  it('nennt den Tag des Beginns, wenn er nicht heute ist', () => {
    const morgen = JETZT.add(1, 'day');
    expect(vorBeginnGrund(um('13:10'), BEGINN, datumUhrzeit, morgen)).toBe(
      'liegt 20 min vor dem Einsatzbeginn (18.10. 13:30)',
    );
  });

  it('schreibt den Beginn in der Zeitdarstellung des Einsatzes', () => {
    expect(vorBeginnGrund(um('13:10'), BEGINN, taktisch, JETZT)).toBe(
      'liegt 20 min vor dem Einsatzbeginn (1330)',
    );
  });

  it('ohne Zeit oder ohne lesbaren Beginn gibt es keinen Grund', () => {
    expect(vorBeginnGrund(null, BEGINN, datumUhrzeit, JETZT)).toBeNull();
    expect(vorBeginnGrund(undefined, BEGINN, datumUhrzeit, JETZT)).toBeNull();
    expect(vorBeginnGrund(um('13:10'), undefined, datumUhrzeit, JETZT)).toBeNull();
    expect(vorBeginnGrund(um('13:10'), null, datumUhrzeit, JETZT)).toBeNull();
    expect(vorBeginnGrund(um('13:10'), 'kein Datum', datumUhrzeit, JETZT)).toBeNull();
  });
});

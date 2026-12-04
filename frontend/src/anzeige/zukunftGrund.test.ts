import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { zukunftGrund, zukunftKurz } from './zukunftGrund';

dayjs.extend(utc);

describe('zukunftKurz (LLH-2426)', () => {
  const jetzt = dayjs.utc('2026-12-04 17:20:00');

  it('nennt nichts, solange die Zeit nicht in der Zukunft liegt (Toleranz 60 s)', () => {
    expect(zukunftKurz(null, jetzt)).toBeNull();
    expect(zukunftKurz(undefined, jetzt)).toBeNull();
    expect(zukunftKurz(jetzt.subtract(1, 'hour'), jetzt)).toBeNull();
    expect(zukunftKurz(jetzt.add(60, 'second'), jetzt)).toBeNull();
  });

  it('nennt den Abstand in der Kurzform der Dauern', () => {
    expect(zukunftKurz(jetzt.add(61, 'second'), jetzt)).toBe('in 1 min');
    expect(zukunftKurz(jetzt.add(10, 'minute'), jetzt)).toBe('in 10 min');
    expect(zukunftKurz(jetzt.add(26, 'hour'), jetzt)).toBe('in 1 d 02 h');
  });

  it('nennt denselben Abstand wie der volle Satz', () => {
    const zeit = jetzt.add(25, 'minute').add(40, 'second');
    expect(zukunftGrund(zeit, jetzt)).toBe('liegt 26 min in der Zukunft');
    expect(zukunftKurz(zeit, jetzt)).toBe('in 26 min');
  });
});

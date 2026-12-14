import { describe, expect, it } from 'vitest';
import type { AlarmEmpfaengerAnzeige } from '../../api/types';
import {
  alarmZaehlung,
  ankunft,
  antwortText,
  empfaengerSortiert,
  hatWiderspruch,
  zustellText,
} from './helferAlarmKern';

function empfaenger(teil: Partial<AlarmEmpfaengerAnzeige>): AlarmEmpfaengerAnzeige {
  return {
    id: 1,
    device_id: 1,
    name: 'A',
    removed: false,
    reachable: true,
    handed_over_at: null,
    delivered_at: null,
    seen_at: null,
    response: null,
    minutes: null,
    responded_at: null,
    joined: false,
    ...teil,
  };
}

describe('zustellText', () => {
  it('nennt ein Gerät ohne Verbindung und ohne Push „nicht erreichbar“, nie „alarmiert“', () => {
    expect(zustellText(empfaenger({ reachable: false }))).toBe('nicht erreichbar');
  });

  it('nimmt den weitesten Stand: gesehen vor zugestellt vor übergeben vor wird gesendet', () => {
    expect(zustellText(empfaenger({}))).toBe('wird gesendet');
    expect(zustellText(empfaenger({ handed_over_at: '2026-12-10 10:00:00' }))).toBe('übergeben');
    expect(
      zustellText(
        empfaenger({ handed_over_at: '2026-12-10 10:00:00', delivered_at: '2026-12-10 10:00:01' }),
      ),
    ).toBe('zugestellt');
    expect(
      zustellText(
        empfaenger({ delivered_at: '2026-12-10 10:00:01', seen_at: '2026-12-10 10:00:05' }),
      ),
    ).toBe('gesehen');
  });

  it('nennt ein beim Auslösen nicht erreichbares Gerät, das den Alarm später sah, „gesehen“', () => {
    expect(zustellText(empfaenger({ reachable: false, seen_at: '2026-12-10 10:05:00' }))).toBe(
      'gesehen',
    );
  });
});

describe('antwortText', () => {
  it('spricht wie die App', () => {
    expect(antwortText(empfaenger({ response: 'coming' }))).toBe('Komme');
    expect(antwortText(empfaenger({ response: 'coming_in', minutes: 15 }))).toBe('Komme in 15 min');
    expect(antwortText(empfaenger({ response: 'not_coming' }))).toBe('Komme nicht');
    expect(antwortText(empfaenger({}))).toBe('ohne Antwort');
  });
});

describe('ankunft', () => {
  it('ist Antwortzeit plus Minuten, nur bei „Komme in X min“', () => {
    const r = empfaenger({
      response: 'coming_in',
      minutes: 10,
      responded_at: '2026-12-10 10:00:00',
    });
    expect(ankunft(r)?.utc().format('YYYY-MM-DD HH:mm:ss')).toBe('2026-12-10 10:10:00');
    expect(ankunft(empfaenger({ response: 'coming', responded_at: '2026-12-10 10:00:00' }))).toBe(
      null,
    );
  });
});

describe('hatWiderspruch', () => {
  it('meldet „Komme nicht“ bei noch laufender Kopplung', () => {
    expect(hatWiderspruch(empfaenger({ response: 'not_coming', joined: true }))).toBe(true);
    expect(hatWiderspruch(empfaenger({ response: 'not_coming', joined: false }))).toBe(false);
    expect(hatWiderspruch(empfaenger({ response: 'coming', joined: true }))).toBe(false);
  });
});

describe('alarmZaehlung', () => {
  it('zählt kommen, kommen nicht, ohne Antwort und nicht erreichbar getrennt', () => {
    const z = alarmZaehlung([
      empfaenger({ response: 'coming' }),
      empfaenger({ response: 'coming_in', minutes: 5 }),
      empfaenger({ response: 'not_coming' }),
      empfaenger({}),
      empfaenger({ reachable: false }),
      // Nicht erreichbar, aber geantwortet: zählt bei der Antwort.
      empfaenger({ reachable: false, response: 'coming' }),
    ]);
    expect(z).toEqual({ kommen: 3, kommenNicht: 1, ohneAntwort: 1, nichtErreichbar: 1 });
  });
});

describe('empfaengerSortiert', () => {
  it('ordnet: kommen (früheste Ankunft zuerst), ohne Antwort, nicht erreichbar, kommen nicht', () => {
    const liste = empfaengerSortiert([
      empfaenger({ name: 'nein', response: 'not_coming' }),
      empfaenger({ name: 'stumm', reachable: false }),
      empfaenger({ name: 'offen' }),
      empfaenger({
        name: 'in30',
        response: 'coming_in',
        minutes: 30,
        responded_at: '2026-12-10 10:00:00',
      }),
      empfaenger({ name: 'sofort', response: 'coming', responded_at: '2026-12-10 10:02:00' }),
      empfaenger({
        name: 'in5',
        response: 'coming_in',
        minutes: 5,
        responded_at: '2026-12-10 10:00:00',
      }),
    ]);
    expect(liste.map((r) => r.name)).toEqual(['sofort', 'in5', 'in30', 'offen', 'stumm', 'nein']);
  });
});

describe('erreicht (LLH-2567, Review)', () => {
  it('ein beim Auslösen nicht erreichbares Gerät, das den Alarm später sah, zählt als ohne Antwort', () => {
    const r = {
      id: 1,
      device_id: 1,
      name: 'A',
      removed: false,
      reachable: false,
      handed_over_at: null,
      delivered_at: null,
      seen_at: '2026-12-10 10:05:00',
      response: null,
      minutes: null,
      responded_at: null,
      joined: false,
    };
    expect(alarmZaehlung([r])).toEqual({
      kommen: 0,
      kommenNicht: 0,
      ohneAntwort: 1,
      nichtErreichbar: 0,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { helferHinweis, zustellHinweis } from './helferZustellung';

describe('helferHinweis', () => {
  it('nennt die Zahl der Helfer-Apps, an die die Zeile ging', () => {
    expect(helferHinweis({ helfer_gesendet: 2, quittiert_at: null })).toBe(
      'an 2 Helfer-Apps gesendet',
    );
    expect(helferHinweis({ helfer_gesendet: 1, quittiert_at: null })).toBe(
      'an 1 Helfer-App gesendet',
    );
  });

  it('schweigt ohne Helfer-App', () => {
    expect(helferHinweis({ helfer_gesendet: 0, quittiert_at: null })).toBeNull();
    expect(helferHinweis({ helfer_gesendet: null, quittiert_at: null })).toBeNull();
    expect(helferHinweis({ quittiert_at: null })).toBeNull();
  });

  it('nennt den quittierenden Helfer statt der Zahl', () => {
    expect(
      helferHinweis({
        helfer_gesendet: 2,
        quittiert_at: '2026-11-25 14:32:00',
        quittiert_von_helfer: 'Max M.',
      }),
    ).toBe('quittiert von Max M. (Helfer-App)');
  });
});

describe('zustellHinweis', () => {
  it('markiert externe Stelle und Freitext-Funktion als ohne Zustellung', () => {
    expect(zustellHinweis({ empfaenger_typ: 'extern' })).toBe('ohne Zustellung');
    expect(zustellHinweis({ empfaenger_typ: 'funktion', funktion: null })).toBe('ohne Zustellung');
  });

  it('lässt Katalogfunktion, Person, Einheit, Abschnitt und Fahrzeug ohne Marke', () => {
    expect(zustellHinweis({ empfaenger_typ: 'funktion', funktion: 's4' })).toBeNull();
    for (const typ of ['person', 'einheit', 'abschnitt', 'fahrzeug']) {
      expect(zustellHinweis({ empfaenger_typ: typ })).toBeNull();
    }
  });

  it('nennt den Helfer-Hinweis vor der Marke', () => {
    expect(zustellHinweis({ empfaenger_typ: 'einheit', helfer_gesendet: 1 })).toBe(
      'an 1 Helfer-App gesendet',
    );
  });
});

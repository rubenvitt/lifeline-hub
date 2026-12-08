import { describe, expect, it } from 'vitest';
import {
  einsatzRechteGrund,
  MODUL_PERSONAL_GESPERRT,
  MODULE_PERSONAL_FAHRZEUGE_GESPERRT,
  modulSperre,
  NUR_ADMIN,
  NUR_LEITUNG_FUEHRUNG_MITARBEIT,
  NUR_LEITUNG_FUEHRUNG_ORG_ADMIN,
  NUR_LEITUNG_ORG_ADMIN,
} from './nurAnsicht';

describe('nurAnsicht (LFH-1078)', () => {
  it('nennt die Rollen mit den Namen des Rollen-Vokabulars (LLH-1818)', () => {
    expect(NUR_ADMIN).toBe('nur System-Admin');
    expect(NUR_LEITUNG_FUEHRUNG_MITARBEIT).toBe(
      'nur Einsatzverwaltung, Führungspersonal und Mitarbeit',
    );
    expect(NUR_LEITUNG_ORG_ADMIN).toBe('nur Einsatzverwaltung oder System-Admin der Organisation');
    expect(NUR_LEITUNG_FUEHRUNG_ORG_ADMIN).toBe(
      'nur Einsatzverwaltung, Führungspersonal oder System-Admin der Organisation',
    );
  });

  it('nennt beim abgeschlossenen Einsatz den Abschluss, sonst die Rolle', () => {
    expect(einsatzRechteGrund('abgeschlossen')).toBe('Einsatz abgeschlossen');
    expect(einsatzRechteGrund('aktiv')).toBe('nur Einsatzverwaltung und Führungspersonal');
  });

  it('sagt der Mitarbeit, dass sie nur erfasst (LLH-1817)', () => {
    const mitarbeit = {
      status: 'aktiv' as const,
      spiegel: null,
      meine_rolle: 'mitarbeit' as const,
    };
    expect(einsatzRechteGrund(mitarbeit)).toBe('als Mitarbeit nur erfassen');
    expect(einsatzRechteGrund(mitarbeit, 'nur Einsatzverwaltung')).toBe(
      'als Mitarbeit nur erfassen',
    );
    // Abschluss und Spiegel gehen vor: dort gilt der Grund für jede Rolle.
    expect(einsatzRechteGrund({ ...mitarbeit, status: 'abgeschlossen' })).toBe(
      'Einsatz abgeschlossen',
    );
    expect(
      einsatzRechteGrund({
        ...mitarbeit,
        spiegel: {
          gegenstelle: 'ELW 1',
          beendet: false,
          antraege_ausstehend: 0,
          antraege_abgelehnt: 0,
          bruchstelle: 0,
        },
      }),
    ).toBe('Spiegel von ELW 1');
    expect(einsatzRechteGrund({ ...mitarbeit, meine_rolle: 'beobachter' })).toBe(
      'nur Einsatzverwaltung und Führungspersonal',
    );
  });

  it('nennt am Spiegel die führende Instanz, auch im abgeschlossenen Einsatz (LLH-1492)', () => {
    const spiegel = {
      gegenstelle: 'ELW 1',
      beendet: false,
      antraege_ausstehend: 0,
      antraege_abgelehnt: 0,
      bruchstelle: 0,
    };
    expect(einsatzRechteGrund({ status: 'aktiv', spiegel })).toBe('Spiegel von ELW 1');
    expect(einsatzRechteGrund({ status: 'abgeschlossen', spiegel })).toBe('Spiegel von ELW 1');
    expect(einsatzRechteGrund({ status: 'aktiv', spiegel: null })).toBe(
      'nur Einsatzverwaltung und Führungspersonal',
    );
  });

  it('nimmt den Rollentext der Fläche, am Spiegel bleibt die führende Instanz (LLH-1675)', () => {
    const spiegel = {
      gegenstelle: 'ELW 1',
      beendet: false,
      antraege_ausstehend: 0,
      antraege_abgelehnt: 0,
      bruchstelle: 0,
    };
    expect(einsatzRechteGrund({ status: 'aktiv', spiegel: null }, NUR_LEITUNG_ORG_ADMIN)).toBe(
      'nur Einsatzverwaltung oder System-Admin der Organisation',
    );
    expect(einsatzRechteGrund({ status: 'aktiv', spiegel }, NUR_LEITUNG_ORG_ADMIN)).toBe(
      'Spiegel von ELW 1',
    );
    expect(einsatzRechteGrund('abgeschlossen', NUR_LEITUNG_ORG_ADMIN)).toBe(
      'Einsatz abgeschlossen',
    );
  });

  it('bleibt bei wenigen Wörtern', () => {
    for (const grund of [
      einsatzRechteGrund('abgeschlossen'),
      einsatzRechteGrund('aktiv'),
      NUR_ADMIN,
      NUR_LEITUNG_FUEHRUNG_ORG_ADMIN,
      NUR_LEITUNG_ORG_ADMIN,
    ])
      // Sieben statt fünf Wörter, seit „Org-Admin“ „System-Admin der Organisation“ heißt (LLH-1818).
      expect(grund.split(' ').length).toBeLessThanOrEqual(7);
  });
});

describe('modulSperre (LLH-1462)', () => {
  it('nennt ein, zwei und drei Module im Wortlaut der Konstanten', () => {
    expect(modulSperre([])).toBeNull();
    expect(modulSperre(['Personal'])).toBe(MODUL_PERSONAL_GESPERRT);
    expect(modulSperre(['Personal', 'Fahrzeuge'])).toBe(MODULE_PERSONAL_FAHRZEUGE_GESPERRT);
    expect(modulSperre(['Einheiten', 'Personal', 'Fahrzeuge'])).toBe(
      'Module Einheiten, Personal und Fahrzeuge gesperrt',
    );
  });
});

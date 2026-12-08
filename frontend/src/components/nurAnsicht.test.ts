import { describe, expect, it } from 'vitest';
import { rechteFuer } from '../test/rechte';
import {
  einsatzRechteGrund,
  fehlendesRechtGrund,
  MODUL_EINHEITEN_GESPERRT,
  MODUL_PERSONAL_GESPERRT,
  MODULE_PERSONAL_FAHRZEUGE_GESPERRT,
  modulSperre,
  NUR_ADMIN,
  NUR_ERFASSEN,
  zielmodulGrund,
} from './nurAnsicht';

const spiegel = {
  gegenstelle: 'ELW 1',
  beendet: false,
  antraege_ausstehend: 0,
  antraege_abgelehnt: 0,
  bruchstelle: 0,
};

describe('nurAnsicht (LFH-1078, LLH-2282)', () => {
  it('nennt das fehlende Recht mit den Namen des Rollen-Vokabulars', () => {
    expect(NUR_ADMIN).toBe('nur System-Admin');
    expect(fehlendesRechtGrund('incident:members')).toBe('ohne Recht „Zugriff verwalten“');
    expect(fehlendesRechtGrund('incident:devices')).toBe('ohne Recht „Geräte koppeln“');
    expect(fehlendesRechtGrund('lagekarte')).toBe('ohne Schreibrecht in Lagekarte');
    expect(fehlendesRechtGrund('etb', 'record')).toBe('ohne Erfassungsrecht in ETB');
    expect(fehlendesRechtGrund(null)).toBe('ohne Schreibrecht');
    // Die nicht ausblendbaren Module tragen keine Modulrechte: dort fehlt `incident:edit`.
    expect(fehlendesRechtGrund('einsatz-einstellungen')).toBe(
      'ohne Recht „Kopfdaten und Einstellungen“',
    );
    expect(fehlendesRechtGrund('einsatzdaten')).toBe('ohne Recht „Kopfdaten und Einstellungen“');
  });

  it('nennt beim abgeschlossenen Einsatz den Abschluss, sonst das Recht', () => {
    expect(einsatzRechteGrund('abgeschlossen', 'lagekarte')).toBe('Einsatz abgeschlossen');
    expect(einsatzRechteGrund('aktiv', 'lagekarte')).toBe('ohne Schreibrecht in Lagekarte');
    expect(
      einsatzRechteGrund(
        { status: 'aktiv', spiegel: null, meine_rechte: rechteFuer('beobachter') },
        'incident:helpers',
      ),
    ).toBe('ohne Recht „Helfer einladen und bestätigen“');
  });

  it('sagt, wer im Modul nur erfasst, dass er nur erfasst (LLH-1817)', () => {
    const mitarbeit = {
      status: 'aktiv' as const,
      spiegel: null,
      meine_rechte: rechteFuer('mitarbeit'),
    };
    expect(NUR_ERFASSEN).toBe('nur erfassen');
    expect(einsatzRechteGrund(mitarbeit, 'etb')).toBe('nur erfassen');
    expect(einsatzRechteGrund(mitarbeit, 'meldungen')).toBe('nur erfassen');
    // Je Modul: in der Lagekarte erfasst die Mitarbeit nichts, dort fehlt das Schreibrecht.
    expect(einsatzRechteGrund(mitarbeit, 'lagekarte')).toBe('ohne Schreibrecht in Lagekarte');
    // Ein Recht auf den Einsatz bleibt das fehlende Recht.
    expect(einsatzRechteGrund(mitarbeit, 'incident:members')).toBe(
      'ohne Recht „Zugriff verwalten“',
    );
    // Abschluss und Spiegel gehen vor: dort gilt der Grund für jedes Recht.
    expect(einsatzRechteGrund({ ...mitarbeit, status: 'abgeschlossen' }, 'etb')).toBe(
      'Einsatz abgeschlossen',
    );
    expect(einsatzRechteGrund({ ...mitarbeit, spiegel }, 'etb')).toBe('Spiegel von ELW 1');
    expect(einsatzRechteGrund({ ...mitarbeit, meine_rechte: [] }, 'etb')).toBe(
      'ohne Schreibrecht in ETB',
    );
    // Fehlt schon das Erfassen (Chat, ETB), heißt es so.
    expect(einsatzRechteGrund({ ...mitarbeit, meine_rechte: [] }, 'chat', 'record')).toBe(
      'ohne Erfassungsrecht in Chat',
    );
  });

  it('nennt am Spiegel die führende Instanz, auch im abgeschlossenen Einsatz (LLH-1492, LLH-1675)', () => {
    expect(einsatzRechteGrund({ status: 'aktiv', spiegel }, 'lagekarte')).toBe('Spiegel von ELW 1');
    expect(einsatzRechteGrund({ status: 'abgeschlossen', spiegel }, 'lagekarte')).toBe(
      'Spiegel von ELW 1',
    );
    expect(einsatzRechteGrund({ status: 'aktiv', spiegel }, 'incident:modules')).toBe(
      'Spiegel von ELW 1',
    );
  });

  it('bleibt bei wenigen Wörtern', () => {
    for (const grund of [
      einsatzRechteGrund('abgeschlossen', null),
      einsatzRechteGrund('aktiv', 'bereitstellungsraeume'),
      fehlendesRechtGrund('incident:close'),
      fehlendesRechtGrund('incident:privacy'),
      NUR_ADMIN,
    ])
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

describe('zielmodulGrund (LLH-2525)', () => {
  const nurAbloesung = { meine_rechte: ['module:abloesung:write'] };

  it('nennt zuerst die gesperrte Freigabe, dann das fehlende Recht', () => {
    const gesperrt = { einheiten: { zugriff: false } } as unknown as Parameters<
      typeof zielmodulGrund
    >[2];
    expect(zielmodulGrund(nurAbloesung, 'einheiten', gesperrt)).toBe(MODUL_EINHEITEN_GESPERRT);
    expect(zielmodulGrund(nurAbloesung, 'einheiten', undefined)).toBe(
      'ohne Schreibrecht in Einheiten',
    );
  });

  it('lässt das Ziel offen, solange der Einsatz noch lädt', () => {
    expect(zielmodulGrund(undefined, 'einheiten', undefined)).toBeUndefined();
    expect(zielmodulGrund(null, 'einheiten', undefined)).toBeUndefined();
  });

  it('ist offen mit dem Recht im Ziel', () => {
    const mitEinheiten = { meine_rechte: ['module:einheiten:write'] };
    expect(zielmodulGrund(mitEinheiten, 'einheiten', undefined)).toBeUndefined();
  });

  it('kennt die Stufe Erfassen', () => {
    const erfasst = { meine_rechte: ['module:meldungen:record'] };
    expect(zielmodulGrund(erfasst, 'meldungen', undefined, 'record')).toBeUndefined();
    expect(zielmodulGrund(erfasst, 'meldungen', undefined)).toBe('ohne Schreibrecht in Meldungen');
    expect(zielmodulGrund(nurAbloesung, 'meldungen', undefined, 'record')).toBe(
      'ohne Erfassungsrecht in Meldungen',
    );
  });
});

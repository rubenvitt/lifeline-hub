import { describe, expect, it } from 'vitest';
import { vorformulierteAbschnitte } from './LageberichtText';
import { vorlage } from './vorlagen';

describe('vorformulierte Abschnitte (LLH-2308)', () => {
  const gliederung = vorlage('lagebericht')!.abschnitte;

  it('nennt die Abschnitte mit Stand der Vorformulierung in Reihenfolge der Vorlage', () => {
    expect(
      vorformulierteAbschnitte(gliederung, [
        { schluessel: 'lageentwicklung', text: 'x', vorformuliert_at: '2026-12-11 08:00:00' },
        { schluessel: 'auftrag', text: 'y' },
        { schluessel: 'eigene_lage', text: 'z', vorformuliert_at: '2026-12-11 08:01:00' },
      ]),
    ).toEqual(['Eigene Lage', 'Lageentwicklung']);
  });

  it('ohne Vorformulierung leer', () => {
    expect(vorformulierteAbschnitte(gliederung, [{ schluessel: 'auftrag', text: 'y' }])).toEqual(
      [],
    );
  });
});

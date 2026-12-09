import { describe, expect, it } from 'vitest';
import { PZC_LISTEN } from '../../test/pzcListen';
import { pzcListenOptionen, pzcVorgabeName, ROLLEN_OPTIONEN, rollenName } from './optionen';

/** Spec `modul-freigabe`, „Die Einstellungsseiten benennen die Rollenstufen eindeutig“ (LFH-1150). */
describe('ROLLEN_OPTIONEN', () => {
  it('bietet die Stufen von offen nach eng an', () => {
    expect(ROLLEN_OPTIONEN.map(({ value, label }) => ({ value, label }))).toEqual([
      { value: '', label: 'Frei (alle)' },
      { value: 'einsatzfuehrung', label: 'Führung im Einsatz' },
      { value: 'fuehrungskraft', label: 'Führungskraft der Organisation' },
      { value: 'admin', label: 'System-Admin' },
    ]);
    // Jede Stufe trägt ihre Darf-Zeile aus dem Vokabular (LLH-1818).
    expect(ROLLEN_OPTIONEN[0].darf).toBe('alle, die den Einsatz sehen');
    expect(ROLLEN_OPTIONEN[3].darf).toBe('nur System-Admin');
  });

  it('nennt jede gesetzte Stufe mit dem Namen der Auswahl', () => {
    expect(rollenName('einsatzfuehrung')).toBe('Führung im Einsatz');
    expect(rollenName('fuehrungskraft')).toBe('Führungskraft der Organisation');
    expect(rollenName('admin')).toBe('System-Admin');
    expect(rollenName('')).toBeUndefined();
    expect(rollenName(null)).toBeUndefined();
  });
});

describe('PZC-Listen (LLH-2549)', () => {
  it('nennt je Liste Bereich und Fassung', () => {
    expect(pzcListenOptionen(PZC_LISTEN.lists)).toEqual([
      { value: 'by-2023-12', label: 'Bayern · gültig ab 06.12.2023' },
      {
        value: 'ost-1.1',
        label:
          'Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1.1 (11.11.2022), gültig ab 01.02.2024',
      },
    ]);
    expect(pzcListenOptionen(undefined)).toEqual([]);
  });

  it('nennt die Vorgabe mit dem Namen ihrer Option', () => {
    expect(pzcVorgabeName(PZC_LISTEN)).toBe(
      'Berlin, Brandenburg, Sachsen, Sachsen-Anhalt · Version 1.1 (11.11.2022), gültig ab 01.02.2024',
    );
    expect(pzcVorgabeName(undefined)).toBe('');
  });
});

import { describe, expect, it } from 'vitest';
import type { GeraetAnzeige } from '../api/types';
import { geraetDarf } from './geraetSicht';

const ANSICHTEN: GeraetAnzeige['ansicht'][] = [
  'uhs-tablet',
  'uhs-laptop',
  'lagemonitor',
  'betreuungsstelle',
  'bereitstellungsraum',
  'einsatzabschnitt',
  'verpflegung',
];

const geraet = (ansicht: GeraetAnzeige['ansicht']): GeraetAnzeige => ({
  ansicht,
  bezeichnung: 'Tablet',
  einsatz_id: 1,
  kopplung_id: 1,
  laeuft_ab_at: '2026-10-17T00:00:00Z',
  stelle_id: 4,
});

describe('geraetDarf', () => {
  it('eine Person darf alles', () => {
    expect(geraetDarf(null, 'br-eintreffen')).toBe(true);
    expect(geraetDarf(null, 'br-verwalten')).toBe(true);
    expect(geraetDarf(null, 'br-abrufen')).toBe(true);
  });

  describe('br-abrufen (LLH-1085): abrufen ist eine Entscheidung der Führung', () => {
    it.each(ANSICHTEN)('Ansicht %s ruft nicht ab', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'br-abrufen')).toBe(false);
    });
  });

  describe('br-material (LLH-1252): nur der Bereitstellungsraum liest sein Material', () => {
    it.each(ANSICHTEN)('Ansicht %s', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'br-material')).toBe(ansicht === 'bereitstellungsraum');
    });

    it('eine Person liest es mit ihren Rechten', () => {
      expect(geraetDarf(null, 'br-material')).toBe(true);
    });
  });

  describe('material-feld (LLH-2536, LLH-2555): UHS-Geräte und BR buchen am eigenen Ort', () => {
    it.each(ANSICHTEN)('Ansicht %s', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'material-feld')).toBe(
        ansicht === 'uhs-tablet' || ansicht === 'uhs-laptop' || ansicht === 'bereitstellungsraum',
      );
    });
  });

  describe('nachschub-melden (LLH-2538): Material-Geräte melden, sie fordern nicht nach', () => {
    it.each(ANSICHTEN)('Ansicht %s', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'nachschub-melden')).toBe(
        ansicht === 'uhs-tablet' || ansicht === 'uhs-laptop' || ansicht === 'bereitstellungsraum',
      );
    });
  });

  describe('br-eintreffen (LLH-1075, design.md D14)', () => {
    it.each(ANSICHTEN)('Ansicht %s', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'br-eintreffen')).toBe(ansicht === 'bereitstellungsraum');
    });

    it('der Bereitstellungsraum verwaltet trotzdem keine Räume', () => {
      expect(geraetDarf(geraet('bereitstellungsraum'), 'br-verwalten')).toBe(false);
    });
  });

  describe('person-behandlung (Change y18v58dt-pat-kern): Transport, Maßnahme, Verletzung', () => {
    it.each(ANSICHTEN)('Ansicht %s', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'person-behandlung')).toBe(
        ansicht === 'uhs-tablet' || ansicht === 'uhs-laptop',
      );
    });

    it('eine Person behandelt', () => {
      expect(geraetDarf(null, 'person-behandlung')).toBe(true);
    });
  });

  describe('registrierliste-druck (LLH-1616): nur die Betreuungsstelle druckt ihre Liste', () => {
    it.each(ANSICHTEN)('Ansicht %s', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'registrierliste-druck')).toBe(
        ansicht === 'betreuungsstelle',
      );
    });

    it('eine Person druckt', () => {
      expect(geraetDarf(null, 'registrierliste-druck')).toBe(true);
    });
  });

  describe('person-druck (LLH-1120): die Druckansicht einer Person gibt es am Gerät nicht', () => {
    it.each(ANSICHTEN)('Ansicht %s druckt nicht', (ansicht) => {
      expect(geraetDarf(geraet(ansicht), 'person-druck')).toBe(false);
    });
  });
});

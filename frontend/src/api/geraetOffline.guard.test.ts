import { describe, expect, it } from 'vitest';
import type { Funktionsansicht } from './types';
import { GERAET_OFFLINE, haeltGeraetStand, istGeraetOfflineKey } from './queryKeys';

// Guard auf die Positivliste der gekoppelten Geräte (LLH-2493, ADR-0165): was eine Ansicht ohne
// Netz vorhält, steht hier als LITERAL, sonst prüfte die Liste sich selbst. Eine neue Zeile in
// `GERAET_OFFLINE` färbt den Test rot, bis sie hier bewusst steht. Grenze: Personen nur in den
// UHS-Ansichten, und nie das Detail einer Person (Abstimmung 06.12.2026).
const ERWARTET: Record<Funktionsansicht, string[]> = {
  'uhs-tablet': [
    'einsatz',
    'einsatz-modul-freigaben',
    'einsatz-personen',
    'einsatz-uhs-detail',
    'einsatz-personen-bestaetiger',
    'einsatz-personen-transportmittel',
    // Krankenhäuser als Ziel des Transports (LLH-2551): Bezeichnung, Ort, Fachrichtungen.
    'einsatz-personen-krankenhaeuser',
    // Reiter „Material“ (LLH-2536): Posten der eigenen UHS, ohne Personenbezug.
    'einsatz-material',
  ],
  'uhs-laptop': [
    'einsatz',
    'einsatz-modul-freigaben',
    'einsatz-personen',
    'einsatz-uhs-detail',
    'einsatz-personen-bestaetiger',
    'einsatz-personen-transportmittel',
    // Krankenhäuser als Ziel des Transports (LLH-2551): Bezeichnung, Ort, Fachrichtungen.
    'einsatz-personen-krankenhaeuser',
    // Reiter „Material“ (LLH-2536): Posten der eigenen UHS, ohne Personenbezug.
    'einsatz-material',
  ],
  verpflegung: ['einsatz', 'einsatz-modul-freigaben', 'einsatz-verpflegung'],
  betreuungsstelle: ['einsatz', 'einsatz-modul-freigaben', 'einsatz-betreuung'],
  bereitstellungsraum: [
    'einsatz',
    'einsatz-modul-freigaben',
    'einsatz-br-detail',
    // Reiter „Material“ (LLH-2555): Posten des eigenen Raums, ohne Personenbezug.
    'einsatz-material',
  ],
  einsatzabschnitt: ['einsatz', 'einsatz-modul-freigaben'],
  einheit: ['einsatz', 'einsatz-modul-freigaben'],
  // Unbeaufsichtigt, ohne Bildschirmsperre: kein Stand, auch kein Kopf.
  lagemonitor: [],
  helfer: [],
  // Gespielte Leitstelle (LLH-2721): läuft im Server, kein Gerät, kein Stand.
  leitstelle: [],
};

describe('GERAET_OFFLINE (LLH-2493)', () => {
  it('nennt je Ansicht genau die erwartete Menge', () => {
    for (const [ansicht, keys] of Object.entries(ERWARTET)) {
      expect([...GERAET_OFFLINE[ansicht as Funktionsansicht]].sort(), ansicht).toEqual(
        [...keys].sort(),
      );
    }
    expect(Object.keys(GERAET_OFFLINE).sort()).toEqual(Object.keys(ERWARTET).sort());
  });

  it('hält nur dort einen Stand, wo die Liste nicht leer ist', () => {
    expect(haeltGeraetStand('uhs-tablet')).toBe(true);
    expect(haeltGeraetStand('einheit')).toBe(true);
    expect(haeltGeraetStand('lagemonitor')).toBe(false);
    expect(haeltGeraetStand('helfer')).toBe(false);
  });
});

describe('istGeraetOfflineKey', () => {
  const uhs = { ansicht: 'uhs-tablet', einsatz_id: 5, stelle_id: 3 } as const;

  it('nimmt Keys der Ansicht nur im eigenen Einsatz', () => {
    expect(istGeraetOfflineKey(uhs, ['einsatz-personen', 5])).toBe(true);
    expect(istGeraetOfflineKey(uhs, ['einsatz-personen', 6])).toBe(false);
    expect(istGeraetOfflineKey(uhs, ['einsatz', 5])).toBe(true);
  });

  it('nimmt das Detail einer Stelle nur für die eigene', () => {
    expect(istGeraetOfflineKey(uhs, ['einsatz-uhs-detail', 5, 3])).toBe(true);
    expect(istGeraetOfflineKey(uhs, ['einsatz-uhs-detail', 5, 4])).toBe(false);
    const br = { ansicht: 'bereitstellungsraum', einsatz_id: 5, stelle_id: 3 } as const;
    expect(istGeraetOfflineKey(br, ['einsatz-br-detail', 5, 3])).toBe(true);
    expect(istGeraetOfflineKey(br, ['einsatz-br-detail', 5, 4])).toBe(false);
    expect(istGeraetOfflineKey(br, ['einsatz-einheiten', 5])).toBe(false);
    expect(istGeraetOfflineKey(br, ['einsatz-material', 5])).toBe(true);
    expect(istGeraetOfflineKey(br, ['einsatz-material-bewegungen', 5, 9])).toBe(false);
  });

  it('lässt Personendetail, ETB und globale Keys draußen', () => {
    expect(istGeraetOfflineKey(uhs, ['einsatz-person', 5, 9])).toBe(false);
    expect(istGeraetOfflineKey(uhs, ['etb', 5])).toBe(false);
    expect(istGeraetOfflineKey(uhs, ['einsaetze'])).toBe(false);
  });

  it('nimmt am UHS-Gerät die Materialliste, nicht die letzten Bewegungen (LLH-2536)', () => {
    expect(istGeraetOfflineKey(uhs, ['einsatz-material', 5])).toBe(true);
    // Wer gebucht hat, ist ein Name: bleibt von der Platte.
    expect(istGeraetOfflineKey(uhs, ['einsatz-material-bewegungen', 5, 9])).toBe(false);
  });

  it('hält beim Abschnitt nur Einsatz und Freigaben', () => {
    const abschnitt = { ansicht: 'einsatzabschnitt', einsatz_id: 5, stelle_id: 2 } as const;
    expect(istGeraetOfflineKey(abschnitt, ['einsatz', 5])).toBe(true);
    expect(istGeraetOfflineKey(abschnitt, ['einsatz-abschnitte', 5])).toBe(false);
  });

  it('hält bei einer Ansicht, die das Bundle nicht kennt, nichts und wirft nicht', () => {
    // Neuerer Server, älteres Bundle aus dem Service Worker (Review LLH-2493).
    const neu = 'neue-ansicht' as Funktionsansicht;
    expect(haeltGeraetStand(neu)).toBe(false);
    expect(istGeraetOfflineKey({ ansicht: neu, einsatz_id: 5 }, ['einsatz', 5])).toBe(false);
  });

  it('hält am Lagemonitor nichts', () => {
    const monitor = { ansicht: 'lagemonitor', einsatz_id: 5 } as const;
    expect(istGeraetOfflineKey(monitor, ['einsatz', 5])).toBe(false);
  });
});

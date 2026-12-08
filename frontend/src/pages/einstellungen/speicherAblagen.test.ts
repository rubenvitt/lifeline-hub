import { describe, expect, it } from 'vitest';
import { SPEICHER_ABLAGEN, type StorageArea } from './speicherAblagen';

/**
 * Wortlaut der Sektion „Speicher“ (LLH-2459), fest nach dem Entwurf: was Entfernen in welcher
 * Ablage mit dem Platz macht. Vollständig gegen den generierten Typ: `Record<StorageArea, …>`
 * verlangt jede Ablage, die Liste hier zählt sie noch einmal ab.
 */
const WORTLAUT: Record<StorageArea, [string, string]> = {
  documents: ['Dokumente', 'bleibt gespeichert'],
  document_inbox: ['Dokumenten-Eingang', 'übernehmen oder verwerfen'],
  chat: ['Chat', 'bleibt gespeichert'],
  etb: ['ETB', 'nicht möglich'],
  persons: ['Personen', 'bleibt gespeichert'],
  damages: ['Schäden', 'bleibt gespeichert'],
  animals: ['Tiere', 'bleibt gespeichert'],
  uhs_files: ['UHS-Dateien', 'bleibt gespeichert'],
  uhs_plans: ['UHS-Pläne', 'gibt Platz frei, außer bei stornierten Einträgen'],
  report_attachments: ['Anlagen von Lageberichten', 'gibt Platz frei, solange Entwurf'],
  order_attachments: ['Anlagen von Befehlen', 'gibt Platz frei, solange Entwurf'],
  map_backgrounds: ['Kartenhintergründe', 'gibt Platz frei'],
  foreign_layers: ['Fremdebenen', 'gibt Platz frei'],
  layer_snapshots: ['Lagestände der Fremdebenen', 'frei mit dem Löschen der Lage-Snapshots'],
  removed: ['Entfernt, noch gespeichert', 'bleibt bis zur Schwärzung'],
  unassigned: ['Noch nicht zugeordnet', 'wird nach 24 h verworfen'],
};

describe('SPEICHER_ABLAGEN', () => {
  it('kennt jede Ablage mit dem festen Wortlaut', () => {
    expect(Object.keys(SPEICHER_ABLAGEN).sort()).toEqual(Object.keys(WORTLAUT).sort());
    for (const [area, [label, entfernen]] of Object.entries(WORTLAUT)) {
      const ablage = SPEICHER_ABLAGEN[area as StorageArea];
      expect([ablage.label, ablage.entfernen]).toEqual([label, entfernen]);
    }
  });

  it('führt je Ablage zur Modulseite und mit Besitzer zur Datei', () => {
    const z = (area: StorageArea, id?: number) => SPEICHER_ABLAGEN[area].ziel(5, id);
    expect(z('documents', 9)).toBe('/einsaetze/5/dokumente?dokument=9');
    expect(z('etb', 3)).toBe('/einsaetze/5/etb?eintrag=3');
    expect(z('persons', 7)).toBe('/einsaetze/5/personen/7');
    expect(z('uhs_files', 2)).toContain('/einsaetze/5/unfallhilfsstellen/2');
    expect(z('uhs_files', 2)).toContain('dateien');
    expect(z('order_attachments', 4)).toBe('/einsaetze/5/auftraege/befehle/4');
    expect(z('map_backgrounds')).toBe('/einsaetze/5/lagekarte');
    expect(z('removed')).toBeNull();
    expect(z('unassigned')).toBeNull();
  });
});

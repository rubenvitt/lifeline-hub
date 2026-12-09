import type { components } from '../../api/types.generated';
import {
  befehlDetailPfad,
  chatPfad,
  dokumentePfad,
  etbPfad,
  auftraegePfad,
  lageberichtDetailPfad,
  lageberichtePfad,
  lagekartePfad,
  personDetailPfad,
  personenPfad,
  schadenDetailPfad,
  schaedenPfad,
  tiereDetailPfad,
  tierePfad,
  uhsDetailPfad,
  unfallhilfsstellenListePfad,
} from '../../routing/deeplinks';

export type StorageArea = components['schemas']['StorageArea'];

/**
 * Eine Ablage der Speicherbelegung (LLH-2459), wie die Sektion „Speicher“ sie zeigt: Name, was
 * Entfernen dort mit dem Platz macht, und wohin man zum Aufräumen geht. `ziel` ohne `ownerId`
 * führt zur Ablage, mit `ownerId` zur Datei bzw. ihrem Besitzer; `null` heißt: kein Ort.
 * Wortlaut und Herleitung: `docs/superpowers/specs/2026-12-05-zxsgyyag-speicherbelegung-einsatz-design.md`.
 */
export interface SpeicherAblage {
  label: string;
  entfernen: string;
  /** Modul-Key des Ortes (`einsatz/modulRegistry.ts`); `null` für Ablagen ohne Ort. */
  modul: string | null;
  ziel: (einsatzId: number, ownerId?: number | null) => string | null;
  /**
   * Eine Datei dieser Ablage führt auch ohne Besitzer zum Ziel (Chat, Lagekarte): ihr Ziel ist die
   * Ablage selbst. Sonst führt nur eine Datei mit Besitzer weiter; ohne ihn (storniert, kein
   * Leserecht) bleibt sie ohne Sprung.
   */
  sprungOhneBesitzer?: boolean;
}

export const SPEICHER_ABLAGEN: Record<StorageArea, SpeicherAblage> = {
  documents: {
    label: 'Dokumente',
    entfernen: 'bleibt gespeichert',
    modul: 'dokumente',
    ziel: (e, id) => dokumentePfad(e, id != null ? { dokument: id } : {}),
  },
  // Dokumenten-Eingang (LLH-2292): zählt nur offene Eingänge; der Sprung führt zur Fläche
  // „Eingang“ über der Dokumentenliste.
  document_inbox: {
    label: 'Dokumenten-Eingang',
    entfernen: 'übernehmen oder verwerfen',
    modul: 'dokumente',
    ziel: (e) => dokumentePfad(e, {}),
    sprungOhneBesitzer: true,
  },
  chat: {
    label: 'Chat',
    entfernen: 'bleibt gespeichert',
    modul: 'chat',
    ziel: (e) => chatPfad(e),
    sprungOhneBesitzer: true,
  },
  etb: {
    label: 'ETB',
    entfernen: 'nicht möglich',
    modul: 'etb',
    ziel: (e, id) => etbPfad(e, id != null ? { eintrag: id } : {}),
  },
  persons: {
    label: 'Personen',
    entfernen: 'bleibt gespeichert',
    modul: 'personen',
    ziel: (e, id) => (id != null ? personDetailPfad(e, id) : personenPfad(e)),
  },
  damages: {
    label: 'Schäden',
    entfernen: 'bleibt gespeichert',
    modul: 'schaeden',
    ziel: (e, id) => (id != null ? schadenDetailPfad(e, id) : schaedenPfad(e)),
  },
  animals: {
    label: 'Tiere',
    entfernen: 'bleibt gespeichert',
    modul: 'tiere',
    ziel: (e, id) => (id != null ? tiereDetailPfad(e, id) : tierePfad(e)),
  },
  uhs_files: {
    label: 'UHS-Dateien',
    entfernen: 'bleibt gespeichert',
    modul: 'unfallhilfsstellen',
    ziel: (e, id) =>
      id != null ? uhsDetailPfad(e, id, { bereich: 'dateien' }) : unfallhilfsstellenListePfad(e),
  },
  uhs_plans: {
    label: 'UHS-Pläne',
    entfernen: 'gibt Platz frei, außer bei stornierten Einträgen',
    modul: 'unfallhilfsstellen',
    ziel: (e, id) => (id != null ? uhsDetailPfad(e, id) : unfallhilfsstellenListePfad(e)),
  },
  report_attachments: {
    label: 'Anlagen von Lageberichten',
    entfernen: 'gibt Platz frei, solange Entwurf',
    modul: 'lageberichte',
    ziel: (e, id) => (id != null ? lageberichtDetailPfad(e, id) : lageberichtePfad(e)),
  },
  order_attachments: {
    label: 'Anlagen von Befehlen',
    entfernen: 'gibt Platz frei, solange Entwurf',
    modul: 'auftraege',
    ziel: (e, id) =>
      id != null ? befehlDetailPfad(e, id) : auftraegePfad(e, { reiter: 'befehle' }),
  },
  map_backgrounds: {
    label: 'Kartenhintergründe',
    entfernen: 'gibt Platz frei',
    modul: 'lagekarte',
    ziel: (e) => lagekartePfad(e),
    sprungOhneBesitzer: true,
  },
  foreign_layers: {
    label: 'Fremdebenen',
    entfernen: 'gibt Platz frei',
    modul: 'lagekarte',
    ziel: (e) => lagekartePfad(e),
    sprungOhneBesitzer: true,
  },
  layer_snapshots: {
    label: 'Lagestände der Fremdebenen',
    entfernen: 'frei mit dem Löschen der Lage-Snapshots',
    modul: 'lagekarte',
    ziel: (e) => lagekartePfad(e),
    sprungOhneBesitzer: true,
  },
  removed: {
    label: 'Entfernt, noch gespeichert',
    entfernen: 'bleibt bis zur Schwärzung',
    modul: null,
    ziel: () => null,
  },
  unassigned: {
    label: 'Noch nicht zugeordnet',
    entfernen: 'wird nach 24 h verworfen',
    modul: null,
    ziel: () => null,
  },
};

import { adminSektionPfad } from '../admin/adminNav';

/**
 * Detail-Adressen der Stammdaten-Verwaltung (LFH-346).
 *
 * Sie hängen an `adminSektionPfad` und **nicht** an `routing/deeplinks.ts`: dort liegen die
 * Einsatz-Pfade (`/einsaetze/:id/…`), hier die Verwaltung (`/admin/…`). Zwei Quellen für
 * dieselbe Adressfamilie wären genau die Lage, gegen die LFH-25 gebaut wurde.
 *
 * `parseRouteId` wird aus `routing/deeplinks.ts` **importiert**, nicht nachgebaut: die Regel
 * „positive Ganzzahl, sonst Redirect" ist eine, und ihre Randfälle sind dort gepinnt.
 */

/** `/admin/stammdaten/fahrzeuge/<id>`. */
export function fahrzeugDetailPfad(id: number): string {
  return `${fahrzeugListePfad()}/${id}`;
}

/** `/admin/stammdaten/personal/<id>`. */
export function personalDetailPfad(id: number): string {
  return `${personalListePfad()}/${id}`;
}

/** Rückweg der Fahrzeug-Detailseite — zugleich das Ziel einer ungültigen Route-ID. */
export function fahrzeugListePfad(): string {
  return adminSektionPfad('stammdaten', 'fahrzeuge');
}

/** Rückweg der Personal-Detailseite. */
export function personalListePfad(): string {
  return adminSektionPfad('stammdaten', 'personal');
}

/** `/admin/stammdaten/einheiten/<id>` (LLH-1042). */
export function einheitVorlageDetailPath(id: number): string {
  return `${einheitVorlageListPath()}/${id}`;
}

/** Rückweg der Vorlagen-Detailseite — die Sektion „Einheiten-Vorlagen“. */
export function einheitVorlageListPath(): string {
  return adminSektionPfad('stammdaten', 'einheiten');
}

/** Rückweg des Drehbuch-Editors (LLH-2716) — die Sektion „Drehbücher“. */
export function drehbuchListePfad(): string {
  return adminSektionPfad('stammdaten', 'drehbuecher');
}

/** `/admin/stammdaten/drehbuecher/<id>`, `…/neu` für ein neues Drehbuch (LLH-2716). */
export function drehbuchDetailPfad(id: number | 'neu'): string {
  return `${drehbuchListePfad()}/${id}`;
}

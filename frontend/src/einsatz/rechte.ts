/**
 * Rechte-Schlüssel des Einsatzes (LLH-2282), Spiegel des Katalogs in `src/einsatz/recht.rs`
 * (gepinnt in `schreibrecht.test.ts`). Hier stehen nur Schlüssel: was eine Rechtemenge erlaubt,
 * entscheidet `einsatz/schreibrecht.ts`, wie ein Recht heißt, `einsatz/rollenVokabular.ts`. Ohne
 * Importe, damit das Rollen-Vokabular (das die e2e-Specs in Node laden) die Typen ziehen kann.
 *
 * Lesen ist kein Recht: jedes Mitglied liest jedes Modul, das seine Freigabe zeigt.
 */

/** Rechte auf den Einsatz selbst, in der Reihenfolge des Katalogs. */
export const EINSATZ_RECHTE = [
  'incident:edit',
  'incident:modules',
  'incident:members',
  'incident:devices',
  'incident:helpers',
  'incident:sharing',
  'incident:close',
  'incident:retention',
  'incident:archive_read',
  'incident:privacy',
  'incident:leadership',
  'incident:command',
] as const;

/** Ein Recht auf den Einsatz (nicht auf ein Modul). */
export type EinsatzRecht = (typeof EINSATZ_RECHTE)[number];

/** Module, in denen es neben „schreiben“ die Stufe „erfassen“ gibt. */
export const ERFASSBARE_MODULE = ['meldungen', 'chat', 'etb', 'dokumente'] as const;

/** Stufe eines Modulrechts: erfassen (`record`) oder schreiben (`write`, schließt erfassen ein). */
export type ModulStufe = 'record' | 'write';

/** Wire-Schlüssel eines Modulrechts, etwa `module:lagekarte:write`. */
export function modulRecht(modul: string, stufe: ModulStufe): string {
  return `module:${modul}:${stufe}`;
}

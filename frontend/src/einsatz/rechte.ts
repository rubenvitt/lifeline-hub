/**
 * Rechte-Schlüssel des Einsatzes (LLH-2282), Spiegel des Katalogs in `crates/lifeline-einsatz/src/einsatz/recht.rs`
 * (gepinnt in `schreibrecht.test.ts`). Hier stehen nur Schlüssel: was eine Rechtemenge erlaubt,
 * entscheidet `einsatz/schreibrecht.ts`, wie ein Recht heißt, `einsatz/rollenVokabular.ts`. Ohne
 * Importe, damit das Rollen-Vokabular (das die e2e-Specs in Node laden) die Typen ziehen kann.
 *
 * Lesen ist je Modul ein Recht (`read`, LLH-2526) unter Erfassen und Schreiben.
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
  'incident:exercise',
] as const;

/** Ein Recht auf den Einsatz (nicht auf ein Modul). */
export type EinsatzRecht = (typeof EINSATZ_RECHTE)[number];

/** Module, in denen es neben „schreiben“ die Stufe „erfassen“ gibt. */
export const ERFASSBARE_MODULE = ['meldungen', 'chat', 'etb', 'dokumente'] as const;

/** Stufe eines Modulrechts: lesen (`read`, LLH-2526), erfassen (`record`, schließt lesen ein) oder
 *  schreiben (`write`, schließt beide ein). */
export type ModulStufe = 'read' | 'record' | 'write';

/** Wire-Schlüssel eines Modulrechts, etwa `module:lagekarte:write`. */
export type ModulRecht = `module:${string}:${ModulStufe}`;

/**
 * Ein Rechte-Schlüssel des Einsatzes (LLH-2528): ein Recht auf den Einsatz oder ein Modulrecht.
 * Statt `string`, damit ein vertippter Schlüssel schon im Typcheck auffällt.
 */
export type RechtSchluessel = EinsatzRecht | ModulRecht;

/** Wire-Schlüssel eines Modulrechts, etwa `module:lagekarte:write`. */
export function modulRecht(modul: string, stufe: ModulStufe): ModulRecht {
  return `module:${modul}:${stufe}`;
}

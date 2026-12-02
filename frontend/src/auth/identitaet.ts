/**
 * Identität eines Tabs im Browserspeicher (LLH-2205, ADR-0128): Benutzer-ID **und**
 * Speicherkennung der Instanz. `benutzer.id` ist nur je Datenbank eindeutig (ADR-0018); zwei
 * Instanzen unter derselben Origin teilen sich den Browserspeicher, und eine zurückgesetzte
 * Datenbank vergibt dieselben IDs neu. Die Kennung kommt aus `GET /api/auth/me`.
 */

import type { MeAntwort } from '../api/types';

/** Der Benutzer eines Tabs: eine `/me`-Antwort, deren Speicherkennung fehlen kann (Antwort einer
 *  Anmeldung, deren Nachfrage scheiterte; Offline-Identität aus einem Lagebild-Kopf von vor
 *  LLH-2205). */
export type SitzungsBenutzer = Omit<MeAntwort, 'speicher_kennung'> & {
  speicher_kennung?: string;
};

export interface SpeicherIdentitaet {
  id: number;
  /** Fehlt bei Altbestand (vor LLH-2205 geschrieben) und solange `/me` sie nicht geliefert hat. */
  speicher_kennung?: string | null;
}

/**
 * Derselbe Benutzer derselben Instanz? Fehlt die Kennung auf **einer** Seite (Altbestand), zählt
 * allein die ID; sind beide bekannt und verschieden, ist es eine andere Identität, auch bei
 * gleicher ID.
 */
export function gleicheIdentitaet(a: SpeicherIdentitaet, b: SpeicherIdentitaet): boolean {
  if (a.id !== b.id) return false;
  if (!a.speicher_kennung || !b.speicher_kennung) return true;
  return a.speicher_kennung === b.speicher_kennung;
}

/** Besitzermerker im Sitzungsspeicher (`lfh:erfassung:*`, Listenstände): `<id>` oder
 *  `<id>@<kennung>`. Ein Merker ohne Kennung stammt von vor LLH-2205. */
export function besitzerText(id: number, kennung?: string | null): string {
  return kennung ? `${id}@${kennung}` : String(id);
}

/** Gehört ein gespeicherter Besitzermerker dieser Identität? Altmerker nur über die ID. */
export function besitzerPasst(
  gespeichert: string | null,
  id: number,
  kennung?: string | null,
): boolean {
  if (gespeichert == null) return false;
  const [gid, gkennung] = gespeichert.split('@', 2);
  return gleicheIdentitaet(
    { id: Number(gid), speicher_kennung: gkennung },
    { id, speicher_kennung: kennung },
  );
}

/** Die Speicherkennung, unter der dieser Tab gerade vormerkt. Gesetzt vom `AuthProvider`
 *  synchron mit seinem Benutzer (wie `setzeErwartetenBenutzer`), damit die Erfassungsfunktionen
 *  (`offline/schreiben.ts`) sie nicht durch jeden Aufrufer reichen müssen. */
let speicherKennung: string | undefined;

export function setzeSpeicherKennung(kennung: string | null | undefined): void {
  speicherKennung = kennung ?? undefined;
}

export function aktuelleSpeicherKennung(): string | undefined {
  return speicherKennung;
}

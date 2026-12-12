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
export type SitzungsBenutzer = Omit<MeAntwort, 'speicher_kennung' | 'speicher_kennung_instanz'> & {
  speicher_kennung?: string;
  /** Instanzweite Kennung von vor LLH-2378; fehlt bei Antworten älterer Server und Köpfen. */
  speicher_kennung_instanz?: string;
};

export interface SpeicherIdentitaet {
  id: number;
  /** Fehlt bei Altbestand (vor LLH-2205 geschrieben) und solange `/me` sie nicht geliefert hat. */
  speicher_kennung?: string | null;
  /** Anlagezeit des Kontos (`benutzer.erstellt_at`), wo bekannt: trennt Konten gleicher ID, solange
   *  eine Seite keine Kennung trägt (LLH-2378). */
  erstellt_at?: string | null;
}

/** Die instanzweite Kennung von vor LLH-2378 (`/me` → `speicher_kennung_instanz`). Seither ist
 *  die Speicherkennung je Konto (ADR-0179); Sätze unter der alten zählen im Übergang wie
 *  Altbestand ohne Kennung: ihr Benutzer (gleiche ID) übernimmt sie nach einer online
 *  bestätigten Prüfung. Gesetzt vom `AuthProvider` mit {@link setzeSpeicherKennung}. */
let uebergangsKennung: string | undefined;

export function setzeUebergangsKennung(kennung: string | null | undefined): void {
  uebergangsKennung = kennung ?? undefined;
}

export function aktuelleUebergangsKennung(): string | undefined {
  return uebergangsKennung;
}

/**
 * Die Kennung, wie Vergleiche sie sehen: die instanzweite von vor LLH-2378 zählt wie keine
 * (Altbestand), solange der Tab sie als Übergangskennung kennt.
 */
export function wirksameKennung(kennung: string | null | undefined): string | undefined {
  if (!kennung) return undefined;
  return kennung === uebergangsKennung ? undefined : kennung;
}

/**
 * Derselbe Benutzer derselben Instanz? Fehlt die Kennung auf **einer** Seite (Altbestand, auch
 * die instanzweite Kennung von vor LLH-2378, {@link wirksameKennung}), zählen die ID und, wo beide
 * Seiten sie kennen, die Anlagezeit des Kontos; sind beide Kennungen bekannt und verschieden, ist
 * es eine andere Identität, auch bei gleicher ID: seit LLH-2378 auch ein anderes Konto, das die ID
 * eines gelöschten bekommen hat.
 */
export function gleicheIdentitaet(a: SpeicherIdentitaet, b: SpeicherIdentitaet): boolean {
  if (a.id !== b.id) return false;
  const ka = wirksameKennung(a.speicher_kennung);
  const kb = wirksameKennung(b.speicher_kennung);
  if (!ka || !kb) return !a.erstellt_at || !b.erstellt_at || a.erstellt_at === b.erstellt_at;
  return ka === kb;
}

/** Zeitpunkt in ms: Spalte des Servers (UTC, `JJJJ-MM-TT HH:MM:SS`) oder ISO mit Zone. */
function zeitMs(wert: string): number {
  const iso = wert.trim().replace(' ', 'T');
  return Date.parse(/(Z|[+-]\d\d:?\d\d)$/i.test(iso) ? iso : `${iso}Z`);
}

/**
 * Entstand ein Satz ohne wirksame Kennung, bevor das Konto angelegt wurde (LLH-2378)? Dann gehört
 * er einem früheren Konto gleicher ID (gelöscht, ID neu vergeben) und wird nicht übernommen.
 * Unbekannte oder unlesbare Zeiten sagen nein: dann gilt wie bisher die ID.
 */
export function vorDemKonto(
  satzErstelltAt: string | null | undefined,
  kontoErstelltAt: string | null | undefined,
): boolean {
  if (!satzErstelltAt || !kontoErstelltAt) return false;
  const satz = zeitMs(satzErstelltAt);
  const konto = zeitMs(kontoErstelltAt);
  return Number.isFinite(satz) && Number.isFinite(konto) && satz < konto;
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
/** Anlagezeit des angemeldeten Kontos (`erstellt_at`), für {@link vorDemKonto} (LLH-2378). */
let kontoAnlage: string | undefined;

export function setzeSpeicherKennung(
  kennung: string | null | undefined,
  kontoErstelltAt?: string | null,
): void {
  speicherKennung = kennung ?? undefined;
  kontoAnlage = kontoErstelltAt ?? undefined;
}

export function aktuelleKontoAnlage(): string | undefined {
  return kontoAnlage;
}

export function aktuelleSpeicherKennung(): string | undefined {
  return speicherKennung;
}

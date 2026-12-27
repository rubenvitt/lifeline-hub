import { DATEINAME_MAX } from './eingabegrenzen';

/**
 * Geteilte Upload-Konstanten für alle Datei-Uploads (Dokumentenablage, ETB-Anhänge,
 * Schaden-Anhänge). Kein Codegen: die Werte spiegeln das Backend (`upload.test.ts` pinnt sie
 * literal).
 */

/**
 * Höchstgröße einer Datei: 25 MiB, Spiegel von `MAX_GROESSE` in `crates/lifeline-fachmodule/src/anhang/mod.rs` (dort
 * `len > MAX_GROESSE` → 400 „Datei ist zu groß (25 MiB erlaubt)"). Die Dialoge prüfen vorab,
 * damit niemand 25 MiB über eine Mobilfunkstrecke schickt, nur um die Absage zu lesen.
 */
export const UPLOAD_MAX_GROESSE = 25 * 1024 * 1024;

/** Wortgleich mit der Server-Absage (`anhang::pruefe_dateiname`, LLH-2188). */
export const DATEINAME_ZU_LANG = `Dateiname darf höchstens ${DATEINAME_MAX} Zeichen lang sein`;

/** Ob der Name über {@link DATEINAME_MAX} liegt; gezählt in Unicode-Zeichen wie der Server. */
export function istDateinameZuLang(name: string): boolean {
  return [...name].length > DATEINAME_MAX;
}

/**
 * Frist für die Antwort nach dem letzten Byte eines Uploads: clamd-Scan und Speichern von
 * 25 MiB, 15 s reichen nicht. Das Senden selbst hat keine feste Gesamtdauer, es bricht erst nach
 * einer Minute ohne Fortschritt ab (`UPLOAD_STALL_TIMEOUT_MS` in `client.ts`, LLH-2221).
 */
export const UPLOAD_TIMEOUT_MS = 120_000;

/**
 * Dateiauswahl der Erfassungsmodule (heute Schäden), Spiegel von `ERLAUBTE_MIME_ERFASSUNG`
 * in `crates/lifeline-fachmodule/src/anhang/mod.rs`: Kamerabilder samt HEIC/HEIF und PDF. Der Server prüft ohnehin;
 * das hier filtert nur den Dateidialog vor.
 */
export const ERFASSUNG_ACCEPT = '.jpg,.jpeg,.png,.webp,.heic,.heif,.pdf';

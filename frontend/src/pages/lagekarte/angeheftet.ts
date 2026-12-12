import { parseAnySpec, serializeAnySpec } from '@einsatzzeichen/core/exact';
import { sicherLesen, sicherSchreiben } from '../../lib/sichererSpeicher';

/**
 * „Angeheftete“ taktische Zeichen der Schnellwahl (LLH-2577, Entwurf
 * `docs/superpowers/specs/2026-12-12-gvwbm42v-auswahl-anheften-design.md`).
 *
 * Gebaut wie `zuletztVerwendet.ts`: persönlich je Gerät in `localStorage`, Einträge `{ spec }` mit
 * der kanonischen Serialisierung. Gemerkt wird nur das Zeichen (die Organisation ist Teil davon),
 * nie Bezeichnung, Ansicht oder Ort.
 *
 * Die Reihenfolge ist die des Anheftens, das älteste vorn: die Kacheln behalten ihre Ziffern (5–8),
 * solange niemand löst. Ist die Reihe voll, fällt beim nächsten Anheften das älteste heraus; die
 * Auswahl quittiert das mit „Rückgängig“ ({@link restoreAngeheftet}).
 */
const SPEICHER_SCHLUESSEL = 'lfh:lagekarte:zeichen-angeheftet-v1';

/** Vier Kacheln, eine Reihe in der Schnellwahl (Ziffern 5–8). */
export const ANGEHEFTET_MAX = 4;

/** Die kanonische Form einer Serialisierung; `null`, wenn sie unlesbar ist. */
function kanonisch(roh: unknown): string | null {
  if (typeof roh !== 'string') return null;
  try {
    return serializeAnySpec(parseAnySpec(roh));
  } catch {
    return null;
  }
}

/** Ohne Doppel, die ersten {@link ANGEHEFTET_MAX} — das älteste bleibt vorn. */
function bereinige(liste: readonly string[]): string[] {
  return [...new Set(liste)].slice(0, ANGEHEFTET_MAX);
}

function schreibe(liste: readonly string[]): void {
  // Nicht verfügbar: nicht persistierbar, kein harter Fehler.
  sicherSchreiben(SPEICHER_SCHLUESSEL, JSON.stringify(liste.map((spec) => ({ spec }))));
  benachrichtige();
}

/** Die angehefteten Zeichen als kanonische Serialisierungen, das älteste vorn. Wirft nie. */
export function loadAngeheftet(): string[] {
  const roh = sicherLesen(SPEICHER_SCHLUESSEL);
  if (roh == null) return [];
  try {
    const geparst: unknown = JSON.parse(roh);
    if (!Array.isArray(geparst)) return [];
    return bereinige(
      geparst
        .map((e) => kanonisch((e as { spec?: unknown } | null)?.spec))
        .filter((s): s is string => s !== null),
    );
  } catch {
    // Kaputtes JSON: nichts angeheftet. Eine Bedienvorliebe darf die Karte nicht mitnehmen.
    return [];
  }
}

/** Ist dieses Zeichen angeheftet? Verglichen wird kanonisch. */
export function isAngeheftet(zeichenSpec: string): boolean {
  const spec = kanonisch(zeichenSpec);
  return spec != null && loadAngeheftet().includes(spec);
}

/**
 * Heftet ein Zeichen an. Schon angeheftet: nichts. Ist die Reihe voll, fällt das älteste heraus;
 * das liefert die Funktion zurück (für die Quittung), sonst `null`.
 */
export function heftAn(zeichenSpec: string): string | null {
  const spec = kanonisch(zeichenSpec);
  if (!spec) return null;
  const liste = loadAngeheftet();
  if (liste.includes(spec)) return null;
  const voll = liste.length >= ANGEHEFTET_MAX;
  const raus = voll ? liste[0] : null;
  schreibe([...(voll ? liste.slice(1) : liste), spec]);
  return raus;
}

/** Löst ein angeheftetes Zeichen; die übrigen behalten ihre Reihenfolge. */
export function loeseAngeheftet(zeichenSpec: string): void {
  const spec = kanonisch(zeichenSpec);
  if (!spec) return;
  const liste = loadAngeheftet();
  if (!liste.includes(spec)) return;
  schreibe(liste.filter((s) => s !== spec));
}

/** Stellt einen früheren Stand wieder her („Rückgängig“ der Quittung). */
export function restoreAngeheftet(liste: readonly string[]): void {
  schreibe(bereinige(liste.map(kanonisch).filter((s): s is string => s !== null)));
}

/**
 * Schnellwahl und Auswahl erneuern sich nach einer Änderung; geschrieben wird anderswo. Wie bei
 * „Zuletzt“ kein gecachter Schnappschuss: der Abonnent liest neu.
 */
const hoerer = new Set<() => void>();

/** Ein anderes Fenster desselben Geräts hat angeheftet oder gelöst. */
function ausAnderemFenster(e: StorageEvent): void {
  if (e.key === SPEICHER_SCHLUESSEL || e.key === null) benachrichtige();
}

export function subscribeAngeheftet(fn: () => void): () => void {
  if (hoerer.size === 0 && typeof window !== 'undefined') {
    window.addEventListener('storage', ausAnderemFenster);
  }
  hoerer.add(fn);
  return () => {
    hoerer.delete(fn);
    if (hoerer.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', ausAnderemFenster);
    }
  };
}

function benachrichtige(): void {
  for (const fn of hoerer) fn();
}

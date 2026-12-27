/**
 * Geführte Vorsichtung der Helfer-App (LLH-2449): Text zu Verfahren und Grund einer Sichtung.
 *
 * Die Verfahren stehen genau einmal in `crates/lifeline-fachmodule/src/helfer/vorsichtung.json`; der Server prüft die Sendung
 * gegen dieselbe Datei, die Helfer-Apps erzeugen ihren Code daraus (`scripts/vorsichtung-nativ.mjs`).
 */
import datei from '../../../crates/lifeline-fachmodule/src/helfer/vorsichtung.json';

const GRUND_SONST = 'sonst';

interface Schritt {
  kennung: string;
  art: string;
  grund?: string;
}

interface Verfahren {
  kennung: string;
  name: string;
  fassung: string;
  schritte: Schritt[];
  sonst: { grund: string };
}

const VERFAHREN: Verfahren[] = datei.verfahren;

/**
 * „PRIOR: Atemstörung · Blutung gestoppt“; `null` ohne Verfahren oder bei einer Fassung, die diese
 * Oberfläche nicht kennt.
 */
export function vorsichtungText(
  verfahren?: string | null,
  grund?: string | null,
  blutungGestoppt?: boolean | null,
): string | null {
  const v = VERFAHREN.find((x) => x.kennung === verfahren);
  if (!v || !grund) return null;
  const text =
    grund === GRUND_SONST
      ? v.sonst.grund
      : v.schritte.find((s) => s.kennung === grund && s.art === 'frage')?.grund;
  if (!text) return null;
  return `${v.name}: ${text}${blutungGestoppt ? ' · Blutung gestoppt' : ''}`;
}

/** Auswahl der Verfahren für die Vorgabe der Organisation: „PRIOR · PRIOR erweitert 2018“. */
export const VORSICHTUNG_OPTIONEN: Array<{ value: string; label: string }> = VERFAHREN.map((v) => ({
  value: v.kennung,
  label: `${v.name} · ${v.fassung}`,
}));

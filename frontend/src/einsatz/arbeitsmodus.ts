/**
 * Zustand des Arbeitsmodus (LLH-2305, Entwurf
 * `docs/superpowers/specs/2026-12-10-sbovli29-arbeitsmodus-ohne-rahmen-design.md`).
 *
 * Die Adresse ist nur der Einstieg (`?arbeitsmodus=1`): ETB und Lagekarte bauen ihre Adresse beim
 * Filtern neu bzw. räumen Aufträge daraus, ein dauerhafter Parameter ginge dabei verloren. Der Tab
 * merkt sich deshalb Einsatz und Modul (`GERAETESPEICHER`, `bleibt`); `sessionStorage` übersteht
 * das Neuladen, nicht den nächsten Tab. Ohne Speicher wirkt der Modus bis zum Neuladen über den
 * State des Rahmens.
 */

/** Suchparameter des Einstiegs; der Rahmen räumt ihn nach dem Lesen weg. */
export const ARBEITSMODUS_PARAMETER = 'arbeitsmodus';

/** Speicherort im Tab (`GERAETESPEICHER`). */
export const ARBEITSMODUS_SCHLUESSEL = 'lfh:arbeitsmodus';

export function arbeitsmodusKennung(einsatzId: number, modulKey: string): string {
  return `${einsatzId}:${modulKey}`;
}

export function arbeitsmodusLesen(): string | null {
  try {
    return globalThis.sessionStorage?.getItem(ARBEITSMODUS_SCHLUESSEL) ?? null;
  } catch {
    return null;
  }
}

export function arbeitsmodusSchreiben(wert: string | null): void {
  try {
    if (wert === null) globalThis.sessionStorage?.removeItem(ARBEITSMODUS_SCHLUESSEL);
    else globalThis.sessionStorage?.setItem(ARBEITSMODUS_SCHLUESSEL, wert);
  } catch {
    // Kein Speicher: der State des Rahmens trägt den Modus bis zum Neuladen.
  }
}

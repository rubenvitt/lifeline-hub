import { wandPfad } from '../routing/deeplinks';

/** Name des Fensters: Ein zweites „Wand öffnen“ trifft die offene Wand, statt eine neue zu öffnen. */
export const WAND_FENSTER = 'lfh-wand';

/**
 * Öffnet die Wand (LLH-2730) dieses Einsatzes in einem eigenen Fenster, das man auf den Fernseher
 * zieht. Ohne `noopener`: Nur ein per Skript geöffnetes Fenster darf sich mit „Wand schließen“
 * selbst schließen. Die Desktop-App legt es später selbst auf den Schirm (LLH-2731).
 */
export function oeffneWand(einsatzId: number): void {
  const fenster = window.open(wandPfad(einsatzId), WAND_FENSTER);
  fenster?.focus();
}

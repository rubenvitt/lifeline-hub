import { wandPfad } from '../routing/deeplinks';
import { oeffneAufAnderemSchirm } from './andererSchirm';

/** Name des Fensters: Ein zweites „Wand öffnen“ trifft die offene Wand, statt eine neue zu öffnen. */
export const WAND_FENSTER = 'lfh-wand';

/**
 * Öffnet die Wand (LLH-2730) dieses Einsatzes in einem eigenen Fenster. Im Browser mit zweitem
 * Schirm und Freigabe (Chrome, Edge) liegt es gleich auf dem größten anderen Schirm, im Vollbild,
 * soweit der Browser das zulässt (LLH-2732, `andererSchirm.ts`); sonst zieht man es von Hand auf
 * den Fernseher. Ohne `noopener`: Nur ein per Skript geöffnetes Fenster darf sich mit „Wand
 * schließen“ selbst schließen. Die Desktop-App legt es selbst auf den Schirm (LLH-2731).
 */
export function oeffneWand(einsatzId: number): void {
  void oeffneAufAnderemSchirm(wandPfad(einsatzId), WAND_FENSTER, 'wand', undefined).then(
    (fenster) => fenster?.focus(),
  );
}

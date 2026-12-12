import { katalogEintragZu } from '../../zeichen/wortkatalog';
import { leseEntwurf, zeichenName } from './zeichenWahl';

/**
 * Kürzel und Name eines Zeichens für Kachel, Stempel-Band und Quittung (LLH-2575): aus dem
 * Wortkatalog, sonst (ein Zeichen aus dem Baukasten) der Name des Zeichens für beides.
 */
export function stempelName(zeichenSpec: string): { kuerzel: string; name: string } {
  const eintrag = katalogEintragZu(zeichenSpec);
  if (eintrag) return { kuerzel: eintrag.kuerzel, name: eintrag.name };
  const name = zeichenName(leseEntwurf(zeichenSpec));
  return { kuerzel: name, name };
}

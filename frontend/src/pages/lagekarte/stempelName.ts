import { katalogEintraegeZu, type KatalogEintrag } from '../../zeichen/wortkatalog';
import { leseEntwurf, zeichenName } from './zeichenWahl';

/** Kürzel und Name eines Zeichens, wie Kachel, Stempel-Band und Quittung sie zeigen. */
export interface StempelBenennung {
  kuerzel: string;
  name: string;
}

/**
 * Kürzel und Name eines Zeichens für Kachel, Stempel-Band und Quittung (LLH-2575): aus dem
 * Wortkatalog, sonst (ein Zeichen aus dem Baukasten) der Name des Zeichens für beides. Tragen
 * mehrere Einträge dasselbe Zeichen (RTW und KTW), nennt sie alle („RTW/KTW“) statt einen zu raten;
 * wer in der Schnellwahl gewählt hat, gibt den gewählten Eintrag mit (`onZeichenPlatzierenStart`).
 * `org` sind die eigenen Begriffe der Organisation (`useOrgWortkatalog`, LLH-2579).
 */
export function stempelName(
  zeichenSpec: string,
  org: readonly KatalogEintrag[] = [],
): StempelBenennung {
  const eintraege = katalogEintraegeZu(zeichenSpec, org);
  if (eintraege.length > 0) {
    return {
      kuerzel: eintraege.map((e) => e.kuerzel).join('/'),
      name: eintraege.map((e) => e.name).join(' / '),
    };
  }
  const name = zeichenName(leseEntwurf(zeichenSpec));
  return { kuerzel: name, name };
}

/** Text der Quittung: der Name, ein Kürzel daneben in Klammern (auf derselben Fläche erklärt). */
export function stempelQuittung({ kuerzel, name }: StempelBenennung): string {
  return kuerzel === name ? `${name} gesetzt` : `${name} (${kuerzel}) gesetzt`;
}

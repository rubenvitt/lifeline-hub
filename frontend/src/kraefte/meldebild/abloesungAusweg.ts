import type { Abloesung } from '../../api/types';
import { abloesungPfad } from '../../routing/deeplinks';

/**
 * Ausweg der Hinweise „Dienst zu lang“ und „Ruhe zu kurz“ an Karte und Arbeitsplatz (LLH-2501,
 * `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“): „Ablösung planen“ springt auf die
 * Schicht der Einheit, gesperrt mit Kurzgrund oder kurz wartend, solange die Schichten laden.
 */
export type AbloesungPlanen = { ziel: string } | { gesperrt: string } | { wartet: true };

/**
 * Die laufende Schicht, die die Einheit trägt oder an sie vererbt (der Server nennt die Erben,
 * `erbende_einheiten`; der Client rechnet keine Vererbung nach); ohne sie „Ohne Schicht“, wo
 * „Schicht beginnen“ steht.
 */
export function abloesungZiel(
  einsatzId: number,
  einheitId: number,
  laufend: readonly Abloesung[],
): string {
  const schicht =
    laufend.find((s) => s.einheit_id === einheitId) ??
    laufend.find((s) => s.erbende_einheiten.some((e) => e.einheit_id === einheitId));
  return schicht
    ? abloesungPfad(einsatzId, { schicht: schicht.id })
    : abloesungPfad(einsatzId, { ansicht: 'ohne-schicht' });
}

import { abloesungPfad, einsatzModulPfad } from '../routing/deeplinks';
import { modulZielRoute, type ModulEintrag, type ModulZaehlerQuelle } from './modulRegistry';

/**
 * Wohin eine Zeile führt, solange ihr Zähler etwas zählt (LLH-2433, `frontend/AGENTS.md`,
 * Bedien-Leitlinie, „Ein Hinweis trägt seinen Ausweg“): auf die Sicht mit dem Gezählten. Nur für
 * Module, deren Vorgabe es nicht ohnehin zeigt. Die Ablösung öffnet im Sanitätsdienst den
 * Schichtplan (`pages/AbloesungPage.tsx`), fällige Schichten stehen unter „Laufend“. Meldungen,
 * Aufträge, Erinnerungen und Nachforderungen öffnen mit dem Offenen, der Chat wählt den Kanal mit
 * Ungelesenem selbst (`pages/ChatPage.tsx`).
 */
const ZAEHLER_ZIEL: Partial<Record<ModulZaehlerQuelle, (einsatzId: number) => string>> = {
  abloesung: (einsatzId) => abloesungPfad(einsatzId, { ansicht: 'laufend' }),
};

/** Adresse einer Modulzeile: die des Moduls, mit sichtbarem Zähler die seines Gezählten. */
export function modulZeilenPfad(einsatzId: number, modul: ModulEintrag, zaehlt: boolean): string {
  const ziel = zaehlt && modul.zaehlerQuelle ? ZAEHLER_ZIEL[modul.zaehlerQuelle] : undefined;
  return ziel ? ziel(einsatzId) : einsatzModulPfad(einsatzId, modulZielRoute(modul));
}

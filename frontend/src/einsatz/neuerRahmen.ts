import { createContext, use, type ReactNode } from 'react';
import type { Path } from 'react-router';

type Ort = Pick<Path, 'pathname' | 'search'>;

/**
 * Was der neue Einsatzrahmen (`lebenslinie/rahmen/Rahmen.tsx`) den Teilen gibt, die in beiden Rahmen
 * stehen: Der alte setzt nichts, dort gilt `null`.
 *
 * Eine Route mit alter und neuer Seite wählt daran und nie mit `isNeueOberflaeche`: Die Rahmenwahl
 * gilt bis zum nächsten Laden, der Einsatz dahinter kann sich inzwischen geändert haben, und eine neue
 * Seite wirft im alten Rahmen.
 */
export interface NeuerRahmen {
  /** Das Gerippe der neuen Seite an diesem Ort; `null`, wo noch eine alte steht. */
  gerippe: (ort: Ort) => ReactNode | null;
  /** Was er am Handy (`isAmHandy`) für die Seite übernimmt; `null`, wo die Seite alles selbst trägt. */
  handy: {
    /** Unten beim Daumen, für die Haupttaste (`components/HauptPlatz.tsx`); `null`, bis er steht. */
    hauptPlatz: HTMLElement | null;
    /** Der Name der Seite, der schon in der Ortszeile steht. */
    titel: string | undefined;
  } | null;
}

export const NeuerRahmenContext = createContext<NeuerRahmen | null>(null);

export const useHandyRahmen = (): NeuerRahmen['handy'] => use(NeuerRahmenContext)?.handy ?? null;

/**
 * Fläche, die auch im neuen Rahmen die bisherige Gestalt hat: Großbild, Druckansicht und jede Seite,
 * solange sie gedruckt wird. Was eine Seite am Handy anders anordnet, bleibt dabei. Steht neben `BISHERIG` (`theme/randkante.ts`), das ihren Stil zurücknimmt.
 */
export const BisherigContext = createContext(false);

/**
 * Baut der Baustein ruhig, also ohne führende Zahl über kleinem Etikett, ohne Kasten im Kasten und
 * ohne Mittelpunkt zwischen den Angaben (`lebenslinie/AGENTS.md`, „Ruhige Gestalt“)? Im bisherigen
 * Rahmen nie.
 */
export const useRuhigeGestalt = (): boolean => {
  const isBisherig = use(BisherigContext);
  return use(NeuerRahmenContext) !== null && !isBisherig;
};

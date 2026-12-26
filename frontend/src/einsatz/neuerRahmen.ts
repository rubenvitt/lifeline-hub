import { createContext, type ReactNode } from 'react';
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
}

export const NeuerRahmenContext = createContext<NeuerRahmen | null>(null);

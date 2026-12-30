import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useHandyRahmen } from '../einsatz/neuerRahmen';

/**
 * Um die Haupttaste einer Seite: Am Handy steht sie im neuen Rahmen unten beim Daumen, sonst hier.
 * `EinsatzSeite` setzt sie um ihr `haupt`; eine Seite braucht sie nur, wo die Taste nicht im Kopf steht.
 *
 * Die Taste bleibt Teil der Seite: Kontext, Zustand und Rückgabe des Fokus gehen weiter, und mit der
 * Seite verschwindet sie. Nur im DOM liegt sie woanders, also außerhalb jedes `<form>` der Seite.
 */
export default function HauptPlatz({
  isSichtbar = true,
  children,
}: {
  /** `false` an einer verborgenen, aber montierten Fläche: Unten steht nur, was zum Sichtbaren gehört. */
  isSichtbar?: boolean;
  children: ReactNode;
}) {
  const handy = useHandyRahmen();
  if (!handy) return children;
  return isSichtbar && handy.hauptPlatz && createPortal(children, handy.hauptPlatz);
}

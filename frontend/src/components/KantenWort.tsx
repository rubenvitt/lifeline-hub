import { use, type ReactNode } from 'react';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { stattKante } from '../theme/randkante';
import { Textstufe } from './instrument';

/**
 * Das Wort an einer Zeile, deren Schreiben scheiterte (etwa „nicht gespeichert“). Im bisherigen
 * Einsatzrahmen zeigt die Zeile das nur mit einer roten Kante; im neuen gibt es keine Kante, dort
 * steht das Wort (`lebenslinie/AGENTS.md`, „Kein Balken, keine Großbuchstaben“).
 */
export default function KantenWort({ children }: { children: ReactNode }) {
  if (use(NeuerRahmenContext) == null) return null;
  return (
    <Textstufe stufe="textKlein" ton="alarm">
      <span {...stattKante('alarm')}>{children}</span>
    </Textstufe>
  );
}

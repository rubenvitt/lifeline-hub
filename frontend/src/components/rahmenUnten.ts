import { useFokusabstandUnten } from './fokusabstandUnten';

/**
 * Höhe dessen, was der Rahmen am unteren Fensterrand klebt, das Gegenstück zu `rahmenOben.ts`: im
 * neuen Rahmen (`lebenslinie/rahmen/`) die Zeitlinie und unter 1366 px die Leiste der Bereiche.
 * Zusammen gemessen, als CSS-Variable am `<html>`. Klebt dort nichts, wie im alten Rahmen, ist sie
 * nicht gesetzt.
 *
 * Was in einer Seite selbst unten klebt, nimmt sie als `bottom`, und eine Fläche, die bis zum
 * Fensterrand reicht, zieht sie ab. Sonst läge beides hinter der Leiste.
 */
export const RAHMEN_UNTEN_VAR = '--lfh-rahmen-unten';

/** Fertiger Wert für `bottom` und `calc()`. */
export const RAHMEN_UNTEN = `var(${RAHMEN_UNTEN_VAR}, 0px)`;

/** Dieselbe Höhe in Pixeln, für einen Vergleich mit gemessenen Kästen. */
export const rahmenUntenPx = (): number =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue(RAHMEN_UNTEN_VAR)) || 0;

/** Ref für diesen Platz im Rahmen: misst ihn und meldet ihn den Bändern, die unten ausweichen. */
export const useRahmenUntenQuelle = () => useFokusabstandUnten(0, RAHMEN_UNTEN_VAR);

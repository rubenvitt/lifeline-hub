import { createContext } from 'react';

/**
 * Ob darin jede Haupttaste ruhig bleibt, weil anderswo eine blau ist. Der Rahmen setzt es für alles,
 * solange in der Schreibzeile Text steht, und nimmt nur deren „Eintragen“ aus.
 */
export const TastenRuheContext = createContext(false);

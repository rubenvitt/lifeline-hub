import { createContext, useContext } from 'react';
import { farbenDunkel, farbenHell, rahmenFarben } from '../theme/tokens';

/**
 * Der Grund, auf dem die Teile der Kopfleiste stehen (Suche, Benutzermenü, Verbindung, Uhr,
 * Alarme). Der alte Rahmen ist in beiden Modi dunkel, das ist die Vorgabe. Der Kopf der
 * Lebenslinie folgt dem Licht und meldet am Tag `hell`; dann liest jedes dieser Teile seine Farbe
 * aus den Rollen des Tags. Fällt weg, sobald der neue Kopf eigene Teile hat.
 */
export type KopfGrund = 'dunkel' | 'hell';

const KopfGrundContext = createContext<KopfGrund>('dunkel');
export const KopfGrundProvider = KopfGrundContext.Provider;

/** Text und Zeichen auf hellem Kopf nehmen die Textstufen, sonst hielten sie den Textboden nicht. */
const AUF_HELL: Readonly<Record<string, string>> = {
  [farbenDunkel.text]: farbenHell.text,
  [farbenDunkel.text2]: farbenHell.text2,
  [farbenDunkel.gedaempft]: farbenHell.gedaempft,
  [rahmenFarben.gedaempft]: farbenHell.gedaempft,
  [farbenDunkel.normal]: farbenHell.normalText,
  [farbenDunkel.achtung]: farbenHell.achtungText,
  [rahmenFarben.alarm]: farbenHell.alarmText,
  [farbenDunkel.linieStark]: farbenHell.steuerRahmen,
  [rahmenFarben.feld]: farbenHell.paneel,
  [rahmenFarben.aktiv]: farbenHell.flaeche3,
};

/** Übersetzt eine Farbe des dunklen Kopfs für den Grund, auf dem das Teil gerade steht. */
export function kopfFarbeAuf(grund: KopfGrund, farbe: string): string {
  return grund === 'dunkel' ? farbe : (AUF_HELL[farbe] ?? farbe);
}

/** Wie {@link kopfFarbeAuf}, für den Grund des umgebenden Kopfs. */
export function useKopfFarbe(): (farbe: string) => string {
  const grund = useContext(KopfGrundContext);
  return (farbe) => kopfFarbeAuf(grund, farbe);
}

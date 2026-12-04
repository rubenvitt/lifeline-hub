import { useEffect, useState } from 'react';
import { useServeruhrVersatz } from '../offline/useServeruhrVersatz';

/**
 * Ein Takt, der zur vollen Minute tickt — für Uhr, Einsatzdauer und das Alter der Fachebenen.
 *
 * Erst ein `setTimeout` bis zur nächsten Minutengrenze, danach ein Minutenintervall; ein bloßes
 * `setInterval(60 000)` zeigte bis zu 59 s die alte Minute. Liefert Millisekunden (primitiv, für
 * Dependency-Arrays).
 *
 * Der Takt läuft nach der **Serveruhr** (LLH-2324, `offline/serveruhr.ts`), soweit ein Versatz
 * bekannt ist: Wartezeiten, Alter und Fristen vergleichen ihn mit Zeitpunkten des Servers, und die
 * Kopfzeilenuhr zeigt dieselbe Zeit wie „Jetzt“ in den Zeitfeldern. Die Minutengrenze ist die der
 * Serveruhr. Ändert sich der Versatz, liest der Takt sofort neu. Wer ihn mit einem Zeitstempel der
 * Geräteuhr vergleicht (`dataUpdatedAt`), rechnet diesen mit `aufServeruhr` um.
 */
export function useMinutenTakt(): number {
  const versatz = useServeruhrVersatz();
  const [takt, setTakt] = useState(() => ({ geraet: Date.now(), versatz }));
  // Neuer Versatz: sofort neu lesen, nicht die Gerätezeit des letzten Takts mit dem neuen Versatz
  // verrechnen (Muster „Zustand aus der vorigen Darstellung anpassen“).
  if (takt.versatz !== versatz) setTakt({ geraet: Date.now(), versatz });
  useEffect(() => {
    let intervall: ReturnType<typeof setInterval> | undefined;
    const lies = () => setTakt({ geraet: Date.now(), versatz });
    const bisZurMinute = 60_000 - ((((Date.now() + versatz) % 60_000) + 60_000) % 60_000);
    const start = setTimeout(() => {
      lies();
      intervall = setInterval(lies, 60_000);
    }, bisZurMinute);
    return () => {
      clearTimeout(start);
      if (intervall) clearInterval(intervall);
    };
  }, [versatz]);
  return takt.geraet + takt.versatz;
}

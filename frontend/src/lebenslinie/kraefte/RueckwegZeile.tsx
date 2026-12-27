import { useLayoutEffect, useRef, useState } from 'react';
import { fehlerText } from '../../api/client';
import {
  Taste,
  useAblehnungen,
  useIsUeberholt,
  WIRD_GESPEICHERT,
  type SachenMarke,
} from '../bausteine';
import type { Senden } from './useFormular';
import type { Rueckweg, Rueckwege } from './useRueckwege';

interface RueckwegZeileProps {
  wege: Rueckwege;
  /** Der Eintrag, an dem der Rückweg steht. */
  eintrag: string;
  onSenden: Senden;
  /** Was unter `vorgang` scheiterte, steht nirgends mehr. */
  onUeberholt: (vorgang: string) => void;
  /** „Zurücknehmen“ verschwand unter dem Fokus: Setzt ihn neu. */
  onVerlust: () => void;
}

/** Was zuletzt an diesem Eintrag geschah, und der Rückweg, wenn die Quittung schon weg ist. */
export function RueckwegZeile({
  wege,
  eintrag,
  onSenden,
  onUeberholt,
  onVerlust,
}: RueckwegZeileProps) {
  // Fehlt er, gibt es nichts zurückzunehmen; ein Grund bleibt dann noch stehen.
  const weg = wege.get(eintrag);
  const { merke } = useAblehnungen();
  const isUeberholt = useIsUeberholt();
  const [stand, setStand] = useState<{
    weg: Rueckweg;
    grund?: string;
    marke?: SachenMarke;
  } | null>(null);
  // Ein neuer Schritt beginnt ohne den Grund des alten.
  if (weg && stand && stand.weg !== weg) setStand(null);
  const jetzt = (!weg || stand?.weg === weg) && !isUeberholt(stand?.marke) ? stand : null;
  const laeuft = jetzt !== null && jetzt.grund === undefined;

  const hatteWeg = useRef(weg !== undefined);
  useLayoutEffect(() => {
    if (hatteWeg.current && !weg && document.activeElement === document.body) onVerlust();
    hatteWeg.current = weg !== undefined;
  }, [weg, onVerlust]);

  const retract = async (von: Rueckweg) => {
    const vorgang = `zurueck ${von.text}`;
    setStand({ weg: von });
    try {
      await onSenden({
        vorgang,
        send: von.zuruecknehmen,
        ablehnung: (grund) => `${von.text} nicht zurückgenommen: ${grund}`,
        betrifft: () => von.betrifft,
      });
    } catch (e) {
      setStand({ weg: von, grund: fehlerText(e), marke: merke(von.betrifft) });
      // Auch über die Quittung, und wenn diese Akte dann längst zu ist.
      von.onGelungen(() => {
        setStand((jetzt) => (jetzt?.weg === von ? null : jetzt));
        onUeberholt(vorgang);
      });
    }
  };
  if (!weg && !jetzt?.grund) return null;
  return (
    <div className="ll-rueckweg">
      {weg && (
        <>
          <span>{weg.text}</span>
          <Taste
            laeuft={laeuft || weg.sachen.some(wege.isBelegt)}
            laeuftText={WIRD_GESPEICHERT}
            onClick={() => void retract(weg)}
          >
            Zurücknehmen
          </Taste>
        </>
      )}
      {jetzt?.grund && (
        <span role="alert" className="ll-akte-ablehnung">
          Nicht zurückgenommen: {jetzt.grund}
        </span>
      )}
    </div>
  );
}

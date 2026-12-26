import { useLayoutEffect, useRef, useState } from 'react';
import { fehlerText } from '../../api/client';
import { Taste } from '../bausteine';
import type { Senden } from './useFormular';
import type { Rueckweg } from './useRueckwege';

interface RueckwegZeileProps {
  /** Fehlt, wenn es nichts zurückzunehmen gibt; ein Grund bleibt dann noch stehen. */
  weg: Rueckweg | undefined;
  onSenden: Senden;
  /** „Zurücknehmen“ verschwand unter dem Fokus: Setzt ihn neu. */
  onVerlust: () => void;
}

/** Was zuletzt an diesem Eintrag geschah, und der Rückweg, wenn die Quittung schon weg ist. */
export function RueckwegZeile({ weg, onSenden, onVerlust }: RueckwegZeileProps) {
  const [stand, setStand] = useState<{ weg: Rueckweg; grund?: string } | null>(null);
  // Ein neuer Schritt beginnt ohne den Grund des alten.
  if (weg && stand && stand.weg !== weg) setStand(null);
  const jetzt = !weg || stand?.weg === weg ? stand : null;
  const laeuft = jetzt !== null && jetzt.grund === undefined;

  const hatteWeg = useRef(weg !== undefined);
  useLayoutEffect(() => {
    if (hatteWeg.current && !weg && document.activeElement === document.body) onVerlust();
    hatteWeg.current = weg !== undefined;
  }, [weg, onVerlust]);

  const retract = async (von: Rueckweg) => {
    setStand({ weg: von });
    try {
      await onSenden({
        vorgang: `zurueck ${von.text}`,
        send: von.zuruecknehmen,
        ablehnung: (grund) => `${von.text} nicht zurückgenommen: ${grund}`,
      });
    } catch (e) {
      setStand({ weg: von, grund: fehlerText(e) });
    }
  };
  if (!weg && !jetzt?.grund) return null;
  return (
    <div className="ll-rueckweg">
      {weg && (
        <>
          <span>{weg.text}</span>
          <Taste laeuft={laeuft} onClick={() => void retract(weg)}>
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

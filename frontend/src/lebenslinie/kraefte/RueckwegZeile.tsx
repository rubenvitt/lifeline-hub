import { useLayoutEffect, useRef, useState } from 'react';
import {
  OhneAntwort,
  ruecknahmeFehler,
  Taste,
  useAblehnungen,
  useIsUeberholt,
  WIRD_GESPEICHERT,
  type SachenMarke,
} from '../bausteine';
import type { Senden } from './useFormular';
import type { Rueckweg, Rueckwege } from './useRueckwege';
import './Schritte.css';

interface RueckwegZeileProps {
  wege: Rueckwege;
  /** Der Eintrag, an dem der Rückweg steht. */
  eintrag: string;
  onSenden: Senden;
  /** Was unter `vorgang` scheiterte, steht nirgends mehr. */
  onUeberholt: (vorgang: string) => void;
  /** „Zurücknehmen“ verschwand unter dem Fokus: Setzt ihn neu. */
  onVerlust: () => void;
  /** Warum gerade nichts zurückzunehmen geht: „ohne Netz“. */
  gesperrt?: string;
}

/** Was zuletzt an diesem Eintrag geschah, und der Rückweg, wenn die Quittung schon weg ist. */
export function RueckwegZeile({
  wege,
  eintrag,
  onSenden,
  onUeberholt,
  onVerlust,
  gesperrt,
}: RueckwegZeileProps) {
  // Fehlt er, gibt es nichts zurückzunehmen; ein Grund bleibt dann noch stehen.
  const weg = wege.get(eintrag);
  const ungewiss = wege.ungewiss(eintrag);
  const { merke } = useAblehnungen();
  const isUeberholt = useIsUeberholt();
  const [stand, setStand] = useState<{
    weg: Rueckweg;
    schritt: number;
    grund?: string;
    marke?: SachenMarke;
  } | null>(null);
  // Ein neuer Schritt beginnt ohne den Grund des alten.
  const schritt = wege.schritt(eintrag);
  if (stand && stand.schritt !== schritt) setStand(null);
  const jetzt = stand?.schritt === schritt && !isUeberholt(stand.marke) ? stand : null;
  const laeuft = jetzt !== null && jetzt.grund === undefined;

  const hatteWeg = useRef(weg !== undefined);
  useLayoutEffect(() => {
    if (hatteWeg.current && !weg && document.activeElement === document.body) onVerlust();
    hatteWeg.current = weg !== undefined;
  }, [weg, onVerlust]);

  const retract = async (von: Rueckweg) => {
    const vorgang = `zurueck ${von.text}`;
    setStand({ weg: von, schritt });
    try {
      await onSenden({
        vorgang,
        send: von.zuruecknehmen,
        ablehnung: (grund, e) =>
          e instanceof OhneAntwort
            ? `${von.text}, ungewiss, ob zurückgenommen: ${grund}`
            : `${von.text} nicht zurückgenommen: ${grund}`,
        betrifft: () => von.betrifft,
      });
    } catch (e) {
      setStand({
        weg: von,
        schritt,
        grund: ruecknahmeFehler(e),
        marke: merke(von.betrifft),
      });
      // Auch über die Quittung, und wenn diese Akte dann längst zu ist.
      von.onGelungen(() => {
        setStand((jetzt) => (jetzt?.weg === von ? null : jetzt));
        onUeberholt(vorgang);
      });
    }
  };
  const grund = jetzt?.grund ?? (ungewiss && ruecknahmeFehler(new OhneAntwort()));
  if (!weg && !grund) return null;
  return (
    <div className="ll-rueckweg">
      {weg && <span>{weg.text}</span>}
      {weg && (
        <Taste
          gesperrt={gesperrt}
          laeuft={laeuft || weg.sachen.some(wege.isBelegt)}
          laeuftText={WIRD_GESPEICHERT}
          onClick={() => void retract(weg)}
        >
          Zurücknehmen
        </Taste>
      )}
      {grund && (
        // Ausgerufen wird es nur, wenn hier gedrückt wurde; sonst steht es schon in der Quittung.
        <span role={jetzt?.grund ? 'alert' : undefined} className="ll-akte-ablehnung">
          {/* Ohne die Zeile darüber fehlte, worum es geht. */}
          {!weg && ungewiss && `${ungewiss}. `}
          {grund}
        </span>
      )}
      {!weg && ungewiss && (
        <Taste
          onClick={() => {
            onVerlust();
            setStand(null);
            wege.closeUngewiss(eintrag);
          }}
        >
          Hinweis schließen
        </Taste>
      )}
    </div>
  );
}

import { useState } from 'react';
import { fehlerText } from '../../api/client';
import { Taste } from '../bausteine';
import type { Rueckweg } from './useRueckwege';

/** Was zuletzt an diesem Eintrag geschah, und der Rückweg, wenn die Quittung schon weg ist. */
export function RueckwegZeile({ weg }: { weg: Rueckweg }) {
  const [stand, setStand] = useState<{ weg: Rueckweg; grund?: string } | null>(null);
  const jetzt = stand?.weg === weg ? stand : null;
  const laeuft = jetzt !== null && jetzt.grund === undefined;
  const retract = async () => {
    setStand({ weg });
    try {
      await weg.zuruecknehmen();
    } catch (e) {
      setStand({ weg, grund: fehlerText(e) });
    }
  };
  return (
    <div className="ll-rueckweg">
      <span>{weg.text}</span>
      <Taste laeuft={laeuft} onClick={() => void retract()}>
        Zurücknehmen
      </Taste>
      {jetzt?.grund && (
        <span role="alert" className="ll-akte-ablehnung">
          Nicht zurückgenommen: {jetzt.grund}
        </span>
      )}
    </div>
  );
}

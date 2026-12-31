import { useEffect, useId, useRef, useState } from 'react';
import type { EtbBaustein } from '../../api/types';
import { Aufklapper } from '../bausteine';
import { showInBlatt } from './showInBlatt';

interface SchreibBausteineProps {
  /** `undefined`: noch nicht geladen, oder es ging nicht. */
  bausteine: readonly EtbBaustein[] | undefined;
  isFehler: boolean;
  onWahl: (baustein: EtbBaustein) => void;
}

/** Die Textbausteine zum Antippen; wer tippt, holt sie mit „/“ (`useSchreibMenue`). */
export function SchreibBausteine({ bausteine, isFehler, onWahl }: SchreibBausteineProps) {
  const id = useId();
  const [isOffen, setIsOffen] = useState(false);
  const liste = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isOffen && liste.current) showInBlatt(liste.current);
  }, [isOffen]);
  return (
    <div className="ll-schreibbausteine">
      <Aufklapper offen={isOffen} flaeche={id} onUmschalten={() => setIsOffen(!isOffen)}>
        Textbaustein
      </Aufklapper>
      {isOffen && (
        <div
          ref={liste}
          id={id}
          role="group"
          aria-label="Textbausteine"
          className="ll-schreibliste"
        >
          {bausteine?.map((b) => (
            <button
              key={b.id}
              type="button"
              className="ll-punkt"
              onClick={() => {
                setIsOffen(false);
                onWahl(b);
              }}
            >
              <span className="ll-punkt-text">{b.label}</span>
            </button>
          ))}
          {!bausteine?.length && (
            <span className="ll-schreibliste-leer">
              {bausteine
                ? 'Keine Textbausteine angelegt'
                : isFehler
                  ? 'Textbausteine nicht geladen'
                  : 'Wird geladen'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

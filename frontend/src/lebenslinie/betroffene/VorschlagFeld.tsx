import { useId, useRef } from 'react';
import { Feld, Taste } from '../bausteine';

export interface VorschlagOption {
  key: string;
  /** Was ins Feld kommt. */
  wert: string;
  /** Was daneben steht: „RTW, im Einsatz“. */
  dazu?: string;
}

interface VorschlagFeldProps<T extends VorschlagOption> {
  name: string;
  wert: string;
  onWert: (wert: string) => void;
  onWahl: (option: T) => void;
  optionen: readonly T[];
  laeuft?: boolean;
}

/** So viele Treffer passen neben die offene Bildschirmtastatur. */
const TREFFER_MAX = 4;

/** Ein freies Textfeld mit Vorschlägen zum Antippen; eingetippt gilt alles. */
export function VorschlagFeld<T extends VorschlagOption>({
  name,
  wert,
  onWert,
  onWahl,
  optionen,
  laeuft,
}: VorschlagFeldProps<T>) {
  const id = useId();
  const flaeche = useRef<HTMLDivElement>(null);
  const getippt = wert.trim().toLowerCase();
  const passende = optionen.some((o) => o.wert.toLowerCase() === getippt)
    ? []
    : optionen.filter((o) => `${o.wert} ${o.dazu ?? ''}`.toLowerCase().includes(getippt));
  const weitere = passende.length - TREFFER_MAX;
  return (
    <div ref={flaeche} className="ll-blick-vorschlag" role="group" aria-label={name} tabIndex={-1}>
      <Feld
        name={name}
        wert={wert}
        onWert={onWert}
        laeuft={laeuft}
        hinweis={weitere > 0 ? id : undefined}
        ohneEntwurf
      />
      {passende.length > 0 && (
        <div className="ll-blick-tasten">
          {passende.slice(0, TREFFER_MAX).map((o) => (
            <Taste
              key={o.key}
              laeuft={laeuft}
              onClick={() => {
                // Der Vorschlag verschwindet mit dem Druck. Nicht ins Feld: Die Tastatur ginge auf.
                flaeche.current?.focus({ preventScroll: true });
                onWahl(o);
              }}
            >
              {[o.wert, o.dazu].filter(Boolean).join(', ')}
            </Taste>
          ))}
        </div>
      )}
      {weitere > 0 && (
        <p id={id} className="ll-akte-satz ll-akte-neben">
          {weitere} weitere mit mehr Buchstaben
        </p>
      )}
    </div>
  );
}

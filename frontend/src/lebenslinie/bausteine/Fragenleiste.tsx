import { useId, useRef, useState } from 'react';
import { zahlText } from '../../anzeige/zahl';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { IconSchloss } from '../../icons';
import { Aufklapper } from './Aufklapper';
import { Feld } from './Feld';
import './Waehlbar.css';
import './Fragenleiste.css';

interface FragenleisteProps {
  fragen: readonly {
    key: string;
    text: string;
    /** Wie viele sie trifft; `null`, wenn die Daten dafür fehlen. Dann ist die Frage gesperrt. */
    zahl: number | null;
    /** Der Grund, wenn sie sich nicht stellen lässt. Vorgabe ohne Zahl: „nicht geladen“. */
    gesperrt?: string;
  }[];
  /** `key` der gestellten Frage. */
  aktiv: string | null;
  /** `null`: Die gestellte Frage wurde erneut gedrückt und gilt nicht mehr. */
  onFrage: (key: string | null) => void;
  suche: {
    name: string;
    wert: string;
    onWert: (wert: string) => void;
    /** Enter in der Suche, etwa um den ersten Treffer zu öffnen. */
    onUebernehmen?: () => void;
  };
}

/**
 * Fragen mit Zahl, ein Druck stellt sie, ein zweiter nimmt sie weg; dazu das Suchfeld. Die Leiste
 * bricht um und rollt nie. In einer schmalen Fläche stehen ab vier Fragen zwei und „Alle Fragen“
 * (`Fragenleiste.css`).
 */
export function Fragenleiste({ fragen, aktiv, onFrage, suche }: FragenleisteProps) {
  const id = useId();
  const [alle, setAlle] = useState(false);
  const riegel = useBestaetigungsRiegel();
  const zuletzt = useRef<string | null>(null);

  const press = (key: string) => {
    // Der Riegel gilt je Frage: Ein Doppelklick nähme sie sonst gleich wieder weg.
    if (zuletzt.current === key && riegel.gesperrt()) return;
    zuletzt.current = key;
    riegel.angefragt();
    onFrage(key === aktiv ? null : key);
  };

  return (
    <div className="ll-fragen">
      <div className="ll-fragen-reihe">
        <div id={id} role="group" aria-label="Fragen" className="ll-fragen-gruppe">
          {fragen.map(({ key, text, zahl, gesperrt }, i) => {
            const grund = gesperrt ?? (zahl === null ? 'nicht geladen' : undefined);
            const isAktiv = key === aktiv;
            // Eine gestellte Frage lässt sich immer wegnehmen, auch wenn ihre Daten fehlen.
            const isGesperrt = grund !== undefined && !isAktiv;
            return (
              <span
                key={key}
                className="ll-fragen-platz"
                data-gesperrt={isGesperrt ? '' : undefined}
                data-weitere={fragen.length > 3 && i > 1 && !isAktiv && !alle ? '' : undefined}
              >
                <button
                  type="button"
                  className="ll-fragen-frage ll-waehlbar"
                  aria-pressed={isAktiv}
                  aria-disabled={isGesperrt ? true : undefined}
                  aria-describedby={grund ? `${id}-${i}` : undefined}
                  onClick={() => {
                    if (!isGesperrt) press(key);
                  }}
                >
                  {isGesperrt && <IconSchloss />}
                  <span>
                    {text}
                    {grund === undefined && zahl !== null && (
                      <>
                        {' '}
                        <strong>{zahlText(zahl)}</strong>
                      </>
                    )}
                  </span>
                </button>
                {grund && <span id={`${id}-${i}`}>{grund}</span>}
              </span>
            );
          })}
        </div>
        {fragen.length > 3 && (
          <span className="ll-fragen-alle">
            <Aufklapper offen={alle} flaeche={id} onUmschalten={() => setAlle(!alle)}>
              {alle ? 'Weniger Fragen' : 'Alle Fragen'}
            </Aufklapper>
          </span>
        )}
        <div className="ll-fragen-suche">
          <Feld {...suche} />
        </div>
      </div>
    </div>
  );
}

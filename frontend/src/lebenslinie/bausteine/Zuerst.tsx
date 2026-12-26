import { useId, useState, type ReactNode } from 'react';
import { zahlText } from '../../anzeige/zahl';
import { Aufklapper } from './Aufklapper';
import './Zuerst.css';

interface ZuerstProps {
  /** Was offen ist, das Dringendste zuerst. */
  zeilen: readonly {
    /** Ein `Stand`. */
    stand: ReactNode;
    text: string;
    /** Uhrzeit, fertig für die Anzeige: „1840“. */
    seit?: string;
    /** Der Ausweg (Regel 13): eine `Taste`. */
    taste: ReactNode;
  }[];
  /** Noch ist nicht alles da: Eine Zeile hält den Platz, damit der Inhalt darunter kaum rückt. */
  laedt?: boolean;
}

/** So viele Zeilen stehen ohne Druck; am Handy und mit Handschuh eine (`Zuerst.css`). */
const HOECHSTENS = 3;

/**
 * Was zu tun ist, über dem Inhalt (Spec 5.2, „Nächster Schritt“). Ohne Offenes fehlt es ganz.
 *
 * Wie viele Zeilen passen, entscheidet das CSS aus Hand und Breite. Darum stehen beide Restzahlen
 * im Baum, sichtbar ist immer eine.
 */
export function Zuerst({ zeilen, laedt = false }: ZuerstProps) {
  const id = useId();
  const [alle, setAlle] = useState(false);
  if (laedt)
    return (
      <section className="ll-zuerst" aria-labelledby={id} aria-busy="true">
        <h3 id={id} className="ll-zuerst-titel">
          Offen —
        </h3>
        <p className="ll-zuerst-laedt">lädt</p>
      </section>
    );
  if (zeilen.length === 0) return null;
  const rest = zeilen.length - HOECHSTENS;

  return (
    <section className="ll-zuerst" aria-labelledby={id} data-alle={alle ? '' : undefined}>
      <h3 id={id} className="ll-zuerst-titel">
        Offen {zahlText(zeilen.length)}
      </h3>
      <ul id={`${id}-liste`} className="ll-zuerst-liste">
        {(alle ? zeilen : zeilen.slice(0, HOECHSTENS)).map((zeile, i) => (
          // Schlüssel ist der Platz: Rückt eine Zeile nach, behält die Taste ihre Sperrzeit, und ein
          // Doppelklick trifft nicht die nächste Sache.
          <li key={i} className="ll-zuerst-zeile">
            <span>{zeile.stand}</span>
            <span className="ll-zuerst-text">
              {zeile.text}
              {zeile.seit && (
                <>
                  {' '}
                  <span className="ll-zuerst-seit">seit {zeile.seit}</span>
                </>
              )}
            </span>
            <span className="ll-zuerst-taste">{zeile.taste}</span>
          </li>
        ))}
      </ul>
      {zeilen.length > 1 && (
        <div className="ll-zuerst-rest" data-nur-eng={rest <= 0 ? '' : undefined}>
          <Aufklapper offen={alle} flaeche={`${id}-liste`} onUmschalten={() => setAlle(!alle)}>
            {alle ? (
              'Weniger zeigen'
            ) : (
              <>
                <span className="ll-zuerst-weit">{zahlText(Math.max(rest, 0))} weitere</span>
                <span className="ll-zuerst-eng">{zahlText(zeilen.length - 1)} weitere</span>
              </>
            )}
          </Aufklapper>
        </div>
      )}
    </section>
  );
}

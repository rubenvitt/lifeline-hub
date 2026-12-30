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
  /**
   * Noch ist nicht alles da. Der Platz ist schon der von drei Zeilen (eng und mit Handschuh von
   * einer); was bekannt ist, steht darin, und die Zahl ist nur ein Mindestwert.
   */
  laedt?: boolean;
  /**
   * Etwas kam nach, während der Inhalt darunter schon stand: Der Platz bleibt, wie er beim Laden war.
   * Erst wenn nichts offen ist, schließt er sich.
   */
  haeltPlatz?: boolean;
  /** Steht rechts in der Zeile der Überschrift, darunter, wo es dafür zu eng ist, am Handy statt ihr. Bleibt auch ohne Offenes stehen. */
  daneben?: ReactNode;
}

/** So viele Zeilen stehen ohne Druck; am Handy, auch quer, und mit Handschuh eine (`Zuerst.css`). */
const HOECHSTENS = 3;

/**
 * Was zu tun ist, über dem Inhalt (Spec 5.2, „Nächster Schritt“). Ohne Offenes fehlt es.
 *
 * Wie viele Zeilen passen, entscheidet das CSS aus Hand und Breite. Darum steht „N weitere“ zweimal
 * im Baum, sichtbar ist immer eines: neben der Überschrift, und wo nur eine Zeile steht, neben deren
 * Taste. So braucht es nie eine eigene Zeile.
 */
export function Zuerst({ zeilen, laedt = false, haeltPlatz = false, daneben }: ZuerstProps) {
  const id = useId();
  const [alle, setAlle] = useState(false);
  const hasOffenes = laedt || zeilen.length > 0;
  if (!hasOffenes && !daneben) return null;
  const rest = zeilen.length - HOECHSTENS;
  const anzahl = zeilen.length === 0 ? '—' : zahlText(zeilen.length);
  const renderRest = (weitere: number) => (
    <Aufklapper offen={alle} flaeche={`${id}-liste`} onUmschalten={() => setAlle(!alle)}>
      {alle ? 'Weniger zeigen' : `${zahlText(weitere)} weitere`}
    </Aufklapper>
  );

  return (
    <section
      className="ll-zuerst"
      aria-labelledby={hasOffenes ? id : undefined}
      aria-busy={laedt || undefined}
      data-alle={alle ? '' : undefined}
      data-platz={laedt || haeltPlatz ? '' : undefined}
    >
      <div className="ll-zuerst-kopf">
        {hasOffenes && (
          <h2 id={id} className="ll-zuerst-titel">
            Offen {laedt && zeilen.length > 0 && 'mind. '}
            {anzahl}
          </h2>
        )}
        {laedt && zeilen.length > 0 && <span className="ll-zuerst-laedt">lädt</span>}
        {rest > 0 && <span className="ll-zuerst-weit">{renderRest(rest)}</span>}
        {daneben && <div className="ll-zuerst-daneben">{daneben}</div>}
      </div>
      {hasOffenes && zeilen.length === 0 && (
        <p className="ll-zuerst-platz ll-zuerst-laedt">
          <span className="ll-zuerst-zeile">lädt</span>
        </p>
      )}
      {zeilen.length > 0 && (
        <div className="ll-zuerst-platz">
          <ul id={`${id}-liste`} className="ll-zuerst-liste">
            {(alle ? zeilen : zeilen.slice(0, HOECHSTENS)).map((zeile, i) => (
              // Schlüssel ist der Platz: Rückt eine Zeile nach, behält die Taste ihre Sperrzeit, und
              // ein Doppelklick trifft nicht die nächste Sache.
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
                <span className="ll-zuerst-taste">
                  {zeile.taste}
                  {i === 0 && zeilen.length > 1 && (
                    <span className="ll-zuerst-eng">{renderRest(zeilen.length - 1)}</span>
                  )}
                  {i === 0 && laedt && daneben && (
                    <span className="ll-zuerst-schmal ll-zuerst-laedt" aria-hidden="true">
                      lädt
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

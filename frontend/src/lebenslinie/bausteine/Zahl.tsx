import { zahlText } from '../../anzeige/zahl';
import { Verweis } from './Verweis';
import './Zahl.css';

interface ZahlProps {
  /** Eine ganze Anzahl, Maße gehören nicht hierher; `null`, wenn sie nicht bekannt ist. */
  wert: number | null;
  /** Was gezählt ist: „Einheiten“. */
  einheit: string;
  /** Wohin sie führt: die Liste ihrer Gezählten (Regel 31). */
  ziel?: string;
  /** Der Nenner: „11 von 19 Einheiten“. */
  von?: number;
}

/** Eine gezählte Zahl mit Einheit. Unbekannt steht als „—“, nie als 0. */
export function Zahl({ wert, einheit, ziel, von }: ZahlProps) {
  const inhalt = (
    <>
      <span className="ll-zahl-wert">
        {wert === null ? (
          <span role="img" aria-label="unbekannt">
            —
          </span>
        ) : (
          zahlText(wert)
        )}
      </span>
      {von !== undefined && ` von ${zahlText(von)}`} {einheit}
    </>
  );
  return (
    <span className="ll-zahl">
      {ziel === undefined ? inhalt : <Verweis ziel={ziel}>{inhalt}</Verweis>}
    </span>
  );
}

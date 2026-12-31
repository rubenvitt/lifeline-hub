import { useId } from 'react';
import { Taste, Verweis } from '../bausteine';
import { AkteTeil } from '../kraefte/AkteTeil';
import '../bausteine/NurVorlesen.css';
import './StellenListe.css';

export interface StellenZeile {
  id: number;
  name: string;
  /** Ihre eigene Ansicht, wenn es eine gibt und sie frei ist. */
  pfad?: string | null;
  /** „Sanitätszug, quittiert 1849“. */
  neben: string;
  /** Was von dort zurückkam, Zeichen für Zeichen. */
  worte?: readonly (string | null | undefined)[];
  /** Fehlt, wo es nicht geht; dann fehlt auch die Taste. */
  onQuittieren?: () => void;
  onUndo?: () => void;
}

/** Wer den Auftrag oder Befehl hat, was jeder tat, und an jedem die Quittung. */
export function StellenListe({
  titel,
  zeilen,
  quittiert,
  gesperrt,
  laeuft,
}: {
  titel: string;
  zeilen: readonly StellenZeile[];
  /** Wie viele quittiert haben; fehlt, wo niemand quittieren soll. */
  quittiert?: number;
  gesperrt?: string;
  laeuft: boolean;
}) {
  const id = useId();
  const nenntZahl = quittiert !== undefined && zeilen.length > 1;
  if (zeilen.length === 0) return null;
  return (
    <AkteTeil titel={titel}>
      {nenntZahl && (
        <p id={id} className="ll-akte-neben">
          {quittiert} von {zeilen.length} quittiert
        </p>
      )}
      <ul className="ll-akte-liste" aria-describedby={nenntZahl ? id : undefined}>
        {zeilen.map(({ id: key, name, pfad, neben, worte = [], onQuittieren, onUndo }) => (
          <li key={key} className="ll-stelle">
            <div className="ll-stelle-wer">
              <span>{pfad ? <Verweis ziel={pfad}>{name}</Verweis> : name}</span>
              {neben && <span className="ll-akte-neben">{neben}</span>}
              {worte.map(
                (wort, i) =>
                  wort?.trim() && (
                    <span key={i} className="ll-akte-wort">
                      {wort}
                    </span>
                  ),
              )}
            </div>
            {onQuittieren ? (
              <Taste gesperrt={gesperrt} laeuft={laeuft} onClick={onQuittieren}>
                Quittung eintragen <span className="ll-nur-vorlesen">für {name}</span>
              </Taste>
            ) : (
              onUndo && (
                <Taste gesperrt={gesperrt} laeuft={laeuft} onClick={onUndo}>
                  Zurücknehmen <span className="ll-nur-vorlesen">der Quittung von {name}</span>
                </Taste>
              )
            )}
          </li>
        ))}
      </ul>
    </AkteTeil>
  );
}

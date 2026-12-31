import { useId, useRef, useState, type ReactNode } from 'react';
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
    /** Warum die Zahl nur ein Mindestwert ist, etwa „Material: keine Freigabe“. */
    unvollstaendig?: string;
    /** Die Daten sind unterwegs: Sie steht schon so groß da wie danach. */
    laedt?: boolean;
  }[];
  /** `key` der gestellten Frage. */
  aktiv: string | null;
  /** `null`: Die gestellte Frage wurde erneut gedrückt und gilt nicht mehr. */
  onFrage: (key: string | null) => void;
  /** Steht hinter den Fragen in ihrer Reihe, etwa was die gestellte weiter eingrenzt. */
  daneben?: ReactNode;
  suche: {
    /** Wonach sie sucht, im leeren Feld: „Einheit, Fahrzeug, Name“. */
    beispiel?: string;
    wert: string;
    onWert: (wert: string) => void;
    /** Enter in der Suche, etwa um den gezeigten Treffer zu öffnen. */
    onUebernehmen?: () => void;
    /** Pfeil runter und hoch in der Suche: zum nächsten oder vorigen Treffer. */
    onPfeil?: (richtung: 1 | -1) => void;
    gesperrt?: string;
    /** Noch gibt es nichts zu durchsuchen. Nur vorgelesen, damit die Leiste so hoch ist wie danach. */
    laedt?: boolean;
    /** Steht neben dem Feld: „3 von 5“. Leer hält es nur den Platz, damit nichts rückt. */
    ergebnis?: string;
  };
}

/**
 * Fragen mit Zahl, ein Druck stellt sie, ein zweiter nimmt sie weg; dazu das Suchfeld. Die Leiste
 * bricht um und rollt nie. In einer schmalen Fläche stehen ab vier Fragen nur die Suche und
 * „Filter“ in einer Reihe, darunter die gestellte (`Fragenleiste.css`). In der Oberfläche heißt sie nie
 * „Fragen“: Das Wort sagt einer Einsatzkraft nicht, dass sie damit eingrenzt.
 */
export function Fragenleiste({
  fragen,
  aktiv,
  onFrage,
  daneben,
  suche: { ergebnis, laedt: isSucheLadend, ...suche },
}: FragenleisteProps) {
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

  const readGrund = ({ laedt, gesperrt, zahl }: (typeof fragen)[number]) =>
    laedt ? 'lädt' : (gesperrt ?? (zahl === null ? 'nicht geladen' : undefined));
  /**
   * Sperrt derselbe Grund mehrere Fragen, steht er sichtbar nur an einer, der gestellten oder der
   * letzten; vorgelesen an jeder.
   */
  const isGrundAnderswo = (grund: string, i: number) => {
    const gleiche = fragen.filter((f) => !f.laedt && readGrund(f) === grund);
    return (gleiche.find((f) => f.key === aktiv) ?? gleiche[gleiche.length - 1]) !== fragen[i];
  };

  // Lädt alles, hält „—“ die Größe; lädt nur eine noch, sagt sie es.
  const ladend = fragen.every((f) => f.laedt) ? '—' : 'lädt';

  return (
    <div className="ll-fragen">
      <div className="ll-fragen-reihe" data-sucht={suche.wert ? '' : undefined}>
        <div id={id} role="group" aria-label="Filter" className="ll-fragen-gruppe">
          {fragen.map((frage, i) => {
            const { key, text, zahl, unvollstaendig, laedt } = frage;
            const grund = readGrund(frage);
            const mindest = grund === undefined && zahl !== null ? unvollstaendig : undefined;
            const isAktiv = key === aktiv;
            // Eine gestellte Frage lässt sich immer wegnehmen, auch wenn ihre Daten fehlen.
            const isGesperrt = grund !== undefined && !isAktiv;
            return (
              <span
                key={key}
                className="ll-fragen-platz"
                data-gesperrt={isGesperrt && !laedt ? '' : undefined}
                data-weitere={fragen.length > 3 && !isAktiv && !alle ? '' : undefined}
              >
                <button
                  type="button"
                  className="ll-fragen-frage ll-waehlbar"
                  aria-pressed={isAktiv}
                  aria-disabled={isGesperrt ? true : undefined}
                  aria-describedby={(grund ?? mindest) ? `${id}-${i}` : undefined}
                  title={mindest}
                  onClick={() => {
                    if (!isGesperrt) press(key);
                  }}
                >
                  {isGesperrt && !laedt && <IconSchloss />}
                  <span>
                    {text}
                    {(laedt || (grund === undefined && zahl !== null)) && (
                      <>
                        {mindest ? ' mind. ' : ' '}
                        <strong className={ladend === '—' ? 'll-fragen-ladend' : undefined}>
                          {laedt || zahl === null ? ladend : zahlText(zahl)}
                        </strong>
                      </>
                    )}
                  </span>
                </button>
                {(grund ?? mindest) && (
                  <span
                    id={`${id}-${i}`}
                    hidden={laedt || grund === undefined || isGrundAnderswo(grund, i)}
                  >
                    {grund ?? mindest}
                  </span>
                )}
              </span>
            );
          })}
          {daneben && <span className="ll-fragen-daneben">{daneben}</span>}
        </div>
        {fragen.length > 3 && (
          <span className="ll-fragen-alle">
            <Aufklapper offen={alle} flaeche={id} onUmschalten={() => setAlle(!alle)}>
              Filter
            </Aufklapper>
          </span>
        )}
        <div className="ll-fragen-suche">
          <Feld
            name="Suche"
            {...suche}
            {...(isSucheLadend && { gesperrt: 'lädt', grundDaneben: true })}
          />
          {ergebnis !== undefined && (
            <span className="ll-fragen-ergebnis" role="status">
              {ergebnis}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

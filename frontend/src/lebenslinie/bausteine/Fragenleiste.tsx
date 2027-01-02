import { useId, useRef, useState, type ReactNode } from 'react';
import { zahlText } from '../../anzeige/zahl';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { useViewport } from '../../components/useViewport';
import { IconSchloss } from '../../icons';
import { useSuchOrt } from '../rahmen/PlatzContext';
import { Umzug } from '../rahmen/Umzug';
import { Aufklapper } from './Aufklapper';
import { Feld } from './Feld';
import { useShowFlaeche } from './useShowFlaeche';
import './Waehlbar.css';
import './Fragenleiste.css';

interface FragenleisteProps {
  fragen: readonly {
    key: string;
    text: string;
    /** Steht statt `text` da und sagt dasselbe, etwa die Marke einer Sichtung. */
    marke?: ReactNode;
    /** Steht auch in einer schmalen Fläche da, wo die übrigen hinter „Filter“ liegen. */
    isImmer?: boolean;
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
 *
 * Quer am Handy steht diese Reihe im Kopf der Seite, ab 768 px samt der gestellten Frage; nur was
 * „Filter“ aufklappt, steht weiter über der Liste. Dreht jemand das Gerät, zieht das Suchfeld um, mit
 * Text, Schreibmarke und Bildschirmtastatur (`rahmen/Umzug.tsx`).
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

  const renderFrage = (frage: (typeof fragen)[number]) => {
    const i = fragen.indexOf(frage);
    const { key, text, marke, isImmer, zahl, unvollstaendig, laedt } = frage;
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
        data-weitere={
          fragen.length > 3 && !isAktiv && !alle && !(isImmer && !isImKopf) ? '' : undefined
        }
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
            {marke ?? text}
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
  };

  const { ort: imKopf, subscribe } = useSuchOrt();
  const [reihe, setReihe] = useState<HTMLElement | null>(null);
  // Am Tablet macht erst die Bildschirmtastatur das Fenster so niedrig: Zöge das Feld dann um, ginge
  // sie zu, das Feld zurück, und sie ginge wieder auf.
  const [isFest, setIsFest] = useState(false);
  const kopf = isFest ? null : imKopf;
  const isImKopf = kopf !== null;
  const viewport = useViewport();
  const gestellte = fragen.find((f) => f.key === aktiv);
  const isFrageImKopf = isImKopf && viewport.abBreite('md') && fragen.length > 3 && !alle;

  useShowFlaeche(id, alle && isImKopf);

  return (
    <div className="ll-fragen" data-im-kopf={isImKopf ? '' : undefined}>
      <div className="ll-fragen-reihe">
        <div id={id} role="group" aria-label="Filter" className="ll-fragen-gruppe">
          {fragen.filter((f) => !isFrageImKopf || f !== gestellte).map(renderFrage)}
          {daneben && !isFrageImKopf && <span className="ll-fragen-daneben">{daneben}</span>}
        </div>
        <div ref={setReihe} className="ll-fragen-ort" />
      </div>
      <Umzug ort={kopf ?? reihe} subscribe={subscribe}>
        <div
          className="ll-fragen-suche"
          data-sucht={suche.wert ? '' : undefined}
          onFocus={() => setIsFest(!isImKopf)}
          onBlur={() => setIsFest(false)}
        >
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
        {fragen.length > 3 && (
          <span className="ll-fragen-alle">
            <Aufklapper offen={alle} flaeche={id} onUmschalten={() => setAlle(!alle)}>
              Filter
            </Aufklapper>
          </span>
        )}
        {isFrageImKopf && gestellte && (
          <span role="group" aria-label="Filter" className="ll-fragen-gestellt">
            {renderFrage(gestellte)}
            {daneben}
          </span>
        )}
      </Umzug>
    </div>
  );
}

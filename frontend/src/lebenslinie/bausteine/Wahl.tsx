import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { IconSchloss } from '../../icons';
import { useBegin, WIRD_GESPEICHERT } from './akteEntwurf';
import { focusTarget } from './focusTarget';
import './Waehlbar.css';
import './Wahl.css';

interface WahlProps<T> {
  /** Steht sichtbar über den Möglichkeiten. */
  name: string;
  /** `null`: noch nichts gewählt. */
  wert: T | null;
  /** Auch ein Druck auf das Gewählte meldet `onWahl`, etwa weil der Speicher anders stehen kann. */
  erneutWaehlbar?: boolean;
  /**
   * In einer Akte ginge mit dieser Wahl nichts verloren: Sie schaltet nur die Ansicht um oder ist
   * mit dem Antippen gespeichert. Sie hält die Akte dann nicht. Kann das Speichern scheitern,
   * gehört sie in eine `Angabe`.
   */
  ohneEntwurf?: boolean;
  /** Was sie bewirkt. Steht vor den Möglichkeiten: Sie gilt schon mit dem Antippen. */
  folge?: string;
  /** `id` eines Satzes neben der Wahl, der zu ihr gehört. */
  hinweis?: string;
  /**
   * Gerade wird gespeichert, was hier gewählt ist: Nichts lässt sich wählen. Sichtbar sagt es die
   * Speichertaste (`laeuftText`), damit nichts rückt; hier nennt es nur das Vorlesen.
   */
  laeuft?: boolean;
  /**
   * `gesperrt` nennt den Grund, sichtbar neben der Möglichkeit, `zusatz` steht in ihrer Taste und
   * gehört nicht zum Namen. Jeder `text` kommt einmal vor.
   */
  optionen: readonly { wert: T; text: string; zusatz?: string; gesperrt?: string }[];
  onWahl: (wert: T) => void;
}

/**
 * Eine Wahl aus wenigen festen Möglichkeiten. Sie gilt mit dem Antippen (Regel 14).
 *
 * Anders als bei einer Radiogruppe des Browsers bewegen die Pfeiltasten nur den Fokus; erst Enter,
 * Leertaste oder ein Druck wählt. Die Gruppe ist ein Halt mit Tab, und zwar am Gewählten.
 */
export function Wahl<T>({
  name,
  wert,
  erneutWaehlbar,
  ohneEntwurf,
  folge,
  hinweis,
  laeuft,
  optionen,
  onWahl,
}: WahlProps<T>) {
  const id = useId();
  const begin = useBegin();
  const riegel = useBestaetigungsRiegel();
  const zuletzt = useRef<{ wert: T } | null>(null);
  const tasten = useRef<(HTMLButtonElement | null)[]>([]);
  /** Wo der Fokus gerade steht; `null`, solange er außerhalb der Gruppe ist. */
  const [fokus, setFokus] = useState<number | null>(null);
  const gewaehlt = optionen.findIndex((o) => o.wert === wert);
  const halt = fokus !== null && fokus < optionen.length ? fokus : Math.max(gewaehlt, 0);

  const choose = (option: WahlProps<T>['optionen'][number]) => {
    if (laeuft || option.gesperrt || (option.wert === wert && !erneutWaehlbar)) return;
    // Der Riegel gilt je Möglichkeit: Ein Fehlgriff lässt sich sofort berichtigen.
    if (zuletzt.current?.wert === option.wert && riegel.gesperrt()) return;
    zuletzt.current = { wert: option.wert };
    riegel.angefragt();
    if (!ohneEntwurf) begin();
    onWahl(option.wert);
  };

  const handleKeyDown = (e: KeyboardEvent, von: number) => {
    // Ein gehaltenes Enter, das den Fokus erst hierher gebracht hat, ist keine Wahl.
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const ziel = focusTarget(e.key, von, optionen.length, { quer: true });
    if (ziel === undefined) return;
    e.preventDefault();
    tasten.current[ziel]?.focus();
  };

  return (
    <div className="ll-wahl">
      <span id={`${id}-name`} className="ll-wahl-name">
        {name}
      </span>
      {folge && (
        <span id={`${id}-folge`} className="ll-wahl-folge">
          {folge}
        </span>
      )}
      <div
        className="ll-wahl-reihe"
        role="radiogroup"
        aria-labelledby={`${id}-name`}
        aria-describedby={[folge && `${id}-folge`, hinweis].filter(Boolean).join(' ') || undefined}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setFokus(null);
        }}
      >
        {optionen.map((option, i) => (
          <span
            key={option.text}
            className="ll-wahl-platz"
            data-gesperrt={option.gesperrt ? '' : undefined}
          >
            <button
              ref={(taste) => {
                tasten.current[i] = taste;
              }}
              type="button"
              role="radio"
              className="ll-wahl-taste ll-waehlbar"
              aria-checked={i === gewaehlt}
              aria-disabled={laeuft || option.gesperrt ? true : undefined}
              aria-labelledby={option.zusatz ? `${id}-text-${i}` : undefined}
              aria-describedby={
                [
                  option.zusatz && `${id}-zusatz-${i}`,
                  option.gesperrt ? `${id}-grund-${i}` : laeuft && `${id}-laeuft`,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              tabIndex={i === halt ? 0 : -1}
              onFocus={() => setFokus(i)}
              onKeyDown={(e) => handleKeyDown(e, i)}
              onClick={() => choose(option)}
            >
              {option.gesperrt && <IconSchloss />}
              {option.zusatz ? (
                <>
                  <span id={`${id}-text-${i}`}>{option.text}</span>
                  <span id={`${id}-zusatz-${i}`} className="ll-wahl-zusatz">
                    {option.zusatz}
                  </span>
                </>
              ) : (
                option.text
              )}
            </button>
            {option.gesperrt && <span id={`${id}-grund-${i}`}>{option.gesperrt}</span>}
          </span>
        ))}
      </div>
      {laeuft && (
        <span id={`${id}-laeuft`} hidden>
          {WIRD_GESPEICHERT}
        </span>
      )}
    </div>
  );
}

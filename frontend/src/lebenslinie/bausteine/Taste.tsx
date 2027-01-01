import { use, useId, type ReactNode, type Ref } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { IconSchloss } from '../../icons';
import { TastenRuheContext } from './tastenRuhe';
import './Taste.css';

interface TasteProps {
  /** Für den Fokus. */
  ref?: Ref<HTMLButtonElement>;
  /** Blau gefüllt. Höchstens eine zur Zeit (Regel 8), dafür sorgt auch {@link TastenRuheContext}. */
  haupt?: boolean;
  /** Der Grund der Sperre, sichtbar neben der Taste. */
  gesperrt?: string;
  /** Der Druck ist unterwegs: Breite und Beschriftung bleiben, weitere Drücke zählen nicht. */
  laeuft?: boolean;
  /**
   * Was statt der Beschriftung dasteht, solange es läuft, etwa „Wird gespeichert“. Der Platz dafür
   * ist immer frei gehalten: Die Taste ist so groß wie der längere der beiden Texte und wächst nicht.
   */
  laeuftText?: string;
  /** Der längste Text, den sie je nach Eingabe annimmt. Sie ist gleich so groß und wächst nie. */
  platzText?: string;
  /** Tastenkürzel wie „N“ oder „Strg+Enter“. Nur die Anzeige; hören muss, wer die Taste setzt. */
  kuerzel?: string;
  /** Das Kürzel steht im Tooltip statt an der Taste: für Reihen, in denen es die Breite kostete. */
  isKuerzelImTipp?: boolean;
  /**
   * Jeder Druck zählt, auch ein schneller zweiter; ein gehaltenes Enter bleibt einer. Nur für Stufen,
   * die ein Gegendruck zurücknimmt.
   */
  wiederholbar?: boolean;
  /** Klappt sie darunter etwas auf? Dann, ob es offen ist. */
  isAufgeklappt?: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** Schreibweise der Oberfläche → `aria-keyshortcuts`. */
const ARIA_TASTEN: Readonly<Record<string, string>> = {
  Strg: 'Control',
  Umschalt: 'Shift',
  Esc: 'Escape',
};

const ariaKuerzel = (kuerzel: string): string =>
  kuerzel
    .split('+')
    .map((taste) => ARIA_TASTEN[taste] ?? taste)
    .join('+');

/**
 * Taste: Verb, Ding, wenn nötig Ziel („R-009 auf SK I sichten“).
 *
 * Gesperrt und laufend bleibt sie derselbe Knopf mit `aria-disabled` statt `disabled`: So ist sie
 * mit Tab erreichbar und verliert den Fokus nicht. Gegen Doppelklick und gehaltenes Enter steht der
 * Riegel aus `components/`: Nach jedem Druck nimmt die Taste 400 ms nichts an. `wiederholbar` lässt
 * nur diese Zeit aus.
 */
export function Taste({
  ref,
  haupt,
  gesperrt,
  laeuft,
  laeuftText,
  platzText,
  kuerzel,
  isKuerzelImTipp,
  wiederholbar,
  isAufgeklappt,
  onClick,
  children,
}: TasteProps) {
  const grundId = useId();
  const riegel = useBestaetigungsRiegel();
  const isBlau = haupt && !use(TastenRuheContext);
  const zustand = gesperrt ? 'gesperrt' : laeuft ? 'laeuft' : undefined;

  const press = () => {
    if (zustand || (!wiederholbar && riegel.gesperrt())) return;
    riegel.angefragt();
    onClick();
  };

  return (
    <span className="ll-taste-platz" data-zustand={zustand}>
      <button
        ref={ref}
        type="button"
        className={isBlau ? 'll-taste ll-taste-haupt' : 'll-taste'}
        aria-disabled={zustand ? true : undefined}
        aria-expanded={isAufgeklappt}
        aria-busy={zustand === 'laeuft' ? true : undefined}
        aria-describedby={gesperrt ? grundId : undefined}
        aria-description={zustand === 'laeuft' ? (laeuftText ?? 'läuft') : undefined}
        aria-keyshortcuts={kuerzel && !gesperrt ? ariaKuerzel(kuerzel) : undefined}
        title={kuerzel && isKuerzelImTipp && !gesperrt ? `Kürzel ${kuerzel}` : undefined}
        onKeyDown={(e) => {
          // Der Browser macht sonst aus jeder Wiederholung eines gehaltenen Enter einen Druck.
          if (e.key === 'Enter' && e.repeat) e.preventDefault();
        }}
        onClick={press}
      >
        {gesperrt && <IconSchloss />}
        {laeuftText || platzText ? (
          <span className="ll-taste-texte">
            <span className="ll-taste-text">{children}</span>
            <span className="ll-taste-laeufttext" aria-hidden="true">
              {laeuftText}
            </span>
            {platzText && (
              <span className="ll-taste-platztext" aria-hidden="true">
                {platzText}
              </span>
            )}
          </span>
        ) : (
          children
        )}
        {kuerzel && !isKuerzelImTipp && !gesperrt && (
          <kbd className="ll-taste-kuerzel" aria-hidden="true">
            {kuerzel}
          </kbd>
        )}
      </button>
      {gesperrt && (
        <span id={grundId} className="ll-taste-grund">
          {gesperrt}
        </span>
      )}
    </span>
  );
}

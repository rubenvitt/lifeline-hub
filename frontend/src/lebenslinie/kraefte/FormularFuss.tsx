import { useRef, type ReactNode, type RefObject } from 'react';
import { Taste } from '../bausteine';

/** So viele Zeichen passen am schmalsten Schirm in eine Zeile neben dem Rand. */
const EINE_ZEILE = 34;
/** Mehr als zwei Zeilen hat die Folge im Fuß nie: Sonst nähme er dem Formular mehr als ein Drittel. */
export const ZWEI_ZEILEN = 72;

interface FormularMeldungProps {
  /** Der Server hat abgelehnt, mit seinem ganzen Grund. */
  ablehnung?: ReactNode;
  /** Anders als eben, ohne dass es jemand hier geändert hat. */
  hinweis?: ReactNode;
}

/** Steht zuoberst im Formular, ungekürzt. Im Fuß nennt es eine Zeile, „Ansehen“ führt hierher. */
export function FormularMeldung({ ablehnung, hinweis }: FormularMeldungProps) {
  return (
    <>
      {ablehnung && (
        <p className="ll-akte-satz ll-akte-ablehnung" role="alert" tabIndex={-1} data-meldung="">
          {ablehnung}
        </p>
      )}
      {hinweis && (
        <p className="ll-akte-satz" role="status" tabIndex={-1} data-meldung="">
          {hinweis}
        </p>
      )}
    </>
  );
}

/** „Nicht eingetragen: Zeit liegt in der Zukunft“ in einer Zeile, notfalls nur sein Anfang vor dem Grund. */
export const kurzText = (text: string): string =>
  text.length <= EINE_ZEILE ? text : text.split(':', 1)[0];

interface FormularFussProps {
  /** Umschließt die Felder und `FormularMeldung`. */
  flaeche: RefObject<HTMLElement | null>;
  /** Was im Weg steht, in einer Zeile. Sie geht vor `folge`. */
  meldung?: string | null;
  /** Was der Druck auf die Haupttaste bewirkt. */
  folge?: string | null;
  /** Mehr Folgen, als im Fuß Platz haben, stehen im Formular: „Ansehen“ führt hin. */
  hatMehrFolgen?: boolean;
  /** Die Haupttaste. */
  children: ReactNode;
}

/**
 * Der Fuß eines Formulars: eine Meldung oder die Folge, darunter die Haupttaste. Gründe stehen an ihrer
 * Stelle im Formular; „Ansehen“ geht sie der Reihe nach durch, zuletzt den Satz des Servers.
 */
export function FormularFuss({
  flaeche,
  meldung,
  folge,
  hatMehrFolgen = false,
  children,
}: FormularFussProps) {
  const zuletzt = useRef<Element | null>(null);
  const showNaechstes = () => {
    const alle = (auswahl: string) => [
      ...(flaeche.current?.querySelectorAll<HTMLElement>(auswahl) ?? []),
    ];
    const stellen = meldung
      ? [...alle('[aria-invalid="true"], [data-fehler]'), ...alle('[data-meldung]')]
      : alle('[data-folgen]');
    // Kommt die zuletzt gezeigte nicht mehr vor, ist es wieder die erste.
    const ziel = stellen[(stellen.indexOf(zuletzt.current as HTMLElement) + 1) % stellen.length];
    if (!ziel) return;
    zuletzt.current = ziel;
    for (let k = ziel.closest('details'); k; k = k.parentElement?.closest('details') ?? null)
      k.open = true;
    ziel.focus({ preventScroll: true });
    ziel.scrollIntoView?.({ block: 'center' });
  };
  return (
    <>
      {(meldung || folge) && (
        <p className={`ll-akte-folge${meldung ? ' ll-akte-ablehnung' : ''}`}>{meldung ?? folge}</p>
      )}
      {children}
      {(meldung || hatMehrFolgen) && (
        <span className="ll-akte-ansehen">
          <Taste wiederholbar onClick={showNaechstes}>
            Ansehen
          </Taste>
        </span>
      )}
    </>
  );
}

import { use, useRef, type ReactNode, type RefObject } from 'react';
import { Taste } from '../bausteine';
import { PlatzLageContext } from '../bausteine/platzLage';
import { useUmstaende } from '../rahmen/useUmstaende';
import { AkteTeil } from './AkteTeil';
import { ENDGUELTIG } from './zuordnen';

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

/**
 * „Nicht eingetragen: Zeit liegt in der Zukunft“ in einer Zeile, notfalls nur sein Anfang vor dem Grund.
 * Ohne Antwort gibt es kein „Nicht …“ davor (LLH-2740): Dann bleibt der Anfang vor dem Gedankenstrich,
 * „Keine Antwort“ oder „RK 1: Keine Antwort“.
 */
export const kurzText = (text: string): string => {
  if (text.length <= EINE_ZEILE) return text;
  const vorStrich = text.split(' — ', 1)[0];
  return vorStrich.length <= EINE_ZEILE ? vorStrich : vorStrich.split(':', 1)[0];
};

/** Am Handy und mit Handschuh trägt der Fuß neben den Tasten nur zwei Zeilen Text. */
export function useIsFussKnapp(): boolean {
  const { isHandy = false } = use(PlatzLageContext);
  const { hand } = useUmstaende();
  return isHandy || hand === 'handschuh';
}

/**
 * Alle Folgen als Teil des Formulars, solange der Fuß sie kürzt; „Ansehen“ führt zuletzt hierher. Steht
 * am Ende der Felder, damit es keines verschiebt.
 */
export function FormularFolgen({ titel, saetze }: { titel: string; saetze: readonly string[] }) {
  return (
    <div tabIndex={-1} data-folgen="">
      <AkteTeil titel={titel}>
        {saetze.map((satz) => (
          <p key={satz} className="ll-akte-satz">
            {satz}
          </p>
        ))}
      </AkteTeil>
    </div>
  );
}

interface FormularFussProps {
  /** Umschließt die Felder und `FormularMeldung`. */
  flaeche: RefObject<HTMLElement | null>;
  /** Was im Weg steht oder anders ist als erwartet, in einer Zeile. */
  meldung?: string | null;
  /**
   * Was der Druck auf die Haupttaste bewirkt, zuletzt `ENDGUELTIG`. Fehlt nur, solange sie nicht senden
   * kann. Neben einer Meldung kürzt der Fuß sie, wo er knapp ist (`useIsFussKnapp`): Dann gehört sie mit
   * `FormularFolgen` ins Formular.
   */
  folge: string | null;
  /** Mehr Folgen, als im Fuß Platz haben, stehen im Formular: „Ansehen“ führt hin. */
  hatMehrFolgen?: boolean;
  /** Die Folge steht ganz im Formular (`FormularFolgen`), im Fuß nur ihr Ende `ENDGUELTIG`. */
  isFolgeImFormular?: boolean;
  /** Die Haupttaste. */
  children: ReactNode;
}

/**
 * Der Fuß eines Formulars: eine Zeile Meldung, die Folge, darunter die Haupttaste. Die Meldung verdrängt
 * die Folge nie, denn die Taste sendet auch neben ihr: Wo der Platz knapp ist, bleibt „Lässt sich nicht
 * zurücknehmen“. Gründe stehen an ihrer Stelle im Formular; „Ansehen“ geht sie der Reihe nach durch, dann
 * den Satz des Servers und zuletzt die Folgen.
 */
export function FormularFuss({
  flaeche,
  meldung,
  folge,
  hatMehrFolgen = false,
  isFolgeImFormular = false,
  children,
}: FormularFussProps) {
  const isKnapp = useIsFussKnapp();
  const { isHandy = false } = use(PlatzLageContext);
  const zuletzt = useRef<Element | null>(null);
  const showNaechstes = () => {
    const alle = (auswahl: string) => [
      ...(flaeche.current?.querySelectorAll<HTMLElement>(auswahl) ?? []),
    ];
    const stellen = [
      ...(meldung
        ? [...alle('[aria-invalid="true"], [data-fehler]'), ...alle('[data-meldung]')]
        : []),
      ...alle('[data-folgen]'),
    ];
    // Kommt die zuletzt gezeigte nicht mehr vor, ist es wieder die erste.
    const ziel = stellen[(stellen.indexOf(zuletzt.current as HTMLElement) + 1) % stellen.length];
    if (!ziel) return;
    zuletzt.current = ziel;
    for (let k = ziel.closest('details'); k; k = k.parentElement?.closest('details') ?? null)
      k.open = true;
    ziel.focus({ preventScroll: true });
    ziel.scrollIntoView?.({ block: 'center' });
  };
  const isGekuerzt = (isKnapp && !!meldung) || isFolgeImFormular;
  return (
    <>
      {(meldung || folge) && (
        <div className="ll-akte-folge">
          {meldung && <p className="ll-akte-ablehnung">{meldung}</p>}
          {folge && (
            <p className={isGekuerzt ? undefined : 'll-akte-folge-ganz'}>
              {isGekuerzt ? ENDGUELTIG : folge}
            </p>
          )}
          {/* Quer über der Bildschirmtastatur an Stelle der ganzen (`Akte.css`). */}
          {folge && isHandy && !isGekuerzt && <p className="ll-akte-folge-kurz">{ENDGUELTIG}</p>}
        </div>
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

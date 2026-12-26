import {
  use,
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { letzterAusloeser } from './ausloeser';
import { PlatzLageContext } from './platzLage';
import { Taste } from './Taste';
import './Akte.css';

interface AkteProps {
  titel: string;
  /** Zeile unter dem Titel: Abschnitt, Stärke, Stand. */
  kopf: ReactNode;
  /** Fehlt es, schließt die `Seite`, in deren Platz die Akte steht. */
  onSchliessen?: () => void;
  /** Was die Taste oben sagt, wenn `onSchliessen` nicht die Akte schließt: „Abbrechen“. */
  schliessenText?: string;
  children: ReactNode;
  /** Die Tasten unten, die Haupttaste zuerst; `null` ohne Fuß. */
  fuss: ReactNode;
  /** Wohin der Fokus zurückkehrt, wenn es nicht das zuletzt Gedrückte ist. */
  ausloeser?: RefObject<HTMLElement | null>;
}

/**
 * Ein Ding ganz, als Fläche im Seitenplatz, kein Fenster: Die Seite daneben bleibt bedienbar.
 *
 * An Stelle des Inhalts heißt ihre Taste „‹ zurück“ und steht vorn.
 *
 * Beim Öffnen geht der Fokus hinein, Esc oder „Schließen“ bringt ihn zum Auslöser zurück. Für ein
 * anderes Ding braucht die Akte einen anderen `key`, sonst gilt der alte Auslöser weiter. Was in ihr
 * Esc selbst braucht, hält das Ereignis an.
 */
export function Akte({
  titel,
  kopf,
  onSchliessen,
  schliessenText,
  children,
  fuss,
  ausloeser,
}: AkteProps) {
  const id = useId();
  const flaeche = useRef<HTMLElement>(null);
  const ziel = useRef<Element | null>(null);
  const lage = use(PlatzLageContext);
  const close = onSchliessen ?? lage.onSchliessen;

  useEffect(() => {
    const akte = flaeche.current!;
    // Läuft der Effekt ein zweites Mal (StrictMode), steht der Fokus schon in der Akte.
    if (!akte.contains(document.activeElement))
      ziel.current = ausloeser?.current ?? (lage.isOhneAusloeser ? null : letzterAusloeser());
    if (!lage.isHinten) akte.focus({ preventScroll: true });
    return () => {
      // Der Fokus ging mit der Akte verloren oder steht noch in ihr, wenn die `Seite` sie nur
      // verbirgt. Steht er woanders, arbeitet dort jemand.
      const aktiv = document.activeElement;
      if ((aktiv === document.body || akte.contains(aktiv)) && ziel.current instanceof HTMLElement)
        // Ohne zu rollen: Der Auslöser klebt oder steht, wo ihn der Finger verlassen hat.
        ziel.current.focus({ preventScroll: true });
    };
    // Nur beim Öffnen: Ein anderes Ding hat einen anderen `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return;
    // React reicht auch Tasten aus Fenstern herauf, die in der Akte aufgingen. Die gehören ihnen.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if (!close) return;
    e.preventDefault();
    close();
  };

  return (
    <aside
      ref={flaeche}
      className="ll-akte"
      aria-labelledby={id}
      tabIndex={-1}
      onKeyDown={handleEscape}
    >
      <header className="ll-akte-kopf" data-statt={lage.isStatt ? '' : undefined}>
        <div className="ll-akte-name">
          <h3 id={id} className="ll-akte-titel">
            {titel}
          </h3>
          {kopf}
        </div>
        {close && (
          <Taste onClick={close}>
            {schliessenText ??
              (lage.isStatt ? (
                <>
                  <span aria-hidden="true">‹</span> zurück
                </>
              ) : (
                'Schließen'
              ))}
          </Taste>
        )}
      </header>
      <div className="ll-akte-inhalt">{children}</div>
      {fuss && <footer className="ll-akte-fuss">{fuss}</footer>}
    </aside>
  );
}

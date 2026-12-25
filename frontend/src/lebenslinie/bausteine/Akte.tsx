import {
  useEffect,
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { letzterAusloeser } from './ausloeser';
import { Taste } from './Taste';
import './Akte.css';

interface AkteProps {
  titel: string;
  /** Zeile unter dem Titel: Abschnitt, Stärke, Stand. */
  kopf: ReactNode;
  onSchliessen: () => void;
  children: ReactNode;
  /** Die Tasten unten, die Haupttaste zuerst; `null` ohne Fuß. */
  fuss: ReactNode;
  /** Wohin der Fokus zurückkehrt, wenn es nicht das zuletzt Gedrückte ist. */
  ausloeser?: RefObject<HTMLElement | null>;
}

/**
 * Ein Ding ganz, als Fläche im Seitenplatz, kein Fenster: Die Seite daneben bleibt bedienbar.
 *
 * Beim Öffnen geht der Fokus hinein, Esc oder „Schließen“ bringt ihn zum Auslöser zurück. Für ein
 * anderes Ding braucht die Akte einen anderen `key`, sonst gilt der alte Auslöser weiter. Was in ihr
 * Esc selbst braucht, hält das Ereignis an.
 */
export function Akte({ titel, kopf, onSchliessen, children, fuss, ausloeser }: AkteProps) {
  const id = useId();
  const flaeche = useRef<HTMLElement>(null);
  const ziel = useRef<Element | null>(null);

  useEffect(() => {
    // Läuft der Effekt ein zweites Mal (StrictMode), steht der Fokus schon in der Akte.
    if (!flaeche.current?.contains(document.activeElement))
      ziel.current = ausloeser?.current ?? letzterAusloeser();
    flaeche.current?.focus();
    return () => {
      // Der Fokus ging mit der Akte verloren. Steht er woanders, arbeitet dort jemand.
      if (document.activeElement === document.body && ziel.current instanceof HTMLElement)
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
    e.preventDefault();
    onSchliessen();
  };

  return (
    <aside
      ref={flaeche}
      className="ll-akte"
      aria-labelledby={id}
      tabIndex={-1}
      onKeyDown={handleEscape}
    >
      <header className="ll-akte-kopf">
        <div className="ll-akte-name">
          <h3 id={id} className="ll-akte-titel">
            {titel}
          </h3>
          {kopf}
        </div>
        <Taste onClick={onSchliessen}>Schließen</Taste>
      </header>
      <div className="ll-akte-inhalt">{children}</div>
      {fuss && <footer className="ll-akte-fuss">{fuss}</footer>}
    </aside>
  );
}

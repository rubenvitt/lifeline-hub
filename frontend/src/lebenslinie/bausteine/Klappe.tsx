import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { zahlText } from '../../anzeige/zahl';
import { IconChevronRechts } from '../../icons';
import './Klappe.css';

interface KlappeProps {
  titel: string;
  /** Wie viel darin steht. */
  zahl?: number;
  /** Was zugeklappt noch zu wissen ist, etwa „2 übernommen“. */
  zusatz?: string;
  /**
   * Steht sie beim ersten Zeigen offen? Ein späteres `true` öffnet sie, etwa aus einem Verweis. Zu geht
   * sie nur von Hand: Endet der Verweis, stünde sonst der Fokus in etwas Verborgenem.
   */
  offen?: boolean;
  /**
   * Ein Auftrag: Jedes neue Objekt stellt sie einmal so, auch gegen die Hand, danach gilt wieder die
   * Hand. Geht sie damit zu, steht der Fokus an ihrem Kopf, denn worin er stand, ist jetzt verborgen.
   */
  stelle?: { offen: boolean };
  /** Kurzer Name, unter dem ein Sprung sie findet (`data-teil`). */
  teil?: string;
  /** Bleibt auch zugeklappt im Baum, damit Angefangenes erhalten bleibt. */
  children: ReactNode;
}

/** Ein Teil, der an Ort und Stelle aufklappt. */
export function Klappe({
  titel,
  zahl,
  zusatz,
  offen = false,
  stelle,
  teil,
  children,
}: KlappeProps) {
  const kopf = useRef<HTMLElement>(null);
  const [isOffen, setIsOffen] = useState(stelle?.offen ?? offen);
  const [vorher, setVorher] = useState({ offen, stelle });
  if (offen !== vorher.offen || stelle !== vorher.stelle) {
    setVorher({ offen, stelle });
    if (stelle && stelle !== vorher.stelle) setIsOffen(stelle.offen);
    else if (offen && !vorher.offen) setIsOffen(true);
  }
  /** Womit sie entstanden ist, gilt als erledigt: Sonst holte ein alter Auftrag den Fokus zu ihr. */
  const erledigt = useRef(stelle);
  useLayoutEffect(() => {
    if (stelle === erledigt.current) return;
    erledigt.current = stelle;
    if (stelle?.offen === false) kopf.current?.focus();
  }, [stelle]);
  return (
    <details
      className="ll-klappe"
      data-teil={teil}
      open={isOffen}
      onToggle={(e) => setIsOffen(e.currentTarget.open)}
    >
      <summary
        ref={kopf}
        className="ll-klappe-kopf"
        onKeyDown={(e) => {
          // Das Enter, das sie eben zugeklappt hat, öffnete sie gehalten gleich wieder.
          if (e.key === 'Enter' && e.repeat) e.preventDefault();
        }}
      >
        <IconChevronRechts />
        <span>
          {titel}
          {zahl !== undefined && <span className="ll-klappe-zahl"> {zahlText(zahl)}</span>}
          {zusatz && <span className="ll-klappe-zahl">, {zusatz}</span>}
        </span>
      </summary>
      <div className="ll-klappe-inhalt">{children}</div>
    </details>
  );
}

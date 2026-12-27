import { useState, type ReactNode } from 'react';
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
  /** Kurzer Name, unter dem ein Sprung sie findet (`data-teil`). */
  teil?: string;
  /** Bleibt auch zugeklappt im Baum, damit Angefangenes erhalten bleibt. */
  children: ReactNode;
}

/** Ein Teil, der an Ort und Stelle aufklappt. */
export function Klappe({ titel, zahl, zusatz, offen = false, teil, children }: KlappeProps) {
  const [isOffen, setIsOffen] = useState(offen);
  const [vorher, setVorher] = useState(offen);
  if (offen !== vorher) {
    setVorher(offen);
    if (offen) setIsOffen(true);
  }
  return (
    <details
      className="ll-klappe"
      data-teil={teil}
      open={isOffen}
      onToggle={(e) => setIsOffen(e.currentTarget.open)}
    >
      <summary className="ll-klappe-kopf">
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

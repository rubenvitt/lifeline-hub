import { useId, type ReactNode } from 'react';
import './Tafel.css';

interface TafelProps {
  spalten: readonly {
    key: string;
    titel: string;
    /** Was die Spalte zusammen hat: „1/1/6//8“; unbekannt „—“. */
    summe: string;
    /** Ein Wort zur Lage dort: „angespannt“. */
    lage?: string;
    /** Schrumpft auf den Kopf und bleibt Ziel beim Verschieben. */
    leer: boolean;
    /** Ziel eines Links, der zu dieser Spalte rollt. */
    id?: string;
  }[];
  /** Der Inhalt einer Spalte, auch einer leeren. */
  block: (key: string) => ReactNode;
}

/**
 * Wer wo ist, in Spalten. Passen nicht alle, rollt nur diese Fläche quer, nie die Seite (Regel 26).
 * In einer schmalen Fläche stehen die Spalten untereinander.
 */
export function Tafel({ spalten, block }: TafelProps) {
  const tafelId = useId();
  return (
    <div className="ll-tafel">
      <div className="ll-tafel-flaeche">
        {spalten.map(({ key, titel, summe, lage, leer, id }) => (
          <section
            key={key}
            id={id}
            className="ll-tafel-spalte"
            aria-labelledby={`${tafelId}-${key}`}
            data-leer={leer ? '' : undefined}
          >
            <header className="ll-tafel-kopf">
              <h3 id={`${tafelId}-${key}`} className="ll-tafel-titel">
                {titel}
              </h3>
              <span className="ll-tafel-summe">{summe}</span>
              {lage && <span className="ll-tafel-lage">{lage}</span>}
            </header>
            {block(key)}
          </section>
        ))}
      </div>
    </div>
  );
}

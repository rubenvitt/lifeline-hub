import { useLayoutEffect, useRef } from 'react';
import { showInBlatt } from './showInBlatt';
import type { useSchreibMenue } from './useSchreibMenue';

export const punktId = (id: string, nr: number): string => `${id}-${nr}`;

/** Die Liste zu „/“ und „@“. Der Fokus bleibt im Text; ihn führt `aria-activedescendant`. */
export function SchreibMenue({
  id,
  menue,
}: {
  id: string;
  menue: ReturnType<typeof useSchreibMenue>;
}) {
  const liste = useRef<HTMLDivElement>(null);
  const { gruppen, aktiv, choose } = menue;
  const zahl = gruppen.reduce((summe, g) => summe + g.punkte.length, 0);
  useLayoutEffect(() => {
    if (liste.current) showInBlatt(liste.current);
  }, [zahl]);
  // Rollt nur die Liste, nie die Seite dahinter.
  useLayoutEffect(() => {
    const punkt = liste.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!liste.current || !punkt) return;
    const sicht = liste.current.getBoundingClientRect();
    const { top, bottom } = punkt.getBoundingClientRect();
    if (top < sicht.top) liste.current.scrollTop -= sicht.top - top;
    else if (bottom > sicht.bottom) liste.current.scrollTop += bottom - sicht.bottom;
  }, [aktiv]);
  return (
    <div
      ref={liste}
      id={id}
      role="listbox"
      aria-label="Vorschläge"
      className="ll-schreibliste ll-schreibmenue"
      // Der Druck nimmt dem Text den Fokus nicht, sonst wäre die Liste weg, bevor er zählt.
      onMouseDown={(e) => e.preventDefault()}
    >
      {gruppen.length === 0 && <span className="ll-schreibliste-leer">Kein Treffer</span>}
      {gruppen.map(({ name, punkte }) => (
        <div key={name} role="group" aria-label={name}>
          <span aria-hidden="true" className="ll-schreibliste-name">
            {name}
          </span>
          {punkte.map((p) => (
            <div
              key={p.key}
              id={punktId(id, p.nr)}
              role="option"
              aria-selected={p.nr === aktiv}
              className="ll-punkt"
              onClick={() => choose(p)}
            >
              <span className="ll-punkt-text">
                {p.label}
                {(p.hinweis || p.gesetzt) && (
                  <span className="ll-schreibdazu-satz"> {p.hinweis ?? 'gesetzt'}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

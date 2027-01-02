import { useRef, useState, type KeyboardEvent, type Ref } from 'react';
import type { Sichtungskategorie } from '../../api/types';
import { IconHaken } from '../../icons';
import { SK_REIHE } from '../../personen/personMeta';
import { focusTarget } from '../bausteine/focusTarget';
import { sichtungKurz, sichtungWort } from '../bausteine/sichtungText';
import './SichtungFlaechen.css';

interface SichtungFlaechenProps {
  /** Die Gruppe: Hier beginnt der Fokus, damit ein blinder Druck auf Enter oder Leertaste nichts wählt. */
  ref?: Ref<HTMLDivElement>;
  /** `null`: noch nichts gewählt. Was eingetragen ist, steht daneben, nie als Vorwahl. */
  wert: Sichtungskategorie | null;
  onWahl: (neu: Sichtungskategorie) => void;
  /** Gerade geht nichts: Es läuft ein Schritt, oder der Grund der Sperre steht an der Taste. */
  isFest: boolean;
}

/**
 * Die sechs Kategorien als Flächen in der festen Farbe, mit Ziffer und Wort. Ein Druck wählt nur, gesendet
 * wird mit der Taste unten. Pfeile bewegen den Fokus; die Gruppe ist ein Halt mit Tab.
 *
 * Eine Wahl meldet sich der Akte nicht als Eingabe (`useBegin`): Sie gilt bis zum Schließen und kommt
 * nicht wieder, sonst stünde beim nächsten Öffnen eine Kategorie da, die niemand mehr meint.
 */
export function SichtungFlaechen({ ref, wert, onWahl, isFest }: SichtungFlaechenProps) {
  const tasten = useRef<(HTMLButtonElement | null)[]>([]);
  const [fokus, setFokus] = useState<number | null>(null);
  const halt = fokus ?? Math.max(wert ? SK_REIHE.indexOf(wert) : 0, 0);

  const handleKeyDown = (e: KeyboardEvent, von: number) => {
    // Ein gehaltenes Enter, das den Fokus erst hierher gebracht hat, ist keine Wahl.
    if (e.key === 'Enter' && e.repeat) e.preventDefault();
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const ziel = focusTarget(e.key, von, SK_REIHE.length, { quer: true });
    if (ziel === undefined) return;
    e.preventDefault();
    tasten.current[ziel]?.focus();
  };

  return (
    <div
      ref={ref}
      className="ll-sichtung-flaechen"
      role="radiogroup"
      aria-label="Sichtung wählen"
      tabIndex={-1}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFokus(null);
      }}
    >
      {SK_REIHE.map((k, i) => {
        const wort = sichtungWort(k);
        return (
          <button
            key={k}
            ref={(taste) => {
              tasten.current[i] = taste;
            }}
            type="button"
            role="radio"
            className="ll-sichtung-flaeche"
            data-sk={k}
            aria-label={[sichtungKurz(k), wort].filter(Boolean).join(', ')}
            aria-checked={k === wert}
            aria-disabled={isFest ? true : undefined}
            tabIndex={i === halt ? 0 : -1}
            onFocus={() => setFokus(i)}
            onKeyDown={(e) => handleKeyDown(e, i)}
            onClick={() => {
              if (!isFest) onWahl(k);
            }}
          >
            {k === wert && (
              <span className="ll-sichtung-gewaehlt">
                <IconHaken />
              </span>
            )}
            <span className="ll-sichtung-kurz">{sichtungKurz(k)}</span>
            {wort && <span>{wort}</span>}
          </button>
        );
      })}
    </div>
  );
}

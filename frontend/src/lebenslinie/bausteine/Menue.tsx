import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { IconSchloss } from '../../icons';
import { useDaneben } from './useDaneben';
import './Taste.css';
import './Menue.css';

interface MenueProps {
  /** Seltenes, nie der einzige Weg zu etwas Eiligem. `gesperrt` nennt den Grund am Punkt. */
  punkte: readonly { text: string; onWahl: () => void; gesperrt?: string }[];
}

/** Wohin eine Taste im offenen Menü führt; `undefined` für jede andere Taste. */
function focusTarget(taste: string, von: number, texte: readonly string[]): number | undefined {
  const anzahl = texte.length;
  switch (taste) {
    case 'ArrowDown':
      return (von + 1) % anzahl;
    case 'ArrowUp':
      return (von - 1 + anzahl) % anzahl;
    case 'Home':
      return 0;
    case 'End':
      return anzahl - 1;
  }
  if (taste.length !== 1 || taste === ' ') return undefined;
  // Ein Buchstabe springt zum nächsten Punkt, der damit beginnt.
  return texte
    .map((_, i) => (von + 1 + i) % anzahl)
    .find((i) => texte[i].toLowerCase().startsWith(taste.toLowerCase()));
}

/** „Mehr“: ein Menü nach dem WAI-ARIA-Muster „Menu Button“. */
export function Menue({ punkte }: MenueProps) {
  const id = useId();
  const huelle = useRef<HTMLSpanElement>(null);
  const ausloeser = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLDivElement>(null);
  const riegel = useBestaetigungsRiegel();
  /** Der Punkt mit dem Fokus; `null`, solange das Menü zu ist. */
  const [fokus, setFokus] = useState<number | null>(null);
  const offen = fokus !== null;

  const focusPunkt = (punkt: number) =>
    (liste.current?.children[punkt] as HTMLElement | undefined)?.focus();

  useLayoutEffect(() => {
    if (fokus !== null) focusPunkt(fokus);
  }, [fokus]);

  // Zur Seite mit Platz: Das Menü soll weder rechts noch unten aus dem Bild ragen.
  useLayoutEffect(() => {
    const flaeche = liste.current;
    if (!offen || !flaeche) return;
    const { right, bottom } = flaeche.getBoundingClientRect();
    flaeche.toggleAttribute('data-rechts', right > document.documentElement.clientWidth);
    flaeche.toggleAttribute('data-oben', bottom > document.documentElement.clientHeight);
  }, [offen]);

  const open = (punkt: number) => {
    riegel.angefragt();
    setFokus(punkt);
  };

  const close = () => {
    ausloeser.current?.focus();
    setFokus(null);
  };

  const choose = ({ gesperrt, onWahl }: MenueProps['punkte'][number]) => {
    // Der zweite Klick eines Doppelklicks und ein gehaltenes Enter öffnen nur.
    if (gesperrt || riegel.gesperrt()) return;
    close();
    onWahl();
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!offen) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      open(e.key === 'ArrowDown' ? 0 : punkte.length - 1);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    // Ohne `preventDefault`: Der Browser geht von „Mehr“ aus weiter.
    if (e.key === 'Tab') close();
    const ziel = focusTarget(
      e.key,
      fokus,
      punkte.map((p) => p.text),
    );
    if (ziel === undefined) return;
    e.preventDefault();
    setFokus(ziel);
  };

  useDaneben(huelle, offen, () => setFokus(null));

  return (
    <span ref={huelle} className="ll-menue" onKeyDown={handleKeyDown}>
      <button
        ref={ausloeser}
        id={`${id}-mehr`}
        type="button"
        className="ll-taste"
        aria-haspopup="menu"
        aria-expanded={offen}
        aria-controls={offen ? `${id}-liste` : undefined}
        onClick={() => {
          if (!offen) open(0);
          // Der zweite Klick eines Doppelklicks nahm dem Punkt den Fokus.
          else if (riegel.gesperrt()) focusPunkt(fokus);
          else close();
        }}
      >
        Mehr
      </button>
      {offen && (
        <div
          ref={liste}
          id={`${id}-liste`}
          role="menu"
          aria-labelledby={`${id}-mehr`}
          className="ll-menue-liste"
        >
          {punkte.map((punkt, i) => (
            <button
              key={punkt.text}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="ll-menue-punkt"
              aria-disabled={punkt.gesperrt ? true : undefined}
              onFocus={() => setFokus(i)}
              onClick={() => choose(punkt)}
            >
              {punkt.gesperrt && <IconSchloss />}
              <span>{punkt.text}</span>
              {punkt.gesperrt && <span className="ll-menue-grund">{punkt.gesperrt}</span>}
            </button>
          ))}
        </div>
      )}
    </span>
  );
}

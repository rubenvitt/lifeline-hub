import { useRef } from 'react';
import { DOKUMENT_ACCEPT } from '../../api/dokumente';
import { formatGroesse } from '../../karten/formatGroesse';
import { Taste } from '../bausteine';
import type { useSchreibzeile } from './useSchreibzeile';
import '../bausteine/NurVorlesen.css';

interface SchreibDateienProps {
  dateien: ReturnType<typeof useSchreibzeile>['dateien'];
  /** Die Taste „Datei wählen“, für den Fokus. */
  taste: (el: HTMLButtonElement | null) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/** Die Dateien des Entwurfs. Hinaus geht der Eintrag nur mit ihnen (`useSchreibzeile`). */
export function SchreibDateien({ dateien, taste, onFocus, onBlur }: SchreibDateienProps) {
  const wahl = useRef<HTMLInputElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const { liste, isErlaubt, grund, fehlen, halt } = dateien;
  /** Die gedrückte Taste verschwindet mit ihrer Datei; der Fokus soll es nicht. */
  const remove = (entferne: () => void) => {
    knopf.current?.focus({ preventScroll: true });
    entferne();
  };
  return (
    <div className="ll-schreibdateien" onFocus={onFocus} onBlur={onBlur}>
      {fehlen.length > 0 && (
        // Mit dem Halt ein neues Element: Ein `alert`, das nur seinen Text wechselt, liest nicht jeder vor.
        <strong
          key={halt === null ? 'fehlt' : 'halt'}
          role={halt === null ? undefined : 'alert'}
          className="ll-schreibdateien-fehlen"
        >
          {halt ??
            `Nach dem Neuladen ${fehlen.length === 1 ? 'fehlt' : 'fehlen'}: ${fehlen.join(', ')}`}
        </strong>
      )}
      <Taste
        ref={(el) => {
          knopf.current = el;
          taste(el);
        }}
        gesperrt={isErlaubt ? undefined : (grund ?? undefined)}
        onClick={() => wahl.current?.click()}
      >
        Datei wählen
      </Taste>
      {fehlen.length > 0 && <Taste onClick={() => remove(dateien.omit)}>Weglassen</Taste>}
      {isErlaubt && grund && (
        <span role="status" className="ll-schreibdazu-satz">
          {grund}
        </span>
      )}
      <input
        ref={wahl}
        type="file"
        multiple
        hidden
        accept={DOKUMENT_ACCEPT}
        onChange={(e) => {
          const gewaehlt = Array.from(e.target.files ?? []);
          // Nach dem Entfernen soll sich dieselbe Datei wieder wählen lassen.
          e.target.value = '';
          if (gewaehlt.length > 0) dateien.add(gewaehlt);
        }}
      />
      {liste.length > 0 && (
        <ul aria-label="Dateien" className="ll-schreibdateien-liste">
          {liste.map((d, i) => (
            <li key={`${d.name} ${d.size} ${d.lastModified}`}>
              <span className="ll-schreibdateien-name">{d.name}</span>
              <span className="ll-schreibdazu-satz">{formatGroesse(d.size)}</span>
              <Taste onClick={() => remove(() => dateien.remove(i))}>
                <span className="ll-schreibdateien-weg">
                  Entfernen <span className="ll-nur-vorlesen">{d.name}</span>
                </span>
              </Taste>
            </li>
          ))}
          {liste.length > 1 && (
            <li>
              <Taste onClick={() => remove(dateien.clear)}>Alle entfernen</Taste>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

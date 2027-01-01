import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { zahlText } from '../../anzeige/zahl';
import './Zeilen.css';

export interface ZeilenGruppe<K extends string | number> {
  key: string;
  titel: string;
  /** Steht am Titel; `null`: nicht bekannt. Fehlt sie, zählt die Gruppe nicht mit. */
  zahl?: number | null;
  /** Steht unter ihren Zeilen: was für die ganze Gruppe gilt, oder warum keine dasteht. */
  unten?: ReactNode;
  zeilen: readonly {
    key: K;
    /** `id` der Zeile im Dokument, für den Rückweg aus der Akte (`zeile` der `Seite`). */
    id?: string;
    /** Was in der Zeile steht, ohne eigene Bedienung: Sie ist als Ganzes die Taste. */
    inhalt: ReactNode;
    /** Eine Taste neben der Zeile, außerhalb ihrer Fläche. Nur für Eiliges, das nicht warten kann. */
    neben?: ReactNode;
    /** In welcher der `spalten` (ab 0) `neben` sitzt, wenn die Liste breit genug für sie ist. */
    spalte?: number;
    /** `neben` steht nur dort: Schmal führt die Zeile selbst dorthin. */
    isNurInSpalte?: boolean;
  }[];
}

interface ZeilenProps<K extends string | number> {
  /** In ihrer Folge; eine leere lässt der Aufrufer weg, außer ihr `unten` sagt, warum. */
  gruppen: readonly ZeilenGruppe<K>[];
  /** Die Zeile, deren Akte offen ist. */
  aktiv: K | null;
  onWahl: (key: K) => void;
  /**
   * Breit steht über der Liste, was in den Spalten rechts steht; der erste Name gilt dem Rest der Zeile.
   * Wie breit eine ist, sagt `--ll-spalte`, der Inhalt der Zeile richtet sich danach.
   */
  spalten?: readonly string[];
  /** Steht unter der letzten Zeile, etwa „Ältere laden“. */
  unten?: ReactNode;
}

const SPRUNG: Record<string, (von: number, anzahl: number) => number> = {
  ArrowDown: (von) => von + 1,
  ArrowUp: (von) => von - 1,
  Home: () => 0,
  End: (_, anzahl) => anzahl - 1,
};

/**
 * Dinge untereinander, je Gruppe ein Kopf. Eine Zeile öffnet ihr Ding, mehr kann sie nicht: Schritte
 * stehen in der Akte, der eine eilige daneben (`neben`).
 *
 * Die Liste ist ein Halt für Tab, an der offenen Zeile. Pfeile, Pos1 und Ende gehen über alle Gruppen
 * und bewegen nur den Fokus, Enter öffnet. Am Ende bleiben sie stehen.
 */
export function Zeilen<K extends string | number>({
  gruppen,
  aktiv,
  onWahl,
  spalten,
  unten,
}: ZeilenProps<K>) {
  const id = useId();
  const liste = useRef<HTMLDivElement>(null);
  const [fokus, setFokus] = useState<K | null>(null);
  const keys = gruppen.flatMap((g) => g.zeilen.map((z) => z.key));
  const halt = [fokus, aktiv].find((key) => key !== null && keys.includes(key)) ?? keys[0];

  const tasten = () => [
    ...(liste.current?.querySelectorAll<HTMLElement>('.ll-zeilen-zeile') ?? []),
  ];
  // Wechselt eine Zeile die Gruppe, baut React sie neu, und der Fokus ginge mit der alten unter.
  useLayoutEffect(() => {
    if (fokus === null || document.activeElement !== document.body) return;
    tasten()[keys.indexOf(fokus)]?.focus({ preventScroll: true });
  });

  const handleTaste = (e: KeyboardEvent) => {
    const sprung = SPRUNG[e.key];
    if (!sprung || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const alle = tasten();
    const von = alle.indexOf(e.target as HTMLElement);
    if (von < 0) return;
    e.preventDefault();
    alle[sprung(von, alle.length)]?.focus();
  };
  const handleBlur = (e: FocusEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setFokus(null);
  };

  return (
    <div
      ref={liste}
      className="ll-zeilen"
      data-spalten={spalten ? '' : undefined}
      style={spalten && ({ '--ll-spalten': spalten.length - 1 } as CSSProperties)}
      onKeyDown={handleTaste}
      onBlur={handleBlur}
    >
      {spalten && (
        <div className="ll-zeilen-spalten" aria-hidden="true">
          {spalten.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
      )}
      {gruppen.map(({ key, titel, zahl, zeilen, unten: darunter }) => (
        <section key={key} className="ll-zeilen-gruppe" aria-labelledby={`${id}-${key}`}>
          <h2 id={`${id}-${key}`} className="ll-zeilen-kopf">
            {titel}
            {zahl !== undefined && (
              <>
                {' '}
                <span className="ll-zeilen-zahl">{zahl === null ? '—' : zahlText(zahl)}</span>
              </>
            )}
          </h2>
          <ul className="ll-zeilen-liste">
            {zeilen.map((z) => (
              // Auch von der Taste daneben: Verschwindet sie, hat die Zeile den Fokus.
              <li
                key={z.key}
                style={
                  z.spalte === undefined
                    ? undefined
                    : ({ '--ll-spalte-nr': z.spalte + 1 } as CSSProperties)
                }
                onFocus={() => setFokus(z.key)}
              >
                <button
                  type="button"
                  id={z.id}
                  className="ll-zeilen-zeile"
                  aria-current={z.key === aktiv ? 'true' : undefined}
                  tabIndex={z.key === halt ? 0 : -1}
                  onClick={() => onWahl(z.key)}
                >
                  {z.inhalt}
                </button>
                {z.neben && (
                  <div
                    className="ll-zeilen-neben"
                    data-nur-spalten={z.isNurInSpalte ? '' : undefined}
                  >
                    {z.neben}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {darunter && <div className="ll-zeilen-gruppe-unten">{darunter}</div>}
        </section>
      ))}
      {unten}
    </div>
  );
}

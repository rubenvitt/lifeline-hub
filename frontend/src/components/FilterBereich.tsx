import {
  Children,
  Fragment,
  isValidElement,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { Button, theme } from 'antd';
import { useHandyRahmen } from '../einsatz/neuerRahmen';
import { IconKreuz } from '../icons';
import FilterKnopf from './FilterKnopf';
import './FilterBereich.css';

/** Eine Wahl abseits der Vorgabe. Jede hebt sich allein auf: „Alle aufheben“ ruft sie nacheinander. */
export interface GesetzteWahl {
  /** „Status: Im Einsatz“, je Merkmal einer; er ist zugleich der Schlüssel. */
  text: string;
  onAufheben: () => void;
  /**
   * Verbirgt sie Einträge? Vorgabe ja. „Filter (n)“ warnt vor Verborgenem: Sortierung, Ansicht und was
   * die Liste erweitert, geben `false` an, zählen nicht und bleiben bei „Alle aufheben“ stehen.
   */
  isEinschraenkung?: boolean;
}

const isEinschraenkend = ({ isEinschraenkung = true }: GesetzteWahl) => isEinschraenkung;

/** Die Zahl in „Filter (n)“, auch für Seiten, die die Taste selbst tragen. */
export const countEinschraenkungen = (gesetzt: readonly GesetzteWahl[]): number =>
  gesetzt.filter(isEinschraenkend).length;

export interface FilterBereichProps {
  /** Zugänglicher Name der Leiste: „Filter zu Tiere“. */
  name: string;
  /** Genau ein Element. Es bleibt immer sichtbar, seine Breite bestimmt am Handy die Leiste. */
  suche?: ReactNode;
  /** Leer kostet es keine Höhe. Die Suche gehört nicht dazu, sie steht schon da. */
  gesetzt: readonly GesetzteWahl[];
  /** Was die Einschränkung übrig lässt („3 von 12 Tieren“), nur solange etwas einschränkt. */
  stand?: ReactNode;
  /** Nur gesetzt, solange ein Suchbegriff gilt: „Suche leeren“ mit einem Druck. */
  onSucheLeeren?: () => void;
  /** Filter, Sortieren, Ansicht: am Handy hinter „Filter“. */
  children?: ReactNode;
  /** Steht auch zugeklappt in der Zeile, vor der Suche bzw. hinter „Filter“. */
  davor?: ReactNode;
  danach?: ReactNode;
  /**
   * Gesetzt trägt die Seite die Taste „Filter“ selbst (`FilterKnopf` im Kopf): Hier steht dann keine
   * zweite, und die Angabe sagt, ob die Wahlen dastehen.
   */
  isOffen?: boolean;
  /** Dazu die Taste der Seite: Sie bekommt den Fokus, wenn eine Wahl aufgehoben ist. */
  knopfRef?: RefObject<HTMLButtonElement | null>;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
  'data-lfh'?: string;
}

/** Kinder, die etwas rendern können; ein Fragment zählt mit seinen eigenen. */
const countKinder = (kinder: ReactNode): number =>
  Children.toArray(kinder).reduce<number>(
    (zahl, kind) =>
      zahl +
      (isValidElement<{ children?: ReactNode }>(kind) && kind.type === Fragment
        ? countKinder(kind.props.children)
        : 1),
    0,
  );

/**
 * Die Filterleiste über einer Liste. Am Handy im neuen Rahmen (nj8658vv) nimmt sie eine Zeile: die Suche
 * und eine Taste „Filter“, hinter der alles Übrige steht; was gesetzt ist, steht darunter als Text. Sonst
 * ist sie nur der Behälter, in dem alles in einer Folge steht.
 */
export default function FilterBereich({
  name,
  suche,
  gesetzt,
  stand,
  onSucheLeeren,
  children,
  davor,
  danach,
  isOffen,
  knopfRef,
  className,
  style,
  ref,
  'data-lfh': dataLfh,
}: FilterBereichProps) {
  const isHandy = useHandyRahmen() !== null;
  const [isEigenOffen, setIsEigenOffen] = useState(false);
  const wahlenId = useId();
  const eigenerKnopf = useRef<HTMLButtonElement>(null);

  // `davor` und `suche` stehen in beiden Zweigen an derselben Stelle: Die Suche wird nie neu eingehängt.
  if (!isHandy)
    return (
      <div ref={ref} className={className} style={style} data-lfh={dataLfh}>
        {davor}
        {suche}
        {children}
        {danach}
      </div>
    );

  const zahl = countKinder(children);
  // Eine einzelne Wahl ohne Suche daneben ist so hoch wie die Taste, die sie verbärge.
  const hasKnopf = isOffen === undefined && zahl > (suche ? 0 : 1);
  const zeigtWahlen = zahl > 0 && (isOffen ?? (!hasKnopf || isEigenOffen));
  return (
    <div
      ref={ref}
      role="group"
      aria-label={name}
      className={`lfh-filterbereich${className ? ` ${className}` : ''}`}
      style={style}
      data-lfh={dataLfh}
    >
      {davor && <div className="lfh-filterbereich__fest">{davor}</div>}
      {suche}
      {hasKnopf && (
        // Freiraum: Ein Fokus hier hält in einer `Datensicht` den Zufluss nicht an.
        <span className="lfh-filterbereich__knopf" data-zufluss-frei="">
          <FilterKnopf
            ref={eigenerKnopf}
            offen={isEigenOffen}
            onWechsel={setIsEigenOffen}
            zahl={countEinschraenkungen(gesetzt)}
            steuert={wahlenId}
          />
        </span>
      )}
      {danach && <div className="lfh-filterbereich__fest">{danach}</div>}
      {zeigtWahlen && (
        <div id={wahlenId} className="lfh-filterbereich__wahlen">
          {children}
        </div>
      )}
      <GesetzteWahlen
        gesetzt={gesetzt}
        stand={stand}
        onSucheLeeren={onSucheLeeren}
        knopfRef={knopfRef ?? eigenerKnopf}
      />
    </div>
  );
}

/**
 * Was gesetzt ist, als Text mit Taste zum Aufheben. Allein nur, wo eine Seite am Handy keine Leiste zeigt,
 * die Wahl aber gilt (Karte und Raster der Betroffenen).
 */
export function GesetzteWahlen({
  gesetzt,
  stand,
  onSucheLeeren,
  knopfRef,
}: Pick<FilterBereichProps, 'gesetzt' | 'stand' | 'onSucheLeeren' | 'knopfRef'>) {
  const { token } = theme.useToken();
  if (gesetzt.length === 0 && !stand && !onSucheLeeren) return null;
  const einschraenkungen = gesetzt.filter(isEinschraenkend);

  // Die Taste verschwindet mit ihrer Wahl, der Fokus fiele sonst auf die Seite. „Filter“ bleibt immer
  // stehen; die übrigen Wahlen nicht, denn eine Wahl der Seite kann die Liste samt Leiste neu aufbauen.
  const hebeAuf = (aufheben: () => void) => {
    aufheben();
    knopfRef?.current?.focus();
  };

  return (
    <div
      role="group"
      aria-label="Gesetzte Filter"
      className="lfh-filterbereich__gesetzt"
      data-zufluss-frei=""
      style={{ columnGap: token.padding }}
    >
      {stand && <span role="status">{stand}</span>}
      {gesetzt.map(({ text, onAufheben }) => (
        <span key={text} className="lfh-filterbereich__wahl">
          {text}
          <Button
            type="text"
            aria-label={`${text} aufheben`}
            icon={<IconKreuz />}
            onClick={() => hebeAuf(onAufheben)}
          />
        </span>
      ))}
      {onSucheLeeren && einschraenkungen.length === 0 && (
        <Button type="link" onClick={() => hebeAuf(onSucheLeeren)}>
          Suche leeren
        </Button>
      )}
      {einschraenkungen.length + Number(onSucheLeeren !== undefined) > 1 && (
        <Button
          type="link"
          onClick={() =>
            hebeAuf(() => {
              for (const { onAufheben } of einschraenkungen) onAufheben();
              onSucheLeeren?.();
            })
          }
        >
          Alle aufheben
        </Button>
      )}
    </div>
  );
}

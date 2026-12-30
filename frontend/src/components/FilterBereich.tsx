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
  /** Fehlt nur der Vorgabe selbst (`buildVorgabeWahl`): Sie steht da, zählt aber nicht. */
  onAufheben?: () => void;
  /**
   * Verbirgt sie Einträge? Vorgabe ja. „Filter (n)“ warnt vor Verborgenem: Sortierung, Ansicht und was
   * die Liste erweitert, geben `false` an, zählen nicht und bleiben bei „Alle aufheben“ stehen.
   */
  isEinschraenkung?: boolean;
}

const isEinschraenkend = ({ isEinschraenkung = true, onAufheben }: GesetzteWahl) =>
  isEinschraenkung && onAufheben !== undefined;

/**
 * Die Vorgabe einer Liste, solange sie selbst Einträge verbirgt: Hinter „Filter“ sähe sonst niemand, dass
 * neben den offenen noch vermisste Tiere erfasst sind.
 */
export const buildVorgabeWahl = (text: string, gezeigt: number, gesamt: number): GesetzteWahl[] =>
  gezeigt < gesamt ? [{ text: `${text} (${gezeigt} von ${gesamt})` }] : [];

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
  /**
   * Mit `isOffen`: Die Taste steht doch hier, die Seite hält nur ihren Stand, damit er einen Neuaufbau
   * der Leiste überlebt.
   */
  onOffenWechsel?: (isOffen: boolean) => void;
  /** Dazu die Taste der Seite: Sie bekommt den Fokus, wenn eine Wahl aufgehoben ist. */
  knopfRef?: RefObject<HTMLButtonElement | null>;
  /** Kennung der Wahlfläche, auf die ihre Taste zeigt (`FilterKnopf steuert`). */
  wahlenId?: string;
  /** Auch eine einzelne Wahl ohne Suche hinter „Filter“: Offen stünde der erste Eintrag zu tief. */
  isEinzelnVerborgen?: boolean;
  /** „Filter (n)“, wo die Seite das Gesetzte selbst an anderer Stelle zeigt und `gesetzt` leer lässt. */
  zahl?: number;
  /** Der ganze Bereich ist eine Suche; mit `name` auch ohne Handy-Rahmen. */
  rolle?: 'search';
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
  onOffenWechsel,
  isEinzelnVerborgen = false,
  zahl = countEinschraenkungen(gesetzt),
  rolle,
  knopfRef,
  wahlenId: wahlenIdDerSeite,
  className,
  style,
  ref,
  'data-lfh': dataLfh,
}: FilterBereichProps) {
  const isHandy = useHandyRahmen() !== null;
  const [isEigenOffen, setIsEigenOffen] = useState(false);
  const eigeneId = useId();
  const wahlenId = wahlenIdDerSeite ?? eigeneId;
  const eigenerKnopf = useRef<HTMLButtonElement>(null);

  // `davor` und `suche` stehen in beiden Zweigen an derselben Stelle: Die Suche wird nie neu eingehängt.
  if (!isHandy)
    return (
      <div
        ref={ref}
        role={rolle}
        aria-label={rolle && name}
        className={className}
        style={style}
        data-lfh={dataLfh}
      >
        {davor}
        {suche}
        {children}
        {danach}
      </div>
    );

  const wahlen = countKinder(children);
  // Eine einzelne Wahl ohne Suche daneben ist so hoch wie die Taste, die sie verbärge.
  const isKnopfDerSeite = isOffen !== undefined && !onOffenWechsel;
  const hasKnopf = !isKnopfDerSeite && wahlen > (suche || isEinzelnVerborgen ? 0 : 1);
  const isAufgeklappt = isOffen ?? isEigenOffen;
  const zeigtWahlen = wahlen > 0 && (isAufgeklappt || !(hasKnopf || isKnopfDerSeite));
  const hasGesetztes = gesetzt.length > 0 || Boolean(stand) || onSucheLeeren !== undefined;
  // Unter der Taste der Seite bliebe sonst ein leerer Kasten mit dem Abstand der Leiste stehen.
  if (!(davor || suche || danach || hasKnopf || zeigtWahlen || hasGesetztes)) return null;
  return (
    <div
      ref={ref}
      role={rolle ?? 'group'}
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
            ref={knopfRef ?? eigenerKnopf}
            offen={isAufgeklappt}
            onWechsel={onOffenWechsel ?? setIsEigenOffen}
            zahl={zahl}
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
  isEinzeilig = false,
}: Pick<FilterBereichProps, 'gesetzt' | 'stand' | 'onSucheLeeren' | 'knopfRef'> & {
  /** In einer angepinnten Leiste: Die Wahlen rollen seitwärts, statt mit jeder Zeile die Liste zu verdecken. */
  isEinzeilig?: boolean;
}) {
  const { token } = theme.useToken();
  if (gesetzt.length === 0 && !stand && !onSucheLeeren) return null;
  const einschraenkungen = gesetzt.filter(isEinschraenkend);

  // Die Taste verschwindet mit ihrer Wahl, der Fokus fiele sonst auf die Seite. „Filter“ bleibt immer
  // stehen; die übrigen Wahlen nicht, denn eine Wahl der Seite kann die Liste samt Leiste neu aufbauen.
  const hebeAuf = (aufheben: () => void) => {
    aufheben();
    // Ohne Bildlauf: Im ETB steht der Text unten über der Erfassung, die Taste am Anfang der Seite.
    knopfRef?.current?.focus({ preventScroll: true });
  };

  return (
    <div
      role="group"
      aria-label="Gesetzte Filter"
      className={`lfh-filterbereich__gesetzt${isEinzeilig ? ' lfh-filterbereich__gesetzt--einzeilig' : ''}`}
      data-zufluss-frei=""
      style={{ columnGap: token.padding }}
    >
      {stand && <span role="status">{stand}</span>}
      {gesetzt.map(({ text, onAufheben }) => (
        <span key={text} className="lfh-filterbereich__wahl">
          {text}
          {onAufheben && (
            <Button
              type="text"
              aria-label={`${text} aufheben`}
              icon={<IconKreuz />}
              onClick={() => hebeAuf(onAufheben)}
            />
          )}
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
              for (const { onAufheben } of einschraenkungen) onAufheben?.();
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

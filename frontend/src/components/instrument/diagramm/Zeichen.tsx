/**
 * Gezeichnete Teile des Diagramm-Baukastens (LLH-2359, ADR-0139), alle innerhalb von
 * `Diagramm` und damit `aria-hidden`. Farben kommen vom Aufrufer oder aus den Rollen; keine
 * trägt allein eine Bedeutung (Wort statt Farbe, WCAG 1.4.1).
 */
import type { Farbrollen } from '../../../theme/tokens';
import { monoStil, useRollen } from '../rollenwerte';

/** Senkrechte Linie an der abgelesenen Stelle (Linie, Stufe). */
export function Ablesungslinie({ x, hoehe }: { x: number; hoehe: number }) {
  const { rollen } = useRollen();
  return (
    <line
      data-lfh="diagramm-markierung"
      x1={x}
      x2={x}
      y1={0}
      y2={hoehe}
      stroke={rollen.gedaempft}
      strokeWidth={1}
    />
  );
}

/** Hinterlegtes Band an der abgelesenen Stelle (Säulen, Zeilen). */
export function Ablesungsband({
  x,
  y,
  breite,
  hoehe,
}: {
  x: number;
  y: number;
  breite: number;
  hoehe: number;
}) {
  const { rollen } = useRollen();
  return (
    <rect
      data-lfh="diagramm-markierung"
      x={x}
      y={y}
      width={Math.max(0, breite)}
      height={Math.max(0, hoehe)}
      rx={2}
      fill={rollen.flaeche3}
    />
  );
}

/** Marke eines Punkts: Kreis in Textfarbe mit Ring in Paneelfarbe (≥ 8 px). */
export function Punktmarke({ x, y, r = 4 }: { x: number; y: number; r?: number }) {
  const { rollen } = useRollen();
  return <circle cx={x} cy={y} r={r} fill={rollen.text} stroke={rollen.paneel} strokeWidth={2} />;
}

/** Gestrichelte Bezugslinie über die Breite (Plangröße, Kapazität, Prognose). */
export function Bezugslinie({
  y,
  breite,
  kennung,
  strich = '4 4',
}: {
  y: number;
  breite: number;
  kennung?: string;
  strich?: string;
}) {
  const { rollen } = useRollen();
  return (
    <line
      data-lfh={kennung}
      x1={0}
      x2={breite}
      y1={y}
      y2={y}
      stroke={rollen.gedaempft}
      strokeWidth={1}
      strokeDasharray={strich}
    />
  );
}

/** Grundlinie (Wert 0 bzw. Unterkante) über die Breite. */
export function Grundlinie({
  y,
  breite,
  rolle = 'linie',
}: {
  y: number;
  breite: number;
  rolle?: keyof Pick<Farbrollen, 'linie' | 'linieStark' | 'rasterLinie'>;
}) {
  const { rollen } = useRollen();
  return <line x1={0} x2={breite} y1={y} y2={y} stroke={rollen[rolle]} strokeWidth={1} />;
}

/** Jetzt-Linie mit Wort: senkrecht, in Textfarbe, „jetzt“ darunter. */
export function JetztLinie({ x, hoehe }: { x: number; hoehe: number }) {
  const { rollen } = useRollen();
  return (
    <g data-lfh="diagramm-jetzt">
      <line x1={x} x2={x} y1={0} y2={hoehe} stroke={rollen.text} strokeWidth={1.5} />
      <text
        x={x}
        y={hoehe + 12}
        textAnchor="middle"
        fill={rollen.text}
        style={monoStil('monoFein')}
      >
        jetzt
      </text>
    </g>
  );
}

/** Ein Eintrag der Zeitachse. `betont`: in `text2` statt `schwach` (laufende Stunde). */
export interface Achseneintrag {
  x: number;
  text: string;
  betont?: boolean;
}

/**
 * Beschriftung einer Zeitachse unter `y`: je Eintrag die Zeit, mittig unter ihrer Stelle; am
 * Rand bündig, damit nichts über das Feld ragt.
 */
export function Zeitachse({
  eintraege,
  y,
  breite,
}: {
  eintraege: readonly Achseneintrag[];
  y: number;
  breite: number;
}) {
  const { rollen } = useRollen();
  return (
    <g data-lfh="diagramm-zeitachse">
      {eintraege.map((e) => (
        <text
          key={`${e.x}-${e.text}`}
          x={e.x}
          y={y}
          textAnchor={e.x < 8 ? 'start' : e.x > breite - 8 ? 'end' : 'middle'}
          dominantBaseline="hanging"
          fill={e.betont ? rollen.text2 : rollen.schwach}
          style={monoStil('monoFein')}
        >
          {e.text}
        </text>
      ))}
    </g>
  );
}

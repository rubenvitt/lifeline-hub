/**
 * 24-h-Verlauf eines Pegels als schlanke Linie aus dem Diagramm-Baukasten
 * (`components/instrument/diagramm/`, ADR-0139, LLH-2359).
 *
 * Festlegungen, jede im Test gepinnt:
 *  - **Festes 24-h-Fenster, das am jüngsten Punkt endet.** Eine kürzere Reihe steht rechts,
 *    statt gedehnt — sonst sähe ein Anstieg über drei Stunden aus wie einer über einen Tag.
 *  - **Mindestspanne {@link MIN_SPANNE_CM}:** 1 cm Schwankung darf nicht wie Hochwasser aussehen.
 *  - **Die Farbe trägt keine Bedeutung**; die Richtung sagt das Wort daneben. Beschriftet sind
 *    Tiefst- und Höchstwert (auf ihrer Höhe), die Zeitspanne und die Prognose als
 *    gestrichelte Hilfslinie.
 *  - **Zugänglich als ein Bild mit Aussage**; die sichtbaren Beschriftungen sind `aria-hidden`,
 *    sonst läse ein Vorleser die Zahlen zweimal. Die Ablesung (Zeiger, Pfeiltasten) ergänzt nur;
 *    unten rechts steht immer die Zeit der jüngsten Messung.
 */
import { DEFAULT_KONVENTIONEN, type AnzeigeKonventionen } from '../anzeige/format';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { monoStil, schriftStil, useRollen } from '../components/instrument';
import {
  Ablesungslinie,
  Bezugslinie,
  Diagramm,
  Grundlinie,
  Punktmarke,
  Verlaufspfad,
  fensterBisJuengstem,
  linienPfad,
  naechsterPunkt,
  wertskala,
  zeitX,
} from '../components/instrument/diagramm';
import { wasserstandMeter, type TrendRichtung } from '../pegel/pegelKennzahl';

/** Kleinste dargestellte Spanne in cm (Mindesthöhe der y-Achse). */
const MIN_SPANNE_CM = 20;
/** Breite des Zeitfensters. */
const FENSTER_MS = 24 * 60 * 60_000;
/** Luft über und unter der Spanne, als Anteil der Spanne. */
const LUFT = 0.08;

/** Ein Punkt der Reihe, wie ihn `GET …/gauges/history` liefert. */
interface VerlaufsPunkt {
  zeitpunkt: string;
  wasserstand_cm: number;
}

interface VerlaufsGeometrie {
  /** SVG-Pfad (`M x y L x y …`). */
  d: string;
  punkte: { x: number; y: number; t: number; cm: number }[];
  letzter: { x: number; y: number };
  /** Tiefst- und Höchstwert der MESSREIHE (ohne Zusatzwert). */
  minCm: number;
  maxCm: number;
  /** y-Koordinate eines beliebigen Werts in derselben Skala (für die Hilfslinie). */
  yFuer: (cm: number) => number;
}

/**
 * Geometrie der Linie in einem Feld `breite × hoehe` aus den Kernen des Diagramm-Baukastens
 * (festes Fenster, Mindestspanne, Luft). `zusatzCm` (die Prognose) zieht die Spanne mit, damit
 * ihre Hilfslinie im Bild liegt. `null` ohne lesbaren Punkt. Rein.
 */
export function verlaufsPfad(
  eingabe: readonly VerlaufsPunkt[],
  breite: number,
  hoehe: number,
  zusatzCm?: number | null,
): VerlaufsGeometrie | null {
  const lesbar = eingabe
    .map((p) => ({ t: Date.parse(p.zeitpunkt), cm: p.wasserstand_cm }))
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.cm))
    .sort((a, b) => a.t - b.t);
  const juengster = lesbar[lesbar.length - 1];
  if (!juengster) return null;
  const fenster = fensterBisJuengstem(juengster.t, FENSTER_MS);
  const imFenster = lesbar.filter((p) => p.t >= fenster.von);
  const werte = imFenster.map((p) => p.cm);
  const skala = wertskala(werte, hoehe, {
    mindestSpanne: MIN_SPANNE_CM,
    luft: LUFT,
    zusatz: [zusatzCm],
  });
  const punkte = imFenster.map((p) => ({
    x: zeitX(fenster, p.t, breite),
    y: skala.y(p.cm),
    t: p.t,
    cm: p.cm,
  }));
  const letzter = punkte[punkte.length - 1];
  return {
    d: linienPfad(punkte),
    punkte,
    letzter: { x: letzter.x, y: letzter.y },
    minCm: Math.min(...werte),
    maxCm: Math.max(...werte),
    yFuer: skala.y,
  };
}

/**
 * Höhe der Beschriftungen von Höchst- und Tiefstwert in viewBox-Einheiten: auf der Höhe ihres
 * Werts, nicht an den Feldrändern. Liegen beide dichter als `abstand`, rücken sie symmetrisch
 * auseinander. Rein.
 */
export function beschriftungsHoehen(
  g: Pick<VerlaufsGeometrie, 'minCm' | 'maxCm' | 'yFuer'>,
  rand: number,
  abstand: number,
): { max: number; min: number } {
  let max = rand + g.yFuer(g.maxCm);
  let min = rand + g.yFuer(g.minCm);
  if (min - max < abstand) {
    const mitte = (min + max) / 2;
    max = mitte - abstand / 2;
    min = mitte + abstand / 2;
  }
  return { max, min };
}

/** Die Aussage des Bilds in Worten (zugänglicher Name). Rein. */
export function verlaufsAussage(
  minCm: number,
  maxCm: number,
  richtung: TrendRichtung | null,
): string {
  const spanne = `Verlauf 24 h: ${wasserstandMeter(minCm)} m bis ${wasserstandMeter(maxCm)} m`;
  return richtung ? `${spanne}, zuletzt ${richtung}` : spanne;
}

const BREITE = 240;
const HOEHE = 48;
/** Innenrand oben/unten: Platz für die Endmarke (r 4) samt Ring (2). */
const RAND = 6;
/** Mindestabstand der zwei Wertbeschriftungen in viewBox-Einheiten (etwa eine Zeile Mono 11). */
const BESCHRIFTUNG_ABSTAND = 14;

interface VerlaufslinieProps {
  punkte: readonly VerlaufsPunkt[];
  richtung: TrendRichtung | null;
  /** Erwarteter Höchststand in cm — nur übergeben, solange die Prognose offen ist. */
  prognoseCm?: number | null;
  konv?: AnzeigeKonventionen;
}

export default function Verlaufslinie({
  punkte,
  richtung,
  prognoseCm,
  konv = DEFAULT_KONVENTIONEN,
}: VerlaufslinieProps) {
  const { token, rollen } = useRollen();
  // Wertbeschriftung und Aussage hängen nicht an der Breite; die Linie rechnet je gemessener Breite.
  const g = verlaufsPfad(punkte, BREITE, HOEHE, prognoseCm);
  if (!g) return null;

  const zeit = (t: number) => zeitKurz(new Date(t).toISOString(), konv);
  const meta = { ...monoStil('monoFein'), color: rollen.gedaempft };
  const lage = beschriftungsHoehen(g, RAND, BESCHRIFTUNG_ABSTAND);
  const prozent = (y: number) => `${(y / (HOEHE + 2 * RAND)) * 100}%`;
  const geometrie = (breite: number) => verlaufsPfad(punkte, breite, HOEHE, prognoseCm)!;

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        columnGap: token.marginXS,
        rowGap: 2,
        maxWidth: BREITE + 64,
      }}
    >
      <Diagramm
        aussage={verlaufsAussage(g.minCm, g.maxCm, richtung)}
        hoehe={HOEHE + 2 * RAND}
        ersatzBreite={BREITE}
        anzahl={g.punkte.length}
        stelleAn={(x, _y, f) =>
          naechsterPunkt(
            geometrie(f.breite).punkte.map((p) => p.x),
            x,
          )
        }
        anker={(i, f) => {
          const p = geometrie(f.breite).punkte[i];
          return { x: p.x, y: p.y + RAND };
        }}
        ablesung={(i) => {
          const p = g.punkte[i];
          return { kopf: zeit(p.t), wert: `${wasserstandMeter(p.cm)} m` };
        }}
      >
        {({ breite, aktiv }) => {
          const gb = geometrie(breite);
          const prognoseY = prognoseCm != null ? gb.yFuer(prognoseCm) : null;
          const marke = aktiv != null ? gb.punkte[aktiv] : gb.letzter;
          return (
            <g transform={`translate(0 ${RAND})`}>
              <Grundlinie y={HOEHE} breite={breite} rolle="rasterLinie" />
              {prognoseY != null && prognoseCm != null && (
                <g data-lfh="verlauf-prognose">
                  <Bezugslinie y={prognoseY} breite={breite} strich="4 3" />
                  {/* Direkt an der Hilfslinie beschriftet; oben am Rand steht der Text darunter statt außerhalb. */}
                  <text
                    x={2}
                    y={prognoseY < 14 ? prognoseY + 12 : prognoseY - 3}
                    fill={rollen.gedaempft}
                    style={schriftStil('meta')}
                  >
                    Prognose {wasserstandMeter(prognoseCm)} m
                  </text>
                </g>
              )}
              <Verlaufspfad kennung="verlauf-linie" d={gb.d} />
              {aktiv != null && <Ablesungslinie x={marke.x} hoehe={HOEHE} />}
              <Punktmarke x={marke.x} y={marke.y} />
            </g>
          );
        }}
      </Diagramm>
      <div aria-hidden style={{ ...meta, position: 'relative', minWidth: '8ch' }}>
        {(
          [
            ['max', g.maxCm, lage.max],
            ['min', g.minCm, lage.min],
          ] as const
        ).map(([name, cm, y]) => (
          <span
            key={name}
            data-lfh={`verlauf-${name}`}
            style={{
              position: 'absolute',
              insetInlineStart: 0,
              top: prozent(y),
              transform: 'translateY(-50%)',
              whiteSpace: 'nowrap',
            }}
          >
            {wasserstandMeter(cm)} m
          </span>
        ))}
      </div>
      <div
        aria-hidden
        style={{ ...meta, display: 'flex', justifyContent: 'space-between', gap: token.marginXS }}
      >
        <span>−24 h</span>
        <span data-lfh="verlauf-ende">{zeit(g.punkte[g.punkte.length - 1].t)}</span>
      </div>
    </div>
  );
}

/**
 * 24-h-Verlauf eines Pegels als Kurve mit Achsen aus dem Diagramm-Baukasten
 * (`components/instrument/diagramm/`, ADR-0139, LLH-2359; Achsen seit LLH-2421, W2). Regeln:
 * `frontend/AGENTS.md`, „Wetter & Pegel (LLH-2421)“.
 *
 * Festlegungen, jede im Test gepinnt:
 *  - **Festes 24-h-Fenster, das am jüngsten Punkt endet.** Eine kürzere Reihe steht rechts,
 *    statt gedehnt — sonst sähe ein Anstieg über drei Stunden aus wie einer über einen Tag.
 *  - **Mindestspanne {@link MIN_SPANNE_CM}:** 1 cm Schwankung darf nicht wie Hochwasser aussehen.
 *  - **Höhenlinien in runden Schritten** ({@link hoehenlinien}), zwei bis vier, jede mit ihrer
 *    Meterangabe links neben dem Bild. Meldestufen zeichnet die Kurve nicht: die Quelle liefert
 *    am Messwert keine.
 *  - **Kennwerte als Bezüge** (LLH-2461, `kennwerte.ts`): Mittleres Niedrigwasser, Mittelwasser und
 *    Mittleres Hochwasser, ausgeschrieben. Sie ziehen die Spanne nicht mit; ein Kennwert in der
 *    Skala ist eine Linie mit Wort und Wert rechts, einer darüber oder darunter ein Randvermerk
 *    über bzw. unter dem Bild (je Rand der nächste). Ohne Kennwerte sieht die Kurve aus wie vorher.
 *  - **Zeitachse in Sechs-Stunden-Schritten nach der Uhr** (00, 06, 12, 18), am Tageswechsel eine
 *    senkrechte Linie mit dem Tag.
 *  - **Die Farbe trägt keine Bedeutung**; die Richtung sagt das Wort daneben. Die Prognose ist
 *    eine gestrichelte Hilfslinie mit Wort und Zahl.
 *  - **Die Höhe wächst mit der Breite** ({@link bildHoehe}), damit die Kurve am Fükw groß und am
 *    Handy nicht höher als nötig ist.
 *  - **Zugänglich als ein Bild mit Aussage**; die Achsenbeschriftungen sind `aria-hidden`, sonst
 *    läse ein Vorleser die Zahlen zweimal. Die Ablesung (Zeiger, Pfeiltasten) ergänzt nur.
 */
import { DEFAULT_KONVENTIONEN, type AnzeigeKonventionen } from '../anzeige/format';
import { datum, zeitKurz } from '../anzeige/zeitDarstellung';
import { monoStil, schriftStil, useRollen } from '../components/instrument';
import {
  Ablesungslinie,
  Bezugslinie,
  Diagramm,
  Grundlinie,
  Punktmarke,
  Verlaufspfad,
  Zeitachse,
  fensterBisJuengstem,
  linienPfad,
  naechsterPunkt,
  stundenTicks,
  wertskala,
  zeitX,
  type Zeitfenster,
} from '../components/instrument/diagramm';
import { wasserstandMeter, type TrendRichtung } from '../pegel/pegelKennzahl';
import {
  beschriftungsLagen,
  bezuegeAus,
  bezugsLage,
  type Bezug,
  type KennwertFelder,
} from './kennwerte';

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
  /** Das Zeitfenster der x-Achse (24 h bis zum jüngsten Punkt). */
  fenster: Zeitfenster;
  /** Unter- und Oberkante der Skala in cm (mit Luft und Mindestspanne). */
  unten: number;
  oben: number;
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
    fenster,
    unten: skala.unten,
    oben: skala.oben,
  };
}

/** Runde Schritte der Höhenlinien in cm. */
const SCHRITTE_CM = [5, 10, 20, 50, 100, 200, 500];
const LINIEN_HOECHSTENS = 4;

/**
 * Runde Höhenlinien in cm innerhalb `[unten, oben]`, zwei bis vier: der kleinste Schritt aus
 * {@link SCHRITTE_CM}, der dafür reicht. Gibt keiner zwei bis vier Linien her (zwischen zwei
 * Schritten oder über dem größten), wird der gröbste Schritt mit mehr als vier Linien gleichmäßig
 * ausgedünnt. Aufsteigend; ohne Bereich leer. Rein.
 */
export function hoehenlinien(unten: number, oben: number): number[] {
  if (!Number.isFinite(unten) || !Number.isFinite(oben) || !(oben > unten)) return [];
  const linienMit = (schritt: number) => {
    const linien: number[] = [];
    // `+ 0`: aus −0 wird 0.
    for (let k = Math.ceil(unten / schritt); k * schritt <= oben; k += 1)
      linien.push(k * schritt + 0);
    return linien;
  };
  let dichter: number[] = [];
  for (const schritt of SCHRITTE_CM) {
    const linien = linienMit(schritt);
    if (linien.length >= 2 && linien.length <= LINIEN_HOECHSTENS) return linien;
    if (linien.length > LINIEN_HOECHSTENS) dichter = linien;
  }
  const jede = Math.ceil(dichter.length / LINIEN_HOECHSTENS);
  return dichter.filter((_, i) => i % jede === 0);
}

/** Ein Bezug in Worten: „Mittleres Hochwasser 7,25 m“. Rein. */
export function bezugText(b: Bezug): string {
  return `${b.wort} ${wasserstandMeter(b.cm)} m`;
}

/** Die Aussage des Bilds in Worten (zugänglicher Name), samt Kennwerten. Rein. */
export function verlaufsAussage(
  minCm: number,
  maxCm: number,
  richtung: TrendRichtung | null,
  bezuege: readonly Bezug[] = [],
): string {
  const spanne = `Verlauf 24 h: ${wasserstandMeter(minCm)} m bis ${wasserstandMeter(maxCm)} m`;
  const mitRichtung = richtung ? `${spanne}, zuletzt ${richtung}` : spanne;
  return bezuege.length > 0 ? `${mitRichtung}; ${bezuege.map(bezugText).join(', ')}` : mitRichtung;
}

/** Breite vor der ersten Messung (und in jsdom). */
const ERSATZ_BREITE = 480;
/** Rand oben: Platz für die Endmarke (r 4) samt Ring (2). */
const RAND = 6;
/** Streifen unter dem Feld für die Zeitachse (eine Zeile Mono 11 mit Luft). */
const ACHSE = 18;
/** Abstand der Achsenschrift von der Grundlinie. */
const ACHSE_LUFT = 5;
/** Bildhöhe in px: wächst mit der Breite, zwischen Boden und Deckel. */
const MIN_HOEHE = 96;
const MAX_HOEHE = 148;
const HOEHE_JE_BREITE = 0.24;

/** Höhe des Bilds zur gemessenen Breite. Rein. */
export function bildHoehe(breite: number): number {
  return Math.round(Math.max(MIN_HOEHE, Math.min(MAX_HOEHE, breite * HOEHE_JE_BREITE)));
}

interface VerlaufslinieProps {
  punkte: readonly VerlaufsPunkt[];
  richtung: TrendRichtung | null;
  /** Erwarteter Höchststand in cm — nur übergeben, solange die Prognose offen ist. */
  prognoseCm?: number | null;
  /** Kennwerte der Station aus der Verlaufsroute (LLH-2461); fehlen sie, keine Bezüge. */
  kennwerte?: KennwertFelder | null;
  konv?: AnzeigeKonventionen;
}

export default function Verlaufslinie({
  punkte,
  richtung,
  prognoseCm,
  kennwerte,
  konv = DEFAULT_KONVENTIONEN,
}: VerlaufslinieProps) {
  const { token, rollen } = useRollen();
  /** Geometrie im Feld unter dem Rand und über der Zeitachse. */
  const geometrie = (breite: number, hoehe: number) =>
    verlaufsPfad(punkte, breite, hoehe - RAND - ACHSE, prognoseCm);
  // Aussage, Skala und Fenster hängen nicht an der Breite; die Linie rechnet je gemessener Breite.
  const g = geometrie(ERSATZ_BREITE, bildHoehe(ERSATZ_BREITE));
  if (!g) return null;

  const iso = (t: number) => new Date(t).toISOString();
  const zeit = (t: number) => zeitKurz(iso(t), konv);
  const linien = hoehenlinien(g.unten, g.oben);
  const ticks = stundenTicks(g.fenster, konv, 6);
  /** Lage einer Höhe als Anteil des Felds von oben: gilt bei jeder Bildhöhe. */
  const anteil = (cm: number) => (g.oben - cm) / (g.oben - g.unten);
  const bezuege = bezuegeAus(kennwerte);
  // Die Skala (unten/oben in cm) hängt nicht an der Bildgröße: einmal aufteilen.
  const lage = bezugsLage(bezuege, g.unten, g.oben);
  /** Randvermerk eines Kennwerts außerhalb der Skala, rechtsbündig über bzw. unter dem Bild. */
  const randvermerk = (b: Bezug, richtung: 'darueber' | 'darunter') => (
    <div
      aria-hidden="true"
      data-lfh={`verlauf-kennwert-${richtung}`}
      style={{
        ...schriftStil('meta'),
        color: rollen.gedaempft,
        gridColumn: 2,
        textAlign: 'end',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      {richtung === 'darueber' ? '▲' : '▼'} {bezugText(b)}
    </div>
  );

  return (
    <div
      data-lfh="verlauf"
      style={{
        display: 'grid',
        gridTemplateColumns: 'auto minmax(0, 1fr)',
        columnGap: token.marginXS,
      }}
    >
      {lage.darueber && randvermerk(lage.darueber, 'darueber')}
      {/* Meterangaben neben dem Bild statt darin: im Bild lägen sie auf der Kurve. */}
      <div
        aria-hidden="true"
        style={{
          ...monoStil('monoFein'),
          color: rollen.gedaempft,
          gridColumn: 1,
          position: 'relative',
          minWidth: '7ch',
        }}
      >
        {[...linien].reverse().map((cm) => (
          <span
            key={cm}
            data-lfh="verlauf-hoehe"
            style={{
              position: 'absolute',
              insetInlineEnd: 0,
              top: `calc(${RAND}px + ${anteil(cm)} * (100% - ${RAND + ACHSE}px))`,
              transform: 'translateY(-50%)',
              whiteSpace: 'nowrap',
            }}
          >
            {wasserstandMeter(cm)} m
          </span>
        ))}
      </div>
      <Diagramm
        aussage={verlaufsAussage(g.minCm, g.maxCm, richtung, bezuege)}
        hoehe={bildHoehe}
        ersatzBreite={ERSATZ_BREITE}
        anzahl={g.punkte.length}
        stelleAn={(x, _y, f) =>
          naechsterPunkt(
            geometrie(f.breite, f.hoehe)!.punkte.map((p) => p.x),
            x,
          )
        }
        anker={(i, f) => {
          const p = geometrie(f.breite, f.hoehe)!.punkte[i];
          return { x: p.x, y: p.y + RAND };
        }}
        ablesung={(i) => {
          const p = g.punkte[i];
          return { kopf: zeit(p.t), wert: `${wasserstandMeter(p.cm)} m` };
        }}
      >
        {({ breite, hoehe, aktiv }) => {
          const gb = geometrie(breite, hoehe)!;
          const innen = hoehe - RAND - ACHSE;
          const prognoseY = prognoseCm != null ? gb.yFuer(prognoseCm) : null;
          const kennwertY = lage.imBild.map((b) => gb.yFuer(b.cm));
          // Prognose (links) und Kennwerte (rechts) teilen sich die Zeilen: keine deckt die andere.
          const [prognoseTextY, ...kennwertTextY] = beschriftungsLagen([
            prognoseY ?? -1000,
            ...kennwertY,
          ]);
          const marke = aktiv != null ? gb.punkte[aktiv] : gb.letzter;
          const achse = ticks.map((tick) => ({
            x: zeitX(gb.fenster, tick.t, breite),
            text: tick.stunde,
            t: tick.t,
          }));
          return (
            <g transform={`translate(0 ${RAND})`}>
              {linien.map((cm) => (
                <g key={cm} data-lfh="verlauf-hoehenlinie">
                  <Grundlinie y={gb.yFuer(cm)} breite={breite} rolle="rasterLinie" />
                </g>
              ))}
              <Grundlinie y={innen} breite={breite} />
              {achse
                .filter((e) => e.text === '00')
                .map((e) => {
                  const rechts = e.x > breite - 64;
                  return (
                    <g key={e.t} data-lfh="verlauf-tageswechsel">
                      <line
                        x1={e.x}
                        x2={e.x}
                        y1={0}
                        y2={innen}
                        stroke={rollen.rasterLinie}
                        strokeWidth={1}
                      />
                      <text
                        x={rechts ? e.x - 3 : e.x + 3}
                        y={innen - 4}
                        textAnchor={rechts ? 'end' : 'start'}
                        fill={rollen.schwach}
                        style={monoStil('monoFein')}
                      >
                        {datum(iso(e.t), konv)}
                      </text>
                    </g>
                  );
                })}
              {prognoseY != null && prognoseCm != null && (
                <g data-lfh="verlauf-prognose">
                  <Bezugslinie y={prognoseY} breite={breite} strich="4 3" />
                  {/* Direkt an der Hilfslinie beschriftet; oben am Rand steht der Text darunter statt außerhalb. */}
                  <text x={2} y={prognoseTextY} fill={rollen.gedaempft} style={schriftStil('meta')}>
                    Prognose {wasserstandMeter(prognoseCm)} m
                  </text>
                </g>
              )}
              {lage.imBild.map((b, i) => (
                <g key={b.wort} data-lfh="verlauf-kennwert">
                  <Bezugslinie y={kennwertY[i]} breite={breite} strich="none" />
                  <text
                    x={breite - 2}
                    y={kennwertTextY[i]}
                    textAnchor="end"
                    fill={rollen.gedaempft}
                    style={schriftStil('meta')}
                  >
                    {bezugText(b)}
                  </text>
                </g>
              ))}
              <Verlaufspfad kennung="verlauf-linie" d={gb.d} />
              {aktiv != null && <Ablesungslinie x={marke.x} hoehe={innen} />}
              <Punktmarke x={marke.x} y={marke.y} />
              <Zeitachse eintraege={achse} y={innen + ACHSE_LUFT} breite={breite} />
            </g>
          );
        }}
      </Diagramm>
      {lage.darunter && randvermerk(lage.darunter, 'darunter')}
    </div>
  );
}

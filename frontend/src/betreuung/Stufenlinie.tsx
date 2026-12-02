import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import { schriftStil, useRollen } from '../components/instrument';
import {
  Ablesungslinie,
  Bezugslinie,
  Diagramm,
  Grundlinie,
  Punktmarke,
  Verlaufspfad,
  naechsterPunkt,
} from '../components/instrument/diagramm';
import { stufenGeometrie, type Stufe } from './standlinieKern';

/** Breite vor der ersten Messung und Seitenverhältnis des Bilds (Breite zu Zeichenhöhe). */
const BREITE = 600;
const HOEHE = 96;
/** Rand oben und unten in px, damit Strich und Punkte nicht abgeschnitten werden. */
const RAND = 6;
/** Durchmesser der Meldepunkte (≥ 8 px). */
const PUNKT = 8;
/** Höchste Bildhöhe in px. */
const MAX_HOEHE = 140;
/**
 * Höchste Breite der Figur: die Breite, bei der das Bild seine Höchsthöhe erreicht. Breiter
 * wüchse die Linie nur noch in die Länge, und die Zeiten der Beschriftung stünden weit
 * auseinander.
 */
const MAX_BREITE = Math.floor((MAX_HOEHE * BREITE) / (HOEHE + 2 * RAND));

/** Höhe des Bilds zur gemessenen Breite: im Seitenverhältnis, höchstens {@link MAX_HOEHE}. */
const bildHoehe = (breite: number) => Math.min(MAX_HOEHE, (breite * (HOEHE + 2 * RAND)) / BREITE);

/** Wire-Zeit einer Stufe zurück in den Wire-String für die Zeitanzeige. */
function wire(t: number): string {
  return new Date(t).toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Stufenlinie einer Meldereihe über die Zeit (LLH-1076, design.md D7; seit LLH-1347 auch die
 * Belegung einer Betreuungsstelle) aus dem Diagramm-Baukasten (ADR-0139, LLH-2359); Regeln im
 * Kern `standlinieKern.ts`: nur gültige Meldungen, Stufe statt Schräge, Ende an der jüngsten
 * Meldung, y ab 0.
 *
 * Eine Reihe: keine Legende, die Linie trägt die Bedienfarbe nicht (sie ist kein Bedienziel) und
 * keine Statusfarbe (kein Zustand), sondern die Textfarbe; die Bezugsgröße (Plangröße, Kapazität)
 * steht gestrichelt mit Wort und Zahl daneben. Zugänglich als EIN Bild mit Aussage; Beschriftungen
 * sind `aria-hidden`. Die Ablesung (Zeiger, Pfeiltasten) nennt je Meldung Zahl und Zeit. Die
 * Tabelle dazu ist der Verlauf darunter.
 *
 * Mit weniger als zwei Meldungen entfällt die Linie ganz (Abwesenheit, keine leere Achse).
 */
export default function Stufenlinie({
  stufen,
  bezug,
  aussage,
  punktWert,
  kennung,
}: {
  stufen: readonly Stufe[];
  /** Gestrichelte Bezugslinie mit Wortlaut („Plangröße 380“); `null` ohne Bezugsgröße. */
  bezug: { wert: number; text: string } | null;
  /** Zugänglicher Name des Bildes; `von`/`bis` sind die formatierten Zeiten der Enden. */
  aussage: (von: string, bis: string) => string;
  /** Zahl einer Meldung in Worten für die Ablesung („≈ 64 evakuiert“). */
  punktWert: (stufe: Stufe) => string;
  /** `data-lfh` der Figur. */
  kennung: string;
}) {
  const { token, rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  if (!stufenGeometrie(stufen, bezug?.wert ?? null, BREITE, HOEHE)) return null;

  const zeit = (s: Stufe) => zeitKurz(wire(s.t), konventionen);
  const erste = stufen[0];
  const letzte = stufen[stufen.length - 1];
  const beschriftung = { ...schriftStil('meta'), color: rollen.schwach };
  const geometrie = (breite: number) =>
    stufenGeometrie(stufen, bezug?.wert ?? null, breite, bildHoehe(breite) - 2 * RAND)!;

  return (
    <figure
      data-lfh={kennung}
      style={{ margin: 0, marginBottom: token.marginSM, maxWidth: MAX_BREITE }}
    >
      <Diagramm
        aussage={aussage(zeit(erste), zeit(letzte))}
        hoehe={bildHoehe}
        ersatzBreite={BREITE}
        anzahl={stufen.length}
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
          const s = stufen[i];
          // Die Zahl steht in Worten („≈ 64 evakuiert“) und nimmt die Textschrift; die Uhrzeit ist der Wert.
          return { kopf: punktWert(s), wert: zeit(s), text: `${punktWert(s)} · ${zeit(s)}` };
        }}
      >
        {({ breite, hoehe, aktiv }) => {
          const g = geometrie(breite);
          const innen = hoehe - 2 * RAND;
          return (
            <g transform={`translate(0 ${RAND})`}>
              {/* Grundlinie bei 0: zurückhaltend, ohne Raster. */}
              <Grundlinie y={innen} breite={breite} />
              {g.bezugY != null && (
                <Bezugslinie kennung="standlinie-bezug" y={g.bezugY} breite={breite} />
              )}
              {aktiv != null && <Ablesungslinie x={g.punkte[aktiv].x} hoehe={innen} />}
              <Verlaufspfad kennung="standlinie-stufen" d={g.d} />
              {g.punkte.map((p, i) => (
                // Position statt Zeit: zwei gültige Meldungen können denselben Zeitpunkt tragen.
                <Punktmarke key={i} x={p.x} y={p.y} r={PUNKT / 2} />
              ))}
            </g>
          );
        }}
      </Diagramm>
      <figcaption
        aria-hidden="true"
        style={{
          ...beschriftung,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          gap: token.marginXS,
          marginTop: token.marginXXS,
        }}
      >
        <span>{zeit(erste)}</span>
        {bezug && (
          <span>
            <span style={{ letterSpacing: 2 }}>- - </span>
            {bezug.text}
          </span>
        )}
        <span>{zeit(letzte)}</span>
      </figcaption>
    </figure>
  );
}

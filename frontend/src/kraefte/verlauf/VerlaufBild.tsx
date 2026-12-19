/**
 * Bild des Kräfteverlaufs (LLH-2297): oben die Stärke als Stufenlinie mit „vor Ort“ hell darunter,
 * je Einheit eine Zeile mit ihren Perioden, unten die Stundenleiste. Gezeichnet mit dem
 * Diagramm-Baukasten (ADR-0139), gerechnet nur im Kern (`verlaufKern.ts`).
 *
 * Zwei Orte: die Darstellung „Verlauf“ der Kräfteübersicht (`Kraefteverlauf.tsx`, ein Bild) und der
 * Block „Kräfteverlauf“ des Einsatzberichts (LLH-2546, Entwurf
 * `docs/superpowers/specs/2026-12-19-w115aoeg-kraefteverlauf-einsatzbericht-design.md`). Ein SVG
 * bricht auf Papier nicht um; der Bericht zeichnet deshalb mehrere Stücke über `zeilen`, nur das
 * erste mit der Stärke (`mitStaerke`), jedes mit eigener Stundenleiste.
 */
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitKurz } from '../../anzeige/zeitDarstellung';
import { ZUSTAND_GRUND } from '../../api/abrufZustand';
import { monoStil, schriftStil, useRollen } from '../../components/instrument';
import {
  Ablesungslinie,
  Diagramm,
  Grundlinie,
  Legende,
  Spannenbalken,
  Verlaufspfad,
  naechsterPunkt,
  spannenGeometrie,
  stufenPfad,
  stundenTicks,
  wertskala,
  zeitX,
  type LegendenFarbe,
  type Zeitfenster,
} from '../../components/instrument/diagramm';
import {
  PHASE_WORT,
  ART_PARTIZIP,
  ablesestellen,
  einheitenAn,
  hoechststand,
  msWire,
  staerkeAn,
  stundenSchritt,
  type Kraefteverlauf as Verlauf,
  type Staerkestufe,
  type VerlaufPhase,
} from './verlaufKern';

/** Breite vor der ersten Messung (und in jsdom). */
const ERSATZ_BREITE = 900;
/** Höhe der Stärke-Fläche, Zeilenhöhe und Balkenhöhe in px. */
const STAERKE_HOEHE = 110;
const OBEN = 8;
const ABSTAND = 20;
const ZEILE = 28;
const BALKEN = 14;
/** Raum unter den Zeilen für die Stundenmarken. */
const ACHSE = 22;

/** Spalten links (Namen) und rechts (Ende), aus der gemessenen Breite. Rein. */
export function spalten(breite: number): { namen: number; ende: number; feld: number } {
  const namen = Math.round(Math.min(180, Math.max(96, breite * 0.22)));
  const ende = Math.round(Math.min(132, Math.max(84, breite * 0.16)));
  return { namen, ende, feld: Math.max(40, breite - namen - ende) };
}

/** Oberkante der ersten Einheitenzeile, mit oder ohne Stärke darüber. */
function zeilenOben(mitStaerke: boolean): number {
  return mitStaerke ? OBEN + STAERKE_HOEHE + ABSTAND : OBEN;
}

/** Höhe eines Bildes mit `zeilen` Einheitenzeilen. Rein. */
export function bildHoehe(zeilen: number, mitStaerke = true): number {
  return zeilenOben(mitStaerke) + Math.max(1, zeilen) * ZEILE + ACHSE;
}

/** Punkte einer Reihe im Fenster: Stand am Beginn, jede Stufe darin, Stand am Ende. Rein. */
export function reihenPunkte(
  stufen: readonly Staerkestufe[],
  fenster: Zeitfenster,
  wert: (s: { imEinsatz: number; vorOrt: number }) => number,
  x: (t: number) => number,
  y: (w: number) => number,
): { x: number; y: number }[] {
  const punkte = [{ x: x(fenster.von), y: y(wert(staerkeAn(stufen, fenster.von))) }];
  for (const s of stufen) {
    if (s.t <= fenster.von || s.t > fenster.bis) continue;
    punkte.push({ x: x(s.t), y: y(wert(s)) });
  }
  punkte.push({ x: x(fenster.bis), y: y(wert(staerkeAn(stufen, fenster.bis))) });
  return punkte;
}

/** Kürzt einen Namen auf etwa `px` Breite (Schätzung 7,2 px je Zeichen). Rein. */
export function kuerze(name: string, px: number): string {
  const max = Math.max(4, Math.floor(px / 7.2));
  return name.length <= max ? name : `${name.slice(0, max - 1)}…`;
}

export interface VerlaufBildProps {
  verlauf: Verlauf;
  fenster: Zeitfenster;
  /** Der Verlauf endet jetzt (nicht am Abschluss): Jetzt-Linie. */
  laufend: boolean;
  /** Ausschnitt der Einheitenzeilen `[von, bis)`; ohne alle. */
  zeilen?: { von: number; bis: number };
  /** Stärke über den Zeilen zeichnen (Standard). */
  mitStaerke?: boolean;
  kennung?: string;
  ersatzBreite?: number;
  /** Text an Stelle der Stärke, wenn sie fehlt (`verlauf.stufen` `null`). */
  ohneStaerke?: string;
}

export function VerlaufBild({
  verlauf,
  fenster,
  laufend,
  zeilen: ausschnitt,
  mitStaerke = true,
  kennung = 'kraefteverlauf-bild',
  ersatzBreite = ERSATZ_BREITE,
  ohneStaerke = `Personal ${ZUSTAND_GRUND.gesperrt}`,
}: VerlaufBildProps) {
  const { rollen } = useRollen();
  const { konventionen } = useAnzeigeKonventionen();
  const zeit = (t: number) => zeitKurz(msWire(t), konventionen);
  const stellen = ablesestellen(fenster, konventionen);
  const stufen = verlauf.stufen;
  const von = ausschnitt?.von ?? 0;
  const bis = ausschnitt?.bis ?? verlauf.zeilen.length;
  const zeilenDesBilds = verlauf.zeilen.slice(von, bis);
  const werte = stufen ? stufen.map((s) => s.imEinsatz) : [];
  // Oben eine ganze Zahl mit etwas Luft: „9,9“ Personen gibt es nicht.
  const oben = Math.ceil(Math.max(0, ...werte) * 1.1);
  const skala = wertskala(werte, STAERKE_HOEHE, { abNull: true, mindestOben: 4, zusatz: [oben] });
  const hoehe = bildHoehe(zeilenDesBilds.length, mitStaerke);
  const zeilenAb = zeilenOben(mitStaerke);
  const grund = OBEN + STAERKE_HOEHE;
  const xIn = (breite: number) => {
    const s = spalten(breite);
    return (t: number) => s.namen + zeitX(fenster, t, s.feld);
  };
  const yStaerke = (w: number) => OBEN + skala.y(w);

  const spitze = stufen ? hoechststand(stufen, fenster.bis) : null;
  const aussage = mitStaerke
    ? [
        'Kräfteverlauf',
        stufen
          ? `Stärke ${zeit(fenster.bis)}: ${staerkeAn(stufen, fenster.bis).imEinsatz}` +
            (spitze ? `, höchste ${spitze.wert} um ${zeit(spitze.t)}` : '')
          : null,
        `${verlauf.zeilen.length} ${verlauf.zeilen.length === 1 ? 'Einheit' : 'Einheiten'} seit ${zeit(fenster.von)}`,
      ]
        .filter(Boolean)
        .join(', ')
    : `Kräfteverlauf, Einheiten ${von + 1} bis ${von + zeilenDesBilds.length} von ${verlauf.zeilen.length}`;

  const farbe = (ton: VerlaufPhase) => phasenFarbe(rollen, ton);

  const meta = { ...schriftStil('meta'), fill: rollen.schwach } as const;

  return (
    <Diagramm
      kennung={kennung}
      aussage={aussage}
      hoehe={hoehe}
      ersatzBreite={ersatzBreite}
      anzahl={stellen.length}
      stelleAn={(x, _y, f) => {
        const zu = xIn(f.breite);
        return naechsterPunkt(
          stellen.map((t) => zu(t)),
          x,
        );
      }}
      anker={(i, f) => {
        const t = stellen[i];
        const y = mitStaerke && stufen ? yStaerke(staerkeAn(stufen, t).imEinsatz) : OBEN;
        return { x: xIn(f.breite)(t), y };
      }}
      ablesung={(i) => {
        const t = stellen[i];
        const einheiten = einheitenAn(verlauf.zeilen, t);
        const kopf = i === stellen.length - 1 && laufend ? `jetzt ${zeit(t)}` : zeit(t);
        if (!stufen) {
          return {
            kopf,
            wert: String(einheiten),
            zeilen: [],
            text: `${kopf}: ${einheiten} Einheiten`,
          };
        }
        const s = staerkeAn(stufen, t);
        return {
          kopf,
          wert: String(s.imEinsatz),
          zeilen: [
            { wort: PHASE_WORT.vor_ort, wert: String(s.vorOrt) },
            { wort: PHASE_WORT.alarmiert, wert: String(s.imEinsatz - s.vorOrt) },
            { wort: 'Einheiten', wert: String(einheiten) },
          ],
          text:
            `${kopf}: Stärke ${s.imEinsatz}, vor Ort ${s.vorOrt}, ` +
            `alarmiert ${s.imEinsatz - s.vorOrt}, ${einheiten} Einheiten`,
        };
      }}
    >
      {({ breite, aktiv }) => {
        const sp = spalten(breite);
        const x = xIn(breite);
        const unten = zeilenAb + zeilenDesBilds.length * ZEILE;
        const schritt = stundenSchritt(fenster, sp.feld);
        const ticks = stundenTicks(fenster, konventionen, schritt);
        const geometrie = spannenGeometrie(
          zeilenDesBilds.map((z) => z.phasen),
          fenster,
          fenster.bis,
          sp.feld,
          { zeilenHoehe: ZEILE, balkenHoehe: BALKEN },
        );
        const jetztX = laufend ? x(fenster.bis) : null;
        return (
          <g>
            {/* Stundenraster über Stärke und Zeilen. */}
            {ticks.map((t) => (
              <line
                key={t.t}
                x1={x(t.t)}
                x2={x(t.t)}
                y1={OBEN}
                y2={unten}
                stroke={rollen.linie}
                strokeWidth={1}
              />
            ))}
            {ticks.map((t) => (
              <text
                key={`b${t.t}`}
                x={x(t.t)}
                y={unten + 6}
                textAnchor="middle"
                dominantBaseline="hanging"
                fill={rollen.schwach}
                style={monoStil('monoFein')}
              >
                {t.stunde}
              </text>
            ))}

            {/* Stärke: Wortmarke, Skala, Fläche vor Ort, Linie im Einsatz. */}
            {mitStaerke && (
              <text x={0} y={OBEN} dominantBaseline="hanging" style={meta}>
                Stärke
              </text>
            )}
            {mitStaerke && stufen && (
              <>
                <text
                  x={sp.namen - 8}
                  y={yStaerke(skala.oben)}
                  textAnchor="end"
                  dominantBaseline="hanging"
                  fill={rollen.schwach}
                  style={monoStil('monoFein')}
                >
                  {skala.oben}
                </text>
                <text
                  x={sp.namen - 8}
                  y={grund}
                  textAnchor="end"
                  fill={rollen.schwach}
                  style={monoStil('monoFein')}
                >
                  0
                </text>
                <path
                  data-lfh="kraefteverlauf-vor-ort"
                  d={`${stufenPfad(
                    reihenPunkte(stufen, fenster, (s) => s.vorOrt, x, yStaerke),
                  )} V ${grund} H ${x(fenster.von)} Z`}
                  fill={rollen.flaeche3}
                  stroke="none"
                />
                <g transform={`translate(${sp.namen} 0)`}>
                  <Grundlinie y={grund} breite={sp.feld} rolle="linieStark" />
                </g>
                <Verlaufspfad
                  kennung="kraefteverlauf-staerke"
                  d={stufenPfad(reihenPunkte(stufen, fenster, (s) => s.imEinsatz, x, yStaerke))}
                />
              </>
            )}
            {mitStaerke && !stufen && (
              <text x={sp.namen} y={OBEN + STAERKE_HOEHE / 2} style={meta}>
                Stärke: {ohneStaerke}
              </text>
            )}

            {/* Je Einheit eine Zeile: Name links, Balken, Ende rechts. */}
            {zeilenDesBilds.map((z, i) => {
              const y = zeilenAb + i * ZEILE;
              return (
                <g key={z.einheitId} data-lfh="kraefteverlauf-zeile">
                  <text
                    x={0}
                    y={y + ZEILE / 2}
                    dominantBaseline="central"
                    fill={z.aufgeloest ? rollen.gedaempft : rollen.text}
                    style={schriftStil('text')}
                  >
                    {kuerze(z.name, sp.namen - 12)}
                  </text>
                  <text
                    x={breite}
                    y={y + ZEILE / 2}
                    textAnchor="end"
                    dominantBaseline="central"
                    style={meta}
                  >
                    {z.ende ? `${ART_PARTIZIP[z.ende.art]} ${zeit(z.ende.t)}` : 'im Einsatz'}
                  </text>
                </g>
              );
            })}
            <g transform={`translate(${sp.namen} ${zeilenAb})`}>
              <Spannenbalken zeilen={geometrie} farbe={farbe} />
            </g>

            {jetztX != null && (
              <line
                data-lfh="diagramm-jetzt"
                x1={jetztX}
                x2={jetztX}
                y1={OBEN}
                y2={unten}
                stroke={rollen.text}
                strokeWidth={1.5}
              />
            )}
            {aktiv != null && (
              <g transform={`translate(${x(stellen[aktiv])} 0)`}>
                <Ablesungslinie x={0} hoehe={unten} />
              </g>
            )}
          </g>
        );
      }}
    </Diagramm>
  );
}

/** Farbe der Spanne je Phase, im Bild und in der Legende. */
function phasenFarbe(rollen: ReturnType<typeof useRollen>['rollen'], ton: VerlaufPhase) {
  return ton === 'vor_ort'
    ? { fuellung: rollen.steuerRahmen, kante: rollen.gedaempft }
    : { fuellung: rollen.flaeche3, kante: rollen.steuerRahmen };
}

/** Einträge der Legende: die zwei Phasen, die offene Spanne, die Fläche der Stärke vor Ort. */
const LEGENDE = ['alarmiert', 'vor_ort', 'laufend', 'staerke'] as const;
type LegendenEintrag = (typeof LEGENDE)[number];
const LEGENDE_WORT: Record<LegendenEintrag, string> = {
  alarmiert: PHASE_WORT.alarmiert,
  vor_ort: PHASE_WORT.vor_ort,
  laufend: 'noch im Einsatz',
  staerke: 'Stärke vor Ort',
};

/** Legende des Bilds (feste `Legende` des Baukastens, LLH-2562). */
export function VerlaufLegende({ laufend }: { laufend: boolean }) {
  const { token, rollen } = useRollen();
  const farbe = (k: LegendenEintrag): LegendenFarbe => {
    if (k === 'alarmiert' || k === 'vor_ort') return phasenFarbe(rollen, k);
    if (k === 'laufend')
      return { fuellung: 'transparent', kante: rollen.gedaempft, gestrichelt: true };
    return rollen.flaeche3;
  };
  return (
    <div style={{ marginTop: token.marginXS }}>
      <Legende
        kennung="kraefteverlauf-legende"
        folge={LEGENDE.filter((k) => laufend || k !== 'laufend')}
        wort={(k) => LEGENDE_WORT[k]}
        farbe={farbe}
      />
    </div>
  );
}

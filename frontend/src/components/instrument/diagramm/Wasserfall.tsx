/**
 * Vorgangs-Wasserfall (LLH-2360, ADR-0139): je Vorgang eine Zeile mit Spannen je Phase auf der
 * Zeitachse, damit sichtbar wird, wo ein Vorgang hängt. Erste Abnehmer: Nachforderungen und
 * Einzelaufträge, Ansicht „Verlauf“. Die Regeln rechnet `wasserfallKern.ts`.
 *
 *  - Links der Name als Verweis auf den Vorgang (eine Verknüpfung steht an beiden Enden), in der
 *    Mitte EIN Bild (`Diagramm`) mit Zeitachse, Spannen und Jetzt-Linie, rechts die Dauer in Mono,
 *    bei offenen das Wort „offen“ davor, bei abgebrochenen das Wort statt der Dauer.
 *  - Eine offene Phase ist ungefüllt und gestrichelt bis jetzt (`Spannenbalken`), ein Abbruch
 *    eine gepunktete Strecke bis zu einem Querstrich.
 *  - Ablesung je Zeile per Zeiger, Finger oder Pfeil hoch/runter: je Phase Beginn, Ende, Dauer.
 *  - Farben je Phase vom Aufrufer (`vorgangsPhaseFarbe`), das Wort steht in Legende und Ablesung.
 */
import dayjs from 'dayjs';
import { Link } from 'react-router';
import { useAnzeigeKonventionen } from '../../../anzeige/AnzeigeKonventionenContext';
import { uhrzeit, zeitKurz } from '../../../anzeige/zeitDarstellung';
import { monoStil, schriftStil, useRollen } from '../rollenwerte';
import Diagramm from './Diagramm';
import { zeileAn } from './ablesung';
import { spannenGeometrie } from './spannen';
import { Ablesungsband, JetztLinie, Zeitachse } from './Zeichen';
import { Spannenbalken } from './Formen';
import {
  abbruchStrecke,
  phasenAblesung,
  stundenSchritt,
  wasserfallFenster,
  zeilenStand,
  zeilenWert,
  type Vorgangszeile,
} from './wasserfallKern';
import { jetztX, stundenTicks, zeitX } from './zeitskala';

export interface WasserfallZeile<T extends string> extends Vorgangszeile<T> {
  id: number | string;
  /** Name des Vorgangs („1× RTW“, „#4 · Logistiktrupp“). */
  name: string;
  /** Zweite Zeile unter dem Namen (Adressat, Auftragstext). */
  zusatz?: string | null;
  /** Ziel des Verweises; ohne bleibt der Name Text. */
  pfad?: string | null;
  /** Hinweis in der Ablesung („Quittung 2 von 3“). */
  hinweis?: string | null;
}

export interface WasserfallProps<T extends string> {
  zeilen: readonly WasserfallZeile<T>[];
  /** Die Phasen in ihrer Folge. */
  reihe: readonly T[];
  worte: Record<T, string>;
  farbe: (ton: T) => { fuellung: string; kante: string };
  /** Uhr der Seite (ms, Serveruhr). */
  jetzt: number;
  /** Aussage des Bilds für Vorleser. */
  aussage: string;
  kennung?: string;
}

/** Zeilenhöhe; der Name hat zwei Zeilen. */
const ZEILE = 34;
const BALKEN = 14;
/** Platz der Zeitachse über den Zeilen und des Worts „jetzt“ darunter. */
const OBEN = 20;
const UNTEN = 16;
const ERSATZ_BREITE = 640;

export default function Wasserfall<T extends string>({
  zeilen,
  reihe,
  worte,
  farbe,
  jetzt,
  aussage,
  kennung = 'wasserfall',
}: WasserfallProps<T>) {
  const { token, rollen } = useRollen();
  const { konventionen: konv } = useAnzeigeKonventionen();
  const fenster = wasserfallFenster(zeilen, jetzt);
  if (!fenster) return null;
  const n = zeilen.length;
  const feldHoehe = n * ZEILE;
  const uhr = (ms: number) => zeitKurz(dayjs(ms), konv, jetzt);
  const ticksFuer = (breite: number) =>
    stundenTicks(fenster, konv, stundenSchritt(fenster.bis - fenster.von, breite));
  const geometrie = (breite: number) =>
    spannenGeometrie(
      zeilen.map((z) => z.phasen),
      fenster,
      jetzt,
      breite,
      { zeilenHoehe: ZEILE, balkenHoehe: BALKEN },
    );

  // Die Spalten neben dem Bild beginnen unter der Zeitachse; `padding` als ein Wert, weil React
  // ein später gesetztes `padding: 0` über ein früheres `paddingTop` legt.
  const spalte = {
    display: 'grid',
    gridAutoRows: ZEILE,
    listStyle: 'none',
    margin: 0,
    padding: `${OBEN}px 0 0`,
  } as const;

  return (
    <div data-lfh={kennung} style={{ display: 'grid', gap: token.paddingXS }}>
      <ul
        aria-label="Legende"
        data-lfh="wasserfall-legende"
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexWrap: 'wrap',
          gap: `${token.paddingXXS}px ${token.paddingSM}px`,
          ...schriftStil('textKlein'),
          color: rollen.gedaempft,
        }}
      >
        {reihe.map((t) => (
          <li key={t} style={{ display: 'flex', alignItems: 'center', gap: token.marginXS }}>
            <span
              aria-hidden="true"
              style={{
                width: 12,
                height: 10,
                borderRadius: 2,
                background: farbe(t).fuellung,
                boxShadow: `inset 0 0 0 1px ${farbe(t).kante}`,
              }}
            />
            {worte[t]}
          </li>
        ))}
        <li style={{ display: 'flex', alignItems: 'center', gap: token.marginXS }}>
          <span
            aria-hidden="true"
            style={{
              width: 12,
              height: 10,
              borderRadius: 2,
              outline: `1px dashed ${rollen.text2}`,
              outlineOffset: -1,
            }}
          />
          offen, bis jetzt
        </li>
      </ul>
      <div
        style={{
          display: 'grid',
          // Die Namen wachsen höchstens auf ein Viertel: eine feste Obergrenze füllte das Raster
          // vor dem Bild auf, und am Handy bliebe dem Bild keine Breite.
          gridTemplateColumns: 'minmax(6rem, min(15rem, 25%)) minmax(0, 1fr) auto',
          columnGap: token.paddingSM,
        }}
      >
        <ul style={spalte}>
          {zeilen.map((z) => (
            <li
              key={z.id}
              data-lfh="wasserfall-name"
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                minWidth: 0,
              }}
            >
              {z.pfad ? (
                <Link
                  to={z.pfad}
                  style={{
                    ...schriftStil('textKlein'),
                    fontWeight: 500,
                    color: rollen.bedienText,
                    ...EINZEILIG,
                  }}
                >
                  {z.name}
                </Link>
              ) : (
                <span style={{ ...schriftStil('textKlein'), fontWeight: 500, ...EINZEILIG }}>
                  {z.name}
                </span>
              )}
              {z.zusatz && (
                <span
                  style={{ ...schriftStil('meta'), color: rollen.gedaempft, ...EINZEILIG }}
                  title={z.zusatz}
                >
                  {z.zusatz}
                </span>
              )}
            </li>
          ))}
        </ul>
        <Diagramm
          kennung={`${kennung}-bild`}
          aussage={aussage}
          hoehe={OBEN + feldHoehe + UNTEN}
          ersatzBreite={ERSATZ_BREITE}
          anzahl={n}
          richtung="senkrecht"
          stelleAn={(_x, y) => zeileAn(y, OBEN, ZEILE, n)}
          anker={(i, f) => {
            const z = geometrie(f.breite)[i];
            const x = z.balken.length ? z.balken[z.balken.length - 1].x1 : f.breite / 2;
            return { x: Math.min(f.breite, x), y: OBEN + z.y + 4 };
          }}
          ablesung={(i) => {
            const z = zeilen[i];
            const wert = zeilenWert(z, jetzt);
            const phasen = phasenAblesung(z, reihe, worte, jetzt, uhr).map((p) => ({
              wort: p.wort,
              wert: p.wert,
              farbe: p.ton ? farbe(p.ton).fuellung : undefined,
            }));
            const zeilenListe = z.hinweis ? [...phasen, { wort: z.hinweis, wert: '' }] : phasen;
            const kopfWert = wert.offen ? `offen ${wert.text}` : wert.text;
            return {
              kopf: z.name,
              wert: kopfWert,
              zeilen: zeilenListe,
              text: [
                `${z.name}: ${kopfWert}`,
                ...phasen.map((p) => `${p.wort} ${p.wert}`),
                ...(z.hinweis ? [z.hinweis] : []),
              ].join(' · '),
            };
          }}
        >
          {({ breite, aktiv }) => {
            const g = geometrie(breite);
            const jx = jetztX(fenster, jetzt, breite);
            const ticks = ticksFuer(breite);
            return (
              <>
                {ticks.map((t) => {
                  const x = zeitX(fenster, t.t, breite);
                  return (
                    <line
                      key={t.t}
                      x1={x}
                      x2={x}
                      y1={OBEN - 4}
                      y2={OBEN + feldHoehe}
                      stroke={rollen.linie}
                      strokeWidth={1}
                    />
                  );
                })}
                <Zeitachse
                  y={2}
                  breite={breite}
                  eintraege={ticks.map((t) => ({
                    x: zeitX(fenster, t.t, breite),
                    text: uhrzeit(dayjs(t.t), konv),
                  }))}
                />
                <g transform={`translate(0 ${OBEN})`}>
                  {aktiv != null && (
                    <Ablesungsband x={0} y={g[aktiv].y + 2} breite={breite} hoehe={ZEILE - 4} />
                  )}
                  <Spannenbalken zeilen={g} farbe={farbe} />
                  {zeilen.map((z, i) => {
                    const s = abbruchStrecke(z);
                    if (!s) return null;
                    const x0 = Math.max(0, zeitX(fenster, s.von, breite));
                    const x1 = Math.max(x0, Math.min(breite, zeitX(fenster, s.bis, breite)));
                    const mitte = g[i].y + ZEILE / 2;
                    return (
                      <g key={z.id} data-lfh="wasserfall-abbruch">
                        <line
                          x1={x0}
                          x2={x1}
                          y1={mitte}
                          y2={mitte}
                          stroke={rollen.gedaempft}
                          strokeWidth={1.5}
                          strokeDasharray="2 3"
                        />
                        <line
                          x1={x1}
                          x2={x1}
                          y1={mitte - BALKEN / 2}
                          y2={mitte + BALKEN / 2}
                          stroke={rollen.gedaempft}
                          strokeWidth={2}
                        />
                      </g>
                    );
                  })}
                  {jx != null && <JetztLinie x={jx} hoehe={feldHoehe} />}
                </g>
              </>
            );
          }}
        </Diagramm>
        <ul style={spalte}>
          {zeilen.map((z) => {
            const w = zeilenWert(z, jetzt);
            const stand = zeilenStand(z);
            return (
              <li
                key={z.id}
                data-lfh="wasserfall-dauer"
                data-stand={stand}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-end',
                  gap: token.marginXS,
                  whiteSpace: 'nowrap',
                }}
              >
                {/* „offen“ ist ein Stand, keine Warnung: das Wort in Textfarbe, ohne Statusfläche. */}
                {w.offen && (
                  <span
                    style={{ ...schriftStil('textKlein'), fontWeight: 600, color: rollen.text }}
                  >
                    offen
                  </span>
                )}
                <span
                  style={
                    stand === 'abbruch'
                      ? { ...schriftStil('textKlein'), color: rollen.gedaempft }
                      : { ...monoStil('monoKlein'), color: rollen.text }
                  }
                >
                  {w.text}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

const EINZEILIG = {
  display: 'block',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
} as const;

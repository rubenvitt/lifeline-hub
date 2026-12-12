/**
 * Bilanz-Wasserfall (LLH-2361, ADR-0139): woraus ein Bestand entsteht. Start, Abgänge, Ende als
 * Säulen; die Regeln rechnet `bilanzKern.ts`, die Geometrie `saeulenGeometrie` mit Sockel.
 *
 *  - Jede Säule trägt ihre Zahl im Bild (über der Säule) und ihr Wort darunter. Die Worte stehen
 *    als Text unter dem Bild im selben Raster wie die Säulen, damit lange Worte („Notunterkunft“)
 *    am Handy umbrechen statt ineinander zu laufen; die Ablesung druckt nicht, Wort und Zahl schon.
 *  - Ein Abgang 0 ist eine Haarlinie auf seinem Stand; gestrichelte Verbindungslinien führen den
 *    Stand von Säule zu Säule.
 *  - Ablesung je Säule per Zeiger, Finger oder Pfeiltaste; die Endsäule zählt ihre Teile auf.
 *  - Farben je Ton vom Aufrufer.
 */
import { monoStil, schriftStil, useRollen } from '../rollenwerte';
import Diagramm from './Diagramm';
import { bandAn } from './ablesung';
import {
  bilanzAblesung,
  bilanzAussage,
  bilanzSaeulen,
  bilanzWert,
  type Bilanzschritt,
} from './bilanzKern';
import { Saeulen } from './Formen';
import { saeulenGeometrie } from './saeulen';
import { wertskala } from './wertskala';
import { Ablesungsband, Grundlinie } from './Zeichen';

export interface BilanzProps<K extends string> {
  /** Was bilanziert wird („Betroffene“); beginnt die Aussage. */
  titel: string;
  schritte: readonly Bilanzschritt<K>[];
  farbe: (schluessel: K) => string;
  /** Höhe der Säulenfläche in px. */
  hoehe?: number;
  ersatzBreite?: number;
  kennung?: string;
}

/** Platz über der höchsten Säule für ihre Zahl. */
const KOPF = 18;
/** Abstand zwischen den Säulen; darin laufen die Verbindungslinien. */
const LUECKE = 12;
/** Breiteste Säule (Entwurf: höchstens 56 px); schmaler steht sie mittig in ihrem Feld. */
const SAEULE_MAX = 56;

export default function Bilanz<K extends string>({
  titel,
  schritte,
  farbe,
  hoehe = 120,
  ersatzBreite = 360,
  kennung = 'bilanz',
}: BilanzProps<K>) {
  const { token, rollen } = useRollen();
  const ende = schritte[schritte.length - 1];
  const n = schritte.length;
  const b = bilanzSaeulen(schritte);
  const skala = wertskala([b.hoechster], hoehe - KOPF, { abNull: true, mindestOben: 1 });
  // Die Skala rechnet über die Höhe ohne Kopf; die Säulen stehen auf der Grundlinie darunter.
  const y = (v: number) => skala.y(v) + KOPF;
  const geometrie = (breite: number) =>
    saeulenGeometrie(
      b.baender,
      b.folge,
      breite,
      hoehe,
      { ...skala, y },
      {
        luecke: LUECKE,
        hoechstBreite: SAEULE_MAX,
        sockel: b.sockel,
      },
    );

  return (
    // Eine Spalte `minmax(0, 1fr)`: eine `auto`-Spalte nähme die Breite des Bildes an, das Bild
    // misst seine Breite an ihr, und am Handy bliebe die Ersatzbreite stehen (alpha rot 12.12.2026).
    <div
      data-lfh={kennung}
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: token.paddingXXS }}
    >
      <Diagramm
        kennung={`${kennung}-bild`}
        aussage={bilanzAussage(titel, schritte)}
        hoehe={hoehe + 1}
        ersatzBreite={ersatzBreite}
        anzahl={n}
        stelleAn={(x, _y, f) => bandAn(x, f.breite, n)}
        anker={(i, f) => {
          const s = geometrie(f.breite)[i];
          return { x: s.x + s.breite / 2, y: s.oben };
        }}
        ablesung={(i) => {
          const a = bilanzAblesung(schritte[i]);
          return {
            kopf: a.kopf,
            wert: a.wert,
            zeilen: a.zeilen.map((z) => ({
              wort: z.wort,
              wert: z.wert,
              farbe: farbe(z.schluessel),
            })),
          };
        }}
      >
        {({ breite, aktiv }) => {
          const saeulen = geometrie(breite);
          return (
            <>
              {aktiv != null && (
                <Ablesungsband
                  x={saeulen[aktiv].x - 1}
                  y={0}
                  breite={saeulen[aktiv].breite + 2}
                  hoehe={hoehe}
                />
              )}
              {saeulen.slice(0, -1).map((s, i) => {
                const yStand = y(b.staende[i]) + 0.5;
                return (
                  <line
                    key={i}
                    data-lfh="bilanz-verbinder"
                    x1={s.x + s.breite}
                    x2={saeulen[i + 1].x}
                    y1={yStand}
                    y2={yStand}
                    stroke={rollen.linieStark}
                    strokeWidth={1}
                    strokeDasharray="2 2"
                  />
                );
              })}
              <Saeulen kennung={`${kennung}-saeule`} saeulen={saeulen} farbe={farbe} />
              {saeulen.map((s, i) =>
                s.teile.length === 0 ? (
                  <line
                    key={`null-${i}`}
                    data-lfh="bilanz-null"
                    x1={s.x}
                    x2={s.x + s.breite}
                    y1={s.oben + 0.5}
                    y2={s.oben + 0.5}
                    stroke={rollen.text2}
                    strokeWidth={1}
                  />
                ) : null,
              )}
              {saeulen.map((s, i) => (
                <text
                  key={`zahl-${i}`}
                  data-lfh="bilanz-zahl"
                  x={s.x + s.breite / 2}
                  y={(schritte[i].art === 'ab' ? y(b.staende[i - 1] ?? 0) : s.oben) - 4}
                  textAnchor="middle"
                  fill={schritte[i].art === 'ab' ? rollen.text2 : rollen.text}
                  style={monoStil('monoFein')}
                >
                  {bilanzWert(schritte[i])}
                </text>
              ))}
              <Grundlinie y={hoehe + 0.5} breite={breite} rolle="linieStark" />
            </>
          );
        }}
      </Diagramm>
      {/* Gleiches Raster wie die Säulen: n gleiche Spalten, dazwischen die Lücke. */}
      <ul
        aria-hidden="true"
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'grid',
          gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
          columnGap: LUECKE,
        }}
      >
        {schritte.map((s, i) => (
          <li
            key={i}
            data-lfh="bilanz-wort"
            lang="de"
            style={{
              ...schriftStil('meta'),
              color: s.art === 'ab' ? rollen.gedaempft : rollen.text2,
              fontWeight: s.art === 'ab' ? undefined : 500,
              textAlign: 'center',
              hyphens: 'auto',
              overflowWrap: 'anywhere',
            }}
          >
            {s.wort}
          </li>
        ))}
      </ul>
      {/* Die Teile der Endsäule mit Wort und Zahl: die Ablesung druckt nicht. */}
      {ende?.teile?.length ? (
        <p
          data-lfh="bilanz-teile"
          style={{
            ...schriftStil('meta'),
            color: rollen.text2,
            margin: 0,
            display: 'flex',
            flexWrap: 'wrap',
            gap: `0 ${token.paddingXS}px`,
          }}
        >
          <span>{ende.wort}:</span>
          {ende.teile.map((t) => (
            <span
              key={t.schluessel}
              style={{ display: 'inline-flex', alignItems: 'center', gap: token.marginXXS }}
            >
              {/* SVG statt Hintergrund: die Druckwurzel setzt jeden Grund durchsichtig. */}
              <svg aria-hidden="true" width={10} height={10} data-lfh="bilanz-marke">
                <rect width={10} height={10} rx={2} fill={farbe(t.schluessel)} />
              </svg>
              {t.wort} <span style={monoStil('monoFein')}>{t.wert}</span>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

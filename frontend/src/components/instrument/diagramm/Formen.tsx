/**
 * Formen des Diagramm-Baukastens (LLH-2359, ADR-0139): Linie bzw. Stufe, gestapelte Säulen,
 * Spannenbalken. Die Geometrie rechnen die Kerne (`pfade.ts`, `saeulen.ts`, `spannen.ts`); hier
 * wird nur gezeichnet, Farben vom Aufrufer.
 */
import { useRollen } from '../rollenwerte';
import type { Saeule } from './saeulen';
import type { Spannenzeile } from './spannen';

/**
 * Eine Reihe als Pfad (`linienPfad` oder `stufenPfad`). Eine Reihe ohne Legende trägt keine
 * Status- und keine Bedienfarbe, sondern die Textfarbe.
 */
export function Verlaufspfad({ d, kennung }: { d: string; kennung?: string }) {
  const { rollen } = useRollen();
  return (
    <path
      data-lfh={kennung}
      d={d}
      fill="none"
      stroke={rollen.text}
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  );
}

/** Gestapelte Säulen; `farbe` je Schlüssel. `data-lfh`, `data-gesamt` je Säule für Tests. */
export function Saeulen<K extends string>({
  saeulen,
  farbe,
  kennung,
  merkmale,
}: {
  saeulen: readonly Saeule<K>[];
  farbe: (schluessel: K) => string;
  kennung?: string;
  /** Zusätzliche `data-*`-Merkmale je Säule (Index). */
  merkmale?: (i: number) => Record<`data-${string}`, string | number>;
}) {
  return (
    <>
      {saeulen.map((s, i) => (
        <g key={i} data-lfh={kennung} {...merkmale?.(i)}>
          {s.teile.map((t) => (
            <path key={t.schluessel} data-ton={t.schluessel} d={t.d} fill={farbe(t.schluessel)} />
          ))}
        </g>
      ))}
    </>
  );
}

/**
 * Spannenbalken je Zeile. Eine offene Phase ist nicht gefüllt, ihr Rand gestrichelt: sie hat
 * kein Ende, nur ein „bisher“.
 */
export function Spannenbalken<T extends string>({
  zeilen,
  farbe,
}: {
  zeilen: readonly Spannenzeile<T>[];
  farbe: (ton: T) => { fuellung: string; kante: string };
}) {
  const { rollen } = useRollen();
  return (
    <>
      {zeilen.map((z, i) => (
        <g key={i} data-lfh="spannen-zeile" data-offen={z.offen ? 'ja' : 'nein'}>
          {z.balken.map((b, j) => {
            const f = farbe(b.ton);
            return (
              <rect
                key={j}
                data-lfh="spannen-balken"
                data-offen={b.offen ? 'ja' : 'nein'}
                x={b.x0}
                y={z.balkenY}
                width={b.x1 - b.x0}
                height={z.balkenHoehe}
                rx={3}
                fill={b.offen ? rollen.paneel : f.fuellung}
                stroke={f.kante}
                strokeWidth={1}
                strokeDasharray={b.offen ? '4 3' : undefined}
              />
            );
          })}
        </g>
      ))}
    </>
  );
}

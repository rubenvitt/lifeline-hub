/**
 * Rahmen eines Diagramms im Baukasten (LLH-2359, ADR-0139): misst seine Breite, zeichnet ein
 * `<svg>` in Pixeln und trägt die einheitliche Ablesung.
 *
 * Festlegungen, jede im Test gepinnt (`Diagramm.test.tsx`):
 *  - **Ein Bild mit Aussage.** Das `<svg>` hat `role="img"` und die Aussage als Namen; was es
 *    zeichnet, ist `aria-hidden`. Ein Vorleser liest die Aussage, nicht jede Zahl zweimal.
 *  - **Ein Tab-Stopp.** Pfeiltasten wandern entlang der Achse (`ablesung.ts`), Esc beendet. Was
 *    die Tastatur abliest, sagt eine unsichtbare `aria-live`-Zeile; der Zeiger sagt nichts an.
 *  - **Die Ablesung ist eine schwebende Box** am Zeiger bzw. an der abgelesenen Stelle, links
 *    oder rechts davon, je nachdem, wo mehr Platz ist. Sie fängt keinen Zeiger und druckt nicht.
 *  - **Finger:** `touch-action: pan-y`, die Seite rollt senkrecht weiter; ein Tippen liest ab.
 *  - **Farben vom Aufrufer.** Der Rahmen färbt nur die Box (Paneel, Linie, Text).
 *  - **Die Breite kommt von außen.** Der Rahmen ist so breit wie sein Platz (`minWidth: 0`), auch
 *    als Raster- oder Flex-Kind; das Bild der Ersatzbreite schiebt ihn nicht auf (LLH-2561).
 */
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { NUR_VORLESER } from '../Status';
import { monoStil, schriftStil, useRollen } from '../rollenwerte';
import { tastenSchritt, type Ableserichtung } from './ablesung';
import { useFeldBreite } from './useFeldBreite';

/** Was die Box zur abgelesenen Stelle sagt. */
export interface AblesungInhalt {
  /** Kopf, meist die Zeit („14 Uhr“, „1405“). */
  kopf: string;
  /** Hauptwert rechts im Kopf, in Mono („3,12 m“, „9“). */
  wert?: string;
  /** Aufschlüsselung, je Zeile Wort und Zahl; `farbe` nur, wo die Farbe eine Reihe meint. */
  zeilen?: readonly { wort: string; wert: string; farbe?: string }[];
  /** Wortlaut für Vorleser; ohne Angabe Kopf, Wert und Zeilen mit „·“. */
  text?: string;
}

/** Vorlesetext einer Ablesung. Rein. */
export function ablesungsText(a: AblesungInhalt): string {
  if (a.text) return a.text;
  const kopf = a.wert ? `${a.kopf}: ${a.wert}` : a.kopf;
  return [kopf, ...(a.zeilen ?? []).map((z) => `${z.wort} ${z.wert}`)].join(' · ');
}

export interface Feld {
  breite: number;
  hoehe: number;
  /** Abgelesener Index oder `null`. */
  aktiv: number | null;
}

export interface DiagrammProps {
  /** Zugänglicher Name: die Aussage des Bilds in Worten. */
  aussage: string;
  /** Höhe in px, fest oder aus der gemessenen Breite. */
  hoehe: number | ((breite: number) => number);
  /** Breite vor der ersten Messung (und in jsdom). */
  ersatzBreite: number;
  /** Zahl der ablesbaren Stellen (Punkte, Bänder, Zeilen). */
  anzahl: number;
  richtung?: Ableserichtung;
  /** Stelle unter dem Zeiger (Koordinaten im Feld); `null` außerhalb. */
  stelleAn: (x: number, y: number, feld: Omit<Feld, 'aktiv'>) => number | null;
  /** Anker der Box für eine Stelle, wenn die Tastatur abliest. */
  anker: (i: number, feld: Omit<Feld, 'aktiv'>) => { x: number; y: number };
  ablesung: (i: number) => AblesungInhalt;
  /** Gezeichneter Inhalt; `aktiv` für die Markierung der abgelesenen Stelle. */
  children: (feld: Feld) => ReactNode;
  /** `data-lfh` des `<svg>`. */
  kennung?: string;
}

const ABSTAND = 10;

export default function Diagramm({
  aussage,
  hoehe,
  ersatzBreite,
  anzahl,
  richtung = 'waagerecht',
  stelleAn,
  anker,
  ablesung,
  children,
  kennung,
}: DiagrammProps) {
  const { token, rollen } = useRollen();
  const rahmen = useRef<HTMLDivElement>(null);
  const breite = useFeldBreite(rahmen, ersatzBreite);
  const h = typeof hoehe === 'function' ? hoehe(breite) : hoehe;
  const feld = { breite, hoehe: h };
  const [aktiv, setAktiv] = useState<{ i: number; x: number; y: number; taste: boolean } | null>(
    null,
  );
  const gueltig = aktiv && aktiv.i < anzahl ? aktiv : null;

  const beiZeiger = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0) return;
    const x = ((e.clientX - r.left) / r.width) * breite;
    const y = r.height > 0 ? ((e.clientY - r.top) / r.height) * h : 0;
    const i = stelleAn(x, y, feld);
    setAktiv(i == null ? null : { i, x, y, taste: false });
  };
  const beiTaste = (e: KeyboardEvent<SVGSVGElement>) => {
    const i = tastenSchritt(gueltig?.i ?? null, anzahl, e.key, richtung);
    if (i === undefined) return;
    e.preventDefault();
    if (i === null) return setAktiv(null);
    setAktiv({ i, ...anker(i, feld), taste: true });
  };

  const inhalt = gueltig ? ablesung(gueltig.i) : null;
  const links = gueltig ? gueltig.x <= breite / 2 : true;

  return (
    // `minWidth: 0`: Als Raster- oder Flex-Kind hielte das <svg> der Ersatzbreite die Spur
    // sonst auf dieser Breite fest; der Rahmen mäße sie und bestätigte sie (LLH-2561).
    <div ref={rahmen} style={{ position: 'relative', width: '100%', minWidth: 0 }}>
      <svg
        role="img"
        aria-label={aussage}
        data-lfh={kennung}
        className="lfh-diagramm"
        tabIndex={anzahl > 0 ? 0 : undefined}
        width={breite}
        height={h}
        viewBox={`0 0 ${breite} ${h}`}
        style={{ display: 'block', overflow: 'visible', touchAction: 'pan-y' }}
        onPointerMove={beiZeiger}
        onPointerDown={beiZeiger}
        onPointerLeave={() => setAktiv((a) => (a?.taste ? a : null))}
        onKeyDown={beiTaste}
        onBlur={() => setAktiv(null)}
      >
        <g aria-hidden="true">{children({ ...feld, aktiv: gueltig?.i ?? null })}</g>
      </svg>
      {inhalt && gueltig && (
        <div
          aria-hidden="true"
          data-lfh="diagramm-ablesung"
          className="lfh-diagramm-ablesung"
          style={{
            position: 'absolute',
            zIndex: 2,
            pointerEvents: 'none',
            bottom: h - gueltig.y + ABSTAND,
            ...(links
              ? { left: Math.max(0, gueltig.x + ABSTAND) }
              : { right: Math.max(0, breite - gueltig.x + ABSTAND) }),
            background: rollen.paneel,
            border: `1px solid ${rollen.linie}`,
            borderRadius: token.borderRadius,
            boxShadow: token.boxShadowSecondary,
            padding: `${token.paddingXXS}px ${token.paddingXS}px`,
            color: rollen.text,
            whiteSpace: 'nowrap',
            display: 'grid',
            gap: 2,
            ...schriftStil('textKlein'),
          }}
        >
          <Zeile wort={inhalt.kopf} wert={inhalt.wert} stark />
          {inhalt.zeilen?.map((z) => (
            <Zeile key={z.wort} wort={z.wort} wert={z.wert} farbe={z.farbe} />
          ))}
        </div>
      )}
      <span aria-live="polite" style={NUR_VORLESER}>
        {inhalt && gueltig?.taste ? ablesungsText(inhalt) : ''}
      </span>
    </div>
  );
}

function Zeile({
  wort,
  wert,
  farbe,
  stark,
}: {
  wort: string;
  wert?: string;
  farbe?: string;
  stark?: boolean;
}) {
  const { token, rollen } = useRollen();
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: token.paddingSM }}>
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: token.marginXXS + 2,
          color: stark ? rollen.text : rollen.text2,
          fontWeight: stark ? 600 : undefined,
        }}
      >
        {farbe && (
          <span style={{ width: 8, height: 8, borderRadius: 2, background: farbe, flex: 'none' }} />
        )}
        {wort}
      </span>
      {wert != null && <span style={{ ...monoStil('monoKlein', stark ? 500 : 400) }}>{wert}</span>}
    </div>
  );
}

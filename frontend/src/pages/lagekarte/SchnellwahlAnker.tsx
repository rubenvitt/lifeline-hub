/**
 * Stand der Schnellwahl am Punkt (LLH-2576, Tür B; Entwurf
 * `docs/superpowers/specs/2026-12-10-o7ixajm2-zeichen-setzen-design.md`, Bild B1): ab `md` steht sie
 * neben der Druckstelle in der Karte, nicht im Kartenfuß. Darunter ist die Karte zu schmal dafür:
 * Die Wahl steht als Bahn am unteren Kartenrand, liegt die Stelle unten, am oberen, und reicht nie
 * bis an den Ring. Sie liegt über dem Kartenfuß, nicht in ihm: Seine Bänder (Einsatzort, Zeitachse)
 * schöben sie sonst über die Stelle. Der Ring markiert die Stelle in jeder Breite.
 *
 * Bezugsrahmen ist die Kartenspalte (`position: relative`), dieselbe Hülle wie die des Kontextmenüs:
 * `anker` kommt in Pixeln ab der Kartenecke. Keine Klickebene, kein Portal; jede Kartenbewegung
 * schließt die Fläche (`Kartenflaeche`, `kontextmenue.ort.schliessen`), deshalb folgt sie der Stelle
 * nicht.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useRollen } from '../../components/instrument';
import type { KartenKontextAnker } from './Kartenflaeche';
import { FUSS_ABSTAND } from './KartenFuss';
import { UEBERLAGERUNG_RAND, kartenKnopfBreite } from './KartenUeberlagerung';
import { schnellwahlBreite } from './Schnellwahl';

/** Durchmesser des Rings an der Druckstelle (px). */
export const ORTS_RING = 32;
/** Abstand der Fläche vom Mittelpunkt der Stelle: der Ring bleibt frei. */
const SEITENABSTAND = ORTS_RING / 2 + 12;

export interface FlaechenLage {
  left: number;
  top: number;
  maxHeight: number;
}

/**
 * Wohin die Fläche passt — rein. Rechts der Stelle, wenn sie dort vor der Knopfspalte Platz hat,
 * sonst links; senkrecht etwas über der Stelle, in der Karte gehalten. Ist die Karte schmaler als
 * die Fläche, steht sie am linken Rand.
 */
export function flaechenLage(
  anker: KartenKontextAnker,
  flaeche: { breite: number; hoehe: number },
  knopfSpalte: number,
): FlaechenLage {
  const links = FUSS_ABSTAND;
  const rechts = anker.breite - (UEBERLAGERUNG_RAND + knopfSpalte + FUSS_ABSTAND);
  const oben = FUSS_ABSTAND;
  const unten = anker.hoehe - FUSS_ABSTAND;
  let left = anker.x + SEITENABSTAND;
  if (left + flaeche.breite > rechts) left = anker.x - SEITENABSTAND - flaeche.breite;
  left = Math.max(links, Math.min(left, rechts - flaeche.breite));
  const maxHeight = Math.max(0, unten - oben);
  const hoehe = Math.min(flaeche.hoehe, maxHeight);
  const top = Math.max(oben, Math.min(anker.y - ORTS_RING, unten - hoehe));
  return { left, top, maxHeight };
}

export interface BahnLage {
  left: number;
  width: number;
  /** Abstand vom oberen Kartenrand; fehlt, wenn die Bahn am unteren Rand steht. */
  top?: number;
  /** Abstand vom unteren Kartenrand; fehlt, wenn die Bahn am oberen Rand steht. */
  bottom?: number;
  maxHeight: number;
}

/**
 * Bahn am Handschirm — rein. Über die ganze Breite vor der Knopfspalte, am Rand gegenüber der
 * Stelle: Liegt sie in der oberen Hälfte, steht die Bahn unten, sonst oben. Die Höhe endet mit
 * `SEITENABSTAND` vor der Stelle, der Ring bleibt frei.
 */
export function bahnLage(anker: KartenKontextAnker, breite: number, knopfSpalte: number): BahnLage {
  const left = FUSS_ABSTAND;
  const width = Math.max(
    0,
    Math.min(breite, anker.breite - (UEBERLAGERUNG_RAND + knopfSpalte + FUSS_ABSTAND) - left),
  );
  if (anker.y < anker.hoehe / 2) {
    const maxHeight = Math.max(0, anker.hoehe - FUSS_ABSTAND - (anker.y + SEITENABSTAND));
    return { left, width, bottom: FUSS_ABSTAND, maxHeight };
  }
  const maxHeight = Math.max(0, anker.y - SEITENABSTAND - FUSS_ABSTAND);
  return { left, width, top: FUSS_ABSTAND, maxHeight };
}

export default function SchnellwahlAnker({
  anker,
  art = 'stelle',
  children,
}: {
  anker: KartenKontextAnker;
  /** `stelle`: neben der Druckstelle (ab `md`); `bahn`: am oberen oder unteren Kartenrand. */
  art?: 'stelle' | 'bahn';
  children: ReactNode;
}) {
  const { token } = useRollen();
  const huelle = useRef<HTMLDivElement>(null);
  // Die Höhe kennt erst das Layout; vor dem Malen gemessen, also ohne Sprung.
  const [hoehe, setHoehe] = useState(0);
  useLayoutEffect(() => {
    const el = huelle.current;
    if (!el) return;
    const messe = () => setHoehe(el.firstElementChild?.getBoundingClientRect().height ?? 0);
    messe();
    if (typeof ResizeObserver === 'undefined') return;
    const beobachter = new ResizeObserver(messe);
    if (el.firstElementChild) beobachter.observe(el.firstElementChild);
    return () => beobachter.disconnect();
  }, []);
  const knopfSpalte = kartenKnopfBreite(token);
  const breite = Math.min(schnellwahlBreite(token), anker.breite - 2 * FUSS_ABSTAND);
  const lage: BahnLage =
    art === 'bahn'
      ? bahnLage(anker, schnellwahlBreite(token), knopfSpalte)
      : { ...flaechenLage(anker, { breite, hoehe }, knopfSpalte), width: breite };
  return (
    <div
      ref={huelle}
      data-lfh="schnellwahl-anker"
      data-art={art}
      style={{
        position: 'absolute',
        left: lage.left,
        top: lage.top,
        bottom: lage.bottom,
        width: lage.width,
        maxHeight: lage.maxHeight,
        display: 'flex',
        flexDirection: 'column',
        // Am unteren Rand wächst die Bahn nach oben.
        justifyContent: lage.bottom != null ? 'flex-end' : 'flex-start',
        // Über Kartenfuß und Überlagerung (beide 5), unter Dialogen.
        zIndex: 6,
        pointerEvents: 'none',
      }}
    >
      {children}
    </div>
  );
}

/** Ring an der Druckstelle: wohin das Zeichen kommt. Keine Klickebene. */
export function OrtsRing({ anker }: { anker: KartenKontextAnker }) {
  const { rollen } = useRollen();
  return (
    <div
      aria-hidden="true"
      data-lfh="schnellwahl-ort"
      style={{
        position: 'absolute',
        left: anker.x - ORTS_RING / 2,
        top: anker.y - ORTS_RING / 2,
        width: ORTS_RING,
        height: ORTS_RING,
        borderRadius: '50%',
        border: `2px solid ${rollen.bedien}`,
        // Doppelkante wie an Personen: auf heller und dunkler Karte zu sehen.
        boxShadow: `0 0 0 2px ${rollen.paneel}`,
        zIndex: 5,
        pointerEvents: 'none',
      }}
    />
  );
}

import { useEffect, useId, useRef, type CSSProperties } from 'react';
import { Button } from 'antd';
import { Augenbraue, useRollen, zielEinzug } from '../../components/instrument';
import {
  WERKZEUGMENUE_KENNUNG,
  werkzeugZeilen,
  type WerkzeugEntwurf,
  type WerkzeugForm,
} from './werkzeugZeilen';
import type { ZoneTyp } from '../../api/types';
import { ZONE_TYPEN } from './zonenStil';

/** Breite der Fläche, wo die Karte sie hergibt; schmaler nimmt sie die ganze Fuß-Breite. */
const MENUE_BREITE = 320;

/**
 * Boden eines Eintrags — rein und exportiert: die Steuerhöhe der Dichtestufe (30 / 48 / 72 px),
 * auch wenn ein Name umbricht (antds Knopf hätte sonst eine feste Höhe und liefe über).
 */
export function werkzeugEintragStil(token: { controlHeight: number }): CSSProperties {
  return {
    height: 'auto',
    minHeight: token.controlHeight,
    whiteSpace: 'normal',
    textAlign: 'start',
  };
}

export interface WerkzeugmenueProps {
  /** Kennung der Fläche — der Knopf nennt sie in `aria-controls`. */
  id: string;
  /** Schließt das Menü (die Seite hält den Zustand: Knopf und Fläche sind Geschwister). */
  onSchliessen: () => void;
  /** Zonen-Zeichnen starten — derselbe Weg wie der Link `?zeichnen=`. */
  onZone: (entwurf: WerkzeugEntwurf) => void;
  /** Der Knopf „Zeichenwerkzeuge“: Fokus zurück, und ein Druck darauf ist kein Außenklick. */
  knopf: () => HTMLElement | null;
  /** Nur diese Zonentypen (Karte der Planung, LLH-2582); ohne alle. */
  typen?: readonly ZoneTyp[];
}

/**
 * Werkzeugmenü an der Karte (LLH-1038, Spec `lagekarte-zeichnen`): steht offen als oberstes
 * Element im Kartenfuß neben der Knopfspalte, also über allen Fuß-Bändern und nie über dem
 * Knopfblock (`fussStil` teilt die Breite, die Bänder stapeln im Fluss). Taktische Zeichen setzt
 * die Schnellwahl am Knopf „Zeichen“ (LLH-2575), nicht dieses Menü. Kein antd-Popover am
 * Knopf: der hinge in der unteren Kartenhälfte über den Bändern (design.md D1). Kein Kontextmenü,
 * keine Klickebene.
 *
 * Offen nimmt es Esc (eigener Zuhörer, `preventDefault`; `escGehoertOverlay` kennt die Kennung),
 * ein Druck außerhalb von Menü und Knopf schließt es. Jeder Eintrag schließt es und gibt den
 * Fokus an den Knopf.
 */
export default function Werkzeugmenue({
  id,
  onSchliessen,
  onZone,
  knopf,
  typen,
}: WerkzeugmenueProps) {
  const { token, rollen } = useRollen();
  const flaecheId = useId();
  const menueRef = useRef<HTMLDivElement>(null);
  // Die Zuhörer hängen am Öffnen, nicht an den Handlern der Seite (die sind je Render neu).
  const schliessenRef = useRef(onSchliessen);
  schliessenRef.current = onSchliessen;
  const knopfRef = useRef(knopf);
  knopfRef.current = knopf;

  useEffect(() => {
    menueRef.current
      ?.querySelector<HTMLElement>('button:not([disabled])')
      ?.focus({ preventScroll: true });
    const taste = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Die Taste gehört dem Menü: kein Zeichnen-, Auswahl- oder Fokus-Esc dahinter.
      e.preventDefault();
      knopfRef.current()?.focus({ preventScroll: true });
      schliessenRef.current();
    };
    const druck = (e: PointerEvent) => {
      const ziel = e.target instanceof Node ? e.target : null;
      if (!ziel) return;
      if (menueRef.current?.contains(ziel) || knopfRef.current()?.contains(ziel)) return;
      schliessenRef.current();
    };
    window.addEventListener('keydown', taste);
    document.addEventListener('pointerdown', druck, true);
    return () => {
      window.removeEventListener('keydown', taste);
      document.removeEventListener('pointerdown', druck, true);
    };
  }, []);

  /** Schließen vor dem Start: der Fokus steht am Knopf, wenn der Modus die Karte übernimmt. */
  const waehle = (start: () => void) => {
    knopf()?.focus({ preventScroll: true });
    onSchliessen();
    start();
  };

  const abstand = Math.max(token.marginXS, 2 * zielEinzug(token));
  const eintrag = werkzeugEintragStil(token);
  const formKnopf = (f: WerkzeugForm, haupt: boolean) => (
    <Button
      key={f.name}
      aria-label={f.name === f.text ? undefined : f.name}
      onClick={() => waehle(() => onZone(f.entwurf))}
      style={{
        ...eintrag,
        ...(haupt ? { flex: '1 1 9em', minWidth: 0, justifyContent: 'flex-start' } : {}),
      }}
    >
      {f.text}
    </Button>
  );

  return (
    <div
      ref={menueRef}
      id={id}
      role="dialog"
      aria-label="Zeichenwerkzeuge"
      data-lfh={WERKZEUGMENUE_KENNUNG}
      style={{
        // Oberstes Element im Fuß-Rahmen: der Rahmen reicht keine Ereignisse durch, das Menü holt
        // sie zurück; der Auto-Rand schiebt die Bänder nach unten und das Menü an die Oberkante.
        pointerEvents: 'auto',
        alignSelf: 'flex-end',
        marginBlockEnd: 'auto',
        width: MENUE_BREITE,
        maxWidth: '100%',
        // Passt es nicht, gibt das Menü vor der nachgiebigen Zeitachse nach und rollt in sich;
        // ein Eintrag bleibt immer sichtbar.
        flex: '0 1000 auto',
        minHeight: token.controlHeight + 2 * token.paddingSM,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        display: 'flex',
        flexDirection: 'column',
        gap: abstand,
        padding: token.paddingSM,
        background: rollen.paneel,
        color: rollen.text,
        border: `1px solid ${rollen.linieStark}`,
      }}
    >
      <div role="group" aria-labelledby={flaecheId} style={{ display: 'grid', gap: abstand }}>
        <Augenbraue als="div" id={flaecheId}>
          Flächen und Linien
        </Augenbraue>
        {werkzeugZeilen(typen ? ZONE_TYPEN.filter((t) => typen.includes(t.typ)) : ZONE_TYPEN).map(
          (z) => (
            <div key={z.typ} style={{ display: 'flex', flexWrap: 'wrap', gap: abstand }}>
              {formKnopf(z.haupt, true)}
              {z.weitere.map((f) => formKnopf(f, false))}
            </div>
          ),
        )}
      </div>
    </div>
  );
}

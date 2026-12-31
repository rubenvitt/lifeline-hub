import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useRahmenUntenQuelle } from '../../components/rahmenUnten';
import { useTastaturVersatz } from '../../components/tastaturVersatz';
import { AblehnungPlatz, QuittungPlatz, useDismissQuittung } from '../bausteine';
import { useEintragen } from './eintragenKontext';
import type { Hand, Licht } from './useUmstaende';

interface UntenProps {
  licht: Licht;
  hand: Hand;
  /** Worauf die Quittung liegt: auf den Feldern der Schreibzeile, der Zeitlinie, sonst über dem Rand. */
  platz: 'reihe' | 'linie' | 'eigen';
  /** „Öffnen“ an einer Ablehnung: der Weg zu ihrem Formular. */
  onOeffnen: (ziel: string) => void;
  children: ReactNode;
}

/**
 * Was am unteren Rand klebt: Zeitlinie, Schreibzeile und Bereiche in einem Raster, dazu der Platz der
 * Quittung. Er steht immer, damit auch eine Seite ohne Schreibzeile quittiert. Solange hier jemand
 * mit der Bildschirmtastatur schreibt, bleiben über ihr nur die Felder (`Rahmen.css`).
 */
export function Unten({ licht, hand, platz, onOeffnen, children }: UntenProps) {
  const dismissQuittung = useDismissQuittung();
  const eintragen = useEintragen();
  const messe = useRahmenUntenQuelle();
  const flaeche = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => messe(flaeche.current), [messe]);
  const tastatur = useTastaturVersatz(flaeche);
  useLayoutEffect(() => {
    flaeche.current!.style.setProperty('--ll-tastatur', `${tastatur}px`);
  }, [tastatur]);

  return (
    <div
      ref={flaeche}
      className="ll ll-rahmen-unten"
      data-licht={licht}
      data-hand={hand}
      data-tastatur={tastatur > 0 ? '' : undefined}
    >
      <AblehnungPlatz onOeffnen={onOeffnen} />
      {children}
      {/* Ein Druck auf sie gibt frei, was unter ihr liegt; mit der Tastatur tut es das Schreiben. */}
      <div
        className="ll-rahmen-quittung"
        data-platz={platz}
        onClick={(e) => {
          if (!(e.target as Element).closest('button')) dismissQuittung?.();
        }}
      >
        <QuittungPlatz ohneHandlung={eintragen === null} />
      </div>
    </div>
  );
}

import { useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '../../components/useViewport';
import { Akte } from '../bausteine';
import { PlatzLageContext } from '../bausteine/platzLage';
import '../bausteine/Seite.css';
import { blattId, type BlattArt } from './Blatt';
import { useBelegung } from './PlatzContext';
import { useBlattTasten } from './useBlattTasten';
import { usePlatzHoehe } from './usePlatzHoehe';
import type { Hand, Licht } from './useUmstaende';
import { isAmHandy } from './useWeichen';

interface RahmenPlatzProps {
  art: BlattArt;
  /** Der Knopf im Kopf, der ihn geöffnet hat; dorthin kehrt der Fokus zurück. */
  knopf: RefObject<HTMLElement | null>;
  titel: string;
  kopf?: ReactNode;
  /** Die Tasten unten, die Haupttaste zuerst. */
  fuss?: ReactNode;
  licht: Licht;
  hand: Hand;
  onSchliessen: () => void;
  children: ReactNode;
}

/**
 * Was der Rahmen in den Seitenplatz stellt, etwa die Alarme. Auf einer neuen Seite steht es in deren
 * Platz und verdrängt die Akte, bis es schließt. Eine alte Seite hat keinen: Dort liegt es an
 * derselben Stelle rechts über dem Inhalt, am Handy über seiner ganzen Fläche. Es gehört dafür ins
 * `main` des Rahmens.
 */
export function RahmenPlatz({
  art,
  knopf,
  titel,
  kopf,
  fuss = null,
  licht,
  hand,
  onSchliessen,
  children,
}: RahmenPlatzProps) {
  const { ort, isStatt, isBelegt } = useBelegung(onSchliessen);
  const viewport = useViewport();
  if (!isBelegt) return null;

  const akte = (
    <PlatzLageContext
      value={{
        isStatt: ort ? isStatt : viewport.istSchmal,
        isHandy: ort !== null && isStatt && isAmHandy(viewport),
      }}
    >
      <Flaeche art={art} knopf={knopf} isUeberInhalt={!ort} onSchliessen={onSchliessen}>
        <Akte titel={titel} kopf={kopf} fuss={fuss} ausloeser={knopf} onSchliessen={onSchliessen}>
          {children}
        </Akte>
      </Flaeche>
    </PlatzLageContext>
  );
  return ort ? (
    createPortal(akte, ort)
  ) : (
    <UeberInhalt licht={licht} hand={hand}>
      {akte}
    </UeberInhalt>
  );
}

function Flaeche({
  art,
  knopf,
  isUeberInhalt,
  onSchliessen,
  children,
}: Pick<RahmenPlatzProps, 'art' | 'knopf' | 'onSchliessen' | 'children'> & {
  isUeberInhalt: boolean;
}) {
  const flaeche = useRef<HTMLDivElement>(null);
  useBlattTasten(flaeche, knopf, onSchliessen, isUeberInhalt);
  return (
    <div ref={flaeche} id={blattId(art)} className="ll-platz-teil" data-ll-blatt={art}>
      {children}
    </div>
  );
}

function UeberInhalt({
  licht,
  hand,
  children,
}: Pick<RahmenPlatzProps, 'licht' | 'hand' | 'children'>) {
  const bahn = useRef<HTMLDivElement>(null);
  usePlatzHoehe(bahn, true);
  return (
    <div ref={bahn} className="ll-platz-bahn ll-platz-bahn-ueber">
      <div className="ll ll-platz" data-licht={licht} data-hand={hand} data-vorn="">
        {children}
      </div>
    </div>
  );
}

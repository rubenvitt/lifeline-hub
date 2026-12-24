import { useId, useRef, type RefObject } from 'react';
import { HELLIGKEIT_BODEN_WARNUNG, HELLIGKEIT_STUFEN } from '../../theme/helligkeit';
import { Akte, Taste, Wahl } from '../bausteine';
import { useBlattTasten } from './useBlattTasten';
import { lichtImRahmen, useUmstaende, type Hand, type Licht } from './useUmstaende';
import './Umstaende.css';

const LICHTER: readonly { wert: Licht; text: string }[] = [
  { wert: 'tag', text: 'Tag' },
  { wert: 'daemmerung', text: 'Dämmerung' },
  { wert: 'nacht', text: 'Nacht' },
];

const HAENDE: readonly { wert: Hand; text: string }[] = [
  { wert: 'maus', text: 'Maus' },
  { wert: 'hand', text: 'Finger' },
  { wert: 'handschuh', text: 'Handschuh' },
];

interface UmstaendeProps {
  /** Für `aria-controls` am Knopf, der das Blatt öffnet. */
  id: string;
  /** Dieser Knopf: Esc an ihm schließt das Blatt, und Tab zwischen beiden lässt es offen. */
  knopf: RefObject<HTMLElement | null>;
  isAlteSeite: boolean;
  onSchliessen: () => void;
}

/**
 * Das Blatt „Umstände“: Licht, Hand und Helligkeit dieses Geräts, jede Wahl wirkt sofort.
 *
 * Auch ein Druck auf das Gewählte schreibt: Die gezeigte Hand kann vom Zeiger kommen, das Licht vom
 * Gerät, und ein anderer Tab kann inzwischen etwas anderes gespeichert haben.
 *
 * Es trägt eine eigene Wurzel, immer in der Hand `handschuh`: Seine Tasten sind dadurch auch an der
 * Maus 72 px hoch und 16 px auseinander, sonst käme niemand mit Handschuhen in die Hand
 * „Handschuh“. Es steht deshalb neben der Wurzel des Kopfs, nicht darin: Bausteine rücken unter
 * `[data-hand='maus']` ihre Möglichkeiten zusammen.
 */
export function Umstaende({ id, knopf, isAlteSeite, onSchliessen }: UmstaendeProps) {
  const lichtHinweisId = useId();
  const blatt = useRef<HTMLDivElement>(null);
  useBlattTasten(blatt, knopf, onSchliessen);
  const { licht, isLichtVomGeraet, hand, setLicht, setHand } = useUmstaende();
  const hasLichtHinweis = isLichtVomGeraet || isAlteSeite;
  return (
    <div
      ref={blatt}
      id={id}
      className="ll ll-umstaende"
      data-licht={lichtImRahmen(licht, isAlteSeite)}
      data-hand="handschuh"
    >
      <Akte
        titel="Umstände"
        kopf={<span>Gilt für dieses Gerät, auch wenn sich jemand anderes anmeldet.</span>}
        onSchliessen={onSchliessen}
        fuss={null}
      >
        <div>
          <Wahl
            name="Licht"
            wert={licht}
            erneutWaehlbar
            hinweis={hasLichtHinweis ? lichtHinweisId : undefined}
            optionen={LICHTER}
            onWahl={setLicht}
          />
          {hasLichtHinweis && (
            <div id={lichtHinweisId}>
              {isLichtVomGeraet && (
                <p className="ll-umstaende-hinweis">Folgt dem Gerät, bis hier jemand wählt.</p>
              )}
              {isAlteSeite && (
                <p className="ll-umstaende-hinweis">
                  Nacht gilt hier noch nicht. Auf dieser Seite wird daraus Dämmerung.
                </p>
              )}
            </div>
          )}
        </div>
        <Wahl name="Hand" wert={hand} erneutWaehlbar optionen={HAENDE} onWahl={setHand} />
        <HelligkeitStufen />
      </Akte>
    </div>
  );
}

function HelligkeitStufen() {
  const id = useId();
  const { helligkeit, helligkeitWirksam, hasBoden, setHelligkeit } = useUmstaende();
  // Gestuft wird ab dem, was am Schirm wirkt. Die Liste fällt: davor steht die hellere Stufe.
  const stelle = HELLIGKEIT_STUFEN.indexOf(helligkeitWirksam);
  const heller = HELLIGKEIT_STUFEN[stelle - 1];
  const dunkler = HELLIGKEIT_STUFEN[stelle + 1];
  const isAngehoben = helligkeitWirksam !== helligkeit;
  const isAmBoden = hasBoden && helligkeitWirksam === HELLIGKEIT_BODEN_WARNUNG;

  return (
    <div
      className="ll-umstaende-helligkeit"
      role="group"
      aria-labelledby={`${id}-name`}
      aria-describedby={isAngehoben ? `${id}-hinweis` : undefined}
    >
      <div className="ll-umstaende-stand">
        <span id={`${id}-name`} className="ll-umstaende-name">
          Helligkeit
        </span>
        <span className="ll-umstaende-balken" aria-hidden="true">
          {[...HELLIGKEIT_STUFEN].reverse().map((stufe) => (
            <span key={stufe} data-an={stufe <= helligkeitWirksam ? '' : undefined} />
          ))}
        </span>
        <span role="status">{helligkeitWirksam} %</span>
      </div>
      <div className="ll-umstaende-tasten">
        <Taste
          wiederholbar
          gesperrt={
            isAmBoden
              ? `mindestens ${HELLIGKEIT_BODEN_WARNUNG} %, Alarm oder Warnung offen`
              : dunkler === undefined
                ? 'dunkelste Stufe'
                : undefined
          }
          onClick={() => setHelligkeit(dunkler)}
        >
          Dunkler
        </Taste>
        <Taste
          wiederholbar
          gesperrt={heller === undefined ? 'hellste Stufe' : undefined}
          onClick={() => setHelligkeit(heller)}
        >
          Heller
        </Taste>
      </div>
      {isAngehoben && (
        <p id={`${id}-hinweis`} className="ll-umstaende-hinweis">
          Ist nichts mehr offen, gilt wieder die gewählte Stufe {helligkeit} %.
        </p>
      )}
    </div>
  );
}

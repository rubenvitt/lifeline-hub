import { useId, type RefObject } from 'react';
import { HELLIGKEIT_BODEN_WARNUNG, HELLIGKEIT_STUFEN } from '../../theme/helligkeit';
import { Taste, Wahl } from '../bausteine';
import { Blatt } from './Blatt';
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
 * `[data-hand='maus']` ihre Möglichkeiten zusammen. Es beginnt auch dort, wo ein Kopf für Handschuhe
 * endet, und rückt deshalb beim Wechsel der Hand nur wenig: zwischen Maus und Handschuh 4 bis 8 px,
 * von und zu Finger 20 bis 30 px. Stünde es ganz still, schnitte es die gewachsene Ortszeile an.
 */
export function Umstaende({ knopf, isAlteSeite, onSchliessen }: UmstaendeProps) {
  const lichtHinweisId = useId();
  const { licht, isLichtVomGeraet, hand, setLicht, setHand } = useUmstaende();
  const hasLichtHinweis = isLichtVomGeraet || isAlteSeite;
  return (
    <Blatt
      art="umstaende"
      knopf={knopf}
      lage="rechts"
      titel="Umstände"
      kopf={<span>Gilt für dieses Gerät, auch wenn sich jemand anderes anmeldet.</span>}
      licht={lichtImRahmen(licht, isAlteSeite)}
      hand="handschuh"
      onSchliessen={onSchliessen}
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
    </Blatt>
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

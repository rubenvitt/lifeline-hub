import { useId } from 'react';
import { IconHaken, IconSchloss } from '../../icons';
import { useBegin, WIRD_GESPEICHERT } from './akteEntwurf';
import './Haekchen.css';
import './Waehlbar.css';

interface HaekchenProps {
  /** Wen oder was es meint. */
  name: string;
  /** Was dazu zu wissen ist, bevor jemand es setzt. */
  neben?: string;
  an: boolean;
  onWert: (an: boolean) => void;
  /** Der Grund der Sperre, sichtbar in der Zeile. */
  gesperrt?: string;
  /** Gerade wird gespeichert, was hier steht: Es nimmt nichts an. Sichtbar sagt es die Taste. */
  laeuft?: boolean;
  /** Warum es so nicht ging. */
  fehler?: string;
}

/** Ein Ding, das dazugehört oder nicht. Die ganze Zeile ist das Ziel; es gilt mit dem Antippen. */
export function Haekchen({ name, neben, an, onWert, gesperrt, laeuft, fehler }: HaekchenProps) {
  const id = useId();
  const begin = useBegin();
  const isFest = Boolean(gesperrt) || laeuft;
  const saetze = [
    neben && `${id}-neben`,
    gesperrt ? `${id}-grund` : laeuft && `${id}-laeuft`,
    fehler && `${id}-fehler`,
  ].filter(Boolean);
  return (
    <button
      type="button"
      role="checkbox"
      className="ll-haekchen ll-waehlbar"
      aria-checked={an}
      aria-disabled={isFest ? true : undefined}
      aria-invalid={fehler ? true : undefined}
      aria-labelledby={`${id}-name`}
      aria-describedby={saetze.join(' ') || undefined}
      onKeyDown={(e) => {
        // Ein gehaltenes Enter setzte und nähme es im Wechsel.
        if (e.key === 'Enter' && e.repeat) e.preventDefault();
      }}
      onClick={() => {
        if (isFest) return;
        begin();
        onWert(!an);
      }}
    >
      <span className="ll-haekchen-kasten">{an && <IconHaken />}</span>
      <span className="ll-haekchen-text">
        <span id={`${id}-name`} className="ll-haekchen-name">
          {name}
        </span>
        {neben && (
          <span id={`${id}-neben`} className="ll-haekchen-neben">
            {neben}
          </span>
        )}
        {gesperrt && (
          <span id={`${id}-grund`} className="ll-haekchen-neben">
            <IconSchloss /> {gesperrt}
          </span>
        )}
        {fehler && (
          <span id={`${id}-fehler`} className="ll-haekchen-fehler">
            {fehler}
          </span>
        )}
      </span>
      {laeuft && (
        <span id={`${id}-laeuft`} hidden>
          {WIRD_GESPEICHERT}
        </span>
      )}
    </button>
  );
}

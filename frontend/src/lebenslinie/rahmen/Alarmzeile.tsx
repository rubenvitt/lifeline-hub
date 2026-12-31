import { useLayoutEffect, useRef, useState } from 'react';
import { useZuletztBedient } from '../../arbeitsplatz/ArbeitsplatzProvider';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { useOhneVerbindung } from '../../offline/verbindung';
import { Stand, Taste } from '../bausteine';
import { useAlarmeImRahmen } from './AlarmeContext';
import { AlarmSeit, AlarmText, BEARBEITER_UNBEKANNT, WerWann } from './AlarmSatz';
import type { Alarm } from './useAlarme';
import type { Hand, Licht } from './useUmstaende';
import '../bausteine/NurVorlesen.css';
import './Alarmzeile.css';

/**
 * Welchen Alarm die Zeile zeigt: den gezeigten, solange er ungesehen ist, damit unter dem Finger
 * nichts wechselt. Nur einer ohne Bearbeiter verdrängt einen, den schon jemand hat.
 */
function useGezeigter(ungesehen: readonly Alarm[]): Alarm | undefined {
  const [id, setId] = useState<string>();
  const vorderster: Alarm | undefined = ungesehen[0];
  const gezeigt = ungesehen.find((a) => a.id === id);
  const alarm = gezeigt && !gezeigt.uebernahme === !vorderster?.uebernahme ? gezeigt : vorderster;
  if (alarm && alarm.id !== id) setId(alarm.id);
  return alarm;
}

interface AlarmzeileProps {
  einsatzId: number;
  licht: Licht;
  hand: Hand;
  isHandy: boolean;
}

/**
 * Der dringendste ungesehene Alarm, unter dem Kopf. „Gesehen“ leert nur diese Zeile; offen bleibt er
 * im Kopf und im Blatt, bis er erledigt ist (Regel 22). Sie steht im klebenden Kopf und schiebt die
 * Seite, statt sie zu verdecken.
 *
 * Mit mehreren Fenstern desselben Arbeitsplatzes steht sie nur im zuletzt bedienten im selben
 * Einsatz (LLH-2728); die anderen zeigen die Zahl im Kopf, und die Karte nebenan rückt nicht.
 */
export function Alarmzeile({ einsatzId, licht, hand, isHandy }: AlarmzeileProps) {
  const { ungesehen, zustand, reload, open, see, showBlatt } = useAlarmeImRahmen();
  const isOhneNetz = useOhneVerbindung();
  const alarm = useGezeigter(ungesehen);
  const zeile = useRef<HTMLDivElement>(null);
  const riegel = useBestaetigungsRiegel();
  // Vor dem ersten Bild: Rückt ein anderer unter den Finger, nimmt er 400 ms nichts an.
  useLayoutEffect(() => riegel.angefragt(), [alarm?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const isHier = useZuletztBedient(einsatzId);

  if (!isHier) return null;
  const wurzel = { 'data-licht': licht, 'data-hand': hand };
  if (!alarm) {
    if (zustand !== 'nichtGeladen') return null;
    return (
      <div className="ll ll-alarmzeile" role="status" {...wurzel}>
        <Stand art="beachten">Alarme nicht abrufbar</Stand>
        {isOhneNetz ? (
          <span>Neue Alarme kommen erst mit Netz.</span>
        ) : (
          <Taste onClick={reload}>Erneut abrufen</Taste>
        )}
      </div>
    );
  }

  const weitere = ungesehen.length - 1;
  const press = (handlung: (alarm: Alarm) => void) => () => {
    if (riegel.gesperrt()) return;
    // Mit dem letzten Alarm geht auch die Taste: Weiter geht es am Zeichen im Kopf, wo er noch steht.
    if (weitere === 0)
      zeile.current
        ?.closest('.ll-rahmen-oben')
        ?.querySelector<HTMLElement>('[data-ll-oeffnet="alarme"]')
        ?.focus({ preventScroll: true });
    handlung(alarm);
  };
  const showAlarme = () => {
    if (!riegel.gesperrt()) showBlatt();
  };
  const { uebernahme } = alarm;
  const inhalt = (
    <>
      <Stand art="handeln" inArbeit={!!uebernahme}>
        {uebernahme ? <WerWann uebernahme={uebernahme} /> : 'Alarm'}
      </Stand>
      <span className="ll-alarmzeile-satz" role="alert">
        <span className="ll-alarmzeile-text">
          <AlarmText alarm={alarm} />
        </span>
        <span className="ll-nur-vorlesen">, </span>
        <span className="ll-alarmzeile-seit">
          <AlarmSeit alarm={alarm} />
          {zustand === 'alt' || zustand === 'nichtGeladen'
            ? ', nicht aktuell'
            : alarm.isBearbeiterUnbekannt && `, ${BEARBEITER_UNBEKANNT}`}
        </span>
      </span>
      {weitere > 0 && (
        <span className="ll-alarmzeile-weitere">
          und {weitere} {weitere === 1 ? 'weiterer' : 'weitere'}
        </span>
      )}
    </>
  );
  const props = {
    className: 'll ll-alarmzeile',
    'data-stand': uebernahme ? 'uebernommen' : 'offen',
    ...wurzel,
  };

  // Am Handy eine Zeile, damit sie beim Tippen nur um eine Zeile schiebt (Regel 12): Ein Druck zeigt
  // die Alarme im Platz, dort stehen der ganze Text, „Öffnen“ und „Gesehen“.
  if (isHandy)
    return (
      <div ref={zeile} {...props}>
        <button type="button" className="ll-alarmzeile-ganz" onClick={showAlarme}>
          {inhalt}
        </button>
      </div>
    );
  return (
    <div ref={zeile} {...props}>
      {inhalt}
      <span className="ll-alarmzeile-tasten">
        <Taste onClick={press(open)}>Öffnen</Taste>
        <Taste onClick={press(see)}>Gesehen</Taste>
      </span>
    </div>
  );
}

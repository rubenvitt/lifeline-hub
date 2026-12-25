import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { useHinweisText } from '../../alarm/useHinweisText';
import type { BenachrichtigungAnzeige } from '../../api/types';
import type { Alarm } from './useAlarme';

function MitInhalt({ hinweis }: { hinweis: BenachrichtigungAnzeige }) {
  const { titel, detail } = useHinweisText(hinweis, true);
  return detail ? `${titel}: ${detail}` : titel;
}

/** Was los ist: „Sofortmeldung: Material kritisch“. */
export function AlarmText({ alarm }: { alarm: Alarm }) {
  return alarm.hinweis ? <MitInhalt hinweis={alarm.hinweis} /> : alarm.text;
}

/** „seit 2104“, und ob er wieder ruft. */
export function AlarmSeit({ alarm }: { alarm: Alarm }) {
  return (
    <>
      seit <ZeitAnzeige wert={alarm.seit} rolle="kurz" />
      {alarm.wiederSeit && !alarm.uebernahme && ', ruft wieder'}
    </>
  );
}

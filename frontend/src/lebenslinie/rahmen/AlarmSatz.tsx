import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { useHinweisText } from '../../alarm/useHinweisText';
import type { BenachrichtigungAnzeige } from '../../api/types';
import type { Alarm } from './useAlarme';

function MitInhalt({ hinweis }: { hinweis: BenachrichtigungAnzeige }) {
  const { titel, detail } = useHinweisText(hinweis, true);
  return detail ? `${titel}: ${detail}` : titel;
}

/** Was los ist und seit wann: „Sofortmeldung · UHS Nord: Material kritisch, seit 2104“. */
export function AlarmSatz({ alarm }: { alarm: Alarm }) {
  return (
    <>
      {alarm.hinweis ? <MitInhalt hinweis={alarm.hinweis} /> : alarm.text}, seit{' '}
      <ZeitAnzeige wert={alarm.seit} rolle="kurz" />
      {alarm.wiederSeit && !alarm.uebernahme && ', ruft wieder'}
    </>
  );
}

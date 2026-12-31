import ZeitAnzeige from '../../anzeige/ZeitAnzeige';
import { useHinweisText } from '../../alarm/useHinweisText';
import type { BenachrichtigungAnzeige } from '../../api/types';
import type { Alarm, Uebernahme } from './useAlarme';

function MitInhalt({ hinweis }: { hinweis: BenachrichtigungAnzeige }) {
  const { titel, detail } = useHinweisText(hinweis, true, 0, ', ');
  return detail ? `${titel}: ${detail}` : titel;
}

/** Was los ist: „Sofortmeldung, RTW 2: Material kritisch“. */
export function AlarmText({ alarm }: { alarm: Alarm }) {
  // Ohne Hinweis ist es ein Unwetter, sein Zeitraum heißt sonst „seit 1300 · bis 1600“.
  return alarm.hinweis ? <MitInhalt hinweis={alarm.hinweis} /> : alarm.text.replace(' · ', ' ');
}

/** „S3 übernommen 2104“: Daneben steht „seit“ für den Alarm selbst. */
export function WerWann({ uebernahme }: { uebernahme: Uebernahme }) {
  return (
    <>
      {uebernahme.stelle} übernommen <ZeitAnzeige wert={uebernahme.seit} rolle="kurz" />
    </>
  );
}

/** Wer einen Alarm hat, weiß gerade niemand: Dann gilt er als einer ohne Bearbeiter. */
export const BEARBEITER_UNBEKANNT = 'nicht abrufbar, wer es hat';

/** Ob ein Unwetter gilt, weiß gerade niemand: Das ist keine Ruhe. */
export const WARNSTAND_UNBEKANNT = 'Unwetterwarnungen nicht abrufbar';

/** Der Server läuft ohne Internet (LLH-2680): keine Störung, aber auch keine Warnungen. */
export const UNWETTER_ABGESCHALTET = 'Unwetterwarnungen: hier nicht verfügbar.';

/** „seit 2104“, ob er wieder ruft, und ob sein Stand noch gilt. */
export function AlarmSeit({ alarm }: { alarm: Alarm }) {
  return (
    <>
      seit <ZeitAnzeige wert={alarm.seit} rolle="kurz" />
      {alarm.wiederSeit && !alarm.uebernahme && ', ruft wieder'}
      {alarm.isWarnstandAlt && ', nicht aktuell'}
    </>
  );
}

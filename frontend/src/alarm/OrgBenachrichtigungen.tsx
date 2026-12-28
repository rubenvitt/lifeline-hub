import { useEffect } from 'react';
import { schliesseAlleDesktopAlarme } from './desktopAlarm';
import { useAlarmToasts } from './useAlarmToasts';
import { useBenachrichtigungen, useQuittiereNachNutzer } from './useBenachrichtigungen';

/**
 * Schlanke Zentrale im Org-Layout (design.md D5): Einträge der Org-Arten in der Alarmzone (`einsatz_aufnahme`,
 * `einsatz_neu`, `einsatzleitung_notweg`) im selben Budget wie im Einsatz, ohne Ton- und Benachrichtigungsknöpfe; die
 * stehen im Einsatzkopf. Die Ereignisse trägt der Org-Kanal (`useOrgLiveStream`). Gekoppelte
 * Geräte erreichen das Org-Layout nicht (`routes/RequireAuth.tsx`).
 */
export default function OrgBenachrichtigungen() {
  // Über den Hook: Er meldet die Quittung auch den anderen Fenstern (LLH-2728).
  const quittiere = useQuittiereNachNutzer(null);
  const toasts = useAlarmToasts(null, quittiere);
  useBenachrichtigungen(null, toasts);

  // Ist der Tab wieder sichtbar, trägt die Alarmzone; die OS-Meldungen gehen (LFH-951).
  useEffect(() => {
    const sichtbar = () => {
      if (!document.hidden) schliesseAlleDesktopAlarme();
    };
    window.addEventListener('focus', sichtbar);
    document.addEventListener('visibilitychange', sichtbar);
    return () => {
      window.removeEventListener('focus', sichtbar);
      document.removeEventListener('visibilitychange', sichtbar);
    };
  }, []);

  return null;
}

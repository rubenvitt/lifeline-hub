import { useQuery } from '@tanstack/react-query';
import { loadOffeneAlarme } from '../api/benachrichtigungen';
import { FRAME_QUERY } from '../api/frameQuery';
import { einsatzKeys } from '../api/queryKeys';
import type { OpenAlarm, OpenAlarms } from '../api/types';
import { alsBackendZeit } from '../anzeige/zeitEingabe';
import { useAuthOptional } from '../auth/AuthContext';
import { aktuelleSpeicherKennung } from '../auth/identitaet';
import { schreibaktionenLaden } from '../offline/queue';
import { serverJetzt } from '../offline/serveruhr';

/** Die eigenen Zeilen eines Alarms, die noch niemand hier gesehen hat. */
export function ungeseheneIds({ notification, older_unseen_ids }: OpenAlarm): number[] {
  return notification.quittiert_at ? older_unseen_ids : [notification.id, ...older_unseen_ids];
}

/**
 * Die offenen Alarme, nachdem diese Zeilen gesehen sind, wie der Server sie danach liefert: Was sich
 * übernehmen lässt, bleibt offen, alles andere endet damit (`src/AGENTS.md`, „Offene Alarme“).
 * Dasselbe Objekt, wenn keine der Zeilen darunter ist.
 */
export function markAlarmeGesehen(alarme: OpenAlarms, ids: ReadonlySet<number>): OpenAlarms {
  if (!alarme.entries.some((a) => ungeseheneIds(a).some((id) => ids.has(id)))) return alarme;
  const jetzt = alsBackendZeit(serverJetzt());
  let { total, unseen } = alarme;
  const entries = alarme.entries.flatMap((alarm) => {
    const { notification: n, older_unseen_ids } = alarm;
    const vorher = ungeseheneIds(alarm).length;
    const neu: OpenAlarm = {
      ...alarm,
      notification: n.quittiert_at || !ids.has(n.id) ? n : { ...n, quittiert_at: jetzt },
      older_unseen_ids: older_unseen_ids.filter((id) => !ids.has(id)),
    };
    if (vorher === 0 || ungeseheneIds(neu).length > 0) return [neu];
    unseen -= 1;
    if (neu.takeover_references.length > 0) return [neu];
    total -= 1;
    return [];
  });
  return { entries, total, unseen };
}

/**
 * Die offenen Alarme dieses Kontos im Einsatz. Ohne Netz vorgemerktes „Gesehen“ liegt über jedem
 * Abruf, sonst stünde es nach der Rückkehr des Netzes wieder da, bevor der Abgleich gesendet hat.
 */
export function useOffeneAlarme(einsatzId: number) {
  const benutzerId = useAuthOptional()?.benutzer?.id;
  return useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.alarme(einsatzId),
    queryFn: async () => {
      const alarme = await loadOffeneAlarme(einsatzId);
      if (benutzerId == null) return alarme;
      const zeilen = await schreibaktionenLaden(
        benutzerId,
        einsatzId,
        aktuelleSpeicherKennung(),
      ).catch(() => []);
      const ids = zeilen.flatMap(({ aktion }) =>
        aktion.art === 'benachrichtigung_quittiert' ? [aktion.daten.benachrichtigung_id] : [],
      );
      return markAlarmeGesehen(alarme, new Set(ids));
    },
  });
}

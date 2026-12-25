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
import { drawNummer, type Nummer } from './reihenfolge';

/** Die Antwort des Servers und die Nummer der Frage danach. */
export interface OffeneAlarme extends OpenAlarms {
  /**
   * Nur was vor der Frage gerufen hat, kennt die Antwort gewiss. Nach ihrer Ankunft gerechnet
   * (`dataUpdatedAt`) gälte ein Alarm als erledigt, der währenddessen gerufen hat.
   */
  frage: Nummer;
}

/** Die eigenen Zeilen eines Alarms, die noch niemand hier gesehen hat. */
export function ungeseheneIds({ notification, older_unseen_ids }: OpenAlarm): number[] {
  return notification.quittiert_at ? older_unseen_ids : [notification.id, ...older_unseen_ids];
}

/**
 * Die offenen Alarme, nachdem diese Zeilen gesehen sind, wie der Server sie danach liefert:
 * Offen bleibt, was nicht mit „Gesehen“ endet (`ends_when_seen`, `src/AGENTS.md`, „Offene Alarme“).
 * Dasselbe Objekt, wenn keine der Zeilen darunter ist.
 */
export function markAlarmeGesehen<T extends OpenAlarms>(alarme: T, ids: ReadonlySet<number>): T {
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
    if (!neu.ends_when_seen) return [neu];
    total -= 1;
    return [];
  });
  return { ...alarme, entries, total, unseen };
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
    queryFn: async (): Promise<OffeneAlarme> => {
      const frage = drawNummer();
      const alarme = { frage, ...(await loadOffeneAlarme(einsatzId)) };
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

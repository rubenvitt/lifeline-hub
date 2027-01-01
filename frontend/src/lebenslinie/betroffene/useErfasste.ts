import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { einsatzKeys } from '../../api/queryKeys';
import { aktuelleSpeicherKennung } from '../../auth/identitaet';
import {
  beobachteOfflinePersonQuittungen,
  OFFLINE_SCHREIBAKTION_GESENDET_EVENT,
  type OfflineSchreibaktionGesendet,
} from '../../offline/ereignisse';
import {
  personErfassungsQuittungEntfernen,
  personErfassungsQuittungenLaden,
  type PersonErfassungsQuittung,
} from '../../offline/queue';

/**
 * Die Nummern, die der Server vergeben hat: aus dieser Seite, und zu dem, was ohne Netz vorgemerkt war.
 * Sie stehen da, bis jemand sie wegdrückt, denn sie kommen an den Anhänger. Nachgesendete liegen so lange
 * auf dem Gerät, auch über ein Neuladen hinweg, nur mit Kennung und Nummer.
 */
export function useErfasste(einsatzId: number, benutzerId: number | undefined) {
  const queryClient = useQueryClient();
  const [eigene, setEigene] = useState<readonly number[]>([]);
  const [nachgesendete, setNachgesendete] = useState<readonly PersonErfassungsQuittung[]>([]);

  const reload = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
    void queryClient.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
  }, [queryClient, einsatzId]);

  useEffect(() => {
    if (benutzerId === undefined) return;
    let isWeg = false;
    const load = () =>
      personErfassungsQuittungenLaden(benutzerId, einsatzId, aktuelleSpeicherKennung()).then(
        (neu) => {
          if (!isWeg) setNachgesendete(neu);
        },
        // Ohne den Speicher fehlt nur der Hinweis; die Person steht mit ihrer Nummer in der Liste.
        () => undefined,
      );
    const isHier = (wo: { benutzerId: number; einsatzId: number }) =>
      wo.benutzerId === benutzerId && wo.einsatzId === einsatzId;
    const handleGesendet = (event: Event) => {
      const { detail } = event as CustomEvent<OfflineSchreibaktionGesendet>;
      if (detail.art !== 'person' || !isHier(detail)) return;
      reload();
      void load();
    };
    void load();
    window.addEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, handleGesendet);
    const unsubscribe = beobachteOfflinePersonQuittungen((signal) => {
      if (isHier(signal)) void load();
    });
    return () => {
      isWeg = true;
      window.removeEventListener(OFFLINE_SCHREIBAKTION_GESENDET_EVENT, handleGesendet);
      unsubscribe();
    };
  }, [benutzerId, einsatzId, reload]);

  return {
    nummern: [...new Set([...nachgesendete.map((q) => q.registrier_nr), ...eigene])].sort(
      (a, b) => a - b,
    ),
    add: (nummer: number) => setEigene((alt) => [...alt, nummer]),
    clear: () => {
      setEigene([]);
      setNachgesendete([]);
      if (benutzerId === undefined) return;
      for (const { client_id } of nachgesendete)
        void personErfassungsQuittungEntfernen(benutzerId, einsatzId, client_id).catch(
          () => undefined,
        );
    },
    reload,
  };
}

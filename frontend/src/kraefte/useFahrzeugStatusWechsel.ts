import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { updateDisposition } from '../api/einsatzFahrzeuge';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzFahrzeug, FahrzeugStatus } from '../api/types';
import type { StatusOption } from '../components/StatusWahl';
import type { ZeilenFehlerSpeicher } from '../components/useZeilenFehler';
import { fmsStatusOptionen } from './fmsTableauKern';
import { fahrzeugStatusDarstellung } from './mittelStatus';
import {
  katalogStatusWechsel,
  useOptimistischesZeilenUpdate,
} from './useOptimistischesZeilenUpdate';
import { useFahrzeugStatusQuittung } from './useStatusQuittung';

/** Was eine `StatusWahl` für ein Fahrzeug braucht, außer Darstellung und Schreibrecht. */
export interface FahrzeugStatusBedienung {
  optionen: StatusOption<number>[];
  aktuell: number | null | undefined;
  farbe: string | null | undefined;
  kennung: string;
  titel: string;
  laeuft: boolean;
  gesperrt: boolean;
  onWaehlen: (wert: string | number) => void;
}

/**
 * Der eine Schreibweg für den FMS-Status eines Fahrzeugs (LLH-2245): Fahrzeugliste und FMS-Tableau
 * teilen ihn (bis LLH-2559 auch der Seitenblick der Kräfte), damit Sperre, Fehler je Zeile und Quittung nicht
 * auseinanderlaufen. Den ETB-Eintrag schreibt der Server beim PATCH.
 *
 * - **Optimistisch** auf `einsatzKeys.fahrzeuge`: die Zeile trägt den angefragten Status sofort,
 *   eine Ablehnung nimmt ihn zurück, solange niemand ihn inzwischen überschrieben hat.
 * - **Sperre:** solange irgendein Wechsel läuft, sind alle Auslöser gesperrt; `onWaehlen` hält
 *   denselben Riegel, auch wenn ein Auslöser noch klickbar aussähe.
 * - **Fehler je Zeile** über den Speicher des Aufrufers (`components/useZeilenFehler.ts`): er
 *   teilt ihn mit seinen anderen Zeilenaktionen.
 * - **Quittung** mit Rückweg (LLH-1781, `kraefte/AGENTS.md`); der Beleg geht nie in den Cache.
 */
export function useFahrzeugStatusWechsel(
  einsatzId: number,
  katalog: FahrzeugStatus[] | undefined,
  zeilen: Pick<ZeilenFehlerSpeicher<number>, 'beginne' | 'melde'>,
) {
  const qc = useQueryClient();
  const quittiereStatus = useFahrzeugStatusQuittung(einsatzId, katalog);
  const mutation = useOptimistischesZeilenUpdate<
    EinsatzFahrzeug,
    { efId: number; statusId: number }
  >({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    // Den Beleg merken, die Zeile ohne ihn in den Cache: kein späterer Leser findet einen
    // veralteten Beleg an der Zeile.
    mutationFn: async (v) => {
      const { status_ruecknahme, ...fahrzeug } = await updateDisposition(einsatzId, v.efId, {
        status_id: v.statusId,
      });
      if (status_ruecknahme) quittiereStatus({ ...fahrzeug, status_ruecknahme });
      return fahrzeug;
    },
    zeilenId: (v) => v.efId,
    ...katalogStatusWechsel<EinsatzFahrzeug>(katalog),
    // Der Einheitenstatus ist aus den Fahrzeugen abgeleitet — nicht auf das Live-Ereignis
    // warten, das ohne Stream (offline, Proxy) nie käme.
    onErfolg: () => void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) }),
    onBeginn: (v) => zeilen.beginne(v.efId),
    onFehler: (e, v) => zeilen.melde(v.efId, e, 'Status nicht geändert'),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    },
  });

  const optionen = useMemo(() => fmsStatusOptionen(katalog ?? []), [katalog]);
  const ankerJeStatus = useMemo(
    () => new Map((katalog ?? []).map((s) => [s.id, s.fms_anker])),
    [katalog],
  );

  /** Anzeige am Auslöser: Wort und FMS-Anker wie in Liste und Tableau. */
  const darstellungVon = (ef: EinsatzFahrzeug) =>
    fahrzeugStatusDarstellung(ef, ef.status_id != null ? ankerJeStatus.get(ef.status_id) : null);

  /**
   * `aktuell` zeigt während der Mutation den angefragten Wert: der Zeilendatensatz trägt ihn durch
   * das optimistische `setQueryData` schon, der Riegel hält die Anzeige aber auch stabil, wenn ein
   * Refetch dazwischenfunkt.
   */
  const bedienungVon = (ef: EinsatzFahrzeug): FahrzeugStatusBedienung => {
    const laeuft = mutation.isPending && mutation.variables?.efId === ef.id;
    return {
      optionen,
      aktuell: laeuft ? mutation.variables?.statusId : ef.status_id,
      farbe: ef.status_farbe,
      kennung: ef.funkrufname,
      // Der Rufname als Kopf des Menüs (LLH-1781).
      titel: ef.funkrufname,
      laeuft,
      // Sichtbar gesperrt, solange irgendwo ein Wechsel läuft: ein Auslöser, der klickbar aussieht
      // und nichts tut, ist schlechter als ein gesperrter.
      gesperrt: mutation.isPending,
      onWaehlen: (wert) => {
        if (!mutation.isPending) mutation.mutate({ efId: ef.id, statusId: Number(wert) });
      },
    };
  };

  return { mutation, bedienungVon, darstellungVon };
}

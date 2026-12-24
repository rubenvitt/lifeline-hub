import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { listeEinsatzFahrzeuge, updateDisposition } from '../api/einsatzFahrzeuge';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzFahrzeug, FahrzeugStatus } from '../api/types';
import type { StatusOption } from '../components/StatusWahl';
import { useFeldKonflikt } from '../components/useFeldKonflikt';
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
  onWaehlen: (wert: string | number, beimOeffnen?: string | number | null) => void;
}

/**
 * Der eine Schreibweg für den FMS-Status eines Fahrzeugs (LLH-2245): Fahrzeugliste, FMS-Tableau und
 * die Fahrzeuge einer Einheit (`pages/einheit/FahrzeugeBesatzung.tsx`) teilen ihn, damit Rückfrage,
 * Fehler je Zeile und Quittung nicht auseinanderlaufen. Den ETB-Eintrag schreibt der Server beim PATCH.
 *
 * - **Optimistisch** auf `einsatzKeys.fahrzeuge`: die Zeile trägt den angefragten Status sofort,
 *   eine Ablehnung nimmt ihn zurück, solange niemand ihn inzwischen überschrieben hat.
 * - **Sperre:** solange irgendein Wechsel läuft, sind alle Auslöser gesperrt; `onWaehlen` hält
 *   denselben Riegel, auch wenn ein Auslöser noch klickbar aussähe. `setzeStatus` sperrt nicht:
 *   die Einheit sperrt nur die eigene Zeile und lässt Wechsel an zwei Fahrzeugen zugleich zu.
 * - **Fehler je Zeile** über den Speicher des Aufrufers (`components/useZeilenFehler.ts`): er
 *   teilt ihn mit seinen anderen Zeilenaktionen.
 * - **Fremder Wechsel:** der gesehene Status geht als Altwert mit (Feld-CAS). Hat ihn inzwischen
 *   jemand geändert, fragt `components/useFeldKonflikt` „Zwischenzeitlich geändert“; die Zeile
 *   zeigt dann schon den fremden Status. Hat der andere denselben Status gesetzt, ist nichts offen.
 * - **Quittung** mit Rückweg (LLH-1781, `kraefte/AGENTS.md`); der Beleg geht nie in den Cache.
 */
export function useFahrzeugStatusWechsel(
  einsatzId: number,
  katalog: FahrzeugStatus[] | undefined,
  zeilen: Pick<ZeilenFehlerSpeicher<number>, 'beginne' | 'melde'>,
) {
  const qc = useQueryClient();
  const quittiereStatus = useFahrzeugStatusQuittung(einsatzId, katalog);
  const konflikt = useFeldKonflikt();
  const mutation = useOptimistischesZeilenUpdate<
    EinsatzFahrzeug,
    { efId: number; statusId: number; erwartet: number | null | undefined }
  >({
    queryKey: einsatzKeys.fahrzeuge(einsatzId),
    // Den Beleg merken, die Zeile ohne ihn in den Cache: kein späterer Leser findet einen
    // veralteten Beleg an der Zeile.
    mutationFn: async (v) => {
      const { status_ruecknahme, ...fahrzeug } = await updateDisposition(
        einsatzId,
        v.efId,
        { status_id: v.statusId },
        v.erwartet === undefined ? undefined : { status_id: v.erwartet },
      );
      if (status_ruecknahme) quittiereStatus({ ...fahrzeug, status_ruecknahme });
      return fahrzeug;
    },
    zeilenId: (v) => v.efId,
    ...katalogStatusWechsel<EinsatzFahrzeug>(katalog),
    // Der Einheitenstatus ist aus den Fahrzeugen abgeleitet — nicht auf das Live-Ereignis
    // warten, das ohne Stream (offline, Proxy) nie käme.
    onErfolg: () => void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) }),
    onBeginn: (v) => zeilen.beginne(v.efId),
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

  /**
   * Setzt den Status; der Grund einer Ablehnung steht an der Zeile, ein 409 mit Rückfrage nicht.
   * Endet erst mit der Entscheidung in der Rückfrage und lehnt nie ab.
   */
  const setzeStatus = (ef: EinsatzFahrzeug, statusId: number, gesehen: number | null) =>
    konflikt<number | null, EinsatzFahrzeug | undefined>({
      etikett: `Status von ${ef.funkrufname}`,
      erwartet: gesehen,
      gewuenscht: statusId,
      speichern: async (erwartet) => {
        await mutation.mutateAsync({ efId: ef.id, statusId, erwartet });
      },
      ladeFrisch: async () => {
        const liste = await qc.fetchQuery({
          queryKey: einsatzKeys.fahrzeuge(einsatzId),
          queryFn: () => listeEinsatzFahrzeuge(einsatzId),
          staleTime: 0,
        });
        return liste.find((f) => f.id === ef.id);
      },
      // Ein inzwischen entlassenes Fahrzeug fehlt in der Liste: dann kein Feldkonflikt.
      aktuell: (frisch) =>
        frisch && {
          wert: frisch.status_id ?? null,
          anzeige:
            optionen.find((o) => o.wert === frisch.status_id)?.label ??
            frisch.status_label ??
            undefined,
        },
      text: String,
    }).catch((e: unknown) => zeilen.melde(ef.id, e, 'Status nicht geändert'));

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
      onWaehlen: (wert, beimOeffnen = ef.status_id ?? null) => {
        if (mutation.isPending) return;
        const gesehen = beimOeffnen == null ? null : Number(beimOeffnen);
        void setzeStatus(ef, Number(wert), gesehen);
      },
    };
  };

  return { mutation, setzeStatus, bedienungVon, darstellungVon };
}

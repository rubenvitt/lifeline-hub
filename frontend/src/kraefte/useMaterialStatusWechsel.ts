import { useMutation, useQueryClient } from '@tanstack/react-query';
import { setzeMaterialStatus } from '../api/einsatzMaterial';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzMaterial, MaterialStatus } from '../api/types';
import type { StatusOption } from '../components/StatusWahl';
import type { ZeilenFehlerSpeicher } from '../components/useZeilenFehler';
import { materialStatusWahl } from './materialPosten';
import { useMaterialStatusQuittung } from './useStatusQuittung';

type Posten = Pick<EinsatzMaterial, 'id' | 'bezeichnung' | 'art' | 'status'>;

/** Was eine `StatusWahl` für einen Posten braucht, außer Darstellung und Schreibrecht. */
export interface MaterialStatusBedienung {
  optionen: StatusOption<MaterialStatus>[];
  aktuell: MaterialStatus;
  kennung: string;
  laeuft: boolean;
  gesperrt: boolean;
  onWaehlen: (wert: MaterialStatus) => void;
}

/**
 * Status eines Materialpostens aus einer Lesefläche der Kräfte setzen (LLH-2431, Seitenblick der
 * Kräfteübersicht): die Statuswahl an der Zeile und der Knopf „Desinfektion erfassen“ am Hinweis
 * teilen diesen Weg. Schreibweg, Einträge und Quittung sind die der Materialliste und von
 * „Material am Ort“ (`setzeMaterialStatus`, `materialStatusWahl`, `useMaterialStatusQuittung`); den
 * ETB-Eintrag schreibt der Server beim PATCH.
 *
 * - **Sperre:** solange irgendein Wechsel läuft, sind alle Auslöser gesperrt (`beschaeftigt` für
 *   Knöpfe außerhalb der Statuswahl); `setze` hält denselben Riegel.
 * - **Fehler je Zeile** über den Speicher des Aufrufers (`components/useZeilenFehler.ts`).
 * - **Quittung** mit Rückweg (LLH-1986, `kraefte/AGENTS.md`), erst wenn Material und Einheiten den
 *   neuen Stand tragen: sonst stünde „Rückgängig“ neben dem alten Status.
 */
export function useMaterialStatusWechsel(
  einsatzId: number,
  zeilen: Pick<ZeilenFehlerSpeicher<number>, 'beginne' | 'melde'>,
) {
  const qc = useQueryClient();
  const quittiereStatus = useMaterialStatusQuittung(einsatzId);
  const mutation = useMutation({
    mutationFn: async (v: { emId: number; status: MaterialStatus }) => {
      const antwort = await setzeMaterialStatus(einsatzId, v.emId, v.status);
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      await Promise.all([
        qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) }),
        qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) }),
      ]);
      quittiereStatus(antwort);
    },
    onMutate: (v) => zeilen.beginne(v.emId),
    onError: (e, v) => {
      zeilen.melde(v.emId, e, 'Status nicht geändert');
      // Abgelehnt heißt oft: der Posten steht inzwischen anders. Ohne Neuabruf blieben Hinweis
      // und Knopf auf dem alten Stand stehen.
      void qc.invalidateQueries({ queryKey: einsatzKeys.material(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.einheiten(einsatzId) });
    },
  });

  const laeuftFuer = (emId: number) => mutation.isPending && mutation.variables?.emId === emId;

  /** Setzt den Status; ein laufender Wechsel und derselbe Status tun nichts. */
  const setze = (em: Posten, status: MaterialStatus) => {
    if (!mutation.isPending && status !== em.status) mutation.mutate({ emId: em.id, status });
  };

  /** `aktuell` zeigt während des Wechsels den angefragten Status, bis die Liste ihn trägt. */
  const bedienungVon = (em: Posten): MaterialStatusBedienung => ({
    optionen: materialStatusWahl(em.art),
    aktuell: laeuftFuer(em.id) ? (mutation.variables?.status ?? em.status) : em.status,
    kennung: em.bezeichnung,
    laeuft: laeuftFuer(em.id),
    gesperrt: mutation.isPending,
    onWaehlen: (status) => setze(em, status),
  });

  return { mutation, bedienungVon, setze, laeuftFuer, beschaeftigt: mutation.isPending };
}

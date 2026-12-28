import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState } from 'react';
import { listeEinsatzFahrzeuge, updateDisposition } from '../api/einsatzFahrzeuge';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzFahrzeug, FahrzeugPatchAntwort, FahrzeugStatus } from '../api/types';
import type { StatusOption } from '../components/StatusWahl';
import {
  useFeldKonflikt,
  type FremderWert,
  type KonfliktFrage,
} from '../components/useFeldKonflikt';
import type { ZeilenFehlerSpeicher } from '../components/useZeilenFehler';
import { ALS_GELADEN, type DatenWeg } from './datenWeg';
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
 * - **Sperre:** solange irgendein `setzeStatus` läuft (samt Nachladen und Rückfrage nach einem
 *   409), sind alle Auslöser gesperrt; `onWaehlen` hält denselben Riegel, auch wenn ein Auslöser
 *   noch klickbar aussähe. `setzeStatus` selbst sperrt nicht: die Einheit sperrt nur die eigene
 *   Zeile und lässt Wechsel an zwei Fahrzeugen zugleich zu.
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
  /**
   * Rückfrage und Quittung an anderer Stelle als im Fenster und in der Meldung, und was der Wechsel am
   * Stand der Liste ändert.
   */
  eigen?: {
    frage: (fremd: FremderWert, efId: number) => ReturnType<KonfliktFrage>;
    quittiere: (antwort: FahrzeugPatchAntwort) => void;
    datenWeg: DatenWeg;
  },
) {
  const qc = useQueryClient();
  const zeigeQuittung = useFahrzeugStatusQuittung(einsatzId, katalog);
  const quittiereStatus = eigen?.quittiere ?? zeigeQuittung;
  const datenWeg = eigen?.datenWeg ?? ALS_GELADEN;
  const konflikt = useFeldKonflikt();
  const mutation = useOptimistischesZeilenUpdate<
    EinsatzFahrzeug,
    { efId: number; statusId: number; erwartet: number | null | undefined }
  >({
    datenWeg,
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
    // Die Fahrzeugliste selbst lädt erst das Ende von `setzeStatus` neu.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.personal(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
    },
  });

  const optionen = useMemo(() => fmsStatusOptionen(katalog ?? []), [katalog]);
  const ankerJeStatus = useMemo(
    () => new Map((katalog ?? []).map((s) => [s.id, s.fms_anker])),
    [katalog],
  );

  // Laufende `setzeStatus`-Aufrufe je Fahrzeug: `mutation.isPending` endet schon beim 409, die
  // Rückfrage kommt aber erst nach dem Nachladen. Der Ref riegelt vor dem nächsten Rendern.
  const offen = useRef<number[]>([]);
  const [laufend, setLaufend] = useState<readonly number[]>([]);
  const zaehle = (efId: number, beginnt: boolean) => {
    if (beginnt) offen.current = [...offen.current, efId];
    else {
      const stelle = offen.current.indexOf(efId);
      offen.current = offen.current.filter((_, i) => i !== stelle);
    }
    setLaufend(offen.current);
  };

  /**
   * Setzt den Status; der Grund einer Ablehnung steht an der Zeile, ein 409 mit Rückfrage nicht.
   * Endet erst mit der Entscheidung in der Rückfrage und lehnt nie ab.
   */
  const setzeStatus = (ef: EinsatzFahrzeug, statusId: number, gesehen: number | null) => {
    zaehle(ef.id, true);
    return konflikt<number | null, EinsatzFahrzeug | undefined>({
      etikett: `Status von ${ef.funkrufname}`,
      erwartet: gesehen,
      gewuenscht: statusId,
      speichern: async (erwartet) => {
        await mutation.mutateAsync({ efId: ef.id, statusId, erwartet });
      },
      // Am Query-Cache vorbei: ein Wechsel an einem zweiten Fahrzeug bricht in `onMutate` jeden
      // laufenden Abruf der Liste ab, der dann den alten Stand lieferte. Übernommen wird nur die
      // eigene Zeile, damit dessen optimistische Anzeige stehen bleibt.
      ladeFrisch: async () => {
        const frisch = (await listeEinsatzFahrzeuge(einsatzId)).find((f) => f.id === ef.id);
        if (frisch) {
          datenWeg.update<EinsatzFahrzeug[]>(qc, einsatzKeys.fahrzeuge(einsatzId), (alt) =>
            alt.map((f) => (f.id === ef.id ? frisch : f)),
          );
        }
        return frisch;
      },
      // Ein inzwischen entlassenes Fahrzeug fehlt in der Liste: dann kein Feldkonflikt.
      aktuell: (frisch) =>
        frisch && {
          wert: frisch.status_id ?? null,
          anzeige:
            optionen.find((o) => o.wert === frisch.status_id)?.label ??
            frisch.status_label ??
            undefined,
          // Wer es war, trägt das Fahrzeug nicht. Das Fenster der alten Seiten nennt auch die Zeit nicht.
          vermerk: eigen && frisch.status_seit ? { at: frisch.status_seit } : undefined,
        },
      text: String,
      frage: eigen && ((fremd) => eigen.frage(fremd, ef.id)),
    })
      .catch((e: unknown) => zeilen.melde(ef.id, e, 'Status nicht geändert'))
      .finally(() => {
        zaehle(ef.id, false);
        // Hier, nicht in `onSettled`: `ladeFrisch` trägt nur die eigene Zeile ein und höbe ein
        // früheres Veralten der Liste auf. Erst nach dem letzten Wechsel: ein Abruf davor löschte
        // dessen optimistische Anzeige.
        if (offen.current.length === 0) {
          void qc.invalidateQueries({ queryKey: einsatzKeys.fahrzeuge(einsatzId) });
        }
      });
  };

  /** Anzeige am Auslöser: Wort und FMS-Anker wie in Liste und Tableau. */
  const darstellungVon = (ef: EinsatzFahrzeug) =>
    fahrzeugStatusDarstellung(ef, ef.status_id != null ? ankerJeStatus.get(ef.status_id) : null);

  /**
   * `aktuell` zeigt während der Mutation den angefragten Wert: der Zeilendatensatz trägt ihn durch
   * die optimistische Anzeige schon, der Riegel hält die Anzeige aber auch stabil, wenn ein
   * Refetch dazwischenfunkt.
   */
  const bedienungVon = (ef: EinsatzFahrzeug): FahrzeugStatusBedienung => {
    const laeuft = laufend.includes(ef.id);
    // Unter der Rückfrage läuft keine Mutation: dann zeigt die Zeile den fremden Status.
    const unterwegs = mutation.isPending && mutation.variables?.efId === ef.id;
    return {
      optionen,
      aktuell: unterwegs ? mutation.variables?.statusId : ef.status_id,
      farbe: ef.status_farbe,
      kennung: ef.funkrufname,
      // Der Rufname als Kopf des Menüs (LLH-1781).
      titel: ef.funkrufname,
      laeuft,
      // Sichtbar gesperrt, solange irgendwo ein Wechsel läuft: ein Auslöser, der klickbar aussieht
      // und nichts tut, ist schlechter als ein gesperrter.
      gesperrt: laufend.length > 0,
      onWaehlen: (wert, beimOeffnen = ef.status_id ?? null) => {
        if (offen.current.length > 0) return;
        const gesehen = beimOeffnen == null ? null : Number(beimOeffnen);
        void setzeStatus(ef, Number(wert), gesehen);
      },
    };
  };

  return { mutation, setzeStatus, bedienungVon, darstellungVon };
}

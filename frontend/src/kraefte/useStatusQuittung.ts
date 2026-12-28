import {
  type QueryClient,
  type QueryKey,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { App } from 'antd';
import { useCallback } from 'react';
import { fehlerText, isVeraltet } from '../api/client';
import { nimmEinheitStatuswechselZurueck } from '../api/einheiten';
import { nimmStatuswechselZurueck } from '../api/einsatzFahrzeuge';
import { nimmMaterialStatuswechselZurueck } from '../api/einsatzMaterial';
import { nimmPersonalStatuswechselZurueck } from '../api/einsatzPersonal';
import { einsatzKeys } from '../api/queryKeys';
import type {
  EinheitStatusAntwort,
  FahrzeugPatchAntwort,
  FahrzeugStatus,
  MaterialPatchAntwort,
  MaterialStatus,
  PersonalPatchAntwort,
  PersonalStatus,
} from '../api/types';
import {
  type StatusArt,
  statusQuittungText,
  zeigeStatusQuittung,
} from '../kommunikation/rueckgaengig';
import { materialStatus } from '../theme/statusFarben';

/** Der kurze Name eines Status für die Quittung: „S4“ mit FMS-Anker, sonst das Label. */
export function statusKurz(
  katalog: readonly { id: number; label: string; fms_anker?: number | null }[] | undefined,
  statusId: number | null | undefined,
): string {
  if (statusId == null) return '—';
  const s = katalog?.find((k) => k.id === statusId);
  if (!s) return '—';
  return s.fms_anker != null ? `S${s.fms_anker}` : s.label;
}

/** Materialstatus mit dem Wort der Oberfläche (`theme/statusFarben.materialStatus`). */
export function materialStatusKurz(status: MaterialStatus | null | undefined): string {
  return status ? materialStatus[status].label : '—';
}

/** Name einer Einheit in der Quittung: der Funkrufname, sonst der Name. */
export function einheitQuittungName(e: { funkrufname?: string | null; name: string }): string {
  return e.funkrufname?.trim() ? e.funkrufname.trim() : e.name;
}

/** Wortlaut, wenn die Rücknahme nicht mehr geht. */
export function ruecknahmeFehlerText(name: string, e: unknown): string {
  return isVeraltet(e)
    ? `${name}: Nicht mehr zurückzunehmen, inzwischen geändert.`
    : `${name}: ${fehlerText(e, 'Nicht zurückgenommen')}`;
}

/** Die Antwort eines Wechsels ohne den Beleg, für den Cache: kein späterer Leser findet ihn. */
export function ohneBeleg<T extends { status_ruecknahme?: unknown }>(
  antwort: T,
): Omit<T, 'status_ruecknahme'> {
  const kopie = { ...antwort };
  delete kopie.status_ruecknahme;
  return kopie;
}

/** Eine Quittung: wer, von was nach was, und der Beleg für den Rückweg. */
export type StatusQuittung<B> = { id: number; name: string; vorher: string; neu: string; beleg: B };

/** Wohin der Beleg eines Wechsels geht, und was danach neu zu laden ist. */
export interface StatusRueckweg<B> {
  zuruecknehmen: (id: number, beleg: B) => Promise<unknown>;
  neuLaden: readonly QueryKey[];
}

/**
 * Der Text einer Quittung und ihr Rückweg, ohne Oberfläche: Die alten Seiten zeigen beides in einer
 * Meldung ({@link useStatusQuittung}), die neue Kräfteseite in ihrer eigenen Quittung.
 * `zuruecknehmen` lehnt mit dem Fehler der Anfrage ab.
 */
export function buildStatusRuecknahme<B>(
  q: StatusQuittung<B>,
  { zuruecknehmen, neuLaden }: StatusRueckweg<B>,
  qc: QueryClient,
): { text: string; zuruecknehmen: () => Promise<void> } {
  return {
    text: statusQuittungText(q),
    zuruecknehmen: async () => {
      try {
        await zuruecknehmen(q.id, q.beleg);
      } finally {
        for (const queryKey of neuLaden) void qc.invalidateQueries({ queryKey });
      }
    },
  };
}

/**
 * Quittung nach einem Statuswechsel mit echtem Rückweg (LLH-1781, LLH-1986; Regel
 * `kraefte/AGENTS.md`, „Quittung und Rücknahme eines Statuswechsels“): „<Name>: <alt> → <neu> ·
 * Rückgängig“. „Rückgängig“ schickt den Beleg an den Rückweg der Art; nicht mehr möglich → ein
 * Hinweis mit dem Grund. Danach lädt der Hook die Abfragen `neuLaden` neu.
 */
export function useStatusQuittung<B>({ art, ...weg }: { art: StatusArt } & StatusRueckweg<B>) {
  const { message } = App.useApp();
  const qc = useQueryClient();
  const { mutate } = useMutation({
    mutationFn: (q: StatusQuittung<B>) => buildStatusRuecknahme(q, weg, qc).zuruecknehmen(),
    onError: (e, q) => {
      message.warning(ruecknahmeFehlerText(q.name, e));
    },
  });
  return useCallback(
    (q: StatusQuittung<B>) => {
      zeigeStatusQuittung(message, { art, ...q }, () => mutate(q));
    },
    [message, art, mutate],
  );
}

type FahrzeugBeleg = NonNullable<FahrzeugPatchAntwort['status_ruecknahme']>;
type EinheitBeleg = NonNullable<EinheitStatusAntwort['status_ruecknahme']>;

/** Der Rückweg nach dem FMS-Wechsel eines Fahrzeugs. */
export const fahrzeugStatusRueckweg = (einsatzId: number): StatusRueckweg<FahrzeugBeleg> => ({
  zuruecknehmen: (id, beleg) => nimmStatuswechselZurueck(einsatzId, id, beleg),
  neuLaden: [
    einsatzKeys.fahrzeuge(einsatzId),
    einsatzKeys.einheiten(einsatzId),
    einsatzKeys.personal(einsatzId),
    einsatzKeys.etb(einsatzId),
  ],
});

/** Die Quittung zur Antwort des Status-PATCH; `null`, wenn sich nichts geändert hat. */
export function buildFahrzeugQuittung(
  antwort: FahrzeugPatchAntwort,
  katalog: readonly FahrzeugStatus[] | undefined,
): StatusQuittung<FahrzeugBeleg> | null {
  const beleg = antwort.status_ruecknahme;
  return beleg
    ? {
        id: antwort.id,
        name: antwort.funkrufname,
        vorher: statusKurz(katalog, beleg.vorher_status_id),
        neu: statusKurz(katalog, beleg.status_id),
        beleg,
      }
    : null;
}

/** Der Rückweg nach dem Wechsel des Handstatus einer Einheit. */
export const einheitStatusRueckweg = (einsatzId: number): StatusRueckweg<EinheitBeleg> => ({
  zuruecknehmen: (id, beleg) => nimmEinheitStatuswechselZurueck(einsatzId, id, beleg),
  neuLaden: [
    einsatzKeys.einheiten(einsatzId),
    einsatzKeys.personal(einsatzId),
    einsatzKeys.etb(einsatzId),
  ],
});

/** Die Quittung zur Antwort des Handstatus-PUT; `null`, wenn sich nichts geändert hat. */
export function buildEinheitQuittung(
  antwort: EinheitStatusAntwort,
  katalog: readonly FahrzeugStatus[] | undefined,
): StatusQuittung<EinheitBeleg> | null {
  const beleg = antwort.status_ruecknahme;
  return beleg
    ? {
        id: antwort.id,
        name: einheitQuittungName(antwort),
        vorher: statusKurz(katalog, beleg.vorher_status_id),
        neu: statusKurz(katalog, beleg.status_id),
        beleg,
      }
    : null;
}

/** Quittung nach dem FMS-Wechsel eines Fahrzeugs; nimmt die Antwort des Status-PATCH. */
export function useFahrzeugStatusQuittung(
  einsatzId: number,
  katalog: readonly FahrzeugStatus[] | undefined,
) {
  const quittiere = useStatusQuittung({ art: 'fahrzeug', ...fahrzeugStatusRueckweg(einsatzId) });
  return useCallback(
    (antwort: FahrzeugPatchAntwort) => {
      const quittung = buildFahrzeugQuittung(antwort, katalog);
      if (quittung) quittiere(quittung);
    },
    [quittiere, katalog],
  );
}

/** Quittung nach dem Statuswechsel einer Kraft; nimmt die Antwort des PATCH. */
export function usePersonalStatusQuittung(
  einsatzId: number,
  katalog: readonly PersonalStatus[] | undefined,
) {
  const quittiere = useStatusQuittung({
    art: 'personal',
    zuruecknehmen: (id, beleg: NonNullable<PersonalPatchAntwort['status_ruecknahme']>) =>
      nimmPersonalStatuswechselZurueck(einsatzId, id, beleg),
    neuLaden: [einsatzKeys.personal(einsatzId), einsatzKeys.etb(einsatzId)],
  });
  return useCallback(
    (antwort: PersonalPatchAntwort) => {
      const beleg = antwort.status_ruecknahme;
      if (!beleg) return;
      quittiere({
        id: antwort.id,
        name: antwort.name,
        vorher: statusKurz(katalog, beleg.vorher_status_id),
        neu: statusKurz(katalog, beleg.status_id),
        beleg,
      });
    },
    [quittiere, katalog],
  );
}

/** Quittung nach dem Statuswechsel eines Postens; nimmt die Antwort des PATCH. */
export function useMaterialStatusQuittung(einsatzId: number) {
  const quittiere = useStatusQuittung({
    art: 'material',
    zuruecknehmen: (id, beleg: NonNullable<MaterialPatchAntwort['status_ruecknahme']>) =>
      nimmMaterialStatuswechselZurueck(einsatzId, id, beleg),
    neuLaden: [
      einsatzKeys.material(einsatzId),
      einsatzKeys.einheiten(einsatzId),
      einsatzKeys.etb(einsatzId),
    ],
  });
  return useCallback(
    (antwort: MaterialPatchAntwort) => {
      const beleg = antwort.status_ruecknahme;
      if (!beleg) return;
      quittiere({
        id: antwort.id,
        name: antwort.bezeichnung,
        vorher: materialStatusKurz(beleg.vorher_status),
        neu: materialStatusKurz(beleg.status),
        beleg,
      });
    },
    [quittiere],
  );
}

/** Quittung nach dem Wechsel des Handstatus einer Einheit; nimmt die Antwort des PUT. */
export function useEinheitStatusQuittung(
  einsatzId: number,
  katalog: readonly FahrzeugStatus[] | undefined,
) {
  const quittiere = useStatusQuittung({ art: 'einheit', ...einheitStatusRueckweg(einsatzId) });
  return useCallback(
    (antwort: EinheitStatusAntwort) => {
      const quittung = buildEinheitQuittung(antwort, katalog);
      if (quittung) quittiere(quittung);
    },
    [quittiere, katalog],
  );
}

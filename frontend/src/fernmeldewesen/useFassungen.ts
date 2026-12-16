import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  gibFernmeldeFassungAus,
  ladeFernmeldeFassung,
  listeFernmeldeFassungen,
  type FassungAusgebenEingabe,
} from '../api/fernmeldeFassungen';
import { einsatzKeys } from '../api/queryKeys';
import type { FernmeldeFassung, FernmeldeFassungDokument } from '../api/types';
import { useAdressKennung } from '../routing/useAdressWert';
import { fassungQuellen, quellenOhneDaten } from './fassungQuellen';
import type { NetzQuellen } from './useNetzQuellen';

/**
 * Fassungen der Fernmeldepläne (LLH-2604) für die Seiten der Pläne: Liste, die angesehene Fassung
 * aus der Adresse (`?fassung=<nummer>`, `frontend/AGENTS.md`, „Ansicht und Filter gehören in die
 * Adresse“) und das Ausgeben. Eine Fassung ändert sich nie: ihr Dokument ist nach dem ersten Abruf
 * für immer frisch (`staleTime: Infinity`).
 */
export const FASSUNG_PARAM = 'fassung';

export function useFassungenListe(einsatzId: number, frei: boolean) {
  return useQuery({
    queryKey: einsatzKeys.fernmeldewesenFassungen(einsatzId),
    queryFn: () => listeFernmeldeFassungen(einsatzId),
    enabled: frei,
  });
}

/** Das Dokument einer Fassung; `nummer` fehlt = kein Abruf. */
export function useFassungDokument(einsatzId: number, nummer: number | null | undefined) {
  return useQuery({
    queryKey: einsatzKeys.fernmeldewesenFassung(einsatzId, nummer ?? 0),
    queryFn: () => ladeFernmeldeFassung(einsatzId, nummer!),
    enabled: nummer != null,
    staleTime: Infinity,
  });
}

export interface FassungsSicht {
  /** Die angesehene Fassung aus der Adresse, sonst `undefined` (Arbeitsstand). */
  nummer: number | undefined;
  setNummer: (nummer: number | undefined) => void;
  /** Die Kopfdaten der angesehenen Fassung, sobald geladen. */
  fassung: FernmeldeFassung | null;
  /**
   * Ihre eingefrorenen Quellen (beim Laden bzw. Scheitern alle in diesem Zustand); `null`, solange
   * nichts angesehen wird.
   */
  quellen: NetzQuellen | null;
  zustand: 'keine' | 'laden' | 'fehler' | 'daten';
  fehler: unknown;
}

export function useFassungsSicht(einsatzId: number): FassungsSicht {
  const [nummer, setNummer] = useAdressKennung(FASSUNG_PARAM);
  const dokument = useFassungDokument(einsatzId, nummer);
  const daten = dokument.data;
  const fehlt = nummer != null && !daten;
  const gescheitert = dokument.isError;
  // Solange die angesehene Fassung fehlt, zeigt die Seite nicht den Arbeitsstand an ihrer Stelle.
  const quellen = useMemo(
    () =>
      daten
        ? fassungQuellen(daten.daten)
        : fehlt
          ? quellenOhneDaten(gescheitert ? 'fehler' : 'laden')
          : null,
    [daten, fehlt, gescheitert],
  );
  const fassung = useMemo<FernmeldeFassung | null>(() => {
    if (!daten) return null;
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { daten: _inhalt, ...kopf } = daten;
    return kopf;
  }, [daten]);
  return {
    nummer,
    setNummer,
    fassung,
    quellen,
    zustand: nummer == null ? 'keine' : daten ? 'daten' : dokument.isError ? 'fehler' : 'laden',
    fehler: dokument.error,
  };
}

/**
 * Ausgeben: die Antwort ist das Dokument der neuen Fassung, sie geht direkt in den Cache; die
 * Liste lädt neu (das `fernmeldewesen`-Ereignis trifft sie ohnehin).
 */
export function useFassungAusgeben(einsatzId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (eingabe: FassungAusgebenEingabe) => gibFernmeldeFassungAus(einsatzId, eingabe),
    onSuccess: (dok: FernmeldeFassungDokument) => {
      qc.setQueryData(einsatzKeys.fernmeldewesenFassung(einsatzId, dok.nummer), dok);
      return qc.invalidateQueries({ queryKey: einsatzKeys.fernmeldewesenFassungen(einsatzId) });
    },
  });
}

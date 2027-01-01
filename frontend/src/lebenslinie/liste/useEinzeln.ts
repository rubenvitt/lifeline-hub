import { useQuery, type QueryKey } from '@tanstack/react-query';
import { useState } from 'react';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { ApiError } from '../../api/client';

export interface EinzelnQuelle<T> {
  /** Leer, solange ihre Abfrage ruht: Die hält ihre Daten, erfährt aber keine Änderung mehr. */
  liste: readonly T[];
  query: { dataUpdatedAt: number };
}

/**
 * Das offene Ding. Steht es in keiner geladenen Liste, holt die Seite es einzeln. Kennen es mehrere
 * Quellen, gilt der jüngste Stand; verlässt es die Liste, zählt ein älterer Einzelstand nicht, bis der
 * neue da ist (die Akte hält so lange, was sie zeigt).
 */
export function useEinzeln<T extends { id: number }>({
  id,
  quellen,
  isListeLadend,
  queryKey,
  load,
}: {
  id: number | null;
  quellen: readonly EinzelnQuelle<T>[];
  isListeLadend: boolean;
  queryKey: QueryKey;
  load: (id: number) => Promise<T>;
}) {
  const quelle = quellen
    .filter(({ liste }) => liste.some((ding) => ding.id === id))
    .reduce<EinzelnQuelle<T> | undefined>(
      (alt, neu) => (alt && alt.query.dataUpdatedAt > neu.query.dataUpdatedAt ? alt : neu),
      undefined,
    );
  const ausListe = quelle?.liste.find((ding) => ding.id === id);
  /** Wann die Liste zuletzt geladen war, in der es stand; `0`: in keiner, seit es offen ist. */
  const [zuletzt, setZuletzt] = useState({ id, at: 0 });
  const at = quelle ? quelle.query.dataUpdatedAt : zuletzt.id === id ? zuletzt.at : 0;
  if (zuletzt.id !== id || zuletzt.at !== at) setZuletzt({ id, at });
  const einzeln = useQuery({
    queryKey,
    queryFn: () => load(id!),
    enabled: id !== null && !ausListe && !isListeLadend,
  });
  const isNichtGefunden =
    !ausListe && einzeln.error instanceof ApiError && einzeln.error.status === 404;
  const isAelter = einzeln.dataUpdatedAt <= at;
  /** Älter als das, was dastand, und der neue ist noch nicht da. */
  const isUeberholt = isAelter && (einzeln.fetchStatus !== 'idle' || einzeln.isError);
  const allein =
    id === null || (ausListe ? isAelter : isUeberholt) ? undefined : geladeneDaten(einzeln);
  const ding = allein ?? ausListe;
  const zustand = abrufZustand(einzeln);
  const ohneNeuen = einzeln.isFetching ? ('laden' as const) : ('fehler' as const);
  return {
    ding,
    zustand: ding ? ('daten' as const) : zustand === 'daten' ? ohneNeuen : zustand,
    fehler: einzeln.error,
    erneut: () => void einzeln.refetch(),
    isNichtGefunden,
  };
}

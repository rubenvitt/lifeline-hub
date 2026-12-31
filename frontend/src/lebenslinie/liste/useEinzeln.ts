import { useQuery, type QueryKey } from '@tanstack/react-query';
import { abrufZustand, geladeneDaten } from '../../api/abrufZustand';
import { ApiError } from '../../api/client';

/** Das offene Ding. Steht es in keiner geladenen Liste, holt die Seite es einzeln. */
export function useEinzeln<T extends { id: number }>({
  id,
  listen,
  isListeLadend,
  queryKey,
  load,
}: {
  id: number | null;
  listen: readonly (readonly T[])[];
  isListeLadend: boolean;
  queryKey: QueryKey;
  load: (id: number) => Promise<T>;
}) {
  const geladen = id === null ? undefined : listen.flat().find((ding) => ding.id === id);
  const einzeln = useQuery({
    queryKey,
    queryFn: () => load(id!),
    enabled: id !== null && !geladen && !isListeLadend,
  });
  const isNichtGefunden =
    !geladen && einzeln.error instanceof ApiError && einzeln.error.status === 404;
  return {
    ding: geladen ?? (id === null ? undefined : geladeneDaten(einzeln)),
    zustand: geladen ? ('daten' as const) : abrufZustand(einzeln),
    fehler: einzeln.error,
    erneut: () => void einzeln.refetch(),
    isNichtGefunden,
  };
}

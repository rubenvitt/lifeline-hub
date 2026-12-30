import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { cancelAbruf, replaceDaten } from '../api/replaceDaten';

/** Wie ein eigener Schritt seine Zeile sofort zeigt, bevor der Server die Liste neu liefert. */
export interface DatenWeg {
  /** Bricht laufende Abrufe der Liste ab: Sie brächten den Stand vor dem Schritt. */
  cancel: (qc: QueryClient, queryKey: QueryKey) => Promise<void>;
  /** Was nicht geladen ist, bleibt es. */
  update: <T>(qc: QueryClient, queryKey: QueryKey, change: (alt: T) => T) => void;
}

/** Die Seiten der alten Oberfläche: Die Liste gilt danach als eben geladen und fehlerfrei. */
export const ALS_GELADEN: DatenWeg = {
  cancel: (qc, queryKey) => qc.cancelQueries({ queryKey }),
  update: <T>(qc: QueryClient, queryKey: QueryKey, change: (alt: T) => T) =>
    void qc.setQueryData<T>(queryKey, (alt) => (alt === undefined ? undefined : change(alt))),
};

/** Der neue Rahmen: Daneben kann alles andere der Liste alt sein, und „Stand 14:05“ meint sie ganz. */
export const STAND_BLEIBT: DatenWeg = {
  cancel: async (qc, queryKey) => qc.getQueryCache().findAll({ queryKey }).forEach(cancelAbruf),
  update: replaceDaten,
};

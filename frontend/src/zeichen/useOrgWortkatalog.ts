import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { globalKeys } from '../api/queryKeys';
import { listeZeichenBegriffe } from '../api/zeichenBegriffe';
import { orgKatalog, type KatalogEintrag } from './wortkatalog';

const LEER: readonly KatalogEintrag[] = [];

/**
 * Die eigenen Begriffe der Organisation als Katalogeinträge (LLH-2579), für Schnellwahl, Stempel und
 * Kartenbeschriftung. Live über das Ereignis `stammdaten`: ein neuer Begriff steht ohne Neuladen auf
 * jedem Gerät der Organisation. Ohne Stand (Fehler, ohne Netz, noch nicht geladen) bleibt es beim
 * festen Katalog; die Schnellwahl sagt dazu nichts, sie findet dann eben weniger.
 */
export function useOrgWortkatalog(): readonly KatalogEintrag[] {
  const { data } = useQuery({
    queryKey: globalKeys.zeichenBegriffe(),
    queryFn: listeZeichenBegriffe,
    staleTime: 5 * 60_000,
  });
  return useMemo(() => (data ? orgKatalog(data) : LEER), [data]);
}

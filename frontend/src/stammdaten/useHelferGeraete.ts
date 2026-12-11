import { useQuery } from '@tanstack/react-query';
import { loadHelferGeraete } from '../api/helferGeraete';
import { loadHelferGruppen } from '../api/helferAlarm';
import { globalKeys } from '../api/queryKeys';
import { useAuth } from '../auth/AuthContext';

/**
 * Liste der Helfergeräte der Organisation (LLH-2393). Seite und Menüzahl teilen sich Key und Abruf.
 * Nur der Org-Admin darf lesen: ohne ihn bleibt der Abruf aus (sonst 403 bei jeder Führungskraft,
 * die die Verwaltung sieht).
 */
export function useHelferGeraete() {
  const { benutzer } = useAuth();
  const darf = benutzer?.system_rolle === 'admin';
  const abfrage = useQuery({
    queryKey: globalKeys.helferGeraete(),
    queryFn: loadHelferGeraete,
    enabled: darf,
  });
  return { abfrage, darf };
}

/** Zahl der beantragten Geräte für die Marke im Verwaltungsmenü; `undefined`, solange unbekannt. */
export function useBeantragtZahl(): number | undefined {
  const { abfrage } = useHelferGeraete();
  return abfrage.data?.filter((g) => g.state === 'pending').length;
}

/** Gruppen der Helfergeräte (LLH-2567); wie die Geräte nur für den Org-Admin. */
export function useHelferGruppen() {
  const { benutzer } = useAuth();
  return useQuery({
    queryKey: globalKeys.helferGruppen(),
    queryFn: loadHelferGruppen,
    enabled: benutzer?.system_rolle === 'admin',
  });
}

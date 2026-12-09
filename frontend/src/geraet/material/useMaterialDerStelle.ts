import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { listEinsatzMaterial } from '../../api/einsatzMaterial';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzMaterial } from '../../api/types';

/**
 * Die Posten am eigenen Ort eines gekoppelten Geräts (LLH-2536): dieselbe Abfrage wie die
 * Materialliste der Führung (`einsatzKeys.material`), der Server schneidet sie auf die eigene
 * Stelle (`material::ort::geraet_sieht_ort`). Kein Filter im Client: was der Server liefert, ist
 * die Stelle. Live über das Ereignis `material`, ohne Netz aus dem Stand des Geräts
 * (`GERAET_OFFLINE`). Reiter „Material“, Zählseite, Gerätestatus und „Nachschub melden“ lesen hier.
 */
export function useMaterialDerStelle(einsatzId: number): UseQueryResult<EinsatzMaterial[]> {
  return useQuery({
    queryKey: einsatzKeys.material(einsatzId),
    queryFn: () => listEinsatzMaterial(einsatzId),
  });
}

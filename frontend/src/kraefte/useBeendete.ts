import { useQuery } from '@tanstack/react-query';
import { listAufgeloesteEinheiten } from '../api/einheiten';
import { listEntlasseneFahrzeuge } from '../api/einsatzFahrzeuge';
import { listEntlassenesMaterial } from '../api/einsatzMaterial';
import { listEntlassenesPersonal } from '../api/einsatzPersonal';
import { einsatzKeys } from '../api/queryKeys';
import type { KraefteFreigaben } from './tafel/useKraefteLage';

/**
 * Nachweis der beendeten Kräfte (LLH-1079, LLH-1235): Was nicht mehr im Einsatz ist, je Liste nur mit
 * deren Freigabe. Für beide Kräfte-Seiten und den Lagebericht.
 */
export function useBeendete(einsatzId: number, frei: KraefteFreigaben) {
  return {
    personal: useQuery({
      queryKey: einsatzKeys.personalEntlassene(einsatzId),
      queryFn: () => listEntlassenesPersonal(einsatzId),
      enabled: frei.personal === true,
    }),
    fahrzeuge: useQuery({
      queryKey: einsatzKeys.fahrzeugeEntlassene(einsatzId),
      queryFn: () => listEntlasseneFahrzeuge(einsatzId),
      enabled: frei.fahrzeuge === true,
    }),
    einheiten: useQuery({
      queryKey: einsatzKeys.einheitenAufgeloeste(einsatzId),
      queryFn: () => listAufgeloesteEinheiten(einsatzId),
      enabled: frei.einheiten === true,
    }),
    material: useQuery({
      queryKey: einsatzKeys.materialEntlassene(einsatzId),
      queryFn: () => listEntlassenesMaterial(einsatzId),
      enabled: frei.material === true,
    }),
  };
}

export type BeendeteQueries = ReturnType<typeof useBeendete>;

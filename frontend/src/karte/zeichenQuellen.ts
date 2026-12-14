import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { listPlanSymbole, listPlanZonen } from '../api/planungen';
import { globalKeys } from '../api/queryKeys';
import { listSkizzeSymbole, listSkizzeZonen } from '../api/skizzen';
import {
  entwurfAblage,
  LEERER_ENTWURF,
  planSymbolAlsFreiesZeichen,
  planungAblage,
  planZoneAlsLageZone,
  skizzeAblage,
  type SkizzenEntwurf,
} from '../pages/lagekarte/zeichnungsAblage';
import type { ZeichenQuelle } from './KartenZeichnen';

/** Die Planung, an deren Karte gezeichnet wird (LLH-2582). */
export interface PlanungKarte {
  id: number;
  bezeichnung: string;
  /** Nach der Übernahme in einen Einsatz nur noch lesen (LLH-1587). */
  schreibbar: boolean;
}

/** Karte einer Planung (LLH-2582): Zonen und Zeichen unter dem Präfix der Planung. */
export function usePlanungQuelle(planung: PlanungKarte): ZeichenQuelle {
  const qc = useQueryClient();
  const ablage = useMemo(() => planungAblage(qc, planung.id), [qc, planung.id]);
  const zonen = useQuery({
    queryKey: globalKeys.planungZonen(planung.id),
    queryFn: () => listPlanZonen(planung.id),
  });
  const zeichen = useQuery({
    queryKey: globalKeys.planungZeichen(planung.id),
    queryFn: () => listPlanSymbole(planung.id),
  });
  return useQuelle(ablage, planung.id, zonen.data, zeichen.data, planung.schreibbar);
}

/** Eine Skizze (LLH-2583): schreibbar nur für den Ersteller. */
export function useSkizzeQuelle(skizze: { id: number; schreibbar: boolean }): ZeichenQuelle {
  const qc = useQueryClient();
  const ablage = useMemo(() => skizzeAblage(qc, skizze.id), [qc, skizze.id]);
  const zonen = useQuery({
    queryKey: globalKeys.skizzeZonen(skizze.id),
    queryFn: () => listSkizzeZonen(skizze.id),
  });
  const zeichen = useQuery({
    queryKey: globalKeys.skizzeZeichen(skizze.id),
    queryFn: () => listSkizzeSymbole(skizze.id),
  });
  return useQuelle(ablage, skizze.id, zonen.data, zeichen.data, skizze.schreibbar);
}

function useQuelle(
  ablage: ZeichenQuelle['ablage'],
  kennung: number,
  zonenRoh: Parameters<typeof planZoneAlsLageZone>[0][] | undefined,
  zeichenRoh: Parameters<typeof planSymbolAlsFreiesZeichen>[0][] | undefined,
  schreibbar: boolean,
): ZeichenQuelle {
  const zonen = useMemo(() => (zonenRoh ?? []).map(planZoneAlsLageZone), [zonenRoh]);
  const freieZeichen = useMemo(
    () => (zeichenRoh ?? []).map(planSymbolAlsFreiesZeichen),
    [zeichenRoh],
  );
  const geladen = zonenRoh !== undefined && zeichenRoh !== undefined;
  return useMemo(
    () => ({ ablage, kennung, zonen, freieZeichen, schreibbar, geladen }),
    [ablage, kennung, zonen, freieZeichen, schreibbar, geladen],
  );
}

/**
 * Der Entwurf der Karte ohne Einsatz (LLH-2583): was vor dem „Ablegen“ gezeichnet ist, lebt nur im
 * Speicher. Er bleibt beim Wechsel in der App erhalten (kein Verfall), ein Neuladen verwirft ihn.
 */
export function useEntwurfQuelle(): ZeichenQuelle & { entwurf: SkizzenEntwurf } {
  const qc = useQueryClient();
  const ablage = useMemo(() => entwurfAblage(qc), [qc]);
  const { data } = useQuery({
    queryKey: globalKeys.skizzeEntwurf(),
    queryFn: () => qc.getQueryData<SkizzenEntwurf>(globalKeys.skizzeEntwurf()) ?? LEERER_ENTWURF,
    initialData: LEERER_ENTWURF,
    staleTime: Infinity,
    gcTime: Infinity,
    networkMode: 'always',
  });
  return useMemo(
    () => ({
      ablage,
      kennung: 0,
      zonen: data.zonen,
      freieZeichen: data.zeichen,
      schreibbar: true,
      geladen: true,
      entwurf: data,
    }),
    [ablage, data],
  );
}

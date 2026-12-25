import { useQuery } from '@tanstack/react-query';
import { ladeEinsatz } from '../api/einsaetze';
import { FRAME_QUERY } from '../api/frameQuery';
import { einsatzKeys } from '../api/queryKeys';
import type { EinsatzAnzeige, WetterAnzeige } from '../api/types';

export interface Ortsstand {
  /** Seit wann der Einsatzort so steht, nach dem jüngsten, was der Rahmen weiß. */
  ortSeit?: string;
  /** Die Wetterantwort galt für den Einsatzort von vor der letzten Verlegung. */
  isVeraltet: boolean;
  /** Die Warnungen der Antwort, wenn sie für den heutigen Einsatzort gilt. */
  teil?: WetterAnzeige['warnungen'];
}

/** Dieselbe Rechnung wie `WetterAnzeige.ort_seit` am Server (`einsatz::repo::load_ortsstand`). */
const seitLautKopf = (e: EinsatzAnzeige) => e.vermerke?.einsatzort_koordinate?.at ?? e.angelegt_at;

/**
 * Ob eine Wetterantwort für den heutigen Einsatzort gilt. Den Kopf liest er nur mit, geladen und live
 * gehalten hat ihn der Rahmen. Beide Angaben sind Zeitpunkte des Servers: Der jüngere gilt, ein
 * nachhinkender Kopf (oder einer ohne Vermerke) macht also keine Antwort alt.
 */
export function useOrtsstand(einsatzId: number, antwort: WetterAnzeige | undefined): Ortsstand {
  const { data: lautKopf } = useQuery({
    ...FRAME_QUERY,
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: false,
    select: seitLautKopf,
  });
  const lautAntwort = antwort?.ort_seit;
  const isVeraltet = !!lautAntwort && !!lautKopf && lautAntwort < lautKopf;
  return {
    ortSeit: (isVeraltet ? lautKopf : lautAntwort || lautKopf) || undefined,
    isVeraltet,
    teil: isVeraltet ? undefined : antwort?.warnungen,
  };
}

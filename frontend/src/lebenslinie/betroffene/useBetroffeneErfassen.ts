import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { EinsatzAnzeige } from '../../api/types';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { darfBeantragen } from '../../einsatz/schreibrecht';
import { useLinkAuftrag } from '../../routing/useLinkAuftrag';

export type ErfassenArt = 'erfassen' | 'vermisst';

/**
 * Ob „Person erfassen“ geht, und ob die Maske offen ist. `?neu=1` (Sprungpalette) öffnet sie, sobald das
 * Recht feststeht, einmal; danach ist es immer aus der Adresse.
 */
export function useBetroffeneErfassen(einsatz: { data?: EinsatzAnzeige; isLoading: boolean }) {
  const [offen, setOffen] = useState<ErfassenArt | null>(null);
  const grund = einsatz.isLoading
    ? undefined
    : !einsatz.data
      ? 'Einsatz nicht geladen'
      : darfBeantragen(einsatz.data, 'personen')
        ? null
        : einsatzRechteGrund(einsatz.data, 'personen');

  const [params] = useSearchParams();
  const neu = useLinkAuftrag();
  useEffect(() => {
    if (params.get('neu') !== '1' || neu.verbraucht() || grund === undefined) return;
    if (grund === null) setOffen('erfassen');
    neu.raeume('neu');
  }, [params, neu, grund]);

  return {
    gesperrt: grund ?? undefined,
    isLadend: grund === undefined,
    offen: grund === null ? offen : null,
    setOffen,
  };
}

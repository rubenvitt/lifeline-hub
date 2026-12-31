import { useQuery } from '@tanstack/react-query';
import { ladeEinsatz } from '../../api/einsaetze';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { listeEinheiten } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { Meldung } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useModulFreigaben } from '../../einsatz/useSprungSperre';
import { meldungsFunktionsOptionen } from '../../fuehrung/funktionsOptionenKern';
import { useFunktionsVorschlaege } from '../../fuehrung/useFunktionsVorschlaege';
import { useGeraetDarf } from '../../geraet/geraetSicht';
import { buildFolgenRecht } from './folgenRecht';

/** Was die offene Akte außer der Meldung selbst braucht: Rechte, Einheiten, Abschnitte und Stellen. */
export function useMeldungUmfeld(einsatzId: number, m: Meldung) {
  const { data: einsatz } = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  const { data: einheiten } = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
  });
  const { data: abschnitte } = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const stellen = meldungsFunktionsOptionen(useFunktionsVorschlaege(einsatzId)).map((o) => ({
    wert: o.value as string,
    text: o.label,
  }));
  const freigaben = useModulFreigaben(einsatzId);
  const benutzerId = useAuth().benutzer?.id;
  const darfFremdeModule = useGeraetDarf()('fremde-module');
  return {
    einheiten,
    abschnitte,
    stellen,
    recht: buildFolgenRecht(einsatz, freigaben, m, benutzerId, darfFremdeModule),
  };
}

export type MeldungUmfeld = ReturnType<typeof useMeldungUmfeld>;

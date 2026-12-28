import { isNichtGeladen } from '../../api/abrufZustand';
import { useQuery } from '@tanstack/react-query';
import { listEntlasseneFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listEntlassenesPersonal } from '../../api/einsatzPersonal';
import { listeFahrzeuge } from '../../api/fahrzeuge';
import { listePersonal } from '../../api/personal';
import { listeQualifikationen } from '../../api/qualifikationen';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';

/** Darf die Person aus dem Bestand holen? Er gehört den Modulen Personal und Fahrzeuge. */
export interface StammRechte {
  personal: boolean;
  fahrzeuge: boolean;
}

/** Wer im Bestand steht und was er kann. */
export function useStammPersonal(darf: boolean) {
  const personal = useQuery({
    queryKey: globalKeys.personalListe('alle'),
    queryFn: () => listePersonal(false),
    enabled: darf,
  });
  const katalog = useQuery({
    queryKey: globalKeys.qualifikationen(),
    queryFn: listeQualifikationen,
    enabled: darf,
  });
  return { personal: personal.data, katalog: katalog.data, isFehler: isNichtGeladen(personal) };
}

/** Was sich dazuholen lässt; die Entlassenen des Einsatzes nimmt der Server so nicht wieder an. */
export function useStamm(einsatzId: number, darf: StammRechte) {
  const { personal, isFehler } = useStammPersonal(darf.personal);
  const fahrzeuge = useQuery({
    queryKey: globalKeys.fahrzeugeListe('im-dienst'),
    queryFn: () => listeFahrzeuge(true),
    enabled: darf.fahrzeuge,
  });
  const entlassene = useQuery({
    queryKey: einsatzKeys.personalEntlassene(einsatzId),
    queryFn: () => listEntlassenesPersonal(einsatzId),
    enabled: darf.personal,
  });
  const weg = useQuery({
    queryKey: einsatzKeys.fahrzeugeEntlassene(einsatzId),
    queryFn: () => listEntlasseneFahrzeuge(einsatzId),
    enabled: darf.fahrzeuge,
  });
  const idsOf = (ids: readonly (number | null | undefined)[]) =>
    new Set(ids.filter((id): id is number => id != null));
  return {
    // Ohne die Entlassenen stünde jemand zur Wahl, den der Server ablehnt.
    stammPersonal: (entlassene.data && personal) ?? [],
    stammFahrzeuge: (weg.data && fahrzeuge.data) ?? [],
    vergeben: {
      personal: idsOf((entlassene.data ?? []).map((p) => p.personal_id)),
      fahrzeuge: idsOf((weg.data ?? []).map((f) => f.fahrzeug_id)),
    },
    /** Was sich nicht laden ließ; die Suche geht trotzdem. */
    fehlt: [
      (isFehler || isNichtGeladen(entlassene)) && 'Personal',
      (isNichtGeladen(fahrzeuge) || isNichtGeladen(weg)) && 'Fahrzeuge',
    ].filter((x): x is string => x !== false),
  };
}

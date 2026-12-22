import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { listeBr } from '../../api/einsatzBereitstellungsraum';
import { einsatzKeys } from '../../api/queryKeys';
import { ladeEinsatz } from '../../api/einsaetze';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { IconLagerhalle } from '../../icons';
import { bereitstellungsraumDetailPfad } from '../../routing/deeplinks';
import Direkteinstieg from '../../components/Direkteinstieg';
import BrAnlegenModal from './BrAnlegenModal';
import { liesLetztenBr, waehleDefaultBr } from './brAuswahl';

/** Index-Route /einsaetze/:id/bereitstellungsraeume — BR-Belegung von `Direkteinstieg`. */
export default function BereitstellungsraeumeDefault() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  // Der Grund steht erst mit geladenem Einsatz (LLH-2640).
  const gesperrt =
    einsatzQuery.data && !darfImEinsatzSchreiben(einsatzQuery.data, 'bereitstellungsraeume')
      ? einsatzRechteGrund(einsatzQuery.data, 'bereitstellungsraeume')
      : null;
  const brQuery = useQuery({
    queryKey: einsatzKeys.br(einsatzId),
    queryFn: () => listeBr(einsatzId),
  });
  return (
    <Direkteinstieg
      query={brQuery}
      waehle={(liste) => waehleDefaultBr(liste, liesLetztenBr(einsatzId))}
      detailPfad={(brId) => bereitstellungsraumDetailPfad(einsatzId, brId)}
      fehlerText="Bereitstellungsräume konnten nicht geladen werden"
      leerTitel="Noch keine Bereitstellungsräume erfasst"
      leerAktionLabel="Ersten BR anlegen"
      leerIcon={IconLagerhalle}
      gesperrt={gesperrt}
      anlegen={(slot) => <BrAnlegenModal einsatzId={einsatzId} {...slot} />}
    />
  );
}

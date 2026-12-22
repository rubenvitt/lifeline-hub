import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { listeUhs } from '../api/einsatzUhs';
import { einsatzKeys } from '../api/queryKeys';
import { ladeEinsatz } from '../api/einsaetze';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { einsatzRechteGrund } from '../components/nurAnsicht';
import { IconArzttasche } from '../icons';
import { uhsDetailPfad } from '../routing/deeplinks';
import Direkteinstieg from '../components/Direkteinstieg';
import UhsAnlegenModal from './uhs/UhsAnlegenModal';
import { liesLetzteUhs, waehleDefaultUhs } from './uhs/uhsAuswahl';

/** Index-Route /einsaetze/:id/unfallhilfsstellen — UHS-Belegung von `Direkteinstieg`. */
export default function UnfallhilfsstellenDefault() {
  const { id } = useParams();
  const einsatzId = Number(id);
  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
  });
  // Der Grund steht erst mit geladenem Einsatz (LLH-2640).
  const gesperrt =
    einsatzQuery.data && !darfImEinsatzSchreiben(einsatzQuery.data, 'unfallhilfsstellen')
      ? einsatzRechteGrund(einsatzQuery.data, 'unfallhilfsstellen')
      : null;
  const uhsQuery = useQuery({
    queryKey: einsatzKeys.uhs(einsatzId),
    queryFn: () => listeUhs(einsatzId),
  });
  return (
    <Direkteinstieg
      query={uhsQuery}
      waehle={(liste) => waehleDefaultUhs(liste, liesLetzteUhs(einsatzId))}
      detailPfad={(uhsId) => uhsDetailPfad(einsatzId, uhsId)}
      fehlerText="Unfallhilfsstellen konnten nicht geladen werden"
      leerTitel="Noch keine Unfallhilfsstellen erfasst"
      leerAktionLabel="Erste UHS anlegen"
      leerIcon={IconArzttasche}
      gesperrt={gesperrt}
      anlegen={(slot) => <UhsAnlegenModal einsatzId={einsatzId} {...slot} />}
    />
  );
}

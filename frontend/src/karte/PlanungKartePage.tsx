import { isNichtGeladen } from '../api/abrufZustand';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ApiError } from '../api/client';
import { loadPlanung } from '../api/planungen';
import { globalKeys } from '../api/queryKeys';
import AdminPage from '../components/AdminPage';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import { parseRouteId, planungenPfad } from '../routing/deeplinks';
import KartePage from './KartePage';

/**
 * Karte einer Planung (LLH-2582, `/planungen/{id}/karte`): lädt die Planung über dieselbe Abfrage
 * wie `PlanungPage` und zeigt die Karte ohne Einsatz mit ihren Zeichnungen. Nach der Übernahme
 * (LLH-1587) bleibt die Karte lesbar, gezeichnet wird nicht mehr.
 */
export default function PlanungKartePage() {
  const { planungId: roh } = useParams();
  const planungId = parseRouteId(roh);
  const query = useQuery({
    queryKey: globalKeys.planung(planungId ?? 0),
    queryFn: () => loadPlanung(planungId as number),
    enabled: planungId != null,
  });
  const pfad = [{ title: <ListenRueckweg to={planungenPfad()}>Planungen</ListenRueckweg> }];

  if (planungId == null || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <AdminPage titel="Karte" pfad={pfad}>
        <SeitenLeer titel="Diese Planung gibt es nicht" />
      </AdminPage>
    );
  }
  const planung = query.data;
  if (!planung) {
    return (
      <AdminPage titel="Karte" pfad={pfad}>
        {isNichtGeladen(query) ? (
          <SeitenFehler
            text="Planung konnte nicht geladen werden"
            ursache={query.error}
            onWiederholen={() => void query.refetch()}
          />
        ) : (
          <SeitenSkeleton />
        )}
      </AdminPage>
    );
  }
  return (
    <KartePage
      planung={{
        id: planung.kopf.id,
        bezeichnung: planung.kopf.bezeichnung,
        schreibbar: planung.kopf.uebernahme == null,
      }}
    />
  );
}

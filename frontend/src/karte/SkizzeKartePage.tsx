import { isNichtGeladen } from '../api/abrufZustand';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { ApiError } from '../api/client';
import { globalKeys } from '../api/queryKeys';
import { ladeSkizze } from '../api/skizzen';
import type { Skizze } from '../api/types';
import AdminPage from '../components/AdminPage';
import { ListenRueckweg } from '../components/ListenRueckweg';
import { SeitenFehler, SeitenLeer, SeitenSkeleton } from '../components/SeitenZustand';
import { kartePfad, parseRouteId } from '../routing/deeplinks';
import { KartenSeite } from './KartePage';
import { useSkizzenMenue } from './Skizzen';
import { useSkizzeQuelle } from './zeichenQuellen';

/**
 * Eine Skizze an der Karte ohne Einsatz (LLH-2583, `/karte/skizzen/{id}`, ADR-0182): weiter
 * zeichnen, jede Änderung speichert sofort. Eine fremde geteilte Skizze ist nur zu lesen; das Menü
 * übernimmt sie in einen Einsatz oder eine Planung.
 */
export default function SkizzeKartePage() {
  const { skizzeId: roh } = useParams();
  const skizzeId = parseRouteId(roh);
  const query = useQuery({
    queryKey: globalKeys.skizze(skizzeId ?? 0),
    queryFn: () => ladeSkizze(skizzeId as number),
    enabled: skizzeId != null,
  });
  const pfad = [{ title: <ListenRueckweg to={kartePfad()}>Karte</ListenRueckweg> }];

  if (skizzeId == null || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <AdminPage titel="Karte" pfad={pfad}>
        <SeitenLeer titel="Diese Skizze gibt es nicht" />
      </AdminPage>
    );
  }
  const skizze = query.data;
  if (!skizze) {
    return (
      <AdminPage titel="Karte" pfad={pfad}>
        {isNichtGeladen(query) ? (
          <SeitenFehler
            text="Skizze konnte nicht geladen werden"
            ursache={query.error}
            onWiederholen={() => void query.refetch()}
          />
        ) : (
          <SeitenSkeleton />
        )}
      </AdminPage>
    );
  }
  return <SkizzeKarte key={skizze.id} skizze={skizze} />;
}

function SkizzeKarte({ skizze }: { skizze: Skizze }) {
  const quelle = useSkizzeQuelle({ id: skizze.id, schreibbar: skizze.is_own });
  const menue = useSkizzenMenue(skizze);
  const meta = [
    skizze.name,
    skizze.shared ? 'Geteilt' : null,
    skizze.is_own ? null : skizze.created_by_name,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <KartenSeite
      quelle={quelle}
      pfad={[
        { title: <ListenRueckweg to={kartePfad()}>Karte</ListenRueckweg> },
        { title: skizze.name },
      ]}
      meta={meta}
      aktionen={menue.aktionen}
      dialoge={menue.dialoge}
    />
  );
}

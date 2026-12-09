import { lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router';
import PersonenAnsicht from '../kraefte/personen/PersonenAnsicht';
import { ModulGerippeSeite } from '../einsatz/ModulWechselGerippe';

// MapLibre und Diagramme der Tafel bleiben im eigenen Chunk (LLH-1838); die Ansicht „Personen“
// war als Seite Personal im Hauptbündel und bleibt es.
const KraefteuebersichtPage = lazy(() => import('./KraefteuebersichtPage'));

/**
 * Seite „Kräfte“ (`kraefteuebersicht`): `?ansicht=personen` ist die Personenliste (LLH-2543),
 * alles andere die Tafel samt Verlauf. Eine eigene Weiche statt eines Zweigs in der Tafel, damit
 * deren Hooks nicht hinter einer Bedingung stehen und jede Ansicht nur ihre Daten lädt.
 */
export default function KraefteSeite() {
  const [params] = useSearchParams();
  if (params.get('ansicht') === 'personen') return <PersonenAnsicht />;
  return (
    <Suspense fallback={<ModulGerippeSeite modulKey="kraefteuebersicht" />}>
      <KraefteuebersichtPage />
    </Suspense>
  );
}

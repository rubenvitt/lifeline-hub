import { useNavigate, useParams } from 'react-router';
import { frageZiel } from '../../kraefte/tafel/useFrageAdresse';
import { kraefteuebersichtPfad, personalPfad } from '../../routing/deeplinks';

/**
 * Die Ansichten neben der Tafel, unter „Mehr“. Sie brauchen keine Daten und stehen deshalb schon am
 * Gerippe: Käme „Mehr“ erst mit ihnen, rückte die Seite.
 */
export function useAnsichten(ziel?: ReturnType<typeof frageZiel>) {
  const einsatzId = Number(useParams().id);
  const navigate = useNavigate();
  return {
    personen: { text: 'Personen', onWahl: () => navigate(personalPfad(einsatzId, ziel)) },
    verlauf: {
      text: 'Verlauf',
      onWahl: () => navigate(kraefteuebersichtPfad(einsatzId, { ansicht: 'verlauf', ...ziel })),
    },
  };
}

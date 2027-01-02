import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import type { Person } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { erfassePersonOfflineFaehig } from '../../offline/schreiben';
import { vorgemerktText } from '../../offline/vorgemerktText';
import { useQuittung } from '../bausteine';
import type { ErfassenArt } from './useBetroffeneErfassen';

// Die Maske von heute, bis die Aufnahme neu gebaut ist. Sie lädt erst beim Öffnen.
const PersonErfassungModal = lazy(() => import('../../personen/PersonErfassungModal'));

/** „Person erfassen“ und „Vermisst melden“, auch ohne Netz und am Spiegel als Antrag. */
export function PersonErfassen({
  einsatzId,
  art,
  onZu,
  onErfasst,
  reload,
}: {
  einsatzId: number;
  /** `null`: zu. */
  art: ErfassenArt | null;
  onZu: () => void;
  /** Der Server hat sie, mit ihrer Nummer. */
  onErfasst: (person: Person) => void;
  reload: () => void;
}) {
  const { benutzer } = useAuth();
  const melde = useQuittung();
  const erfassen = useMutation({
    // Ohne Netz merkt die Funktion selbst vor.
    networkMode: 'always',
    mutationFn: (daten: Parameters<typeof erfassePersonOfflineFaehig>[2]) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfassePersonOfflineFaehig(benutzer.id, einsatzId, {
        ...daten,
        status: art === 'vermisst' ? 'vermisst' : 'erfasst',
      });
    },
    onSuccess: (ergebnis) => {
      if (ergebnis.zustand === 'gesendet') onErfasst(ergebnis.daten);
      else
        melde({
          text:
            ergebnis.zustand === 'vorgemerkt'
              ? vorgemerktText(ergebnis.grund, 'Person')
              : 'Beantragt: Person erfassen',
        });
      reload();
    },
  });
  if (art === null) return null;
  const { error, isPending, reset } = erfassen;
  return (
    <Suspense fallback={null}>
      <PersonErfassungModal
        einsatzId={einsatzId}
        modus={art}
        isPending={isPending}
        speicherung={{ error, isPending, reset }}
        onCancel={onZu}
        onFertig={onZu}
        onErfassen={erfassen.mutateAsync}
      />
    </Suspense>
  );
}

import { useQuery } from '@tanstack/react-query';
import { ApiError, fehlerText, istKonflikt } from '../../api/client';
import { ladeEinheitEntlassung } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinheitEntlassungVorschau } from '../../api/types';
import { entlassenFolge } from '../../kraefte/tafel/umgliedernKern';
import { Rueckfrage } from '../bausteine';

interface EinheitEntlassenProps {
  einsatzId: number;
  einheitId: number;
  name: string;
  gesperrt?: string;
  /** An der Einheit läuft noch ein Schritt. */
  laeuft: boolean;
  /** Jedes neue Objekt fragt, etwa aus „Mehr“. */
  auftrag?: object;
  onEntlassen: (vorschau: EinheitEntlassungVorschau) => Promise<void>;
}

/**
 * Die ganze Einheit entlassen. Wer mit ihr geht, sagt der Server, sobald jemand fragt, auch aus
 * Untereinheiten anderer Spalten; entlassen wird genau das, was dasteht.
 */
export function EinheitEntlassen({
  einsatzId,
  einheitId,
  name,
  gesperrt,
  laeuft,
  auftrag,
  onEntlassen,
}: EinheitEntlassenProps) {
  const vorschau = useQuery({
    queryKey: einsatzKeys.einheitEntlassung(einsatzId, einheitId),
    queryFn: () => ladeEinheitEntlassung(einsatzId, einheitId),
    enabled: false,
    gcTime: 0,
  });
  const { data, error, isFetching, refetch } = vorschau;
  const isBekannt = data !== undefined && !isFetching && !error;
  return (
    <Rueckfrage
      taste={`${name} entlassen`}
      frage={`${name} entlassen?`}
      folge={
        isBekannt
          ? entlassenFolge(data)
          : error && !isFetching
            ? `Wer mit ihr geht, ist nicht geladen: ${fehlerText(error)}`
            : 'Wer mit ihr geht, wird geladen.'
      }
      gesperrt={gesperrt}
      wartet={laeuft}
      auftrag={auftrag}
      jaGesperrt={isBekannt ? (data.gesperrt ?? undefined) : isFetching ? 'lädt' : 'nicht geladen'}
      onFrage={() => void refetch()}
      onJa={async () => {
        try {
          await onEntlassen(data!);
        } catch (e) {
          if (!istKonflikt(e)) throw e;
          // Gefragt wird mit der neuen Folge noch einmal, entlassen ist niemand.
          void refetch();
          throw new ApiError(409, 'Inzwischen geändert, nichts entlassen.');
        }
      }}
    />
  );
}

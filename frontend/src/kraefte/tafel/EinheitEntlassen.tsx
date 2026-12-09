import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Modal, Spin } from 'antd';
import { entlasseEinheit, ladeEinheitEntlassung } from '../../api/einheiten';
import { istKonflikt } from '../../api/client';
import { einsatzKeys } from '../../api/queryKeys';
import { Knopfreihe } from '../../components/instrument';
import { SpeicherFehler } from '../../components/SpeicherHinweis';
import { useNewGesture } from '../../pages/einsatzabschnitte/useNewGesture';
import { entlassenFolge } from './umgliedernKern';

/** Navigationszustand der Rückkehr aus dem Arbeitsplatz nach „Entlassen“ auf die Tafel. */
export interface TafelRueckkehr {
  einheitEntlassen?: { eid: number; name: string };
}

/**
 * Rückfrage vor dem Entlassen einer ganzen Einheit (LLH-2541, E1): die Folge kommt aus der
 * Vorschau des Servers (auch Untereinheiten anderer Spalten), der Knopf schickt deren Mengen als
 * `expected`. Ein 409 lädt die Vorschau neu. Danach steht die Quittung mit Rückgängig.
 */
export default function EinheitEntlassen({
  einsatzId,
  einheit,
  onSchliessen,
  onEntlassen,
}: {
  einsatzId: number;
  einheit: { id: number; name: string } | null;
  onSchliessen: () => void;
  onEntlassen: (eid: number, name: string) => void;
}) {
  const eid = einheit?.id ?? 0;
  const vorschau = useQuery({
    queryKey: einsatzKeys.einheitEntlassung(einsatzId, eid),
    queryFn: () => ladeEinheitEntlassung(einsatzId, eid),
    enabled: einheit !== null,
    staleTime: 0,
    gcTime: 0,
  });
  const entlassen = useMutation({
    mutationFn: () => entlasseEinheit(einsatzId, eid, vorschau.data),
    onSuccess: () => {
      if (einheit) onEntlassen(einheit.id, einheit.name);
    },
    onError: (e) => {
      if (istKonflikt(e)) void vorschau.refetch();
    },
  });
  const isNewGesture = useNewGesture(einheit !== null);
  const schliesse = () => {
    if (entlassen.isPending || !isNewGesture()) return;
    entlassen.reset();
    onSchliessen();
  };
  const gesperrt = vorschau.data?.gesperrt ?? null;

  return (
    <Modal
      open={einheit !== null}
      title={einheit ? `${einheit.name} entlassen?` : undefined}
      onCancel={schliesse}
      closable={!entlassen.isPending}
      keyboard={!entlassen.isPending}
      destroyOnHidden
      footer={
        <Knopfreihe fuss>
          <Button onClick={schliesse} disabled={entlassen.isPending}>
            Abbrechen
          </Button>
          <Button
            type="primary"
            loading={entlassen.isPending}
            disabled={!vorschau.data || vorschau.isFetching || gesperrt != null}
            onClick={() => {
              if (!einheit || !vorschau.data || !isNewGesture()) return;
              entlassen.mutate();
            }}
          >
            Entlassen
          </Button>
        </Knopfreihe>
      }
    >
      {vorschau.data ? (
        <p data-lfh="entlassen-folge">{entlassenFolge(vorschau.data)}</p>
      ) : vorschau.isError ? (
        <SpeicherFehler
          fehler={vorschau.error}
          titel="Nicht geladen"
          fallback="Laden fehlgeschlagen"
        />
      ) : (
        <Spin size="small" />
      )}
      {gesperrt != null && <p>{gesperrt}</p>}
      {entlassen.isError && (
        <SpeicherFehler
          fehler={entlassen.error}
          titel={istKonflikt(entlassen.error) ? 'Zwischenzeitlich geändert' : 'Nicht entlassen'}
          fallback="Entlassen fehlgeschlagen"
        />
      )}
    </Modal>
  );
}

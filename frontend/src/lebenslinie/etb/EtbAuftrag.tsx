import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef } from 'react';
import { erteileAuftragAusEtb } from '../../api/etb';
import { listeAbschnitte } from '../../api/einsatzabschnitte';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, EtbEintragAnzeige, NeuerAuftrag } from '../../api/types';
import { etbPfad } from '../../routing/deeplinks';
import { scheiterText, useAblehnungen, useQuittung } from '../bausteine';

// Das Fenster von heute, bis die Aufträge neu gebaut sind. Es lädt erst beim Öffnen.
const AuftragAusEtbModal = lazy(() => import('../../etb/AuftragAusEtbModal'));

const toZiele = (alle: readonly { id: number; name: string }[] | undefined) =>
  (alle ?? []).map(({ id, name }) => ({ id, name }));

/** Erteilt aus einem Eintrag einen Auftrag. Der Eintrag ist der von beim Öffnen. */
export function EtbAuftrag({
  einsatzId,
  eintrag,
  einheiten,
  onZu,
}: {
  einsatzId: number;
  eintrag: EtbEintragAnzeige;
  einheiten: readonly Einheit[] | undefined;
  onZu: () => void;
}) {
  const qc = useQueryClient();
  const melde = useQuittung();
  const ablehnungen = useAblehnungen();
  const isMontiert = useRef(true);
  useEffect(() => {
    isMontiert.current = true;
    return () => void (isMontiert.current = false);
  }, []);
  const { data: abschnitte } = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
  });
  const erteilen = useMutation({
    mutationFn: (daten: NeuerAuftrag) => erteileAuftragAusEtb(einsatzId, eintrag.id, daten),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: einsatzKeys.etb(einsatzId) });
      void qc.invalidateQueries({ queryKey: einsatzKeys.auftraege(einsatzId) });
      melde({ text: `Auftrag aus Nr. ${eintrag.lfd_nr} erteilt` });
      onZu();
    },
    // Den Grund zeigt das Fenster. Ist es mit der Seite schon weg, steht er im Rahmen.
    onError: (e) => {
      if (isMontiert.current) return;
      ablehnungen.melde({
        text: scheiterText(`Auftrag aus Nr. ${eintrag.lfd_nr} nicht erteilt`, e),
        ziel: etbPfad(einsatzId, { eintrag: eintrag.id }),
        vorgang: 'auftrag',
      });
    },
  });
  const { error, isPending, reset } = erteilen;
  return (
    <Suspense fallback={null}>
      <AuftragAusEtbModal
        einsatzId={einsatzId}
        eintrag={eintrag}
        abschnitte={toZiele(abschnitte)}
        einheiten={toZiele(einheiten)}
        senden={isPending}
        speicherung={{ error, isPending, reset }}
        onAbbrechen={onZu}
        onAnlegen={erteilen.mutateAsync}
      />
    </Suspense>
  );
}

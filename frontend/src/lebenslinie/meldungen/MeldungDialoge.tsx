import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { ladeVersorgendeEinheiten, registrierAnzeige } from '../../api/einsatzPerson';
import { einsatzKeys } from '../../api/queryKeys';
import type { Einheit, Einsatzabschnitt, Meldung, NeuerAuftrag } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { erfassePersonOfflineFaehig } from '../../offline/schreiben';
import { vorgemerktText } from '../../offline/vorgemerktText';
import { useQuittung } from '../bausteine';
import type { TeilLage } from './teilLage';
import type { MeldungFolgen } from './useMeldungFolgen';

// Die Fenster von heute, bis Aufträge und Betroffene neu gebaut sind. Sie laden erst beim Öffnen.
const AuftragErteilenModal = lazy(() => import('../../meldungen/AuftragErteilenModal'));
const AuftragVerknuepfenModal = lazy(() => import('../../meldungen/AuftragVerknuepfenModal'));
const PersonErfassungModal = lazy(() => import('../../personen/PersonErfassungModal'));

/** Die Meldung, wie sie beim Öffnen war: Kommt inzwischen ein neuer Stand, bleibt das Fenster stehen. */
export interface OffenerDialog {
  art: 'erteilen' | 'verknuepfen' | 'patient';
  meldung: Meldung;
}

interface MeldungDialogeProps {
  lage: TeilLage;
  dialog: OffenerDialog | null;
  onZu: () => void;
  folgen: MeldungFolgen;
  einheiten: readonly Einheit[] | undefined;
  abschnitte: readonly Einsatzabschnitt[] | undefined;
}

const toSpeicherung = <A, B>({ error, isPending, reset }: UseMutationResult<A, Error, B>) => ({
  error,
  isPending,
  reset,
});
const toZiele = (alle: readonly { id: number; name: string }[] | undefined) =>
  (alle ?? []).map(({ id, name }) => ({ id, name }));

/** Auftrag erteilen, mit Auftrag verknüpfen und Patient anlegen, je im Fenster von heute. */
export function MeldungDialoge({ dialog, ...rest }: MeldungDialogeProps) {
  return dialog ? <Offen dialog={dialog} {...rest} /> : null;
}

function Offen({
  lage: { einsatzId },
  dialog: { art, meldung: m },
  onZu,
  folgen,
  einheiten,
  abschnitte,
}: MeldungDialogeProps & { dialog: OffenerDialog }) {
  const { benutzer } = useAuth();
  const queryClient = useQueryClient();
  const melde = useQuittung();

  const erteilen = useMutation({
    mutationFn: (daten: NeuerAuftrag) => folgen.erteileAuftrag(m, daten),
    onSuccess: onZu,
  });
  const verknuepfen = useMutation({
    mutationFn: (auftragId: number) => folgen.verknuepfe(m, auftragId),
    onSuccess: onZu,
  });
  const patient = useMutation({
    // Ohne Netz merkt die Funktion selbst vor.
    networkMode: 'always',
    mutationFn: (daten: Parameters<typeof erfassePersonOfflineFaehig>[2]) => {
      if (!benutzer) throw new Error('Nicht angemeldet');
      return erfassePersonOfflineFaehig(benutzer.id, einsatzId, { ...daten, status: 'erfasst' });
    },
    onSuccess: (ergebnis) => {
      const was = `Patient aus Nr. ${m.lfd_nr}`;
      melde({
        text:
          ergebnis.zustand === 'vorgemerkt'
            ? vorgemerktText(ergebnis.grund, was)
            : ergebnis.zustand === 'beantragt'
              ? `Beantragt: ${was}`
              : `Patient ${registrierAnzeige(ergebnis.daten.registrier_nr)} aus Nr. ${m.lfd_nr} angelegt`,
      });
      void queryClient.invalidateQueries({ queryKey: einsatzKeys.personen(einsatzId) });
      void queryClient.invalidateQueries({ queryKey: einsatzKeys.meldungen(einsatzId) });
    },
  });

  // Jedes Öffnen fragt neu: Ein alter Stand belegte eine aufgelöste Einheit vor. Ohne Netz öffnet es mit
  // dem, was da ist.
  const versorgende = useQuery({
    queryKey: einsatzKeys.personenEinheiten(einsatzId),
    queryFn: () => ladeVersorgendeEinheiten(einsatzId),
    enabled: art === 'patient',
    staleTime: 0,
  });
  const isBereit =
    versorgende.fetchStatus === 'paused' ||
    (!versorgende.isPending && versorgende.fetchStatus === 'idle');
  /** Einmal offen, belegt ein neuer Stand nichts mehr um. */
  const warBereit = useRef(false);
  useEffect(() => {
    if (isBereit) warBereit.current = true;
  }, [isBereit]);
  const einheitId =
    m.einheit_id != null &&
    !versorgende.isError &&
    versorgende.data?.some((e) => e.id === m.einheit_id)
      ? m.einheit_id
      : null;
  const ausMeldung = useMemo(
    () => ({ id: m.id, lfd_nr: m.lfd_nr, einheit_id: einheitId, lat: m.lat, lon: m.lon }),
    [m, einheitId],
  );

  return (
    <Suspense fallback={null}>
      {art === 'erteilen' && (
        <AuftragErteilenModal
          einsatzId={einsatzId}
          meldung={m}
          abschnitte={toZiele(abschnitte)}
          einheiten={toZiele(einheiten)}
          senden={erteilen.isPending}
          onAbbrechen={onZu}
          onAnlegen={erteilen.mutateAsync}
          speicherung={toSpeicherung(erteilen)}
        />
      )}
      {art === 'verknuepfen' && (
        <AuftragVerknuepfenModal
          offen
          einsatzId={einsatzId}
          meldung={m}
          senden={verknuepfen.isPending}
          onAbbrechen={onZu}
          onVerknuepfen={verknuepfen.mutateAsync}
          speicherung={toSpeicherung(verknuepfen)}
        />
      )}
      {art === 'patient' && (
        <PersonErfassungModal
          einsatzId={einsatzId}
          modus={isBereit ? 'erfassen' : null}
          ausMeldung={isBereit ? ausMeldung : null}
          isPending={patient.isPending}
          speicherung={toSpeicherung(patient)}
          onCancel={onZu}
          onFertig={onZu}
          onErfassen={patient.mutateAsync}
        />
      )}
    </Suspense>
  );
}

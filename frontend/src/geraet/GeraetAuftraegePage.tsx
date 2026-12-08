import { useCallback, useMemo, useState } from 'react';
import { Alert, App, Spin } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/AuthContext';
import { listeOffeneAuftraege, quittiereEmpfaenger, setzeVollzug } from '../api/auftraege';
import { ladeEinsatz } from '../api/einsaetze';
import { listeAbschnitte } from '../api/einsatzabschnitte';
import { listeEinheiten } from '../api/einheiten';
import { angehaltenOhneStand } from '../api/abrufZustand';
import { einsatzKeys } from '../api/queryKeys';
import type { Auftrag } from '../api/types';
import AuftragListe from '../auftraege/AuftragListe';
import VollzugMeldenModal from '../auftraege/VollzugMeldenModal';
import EinsatzSeite from '../components/EinsatzSeite';
import GeraetBefehle from './GeraetBefehle';
import { SeitenLeer } from '../components/SeitenZustand';
import { useZeilenFehler } from '../components/useZeilenFehler';
import { darfImEinsatzSchreiben } from '../einsatz/schreibrecht';
import { prioRang } from '../kommunikation';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR, useOhneVerbindung } from '../offline/verbindung';

/** Ziel einer Empfängerzeile (Auftrag) oder eines Verteiler-Eintrags (Befehl). */
export type EmpfaengerZiel = {
  abschnitt_id?: number | null;
  einheit_id?: number | null;
};

/**
 * Ob eine Empfängerzeile oder ein Verteiler-Eintrag zum Bereich des Geräts gehört: ein Abschnitt
 * des Teilbaums oder eine Einheit darin. Die Mengen kommen aus den Listen, die der Server schon
 * zugeschnitten hat.
 */
export function isEigenerEmpfaenger(
  e: EmpfaengerZiel,
  abschnitte: ReadonlySet<number>,
  einheiten: ReadonlySet<number>,
): boolean {
  return (
    (e.abschnitt_id != null && abschnitte.has(e.abschnitt_id)) ||
    (e.einheit_id != null && einheiten.has(e.einheit_id))
  );
}

/** Dringendes zuerst, dann die früheste Frist. */
function vergleiche(a: Auftrag, b: Auftrag): number {
  return (
    prioRang(a.prioritaet) - prioRang(b.prioritaet) ||
    (a.frist_at ?? '￿').localeCompare(b.frist_at ?? '￿')
  );
}

/**
 * Aufträge des Abschnittsgeräts (LFH-1043, Spec `funktionsansichten`): die offenen Aufträge an den
 * eigenen Teilbaum und seine Einheiten, mit Quittung je eigener Empfängerzeile, „In Bearbeitung“
 * und „Vollzug melden“. Erteilen und Abnehmen fehlen; die Liste schneidet der Server zu. Kein
 * Rückverweis ins ETB: das liest das Gerät nicht. Darunter die Einsatzbefehle an den Bereich
 * (LLH-1190, `GeraetBefehle`).
 *
 * Das Einheitengerät (LLH-1579) nutzt dieselbe Seite als Startseite: nur Aufträge mit der eigenen
 * Einheit als Empfänger (nicht die ihres Abschnitts, F4), ohne Abschnitte und ohne Befehle. Ohne
 * Verbindung bleiben Quittung und Vollzug gesperrt, die Liste zeigt den letzten Stand (F5): eine
 * vorgemerkte Quittung käme womöglich nach einer Aufhebung an.
 */
export default function GeraetAuftraegePage() {
  const { geraet } = useAuth();
  const einsatzId = geraet?.einsatz_id ?? 0;
  const qc = useQueryClient();
  const { message } = App.useApp();
  const [vollzugFuer, setVollzugFuer] = useState<number | null>(null);
  const istAbschnitt = geraet?.ansicht === 'einsatzabschnitt';
  const ohneVerbindung = useOhneVerbindung();

  const einsatzQuery = useQuery({
    queryKey: einsatzKeys.einsatz(einsatzId),
    queryFn: () => ladeEinsatz(einsatzId),
    enabled: geraet != null,
  });
  const auftraegeQuery = useQuery({
    queryKey: einsatzKeys.auftraegePhase(einsatzId, 'offen', 'alle', 'alle'),
    queryFn: () => listeOffeneAuftraege(einsatzId),
    enabled: geraet != null,
  });
  const abschnitteQuery = useQuery({
    queryKey: einsatzKeys.abschnitte(einsatzId),
    queryFn: () => listeAbschnitte(einsatzId),
    // Das Einheitengerät liest keine Abschnitte (403): sein Bereich ist die Einheit allein.
    enabled: geraet != null && istAbschnitt,
  });
  const einheitenQuery = useQuery({
    queryKey: einsatzKeys.einheiten(einsatzId),
    queryFn: () => listeEinheiten(einsatzId),
    enabled: geraet != null,
  });
  const darfSchreiben = darfImEinsatzSchreiben(einsatzQuery.data, 'auftraege') && !ohneVerbindung;

  const eigeneAbschnitte = useMemo(
    () => new Set((abschnitteQuery.data ?? []).map((a) => a.id)),
    [abschnitteQuery.data],
  );
  const eigeneEinheiten = useMemo(
    () => new Set((einheitenQuery.data ?? []).map((e) => e.id)),
    [einheitenQuery.data],
  );
  const isEigen = useCallback(
    (e: EmpfaengerZiel) => isEigenerEmpfaenger(e, eigeneAbschnitte, eigeneEinheiten),
    [eigeneAbschnitte, eigeneEinheiten],
  );

  /*
   * Ablehnungen an ihrem Ort, kein Toast (LFH-1077, `frontend/AGENTS.md`, „Rückwege und Fehler“):
   * Quittung an der Empfängerzeile, „In Bearbeitung“ an der Karte, Vollzug melden im Dialog. Die
   * Gründe je Karte aus den Callbacks, nicht aus `mutation.variables`
   * (`components/useZeilenFehler.ts`).
   */
  const kartenFehler = useZeilenFehler<number>();
  const quittierFehler = useZeilenFehler<number>();
  const invalidiere = () => qc.invalidateQueries({ queryKey: einsatzKeys.auftraege(einsatzId) });
  const quittieren = useMutation({
    mutationFn: (z: { auftragId: number; empfaengerId: number }) =>
      quittiereEmpfaenger(einsatzId, z.auftragId, z.empfaengerId),
    onMutate: (z) => quittierFehler.beginne(z.auftragId),
    onSuccess: () => {
      message.success('Empfang quittiert');
      void invalidiere();
    },
    onError: (e, z) => quittierFehler.melde(z.auftragId, e, 'Quittieren fehlgeschlagen'),
  });
  const inArbeit = useMutation({
    mutationFn: (auftragId: number) => setzeVollzug(einsatzId, auftragId, 'in_arbeit'),
    onMutate: (auftragId) => kartenFehler.beginne(auftragId),
    onSuccess: () => {
      message.success('Auftrag in Bearbeitung');
      void invalidiere();
    },
    onError: (e, auftragId) => kartenFehler.melde(auftragId, e, 'Statuswechsel fehlgeschlagen'),
  });
  // Eigene Mutation für den Dialog: ihr Fehler steht dort, nicht an der Karte.
  const vollzugMelden = useMutation({
    mutationFn: (v: { auftragId: number; text: string }) =>
      setzeVollzug(einsatzId, v.auftragId, 'vollzogen', v.text),
    onMutate: (v) => kartenFehler.beginne(v.auftragId),
    // Nur den eigenen Dialog schließen: steht er inzwischen für einen anderen Auftrag, bleibt er.
    onSuccess: (_d, v) => {
      setVollzugFuer((f) => (f === v.auftragId ? null : f));
      message.success('Vollzug gemeldet');
      void invalidiere();
    },
  });

  const auftraege = useMemo(
    () =>
      (auftraegeQuery.data ?? [])
        .filter((a) => a.bearbeitungsstatus === 'offen' || a.bearbeitungsstatus === 'in_arbeit')
        .sort(vergleiche),
    [auftraegeQuery.data],
  );

  return (
    <EinsatzSeite titel="Aufträge" dataUpdatedAt={auftraegeQuery.dataUpdatedAt}>
      {ohneVerbindung && auftraege.length > 0 && (
        <Alert type="warning" showIcon title={OHNE_VERBINDUNG_NICHT_AENDERBAR} />
      )}
      {/* Ohne Netz angehalten ist die Liste nicht geladen, nicht leer (LLH-2376). */}
      {(auftraegeQuery.isError && auftraege.length === 0) || angehaltenOhneStand(auftraegeQuery) ? (
        <Alert type="error" showIcon title="Aufträge konnten nicht geladen werden" />
      ) : auftraegeQuery.isLoading ? (
        <Spin />
      ) : auftraege.length === 0 ? (
        <SeitenLeer titel="Keine offenen Aufträge" />
      ) : (
        <AuftragListe
          auftraege={auftraege}
          darfSchreiben={darfSchreiben}
          quittierungLaeuft={quittieren.isPending}
          quittierungZiel={quittieren.isPending ? quittieren.variables : null}
          onQuittieren={(auftragId, empfaengerId) => quittieren.mutate({ auftragId, empfaengerId })}
          darfQuittierenFuer={isEigen}
          onInArbeit={(auftragId) => inArbeit.mutate(auftragId)}
          onVollzugMelden={setVollzugFuer}
          kartenFehler={kartenFehler.grund}
          quittierFehler={quittierFehler.grund}
        />
      )}
      {geraet != null && istAbschnitt && (
        <GeraetBefehle einsatzId={einsatzId} darfSchreiben={darfSchreiben} isEigen={isEigen} />
      )}
      <VollzugMeldenModal
        offen={vollzugFuer != null}
        onAbbrechen={() => setVollzugFuer(null)}
        speicherung={vollzugMelden}
        // mutateAsync: der Dialog leert seinen Text erst, wenn die Meldung angekommen ist.
        onBestaetigen={(text) =>
          vollzugFuer == null
            ? Promise.resolve()
            : vollzugMelden.mutateAsync({ auftragId: vollzugFuer, text })
        }
      />
    </EinsatzSeite>
  );
}

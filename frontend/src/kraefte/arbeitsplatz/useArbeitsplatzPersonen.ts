import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { AbrufZustand } from '../../api/abrufZustand';
import { ordnePersonalZu } from '../../api/einheiten';
import { listePersonal } from '../../api/personal';
import { listePersonalStatus } from '../../api/personalStatus';
import { listeQualifikationen } from '../../api/qualifikationen';
import { einsatzKeys, globalKeys } from '../../api/queryKeys';
import type { Einheit, EinsatzPersonal } from '../../api/types';
import { useZeilenFehler, type ZeilenGrund } from '../../components/useZeilenFehler';
import { einschluesseAus } from '../qualiDeckung';
import {
  baueQualiZeile,
  bauePersonenPool,
  qualiEinheiten,
  type PersonenFilter,
  type PersonenPool,
  type QualiZahl,
} from './arbeitsplatzKern';

interface Eingabe {
  einsatzId: number;
  einheit: Einheit;
  einheiten: readonly Einheit[];
  /** Die Personalliste des Einsatzes, schon nach Freigabe abgefragt (Seite). */
  personalQuery: UseQueryResult<EinsatzPersonal[]>;
  /** Zustand der Personalliste nach Freigabe (`zustandNachFreigabe`). */
  personalZustand: AbrufZustand;
  /** Freigabe und Recht für „→ <Einheit>“ (`canZuordnenPersonalEinsatz`). */
  darfZuordnen: boolean;
  /** Recht am Stamm (`canZuordnenPersonalStamm`): nur dann gibt es Qualifikationen je Person. */
  darfStamm: boolean;
}

export interface ArbeitsplatzPersonen {
  pool: PersonenPool;
  zustand: AbrufZustand;
  filter: PersonenFilter;
  setFilter: (f: PersonenFilter) => void;
  suche: string;
  setSuche: (s: string) => void;
  /** Der geöffneten Einheit (oder einer anderen) zuordnen; ohne Recht `null`. */
  zuordnen: ((epId: number, einheitId?: number) => void) | null;
  laeuft: (epId: number) => boolean;
  fehler: (epId: number) => ZeilenGrund | null;
  /**
   * Zeile „Qualifikation“ unter der Besatzung und Deckung in den Kopfdaten. Leer, solange die
   * Qualifikationen der Personen nicht feststehen (ohne Recht am Stamm oder noch nicht geladen):
   * sonst stünde jedes Soll fälschlich als „fehlt“ da.
   */
  quali: QualiZahl[];
  /** Personen der Untereinheiten zählen mit (die Einheit hat unterstellte, LLH-2548). */
  qualiKumuliert: boolean;
}

/**
 * Personen rechts im Arbeitsplatz (LLH-2542): Pool, Filter, Suche und die Zuordnung mit einem
 * Klick. Die Zuordnung setzt die Person sofort in der Personalliste um (optimistisch), damit
 * Besatzung, Stärke und Gliederung links ohne Sprung mitgehen; eine Ablehnung nimmt das zurück und
 * steht an der Person. Qualifikationen kommen aus dem Stamm, nur mit Recht am Stamm.
 */
export function useArbeitsplatzPersonen({
  einsatzId,
  einheit,
  einheiten,
  personalQuery,
  personalZustand,
  darfZuordnen,
  darfStamm,
}: Eingabe): ArbeitsplatzPersonen {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<PersonenFilter>('frei');
  const [suche, setSuche] = useState('');

  const stammQuery = useQuery({
    queryKey: globalKeys.personalListe('alle'),
    queryFn: () => listePersonal(false),
    enabled: darfStamm,
  });
  const statusQuery = useQuery({
    queryKey: globalKeys.personalStatus(),
    queryFn: listePersonalStatus,
  });
  const qualiKatalogQuery = useQuery({
    queryKey: globalKeys.qualifikationen(),
    queryFn: listeQualifikationen,
  });

  const qualiRefs = useMemo(() => {
    const m = new Map<number, readonly { id: number; label: string }[]>();
    for (const p of stammQuery.data ?? []) m.set(p.id, p.qualifikationen ?? []);
    return m;
  }, [stammQuery.data]);
  const qualiJePerson = useMemo(() => {
    const m = new Map<number, readonly string[]>();
    for (const [id, qs] of qualiRefs)
      m.set(
        id,
        qs.map((q) => q.label),
      );
    return m;
  }, [qualiRefs]);
  const pauseStatusIds = useMemo(
    () => new Set((statusQuery.data ?? []).filter((s) => s.pause).map((s) => s.id)),
    [statusQuery.data],
  );
  const namen = useMemo(() => new Map(einheiten.map((e) => [e.id, e.name])), [einheiten]);

  const personal = personalQuery.data;
  const pool = useMemo(
    () =>
      bauePersonenPool({
        personal: personal ?? [],
        einheitId: einheit.id,
        einheitName: (id) => namen.get(id) ?? null,
        qualiJePerson,
        pauseStatusIds,
        filter,
        suche,
      }),
    [personal, einheit.id, namen, qualiJePerson, pauseStatusIds, filter, suche],
  );

  // Das Soll zählt die Personen der Einheit samt aller unterstellten, wie die kumulierte Stärke
  // (LLH-2548).
  const zaehlende = useMemo(() => qualiEinheiten(einheit.id, einheiten), [einheit.id, einheiten]);
  const qualiBekannt = stammQuery.isSuccess && qualiKatalogQuery.isSuccess && personal != null;
  const quali = useMemo(
    () =>
      qualiBekannt
        ? baueQualiZeile(
            (personal ?? [])
              .filter((p) => p.einheit_id != null && zaehlende.has(p.einheit_id))
              .map((p) => ({
                quali: p.personal_id != null ? (qualiRefs.get(p.personal_id) ?? []) : [],
              })),
            einheit.quali_soll,
            einschluesseAus(qualiKatalogQuery.data ?? []),
          )
        : [],
    [qualiBekannt, personal, zaehlende, einheit.quali_soll, qualiRefs, qualiKatalogQuery.data],
  );

  const fehler = useZeilenFehler<number>();
  const [laufend, setLaufend] = useState<ReadonlySet<number>>(() => new Set());
  const mutation = useMutation({
    mutationFn: (v: { epId: number; ziel: number }) => ordnePersonalZu(einsatzId, v.ziel, v.epId),
    onMutate: async (v) => {
      fehler.beginne(v.epId);
      setLaufend((s) => new Set(s).add(v.epId));
      const key = einsatzKeys.personal(einsatzId);
      await qc.cancelQueries({ queryKey: key, exact: true });
      const vorher = qc.getQueryData<EinsatzPersonal[]>(key);
      qc.setQueryData<EinsatzPersonal[]>(key, (alt) =>
        alt?.map((p) => (p.id === v.epId ? { ...p, einheit_id: v.ziel } : p)),
      );
      return { vorher };
    },
    onError: (e, v, ctx) => {
      if (ctx?.vorher) qc.setQueryData(einsatzKeys.personal(einsatzId), ctx.vorher);
      fehler.melde(v.epId, e, 'Zuordnen fehlgeschlagen');
    },
    onSettled: (_d, _e, v) => {
      setLaufend((s) => {
        const n = new Set(s);
        n.delete(v.epId);
        return n;
      });
      for (const key of [
        einsatzKeys.personal(einsatzId),
        einsatzKeys.einheiten(einsatzId),
        einsatzKeys.fahrzeuge(einsatzId),
        einsatzKeys.etb(einsatzId),
        einsatzKeys.kraefteZeitachse(einsatzId),
      ])
        void qc.invalidateQueries({ queryKey: key });
    },
  });

  return {
    pool,
    zustand: personalZustand,
    filter,
    setFilter,
    suche,
    setSuche,
    zuordnen: darfZuordnen ? (epId, ziel = einheit.id) => mutation.mutate({ epId, ziel }) : null,
    laeuft: (epId) => laufend.has(epId),
    fehler: (epId) => fehler.grund(epId),
    quali,
    qualiKumuliert: zaehlende.size > 1,
  };
}

import { useQueryClient } from '@tanstack/react-query';
import { ApiError, isVeraltet } from '../../api/client';
import { listeEinsatzFahrzeuge } from '../../api/einsatzFahrzeuge';
import { listeEinsatzPersonal, type PlatzierungBody } from '../../api/einsatzPersonal';
import { einsatzKeys } from '../../api/queryKeys';
import type { EinsatzFahrzeug, EinsatzPersonal } from '../../api/types';
import type { Namen } from '../../kraefte/tafel/umgliedernKern';

/** Wo eine Person steht. */
export const platzOf = (p: EinsatzPersonal): PlatzierungBody => ({
  unit_id: p.einheit_id ?? null,
  vehicle_id: p.fahrzeug_id ?? null,
});
export const isGleich = (a: PlatzierungBody, b: PlatzierungBody) =>
  a.unit_id === b.unit_id && a.vehicle_id === b.vehicle_id;

/**
 * Personal und Fahrzeuge, wie sie dastehen: Ein gelungener Schritt steht gleich darin, nicht erst nach
 * dem nächsten Abruf, und nach einem Konflikt liest es frisch, wo die Kraft jetzt ist.
 */
export function useBesatzungStand(einsatzId: number, namen: Namen) {
  const queryClient = useQueryClient();
  const personal = einsatzKeys.personal(einsatzId);
  const fahrzeuge = einsatzKeys.fahrzeuge(einsatzId);
  const update = <T>(key: readonly unknown[], tu: (alt: T[]) => T[]) =>
    void queryClient.setQueryData<T[]>(key, (alt) => alt && tu(alt));
  const updatePersonal = (tu: (p: EinsatzPersonal) => EinsatzPersonal) =>
    update<EinsatzPersonal>(personal, (alt) => alt.map(tu));

  /** Nach einem Konflikt: Steht die Kraft schon, wo sie hinsollte, ist geschehen, was gewollt war. */
  const check = async <T extends { id: number }>(
    e: unknown,
    { key, load }: { key: readonly unknown[]; load: () => Promise<T[]> },
    id: number,
    isDort: (zeile: T) => boolean,
    ort: (zeile: T) => string,
  ) => {
    if (!isVeraltet(e)) throw e;
    const frisch = await queryClient.fetchQuery({ queryKey: key, queryFn: load, staleTime: 0 });
    const zeile = frisch.find((z) => z.id === id);
    if (zeile && isDort(zeile)) return;
    throw new ApiError(409, zeile ? `inzwischen ${ort(zeile)}` : 'inzwischen nicht im Einsatz');
  };
  const ortText = (einheitId: number | null | undefined, efId?: number | null) =>
    einheitId == null
      ? 'nicht eingeteilt'
      : `bei ${namen.einheit(einheitId)}, ${efId == null ? 'ohne Fahrzeug' : namen.fahrzeug(efId)}`;

  const einheitVon = (efId: number) =>
    queryClient.getQueryData<EinsatzFahrzeug[]>(fahrzeuge)?.find((f) => f.id === efId)
      ?.einheit_id ?? null;

  return {
    /**
     * Sitzt jemand mit diesem Platz auf einem Fahrzeug, das nicht zu seiner Einheit gehört? Beides
     * zusammen setzt der Server nicht in einem Schritt.
     */
    isAufFremdem: ({ unit_id, vehicle_id }: PlatzierungBody) =>
      vehicle_id !== null && (unit_id === null || einheitVon(vehicle_id) !== unit_id),
    /** Wer auf dem Fahrzeug sitzt; `null`, solange das Personal nicht geladen oder nicht zu lesen ist. */
    besatzungVon: (efId: number) =>
      queryClient
        .getQueryData<EinsatzPersonal[]>(personal)
        ?.filter((p) => p.fahrzeug_id === efId && p.beendet_at == null) ?? null,
    setPlatz: (ids: readonly number[], platz: PlatzierungBody) =>
      updatePersonal((p) =>
        ids.includes(p.id) ? { ...p, einheit_id: platz.unit_id, fahrzeug_id: platz.vehicle_id } : p,
      ),
    /** Aus der Einheit gelöst, geht das Fahrzeug allein; umgehängt nimmt es seine Besatzung mit. */
    setFahrzeug: (efId: number, von: number | null, nach: number | null) => {
      update<EinsatzFahrzeug>(fahrzeuge, (alt) =>
        alt.map((f) =>
          f.id === efId
            ? {
                ...f,
                einheit_id: nach,
                aktueller_br_id: nach === null ? f.aktueller_br_id : null,
              }
            : f,
        ),
      );
      if (nach === null) return;
      const bleibt = von === null ? null : namen.fuehrer(von);
      updatePersonal((p) =>
        p.fahrzeug_id === efId && p.id !== bleibt && (p.einheit_id ?? von) === von
          ? { ...p, einheit_id: nach }
          : p,
      );
    },
    addPersonal: (neu: EinsatzPersonal[]) =>
      update<EinsatzPersonal>(personal, (alt) => [...alt, ...neu]),
    addFahrzeuge: (neu: EinsatzFahrzeug[]) =>
      update<EinsatzFahrzeug>(fahrzeuge, (alt) => [...alt, ...neu]),
    checkPerson: (e: unknown, epId: number, nach: PlatzierungBody) =>
      check(
        e,
        { key: personal, load: () => listeEinsatzPersonal(einsatzId) },
        epId,
        (p) => isGleich(platzOf(p), nach),
        (p) => ortText(p.einheit_id, p.fahrzeug_id),
      ),
    checkFahrzeug: (e: unknown, efId: number, nach: number) =>
      check(
        e,
        { key: fahrzeuge, load: () => listeEinsatzFahrzeuge(einsatzId) },
        efId,
        (f) => f.einheit_id === nach,
        (f) => (f.einheit_id == null ? 'nicht eingeteilt' : `bei ${namen.einheit(f.einheit_id)}`),
      ),
  };
}

export interface FilterZiel {
  id: number;
  name: string;
}

/** Kann {@link parseEmpfaengerFilter} den Wert lesen? Für den Filter in der Adresse (LLH-1826). */
export function istEmpfaengerFilter(wert: string): boolean {
  return /^(abschnitt|einheit):[1-9]\d*$/.test(wert);
}

/** Abschnitt bzw. Einheit aus dem Filterwert; ohne Filter beides leer. */
export function parseEmpfaengerFilter(filter: string | undefined): {
  abschnittId?: number;
  einheitId?: number;
} {
  if (!filter) return {};
  const [typ, id] = filter.split(':');
  if (typ === 'abschnitt') return { abschnittId: Number(id) };
  if (typ === 'einheit') return { einheitId: Number(id) };
  return {};
}

/** Der Name des gefilterten Empfängers; `undefined`, solange er unbekannt ist. */
export function empfaengerFilterName(
  filter: string | undefined,
  abschnitte: readonly FilterZiel[],
  einheiten: readonly FilterZiel[],
): string | undefined {
  const { abschnittId, einheitId } = parseEmpfaengerFilter(filter);
  return (
    abschnittId != null
      ? abschnitte.find((a) => a.id === abschnittId)
      : einheiten.find((e) => e.id === einheitId)
  )?.name;
}

/**
 * Ob ein Empfänger der Liste das Filterziel nennt, genau wie der Server bei den Aufträgen: der
 * Abschnitt selbst, ohne Unterabschnitte. Ohne Filter trifft alles, auch eine leere Liste.
 */
export function matchesEmpfaenger(
  eintraege: readonly { abschnitt_id?: number | null; einheit_id?: number | null }[],
  filter: string | undefined,
): boolean {
  const { abschnittId, einheitId } = parseEmpfaengerFilter(filter);
  if (abschnittId == null && einheitId == null) return true;
  return eintraege.some((e) =>
    abschnittId != null ? e.abschnitt_id === abschnittId : e.einheit_id === einheitId,
  );
}

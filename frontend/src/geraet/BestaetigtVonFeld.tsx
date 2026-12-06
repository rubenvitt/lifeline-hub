import { queryOptions, useQuery } from '@tanstack/react-query';
import { ladeBestaetiger } from '../api/einsatzPerson';
import { einsatzKeys } from '../api/queryKeys';
import type { Bestaetiger, GeraetAnzeige } from '../api/types';
import { useAuthOptional } from '../auth/AuthContext';
import { Feld } from '../components/instrument';
import { Select } from '../components/Select';
import { personLabel } from '../kraefte/einsatzfunktionKern';

/** Formularname des Felds; der Wert ist die Kennung im Einsatzpersonal. */
export const BESTAETIGT_FELD = 'bestaetigt_personal_id';

/** Ob die Sitzung eine Bestätigung nennen kann: nur ein UHS-Gerät (LFH-1046). Eine Person
 *  bestätigt durch ihre eigene Anmeldung; die übrigen Ansichten erreichen die Auswahl nicht. */
export function kannBestaetigen(geraet: GeraetAnzeige | null): boolean {
  return geraet?.ansicht === 'uhs-tablet' || geraet?.ansicht === 'uhs-laptop';
}

/** Etikett „Name · Funktion“, Einsatzfunktion vor Qualifikation wie jede Personenauswahl
 *  (LLH-1239). */
export function bestaetigerOptionen(liste: readonly Bestaetiger[]) {
  return liste.map((b) => ({ value: b.id, label: personLabel(b) }));
}

/** Abfrage der Liste; Feld und Gerätehülle teilen Key und Abruf. */
function bestaetigerAbfrage(einsatzId: number, aktiv: boolean) {
  return queryOptions({
    queryKey: einsatzKeys.personenBestaetiger(einsatzId),
    queryFn: () => ladeBestaetiger(einsatzId),
    enabled: aktiv,
  });
}

/**
 * Hält die Liste in der Gerätehülle beobachtet, solange die Kopplung läuft (Spec
 * `geraete-kopplung`, „Bestätigte Maßnahme ohne Netz“): das Feld steht erst in einem offenen
 * Paneel, und ohne Beobachter räumte der Cache die Liste nach `gcTime` ab. Ohne Netz bliebe die
 * Auswahl dann leer. Auf der Platte liegt sie nur an den UHS-Ansichten, als Teil ihres engen
 * Stands (`geraet/AGENTS.md`, „Ein enger Stand auf der Platte“, ADR-0165).
 */
export function useKeepBestaetigerLoaded(geraet: GeraetAnzeige): void {
  useQuery(bestaetigerAbfrage(geraet.einsatz_id, kannBestaetigen(geraet)));
}

/**
 * „Bestätigt von“ am UHS-Gerät (LFH-1046, Spec `geraete-kopplung`): wer den Schritt namentlich
 * verantwortet, aus dem Personal des Einsatzes. Freiwillig und ohne Vorauswahl, damit niemand
 * unter fremdem Namen bestätigt. Für Personen und den Lagemonitor rendert das Feld nichts.
 */
export default function BestaetigtVonFeld({ einsatzId }: { einsatzId: number }) {
  const geraet = useAuthOptional()?.geraet ?? null;
  const aktiv = kannBestaetigen(geraet);
  const query = useQuery(bestaetigerAbfrage(einsatzId, aktiv));
  if (!aktiv) return null;
  return (
    <Feld label="Bestätigt von" name={BESTAETIGT_FELD}>
      <Select<number>
        allowClear
        loading={query.isPending}
        options={bestaetigerOptionen(query.data ?? [])}
      />
    </Feld>
  );
}

import { useQuery } from '@tanstack/react-query';
import { listePersonen } from '../../api/einsatzPerson';
import { zustandNachFreigabe, type AbrufZustand } from '../../api/abrufZustand';
import { einsatzKeys } from '../../api/queryKeys';
import type { Person } from '../../api/types';
import { freigabeVon } from '../../einsatz/modulRegistry';
import { useModulFreigabenStand } from '../../einsatz/useSprungSperre';

/** Stabile Leermenge: `?? []` je Render gäbe jedem `useMemo` darüber eine neue Identität. */
const KEINE_PERSONEN: readonly Person[] = [];

export interface UhsPersonen {
  /** Die Personen des Einsatzes; leer ohne Freigabe, beim Laden und nach einem Fehler. */
  personen: readonly Person[];
  /** `gesperrt` ohne Freigabe Personen, `fehler` auch bei gescheiterten Freigaben. */
  zustand: AbrufZustand;
  /** Die Abfrage selbst, für `dataUpdatedAt` und Ähnliches. */
  query: ReturnType<typeof useQuery<Person[]>>;
}

/**
 * Die Personen des Einsatzes für die UHS-Seiten (Belegung, Grundriss, Lagezeile, Bewegungen):
 * ein Schlüssel und ein Abruf, ein Cache-Fach. Abgefragt wird nur mit Freigabe des Moduls
 * Personen und erst, wenn die Freigaben feststehen (LLH-2247, Muster `useNachforderungWahl`):
 * ohne Recht stünde sonst ein 403 in der Konsole. Am gekoppelten Gerät verengt der Server die
 * Freigaben auf die Ansicht (`geraet::verenge_freigaben`), hier ist nichts Eigenes nötig.
 *
 * `aktiv: false` hält den Abruf zusätzlich an (verbogene Routen-ID).
 */
export function useUhsPersonen(einsatzId: number, aktiv = true): UhsPersonen {
  const { freigaben, gescheitert } = useModulFreigabenStand(einsatzId);
  const frei = freigabeVon('personen', freigaben);
  const query = useQuery({
    queryKey: einsatzKeys.personen(einsatzId),
    queryFn: () => listePersonen(einsatzId),
    enabled: aktiv && frei === true,
  });
  const zustand = zustandNachFreigabe(query, frei, gescheitert);
  const personen = frei === true ? (query.data ?? KEINE_PERSONEN) : KEINE_PERSONEN;
  return { personen, zustand, query };
}

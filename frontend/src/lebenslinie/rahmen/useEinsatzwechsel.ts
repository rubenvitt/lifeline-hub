import { useQuery } from '@tanstack/react-query';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { listeEinsaetze } from '../../api/einsaetze';
import { globalKeys } from '../../api/queryKeys';
import { einsatzNebenzeile } from '../../einsatz/einsatzNebenzeile';
import { einsatzPfad } from '../../routing/deeplinks';

export interface EinsatzPunkt {
  id: number;
  text: string;
  neben: string | null;
  pfad: string;
}

/** Die laufenden Einsätze, der eigene immer dabei; jeder öffnet dasselbe Modul. */
export function useEinsatzwechsel(einsatzId: number, modul: string | null): EinsatzPunkt[] {
  const { konventionen } = useAnzeigeKonventionen();
  const { data = [] } = useQuery({ queryKey: globalKeys.einsaetze(), queryFn: listeEinsaetze });
  return data
    .filter((e) => e.status === 'aktiv' || e.id === einsatzId)
    .map((e) => ({
      id: e.id,
      text: e.bezeichnung,
      neben: einsatzNebenzeile(e, konventionen),
      pfad: einsatzPfad(e.id, { modul }),
    }));
}

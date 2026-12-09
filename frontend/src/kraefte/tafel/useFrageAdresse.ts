import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { liesErlaubt } from '../../routing/useAdressWert';
import { useAdressAenderung } from '../../routing/useLinkAuftrag';
import type { FrageSchluessel } from './fragen';

/** Fragen, die als `?frage=` in der Adresse stehen dürfen. */
const FRAGE_ERLAUBT: Record<FrageSchluessel, true> = {
  da: true,
  frei: true,
  rueckmeldung: true,
  abloesung: true,
  ausfall: true,
  erwartet: true,
};

/** Parameter, die die Fragezeile liest (Wächter `rollGedaechtnis.guard.test.ts`). */
export const FRAGE_PARAMETER = ['frage', 'sicht', 'rueckmeldung_fehlt'] as const;

/** „Braucht Aufmerksamkeit“ alter Links: die drei Fragen nach Hinweisen zusammen. */
const AUFMERKSAMKEIT: readonly FrageSchluessel[] = ['rueckmeldung', 'abloesung', 'ausfall'];

/**
 * Die aktive Frage der Fragezeile als Zustand der Adresse (`?frage=frei`, LLH-2540): sie überlebt
 * Weg und Zurück, und Sprünge von außen (Alarmzeile, Überblick, Lagebild) setzen sie. Ältere Links
 * auf die Sichten der Kräfteübersicht (LLH-2241) lesen weiter: `sicht=frei` ist „Wer ist frei“,
 * `sicht=aufmerksamkeit` (auch `rueckmeldung_fehlt=1`) die drei Fragen nach Hinweisen zusammen.
 * Geschrieben wird nur noch `frage`; jede Wahl räumt die alten Parameter.
 */
export function useFrageAdresse(): [
  ReadonlySet<FrageSchluessel>,
  (frage: FrageSchluessel | null) => void,
] {
  const [params] = useSearchParams();
  const aendere = useAdressAenderung();
  const frage = liesErlaubt(params, 'frage', FRAGE_ERLAUBT);
  const sicht = params.get('sicht');
  const altAufmerksamkeit = sicht === 'aufmerksamkeit' || params.get('rueckmeldung_fehlt') === '1';
  const schluessel = frage ?? (sicht === 'frei' ? 'frei' : altAufmerksamkeit ? 'alt' : null);
  const aktiv = useMemo<ReadonlySet<FrageSchluessel>>(
    () =>
      new Set(
        schluessel === 'alt' ? AUFMERKSAMKEIT : schluessel ? [schluessel as FrageSchluessel] : [],
      ),
    [schluessel],
  );
  const setze = useCallback(
    (neu: FrageSchluessel | null) =>
      aendere((p) => {
        for (const alt of [
          'sicht',
          'ohne_auftrag',
          'rueckmeldung_fehlt',
          'kategorie',
          'q',
          'traeger',
        ])
          p.delete(alt);
        if (neu == null) p.delete('frage');
        else p.set('frage', neu);
      }),
    [aendere],
  );
  return [aktiv, setze];
}

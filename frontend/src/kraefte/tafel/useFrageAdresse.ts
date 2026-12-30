import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { liesErlaubt } from '../../routing/useAdressWert';
import { useAdressAenderung } from '../../routing/useLinkAuftrag';
import type { FrageSchluessel } from './fragen';

/** Fragen, die auf jeder Seite der Kräfte als `?frage=` in der Adresse stehen dürfen. */
const FRAGE_ERLAUBT: Record<Exclude<FrageSchluessel, 'ohne_auftrag'>, true> = {
  da: true,
  frei: true,
  rueckmeldung: true,
  abloesung: true,
  ausfall: true,
  erwartet: true,
};
const FRAGE_NEU: Record<FrageSchluessel, true> = { ...FRAGE_ERLAUBT, ohne_auftrag: true };

/** Parameter, die die Fragezeile liest (Wächter `rollGedaechtnis.guard.test.ts`). */
export const FRAGE_PARAMETER = ['frage', 'sicht', 'ohne_auftrag', 'rueckmeldung_fehlt'] as const;

/** Parameter der alten Kräfteübersicht (LLH-2241), die jede Wahl räumt. */
const ALT_PARAMETER = ['sicht', 'ohne_auftrag', 'rueckmeldung_fehlt', 'kategorie', 'q', 'traeger'];

/** „Braucht Aufmerksamkeit“ alter Links: die drei Fragen nach Hinweisen zusammen. */
const AUFMERKSAMKEIT: readonly FrageSchluessel[] = ['rueckmeldung', 'abloesung', 'ausfall'];

/**
 * Die aktive Frage der Fragezeile als Zustand der Adresse (`?frage=frei`, LLH-2540): sie überlebt
 * Weg und Zurück, und Sprünge von außen (Alarmzeile, Überblick, Lagebild) setzen sie. Ältere Links
 * auf die Sichten der Kräfteübersicht (LLH-2241) lesen weiter: `sicht=frei` ist „Wer ist frei“,
 * `sicht=aufmerksamkeit` (auch `rueckmeldung_fehlt=1`) die drei Fragen nach Hinweisen zusammen.
 * Geschrieben wird nur noch `frage`; jede Wahl räumt die alten Parameter. Die Ansicht „Personen“
 * behält `q` (LLH-2547): dort ist es die Suche ihrer Liste (`listenGedaechtnis`), kein Rest der
 * alten Kräfteübersicht. „Ohne Auftrag“ liest nur, wer die Frage anbietet (`ohneAuftrag`):
 * Anderswo wirkte sie, ohne dass jemand sähe, wodurch.
 */
export function useFrageAdresse(
  optionen: { behalte?: readonly string[]; ohneAuftrag?: boolean } = {},
): [ReadonlySet<FrageSchluessel>, (frage: FrageSchluessel | null) => void] {
  const [params] = useSearchParams();
  const aendere = useAdressAenderung();
  const mitOhneAuftrag = optionen.ohneAuftrag === true;
  const frage = liesErlaubt(params, 'frage', mitOhneAuftrag ? FRAGE_NEU : FRAGE_ERLAUBT);
  const sicht = params.get('sicht');
  const altAufmerksamkeit = sicht === 'aufmerksamkeit' || params.get('rueckmeldung_fehlt') === '1';
  const altOhneAuftrag = mitOhneAuftrag && params.get('ohne_auftrag') === '1';
  const schluessel =
    frage ??
    (sicht === 'frei'
      ? 'frei'
      : altOhneAuftrag
        ? 'ohne_auftrag'
        : altAufmerksamkeit
          ? 'alt'
          : null);
  const aktiv = useMemo<ReadonlySet<FrageSchluessel>>(
    () =>
      new Set(
        schluessel === 'alt' ? AUFMERKSAMKEIT : schluessel ? [schluessel as FrageSchluessel] : [],
      ),
    [schluessel],
  );
  const behalte = (optionen.behalte ?? []).join(',');
  const setze = useCallback(
    (neu: FrageSchluessel | null) =>
      aendere((p) => {
        const bleibt = new Set(behalte.split(','));
        for (const alt of ALT_PARAMETER) if (!bleibt.has(alt)) p.delete(alt);
        if (neu == null) p.delete('frage');
        else p.set('frage', neu);
      }),
    [aendere, behalte],
  );
  return [aktiv, setze];
}

/**
 * Die aktive Frage für den Weg in die andere Ansicht der Seite (LLH-2547): `?frage=` bleibt beim
 * Wechsel Tafel ↔ Personen ↔ Verlauf erhalten. Mehrere Fragen gibt es nur aus alten Links
 * („Braucht Aufmerksamkeit“); sie gehen als `hinweise` weiter.
 */
export function frageZiel(aktiv: ReadonlySet<FrageSchluessel>): {
  frage?: FrageSchluessel;
  hinweise?: boolean;
} {
  if (aktiv.size === 1) return { frage: [...aktiv][0] };
  if (aktiv.size > 1) return { hinweise: true };
  return {};
}

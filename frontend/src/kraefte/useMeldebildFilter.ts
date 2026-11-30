import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router';
import type { StatusKategorie } from '../api/types';
import { parseRouteId } from '../routing/deeplinks';
import { liesErlaubt, useAdressSuche } from '../routing/useAdressWert';
import { useAdressAenderung } from '../routing/useLinkAuftrag';
import type { MeldebildSicht } from './meldebild/einheitenliste';
import type { MeldebildFilter } from './meldebild/filter';

/** Exhaustiv: eine neue Kategorie wird hier zur Typfrage, nicht zum stillen Verwerfen. */
const KATEGORIE_ERLAUBT: Record<StatusKategorie, true> = {
  verfuegbar: true,
  gebunden: true,
  nicht_verfuegbar: true,
};

/**
 * Die Parameter des Filters. Der Abschnitt heißt `filter_abschnitt`, nicht `abschnitt`: das ist
 * ein Deeplink-Ziel (Einsatzabschnitte), und mit ihm hielte die Rollposition still
 * (`routing/rollGedaechtnis.guard.test.ts`).
 */
export const MELDEBILD_PARAMETER = [
  'filter_abschnitt',
  'traeger',
  'kategorie',
  'sicht',
  'ohne_auftrag',
  'rueckmeldung_fehlt',
  'q',
] as const;

/** Die Sichten außer „alle“ (die steht nicht in der Adresse). */
const SICHT_ERLAUBT: Record<Exclude<MeldebildSicht, 'alle'>, true> = {
  aufmerksamkeit: true,
  'ohne-auftrag': true,
  frei: true,
};

/**
 * Die Sicht aus der Adresse. Ältere Links mit den Einheiten-Schaltern (LLH-1792) lesen weiter:
 * `ohne_auftrag=1` ist „Ohne Auftrag“, `rueckmeldung_fehlt=1` „Aufmerksamkeit“; geschrieben wird
 * nur noch `sicht`.
 */
function liesSicht(params: URLSearchParams): MeldebildSicht {
  const sicht = liesErlaubt(params, 'sicht', SICHT_ERLAUBT);
  if (sicht) return sicht;
  if (params.get('ohne_auftrag') === '1') return 'ohne-auftrag';
  if (params.get('rueckmeldung_fehlt') === '1') return 'aufmerksamkeit';
  return 'alle';
}

/** Die Felder außer der Suche, aus den Parametern; Fehlendes und Unbekanntes ist leer. */
function liesFilter(params: URLSearchParams): Omit<MeldebildFilter, 'suche'> {
  return {
    abschnittId: parseRouteId(params.get('filter_abschnitt') ?? undefined),
    traeger: params.get('traeger') || null,
    kategorie: liesErlaubt(params, 'kategorie', KATEGORIE_ERLAUBT) ?? null,
    sicht: liesSicht(params),
  };
}

/**
 * Der Filter des Meldebilds als Zustand der Adresse (LLH-1826, Entwurf D3): `filter_abschnitt`,
 * `traeger`, `kategorie`, `sicht` (LLH-2241) und die Suche `q` (entprellt,
 * das Feld zeigt sofort). Ein leerer Wert steht nicht in der Adresse. Der Setter ist stabil und
 * rechnet vom ausstehenden Stand, zwei Änderungen im selben Zug bauen aufeinander auf.
 */
export function useMeldebildFilter(): [
  MeldebildFilter,
  (aenderung: MeldebildFilter | ((alt: MeldebildFilter) => MeldebildFilter)) => void,
] {
  const [params] = useSearchParams();
  const [suche, setzeSuche] = useAdressSuche();
  const aendereAdresse = useAdressAenderung();
  const ohneSuche = useMemo(() => liesFilter(params), [params]);
  const filter = useMemo(() => ({ ...ohneSuche, suche }), [ohneSuche, suche]);

  const stand = useRef({ aendereAdresse, suche, setzeSuche });
  useLayoutEffect(() => {
    stand.current = { aendereAdresse, suche, setzeSuche };
  });
  const setze = useCallback(
    (aenderung: MeldebildFilter | ((alt: MeldebildFilter) => MeldebildFilter)) => {
      const { aendereAdresse: aendere, suche: text, setzeSuche: sucheSetzen } = stand.current;
      let neueSuche = text;
      aendere((p) => {
        const alt = { ...liesFilter(p), suche: text };
        const neu = typeof aenderung === 'function' ? aenderung(alt) : aenderung;
        neueSuche = neu.suche;
        const schreibe = (name: string, wert: string | null | undefined) => {
          if (wert == null || wert === '') p.delete(name);
          else p.set(name, wert);
        };
        schreibe('filter_abschnitt', neu.abschnittId == null ? null : String(neu.abschnittId));
        schreibe('traeger', neu.traeger);
        schreibe('kategorie', neu.kategorie);
        schreibe('sicht', neu.sicht === 'alle' ? null : neu.sicht);
        p.delete('ohne_auftrag');
        p.delete('rueckmeldung_fehlt');
        // Leeren wirkt sofort (Zurücksetzen, Marke schließen); Tippen geht entprellt übers Feld.
        if (neu.suche === '') p.delete('q');
      });
      if (neueSuche !== text) sucheSetzen(neueSuche);
    },
    [],
  );
  return [filter, setze];
}

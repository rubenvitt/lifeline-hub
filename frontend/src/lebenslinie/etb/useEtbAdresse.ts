import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ETB_SUCHE_MAX } from '../../api/eingabegrenzen';
import type { EtbFilterWerte } from '../../api/etb';
import { filterZusammenfuehren } from '../../etb/zeitachseModell';
import { etbFilterPfad, parseEtbFilter } from '../../routing/deeplinks';

/** So lange nach dem letzten Zeichen wartet die Suche. */
const SUCHE_MS = 300;

/**
 * Suche und Filter stehen in der Adresse: Sie überstehen Neuladen und Zurück, und ein Link trägt sie.
 * Jede Änderung ersetzt den Verlaufseintrag; eine Suche hinterließe sonst einen je Wort.
 */
export function useEtbAdresse(einsatzId: number) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  // `searchParams` ist bei jedem Zeichnen ein neues Objekt.
  const adresse = searchParams.toString();
  const filter = useMemo<EtbFilterWerte>(
    () => parseEtbFilter(new URLSearchParams(adresse)),
    [adresse],
  );

  const inAdresse = filter.q ?? '';
  const [text, setText] = useState(inAdresse);
  /** Was dieses Feld zuletzt in die Adresse schrieb. Steht dort anderes, kam es von außen und gilt. */
  const [stand, setStand] = useState({ inAdresse, geschrieben: inAdresse });
  if (stand.inAdresse !== inAdresse) {
    setStand({ inAdresse, geschrieben: inAdresse });
    if (inAdresse !== stand.geschrieben) setText(inAdresse);
  }

  /** Der neueste Filter, auch bevor die Adresse ihn trägt: Zwei Wahlen folgen dicht aufeinander. */
  const neuester = useRef(filter);
  useLayoutEffect(() => {
    neuester.current = filter;
  }, [filter]);

  const setFilter = useCallback(
    (neu: EtbFilterWerte) => {
      const pfad = etbFilterPfad(einsatzId, neu);
      if (pfad === etbFilterPfad(einsatzId, neuester.current)) return;
      neuester.current = neu;
      setStand((alt) => ({ ...alt, geschrieben: neu.q ?? '' }));
      navigate(pfad, { replace: true });
    },
    [einsatzId, navigate],
  );

  const getippt = text.trim();
  /** Ändert einen Teil des Filters. Ein halb getipptes Wort gilt damit auch. */
  const change = useCallback(
    (teil: Partial<EtbFilterWerte>) =>
      setFilter(filterZusammenfuehren(neuester.current, { q: getippt, ...teil })),
    [setFilter, getippt],
  );
  useEffect(() => {
    if (getippt === (neuester.current.q ?? '')) return;
    const frist = setTimeout(() => change({}), SUCHE_MS);
    return () => clearTimeout(frist);
  }, [getippt, change]);

  return {
    filter,
    /** Der Filter, der gilt oder gleich gilt. Für das, was zwischen zwei Zeichnungen fragt. */
    getNeuester: useCallback(() => neuester.current, []),
    change,
    /** Setzt den ganzen Filter samt Suchfeld. */
    replace: (neu: EtbFilterWerte) => {
      setText(neu.q ?? '');
      setFilter(neu);
    },
    suche: { wert: text, onWert: (neu: string) => setText(neu.slice(0, ETB_SUCHE_MAX)) },
  };
}

export type EtbAdresse = ReturnType<typeof useEtbAdresse>;

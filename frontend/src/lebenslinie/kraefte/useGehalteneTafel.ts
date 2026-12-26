import { useMemo, useRef, type Key, type RefObject } from 'react';
import type { Nachforderung } from '../../api/types';
import { useZuflussSchleuse, useZuflussSteuerung } from '../../components/useZuflussSchleuse';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import { halteTafel, tafelKarten, type Tafel } from '../../kraefte/tafel/tafelKern';

type Erwartete = readonly ErwarteteZeile<Nachforderung>[];

/** Was dasteht: der Stand von jetzt oder, solange auf der Tafel jemand zielt, der gehaltene. */
export interface GehalteneTafel {
  tafel: Tafel;
  erwartet: Erwartete;
  /** So viele Änderungen warten. */
  wartend: number;
  /** Zeigt den Stand von jetzt und hält ihn wieder, solange noch jemand zielt. */
  uebernehmen: () => void;
  /** Für die Fläche der Tafel: Wer dort zielt, hält sie an. */
  wurzel: RefObject<HTMLDivElement | null>;
  bereich: ReturnType<typeof useZuflussSchleuse>;
}

/** Was auf der Tafel wartet, solange hier jemand zielt: Einheiten und Erwartete. */
interface TafelZeile {
  key: string;
  platz: string;
}
const zeileKey = (z: TafelZeile) => z.key;
const zeilePlatz = (z: TafelZeile) => z.platz;

/** Die Erwarteten in der gehaltenen Folge. Was wegfällt, geht sofort, was dazukam, wartet. */
function holdErwartete(frisch: Erwartete, folge: readonly Key[]) {
  const jeKey = new Map<Key, Erwartete[number]>(frisch.map((z) => [z.schluessel, z]));
  const zeilen = folge.flatMap((key) => jeKey.get(key) ?? []);
  return { zeilen, neu: frisch.length - zeilen.length };
}

/**
 * Hält die Tafel an, solange dort jemand zielt oder `halten` gilt: Was andere ändern, wartet bis
 * dahin. Auf der Seite statt in der Tafel, weil auch der Seitenplatz es übernehmen lässt.
 */
export function useGehalteneTafel(
  frisch: Tafel,
  erwartetFrisch: Erwartete,
  halten: boolean,
): GehalteneTafel {
  const wurzel = useRef<HTMLDivElement>(null);
  const zufluss = useZuflussSteuerung<TafelZeile>();
  const zeilen = useMemo(
    () => [
      ...tafelKarten(frisch).map((k) => ({ key: k.zeile.key, platz: k.platz })),
      ...erwartetFrisch.map((z) => ({ key: z.schluessel, platz: 'erwartet' })),
    ],
    [frisch, erwartetFrisch],
  );
  const bereich = useZuflussSchleuse(zufluss, {
    zeilen,
    schluessel: zeileKey,
    aktiv: true,
    gruppeVon: zeilePlatz,
    mitGerippe: false,
    wurzel,
    halten,
  });
  const { stand } = zufluss;
  const gehalten = useMemo(
    () => (stand.art === 'gefroren' ? halteTafel(frisch, stand.folge, stand.gruppeVon) : null),
    [frisch, stand],
  );
  const erwartete = useMemo(
    () => (stand.art === 'gefroren' ? holdErwartete(erwartetFrisch, stand.folge) : null),
    [erwartetFrisch, stand],
  );
  return {
    tafel: gehalten?.tafel ?? frisch,
    erwartet: erwartete?.zeilen ?? erwartetFrisch,
    wartend: (gehalten ? gehalten.neu + gehalten.umgehaengt : 0) + (erwartete?.neu ?? 0),
    uebernehmen: zufluss.nachBenutzeraktion,
    wurzel,
    bereich,
  };
}

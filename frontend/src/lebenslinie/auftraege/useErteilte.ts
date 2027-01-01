import { useEffect, useEffectEvent, useState } from 'react';
import type { Auftrag } from '../../api/types';
import { findVerbirgt, type Verbirgt } from './fragen';
import type { AuftraegeAdresse } from './useAuftraegeAdresse';

/**
 * Was die Person selbst erteilt hat. Zeigt die Liste es nicht, geht der Teil des Filters weg, an dem es
 * liegt: Wer eben erteilt hat und seinen Auftrag nicht sieht, erteilt ihn noch einmal.
 */
export function useErteilte(
  {
    erteilen,
    offen,
    frage,
    eingrenzung,
    suchtext,
    clearFilter,
  }: Pick<
    AuftraegeAdresse,
    'erteilen' | 'offen' | 'frage' | 'eingrenzung' | 'suchtext' | 'clearFilter'
  >,
  onSucheLeeren: () => void,
) {
  const [zahl, setZahl] = useState(0);
  const [neue, setNeue] = useState<readonly Auftrag[]>([]);
  /** Bleibt das Formular für den nächsten stehen? Sonst geht es gleich zu, und mit ihm seine Adresse. */
  const [isWeiter, setIsWeiter] = useState(false);
  const check = useEffectEvent(() => {
    if (neue.length === 0 || (erteilen !== null && !isWeiter)) return;
    const teile = new Set<Verbirgt>(
      neue.flatMap((a) => findVerbirgt(a, { frage, eingrenzung, suche: suchtext })),
    );
    if (teile.delete('suche')) onSucheLeeren();
    if (teile.size > 0) clearFilter([...teile] as Exclude<Verbirgt, 'suche'>[]);
    // Mit der Akte geht auch der Filter weg, der beim Schließen wiederkäme.
    else if (erteilen === null && offen === null) setNeue([]);
  });
  useEffect(() => check());
  return {
    /** Wie viele es sind. */
    zahl,
    addErteilten: (neu: Auftrag, bleibtOffen: boolean) => {
      setIsWeiter(bleibtOffen);
      setZahl((n) => n + 1);
      setNeue((alt) => [...alt, neu]);
    },
    /** Die Person grenzt selbst neu ein: Dann gilt, was sie wählt. */
    forget: () => setNeue([]),
  };
}

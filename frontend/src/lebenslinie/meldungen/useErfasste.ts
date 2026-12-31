import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import type { Meldung } from '../../api/types';
import type { MeldungenAdresse } from './useMeldungenAdresse';
import { meldungZiel, type Ziel } from './ziel';

/** Was eine Meldung in der Liste verbergen kann. */
export type Verbirgt = 'suche' | Parameters<MeldungenAdresse['clearFilter']>[0][number];

/**
 * Was die Person selbst erfasst hat. Zeigt die Liste es nicht, geht der Teil des Filters weg, an dem es
 * liegt: Wer eben gespeichert hat und seine Meldung nicht sieht, erfasst sie noch einmal.
 */
export function useErfasste(
  { erfassen, clearFilter }: Pick<MeldungenAdresse, 'erfassen' | 'clearFilter'>,
  /** Woran es liegt, dass sie nicht dasteht; `null`: Sie ist noch nicht geladen. */
  findVerbirgt: (neu: Meldung) => readonly Verbirgt[] | null,
  onSucheLeeren: () => void,
) {
  const [eigene, setEigene] = useState<ReadonlySet<Ziel>>(() => new Set());
  const [offen, setOffen] = useState<readonly Meldung[]>([]);
  const check = useEffectEvent(() => {
    // Nach einer Lagemeldung geht das Formular zu, und mit ihm die Adresse zurück auf ihren Filter.
    if (offen.length === 0 || erfassen === 'lagemeldung') return;
    const je = offen.map(findVerbirgt);
    const teile = new Set(je.flatMap((t) => t ?? []));
    if (teile.size > 0) {
      if (teile.delete('suche')) onSucheLeeren();
      if (teile.size > 0) clearFilter([...teile] as Exclude<Verbirgt, 'suche'>[]);
      // Mit dem offenen Formular geht auch der Filter weg, der beim Schließen wiederkäme.
    } else if (erfassen === null && je.every((t) => t !== null)) setOffen([]);
  });
  useEffect(() => check());

  const addEigene = useCallback(
    (id: number) => setEigene((alt) => new Set([...alt, meldungZiel(id)])),
    [],
  );
  return {
    /** Davon muss die Liste ihr nicht erzählen. */
    eigene,
    addEigene,
    addErfasste: (neu: Meldung) => {
      addEigene(neu.id);
      setOffen((alt) => [...alt, neu]);
    },
    /** Die Person grenzt selbst neu ein: Dann gilt, was sie wählt. */
    forget: () => setOffen([]),
  };
}

import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { MaterialAngaben, UngewisseAusgaben } from './useMaterial';
import { useReload } from './useReload';
import { useRueckwege, type Rueckwege } from './useRueckwege';

interface Schritte {
  wege: Rueckwege;
  /** Ausgaben ohne Antwort, samt der Kennung, mit der ein zweiter Druck nicht doppelt bucht. */
  ausgaben: MaterialAngaben['ausgaben'];
}

const SchritteContext = createContext<Schritte | null>(null);

/**
 * Hält, was von den eigenen Schritten an den Kräften offen ist: Rückwege, Hinweise und ungewisse
 * Ausgaben. Es steht im Rahmen, in dessen `QuittungProvider`, denn „Zurücknehmen“ geht auch auf einer
 * anderen Seite, und eine Antwort kann erst dort kommen. Mit dem Rahmen des Einsatzes endet es; was es
 * einer anderen Person nicht zeigt, prüft jeder Eintrag selbst.
 */
export function SchritteProvider({
  einsatzId,
  children,
}: {
  einsatzId: number;
  children: ReactNode;
}) {
  const wege = useRueckwege(useReload(einsatzId));
  const [ausgaben, setAusgaben] = useState<UngewisseAusgaben>(new Map());
  const schritte = useMemo<Schritte>(
    () => ({ wege, ausgaben: [ausgaben, setAusgaben] }),
    [wege, ausgaben],
  );
  return <SchritteContext value={schritte}>{children}</SchritteContext>;
}

export function useSchritte(): Schritte {
  const schritte = useContext(SchritteContext);
  if (!schritte) throw new Error('useSchritte muss innerhalb von <SchritteProvider> stehen');
  return schritte;
}

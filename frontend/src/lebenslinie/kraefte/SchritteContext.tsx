import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useOffeneEingabeMelden } from '../../arbeitsplatz/offeneEingabe';
import type { Bildungen, UngewisseBildung } from './useBilden';
import { EntwuerfeContext, type Entwuerfe } from './useEntwurf';
import type { MaterialAngaben, UngewisseAusgaben } from './useMaterial';
import { useReload } from './useReload';
import { useRueckwege, type Rueckwege } from './useRueckwege';

interface Schritte {
  wege: Rueckwege;
  /** Ausgaben ohne Antwort, samt der Kennung, mit der ein zweiter Druck nicht doppelt bucht. */
  ausgaben: MaterialAngaben['ausgaben'];
  /** Einheiten, von denen offen ist, ob sie gebildet sind. */
  bildungen: Bildungen;
}

const SchritteContext = createContext<Schritte | null>(null);

/**
 * Hält, was von den eigenen Schritten an den Kräften offen ist: Rückwege, Hinweise, ungewisse
 * Ausgaben und Bildungen, dazu die Entwürfe der Formulare (`useEntwurf`). Es steht im Rahmen, in dessen `QuittungProvider`, denn „Zurücknehmen“ geht auch auf einer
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
  const [bildungen, setBildungen] = useState<readonly UngewisseBildung[]>([]);
  // Ein eigener Kontext: Sonst zeichnete jeder Buchstabe die ganze Tafel neu.
  const entwuerfe = useState<Entwuerfe>(() => new Map());
  // Mit dem Einsatz endeten sie: Ein anderes Fenster zieht dieses erst nach, wenn keiner mehr dasteht.
  useOffeneEingabeMelden(entwuerfe[0].size > 0);
  const schritte = useMemo<Schritte>(
    () => ({ wege, ausgaben: [ausgaben, setAusgaben], bildungen: [bildungen, setBildungen] }),
    [wege, ausgaben, bildungen],
  );
  return (
    <SchritteContext value={schritte}>
      <EntwuerfeContext value={entwuerfe}>{children}</EntwuerfeContext>
    </SchritteContext>
  );
}

export function useSchritte(): Schritte {
  const schritte = useContext(SchritteContext);
  if (!schritte) throw new Error('useSchritte muss innerhalb von <SchritteProvider> stehen');
  return schritte;
}

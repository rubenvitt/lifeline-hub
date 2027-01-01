import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useModulFreigabenStand } from '../../einsatz/useSprungSperre';
import { useLinkAuftrag } from '../../routing/useLinkAuftrag';
import { useEintragen } from '../rahmen/eintragenKontext';

/**
 * `?neu=1` (Startliste, Sprungpalette) öffnet „Eintragen“, einmal. Der Auftrag kommt sofort aus der
 * Adresse und wartet hier auf das Recht: Eine Filteränderung nähme ihn mit, Neuladen und Zurück
 * brächten ihn wieder. Wer nicht eintragen darf, bekommt nur die Seite.
 */
export function useNeuAuftrag(einsatzId: number, isEinsatzDa: boolean): void {
  const [suche] = useSearchParams();
  const link = useLinkAuftrag();
  const [wartet, setWartet] = useState(false);
  useEffect(() => {
    if (suche.get('neu') !== '1' || link.verbraucht()) return;
    setWartet(true);
    link.raeume('neu');
  }, [suche, link]);

  const eintragen = useEintragen();
  const { freigaben, gescheitert } = useModulFreigabenStand(einsatzId);
  const isEntschieden = isEinsatzDa && (freigaben !== undefined || gescheitert);
  useEffect(() => {
    if (!wartet || !isEntschieden) return;
    setWartet(false);
    eintragen?.open();
  }, [wartet, isEntschieden, eintragen]);
}

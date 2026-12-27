import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useLinkAuftrag } from '../../routing/useLinkAuftrag';
import { showSpalte } from '../bausteine';
import { abschnittId, ERWARTET_ID } from './sprungziele';

/**
 * `?filter_abschnitt=` und `?erwartet=1` rollen einmal zu ihrer Stelle, sobald sie dasteht, und fallen
 * dann weg.
 */
export function useSprung(
  hasAbschnitte: boolean,
  hasErwartetes: boolean,
  /** Steht der Abschnitt offen? Sonst öffnet er ihn, und der Sprung kommt danach. */
  openZiel: (abschnittId: number | null) => boolean,
) {
  const [suche] = useSearchParams();
  const auftrag = useLinkAuftrag();
  useEffect(() => {
    const abschnitt = suche.get('filter_abschnitt');
    const isErwartet = suche.get('erwartet') === '1';
    const isBereit = hasAbschnitte && (!isErwartet || hasErwartetes);
    if ((!abschnitt && !isErwartet) || !isBereit || auftrag.verbraucht()) return;
    if (!openZiel(isErwartet ? null : Number(abschnitt))) return;
    const ziel = document.getElementById(isErwartet ? ERWARTET_ID : abschnittId(Number(abschnitt)));
    if (ziel) {
      ziel.scrollIntoView?.({ block: 'nearest' });
      showSpalte(ziel);
    }
    auftrag.raeume('erwartet', 'filter_abschnitt');
  }, [suche, auftrag, hasAbschnitte, hasErwartetes, openZiel]);
}

import { useEffect, useRef } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';

/**
 * Der Riegel gegen den Doppelklick an einem Knopf, der ein Blatt auf- und zuklappt. Ging das Blatt zu,
 * das er geöffnet hat, ohne dass er es schloss, war inzwischen etwas anderes dran (Escape, ein Griff
 * daneben, ein anderes Blatt): Der nächste Druck ist dann gewollt und zählt sofort.
 */
export function useBlattRiegel(isOffen: boolean) {
  const riegel = useBestaetigungsRiegel();
  const hasGeoeffnet = useRef(false);
  useEffect(() => {
    if (!isOffen && hasGeoeffnet.current) riegel.freigeben();
  }, [isOffen, riegel]);
  return {
    gesperrt: riegel.gesperrt,
    /** `isOeffnen`: Dieser Druck öffnet ein Blatt; sonst schließt er es oder führt anderswohin. */
    angefragt: (isOeffnen: boolean) => {
      hasGeoeffnet.current = isOeffnen;
      riegel.angefragt();
    },
  };
}

import { useLayoutEffect, useState } from 'react';
import {
  getUngewoehnlichSperre,
  useBestaetigungsRiegel,
} from '../../components/ungewoehnlichRiegel';

/**
 * Steht nach einer Änderung an der Stelle einer Taste eine andere, löste der zweite Tipp eines Doppeltipps
 * sie mit aus: Gemessen liegt nach „Quittung eintragen“ am zweiten Empfänger die Taste des ersten darunter.
 * Darum ruhen sie, sobald `stand` wechselt. `isRuhe` sagt es, damit die Taste es zeigt: Ein gewollter Druck
 * geht sonst verloren, ohne dass jemand merkt, warum. Beim ersten Bild ruhen sie nur über `riegel`.
 */
export function useRuhe(stand: string) {
  const riegel = useBestaetigungsRiegel();
  const [ruhe, setRuhe] = useState({ stand, isRuhe: false });
  if (ruhe.stand !== stand) setRuhe({ stand, isRuhe: getUngewoehnlichSperre() > 0 });
  useLayoutEffect(() => {
    riegel.angefragt();
    const uhr = setTimeout(
      () => setRuhe((alt) => (alt.isRuhe ? { ...alt, isRuhe: false } : alt)),
      getUngewoehnlichSperre(),
    );
    return () => clearTimeout(uhr);
  }, [stand, riegel]);
  return { riegel, isRuhe: ruhe.isRuhe };
}

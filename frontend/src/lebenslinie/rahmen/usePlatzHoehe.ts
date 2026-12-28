import type { RefObject } from 'react';
import { useLage } from './useLage';

/**
 * Der Platz klebt unter dem Kopf und endet über den Bereichen. Solange er tiefer beginnt, weil
 * darüber noch Bänder und Ortszeile stehen, ist er um dieses Stück niedriger; sonst läge sein Fuß
 * mit der Haupttaste unter dem Rand. `bahn` ist die Fläche ringsum, die nicht klebt. `isHandy`: Sie
 * beginnt schon, wo die Ortszeile steht.
 */
export function usePlatzHoehe(
  bahn: RefObject<HTMLElement | null>,
  aktiv: boolean,
  isHandy = false,
): void {
  useLage(
    () => {
      const ort = isHandy ? document.querySelector<HTMLElement>('.ll-ort') : null;
      bahn.current!.style.setProperty('--ll-platz-hoch', `${ort?.offsetHeight ?? 0}px`);
      const platz = bahn.current!.firstElementChild!;
      const kopf = parseFloat(getComputedStyle(platz).top) || 0;
      const tiefer = Math.max(0, bahn.current!.getBoundingClientRect().top - kopf);
      bahn.current!.style.setProperty('--ll-platz-tiefer', `${tiefer}px`);
    },
    aktiv,
    isHandy,
  );
}

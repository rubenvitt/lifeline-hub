import { vi } from 'vitest';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../components/ungewoehnlichRiegel';

/**
 * Der Riegel gegen den Doppeltipp, scharf wie am Gerät; die Zeit seit dem letzten Druck ist schon um.
 * Liefert, was die Uhr um seine Dauer weiterstellt. Danach `vi.restoreAllMocks()`.
 */
export const armRiegel = () => {
  const now = performance.now.bind(performance);
  let vor = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now() + vor);
  setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
  return () => (vor += UNGEWOEHNLICH_SPERRE_MS);
};

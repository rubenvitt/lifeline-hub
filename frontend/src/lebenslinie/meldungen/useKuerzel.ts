import { useTasten } from '../liste/useTasten';

/** G gelesen, L in die Lage, A Auftrag, E erledigt. */
export type SchrittKuerzel = 'g' | 'l' | 'a' | 'e';
/** Dazu `/`: ins Suchfeld. */
type Kuerzel = SchrittKuerzel | '/';
const KUERZEL: ReadonlySet<Kuerzel> = new Set(['g', 'l', 'a', 'e', '/']);

/** Die Kürzel der Meldungen, solange der Fokus in `flaeche` steht. */
export function useKuerzel(
  flaeche: () => Element | null | undefined,
  tu: (kuerzel: Kuerzel, ziel: Element) => boolean,
): void {
  useTasten(KUERZEL, flaeche, tu);
}

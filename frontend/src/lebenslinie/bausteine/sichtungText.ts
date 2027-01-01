import type { Sichtungskategorie } from '../../api/types';
import { personSichtung, SK_META, SK_WORT } from '../../personen/personMeta';

/** Die Kategorie, wenn die Oberfläche sie kennt: Ein neuerer Server kann eine schicken, die hier fehlt. */
export const findSichtung = (kategorie: string | null): Sichtungskategorie | null =>
  personSichtung(kategorie as Sichtungskategorie | null);

/** „SK I“, „tot“; eine unbekannte mit dem Wort, das der Server schickt. */
export function sichtungKurz(kategorie: string): string {
  const bekannt = findSichtung(kategorie);
  return bekannt ? SK_META[bekannt].label : kategorie;
}

/** „akut“ zu SK I. „tot“ und „unverletzt“ sagen selbst alles, eine unbekannte hat keins. */
export function sichtungWort(kategorie: string): string | null {
  const bekannt = findSichtung(kategorie);
  return bekannt?.startsWith('sk') ? SK_WORT[bekannt] : null;
}

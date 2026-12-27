import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { FrageTreffer } from '../../kraefte/tafel/fragen';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { untereinheiten } from './kraefteText';
import type { OffeneSache } from './zuerstZeilen';

/**
 * Am Handy sind die Abschnitte der Tafel Klappen. Hier steht ohne Oberfläche, was wo liegt, was am
 * Anfang offen steht und was ein Kopf auch zugeklappt sagt; den Zustand hält `useKlappen`.
 */

/** `key` der Spalte „Neu / ohne Abschnitt“ mit dem Erwarteten. */
export const OHNE_KEY = 'ohne';

type OffenJeSpalte = ReadonlyMap<string, readonly OffeneSache[]>;

function findSpalte(tafel: Tafel, passt: (z: RasterZeile) => boolean): string | null {
  const hat = (zeilen: readonly RasterZeile[]): boolean =>
    zeilen.some((z) => passt(z) || hat(untereinheiten(z)));
  if (hat(tafel.ohne.nichtUebernommen) || hat(tafel.ohne.karten)) return OHNE_KEY;
  return tafel.spalten.find((s) => s.gruppen.some((g) => hat(g.karten)))?.key ?? null;
}

export const spalteVonEinheit = (tafel: Tafel, einheitId: number): string | null =>
  findSpalte(tafel, (z) => z.einheitId === einheitId);

/** Zum Schlüssel eines Blocks. Was keine Einheit ist, steht bei „ohne Abschnitt“. */
export const spalteVonBlock = (tafel: Tafel, key: string): string =>
  findSpalte(tafel, (z) => z.key === key) ?? OHNE_KEY;

export const spalteVonAbschnitt = (tafel: Tafel, abschnittId: number): string | null =>
  tafel.spalten.find((s) => s.gruppen.some((g) => g.abschnittId === abschnittId))?.key ?? null;

export function offenJeSpalte(tafel: Tafel, offen: readonly OffeneSache[]): OffenJeSpalte {
  const je = new Map<string, OffeneSache[]>();
  for (const sache of offen) {
    const key =
      sache.art === 'eintreffen' || sache.id === null
        ? OHNE_KEY
        : spalteVonEinheit(tafel, sache.id);
    if (key !== null) je.set(key, [...(je.get(key) ?? []), sache]);
  }
  return je;
}

/**
 * Wo etwas fällig ist; ist es nirgends, der erste Abschnitt, in dem etwas steht. Der eigene ginge vor,
 * aber kein Abschnitt sagt, zu wem er gehört: Der Leiter ist ein Name, kein Konto.
 */
export function vorgabeOffen(tafel: Tafel, erwartet: number, je: OffenJeSpalte): string[] {
  const { ohne, spalten } = tafel;
  const keys = [OHNE_KEY, ...spalten.map((s) => s.key)];
  const faellig = keys.filter((key) => je.get(key)?.some((s) => s.stand !== 'ruhig'));
  if (faellig.length > 0) return faellig;
  if (ohne.karten.length + ohne.nichtUebernommen.length + erwartet > 0 || ohne.nichtEingeteilt)
    return [OHNE_KEY];
  const erster = spalten.find((s) => s.einheiten > 0);
  return erster ? [erster.key] : [];
}

/** „3 Einheiten, 1 erwartet“. */
export const umfangText = (einheiten: number, erwartet: number): string =>
  [
    einheiten > 0 && `${einheiten} ${einheiten === 1 ? 'Einheit' : 'Einheiten'}`,
    erwartet > 0 && `${erwartet} erwartet`,
  ]
    .filter(Boolean)
    .join(', ');

/** „2 passen“ zur gestellten Frage; auch die Untereinheiten zählen. */
export function passtText(
  tafel: Tafel,
  key: string,
  treffer: FrageTreffer,
  passtNichtEingeteilt: boolean,
): string {
  const count = (zeilen: readonly RasterZeile[]): number =>
    zeilen.reduce(
      (n, z) =>
        n +
        (z.einheitId !== null && treffer.einheitIds.has(z.einheitId) ? 1 : 0) +
        count(untereinheiten(z)),
      0,
    );
  const { ohne, spalten } = tafel;
  const zahl =
    key === OHNE_KEY
      ? count([...ohne.nichtUebernommen, ...ohne.karten]) +
        treffer.nachforderungIds.size +
        (passtNichtEingeteilt ? 1 : 0)
      : count(spalten.find((s) => s.key === key)?.gruppen.flatMap((g) => g.karten) ?? []);
  return zahl === 0 ? '' : `${zahl} ${zahl === 1 ? 'passt' : 'passen'}`;
}

const DRINGEND = ['handeln', 'beachten', 'ruhig'] as const;

/** „2 offen“, im Stand des Dringendsten. */
export function offenText(sachen: readonly OffeneSache[] | undefined) {
  if (!sachen?.length) return null;
  const art = DRINGEND.find((stand) => sachen.some((s) => s.stand === stand))!;
  return { text: `${sachen.length} offen`, art };
}

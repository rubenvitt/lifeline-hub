import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { normalisiere } from '../../command-palette/fuzzy';
import { untereinheiten } from './kraefteText';

/** Ein Block der Tafel, in dem etwas zur Suche passt. */
export interface TafelTreffer {
  /** Schlüssel des Blocks: `eh-6`, der Erwarteten oder von „Nicht eingeteilt“. */
  key: string;
  /** Personen und Fahrzeuge darin, die passen. Nur hier nennt die Tafel jemanden beim Namen. */
  namen: readonly string[];
}

/** Kürzer passte fast alles. */
const AB_ZEICHEN = 2;

/** Personen und Fahrzeuge der Einheit, ohne die ihrer Untereinheiten. */
const eigene = (zeile: RasterZeile): RasterZeile[] =>
  (zeile.children ?? [])
    .filter((z) => z.art !== 'einheit')
    .flatMap((z) => [...(z.art === 'person' || z.art === 'fahrzeug' ? [z] : []), ...eigene(z)]);

/**
 * Wo Einheit, Fahrzeug oder Person zur Suche passen, in der Folge der Tafel; `null`, solange zu wenig
 * dasteht. Jedes Wort muss vorkommen, „RTW 83“ findet „Rotkreuz 83-1“.
 */
export function findTreffer(
  tafel: Tafel,
  erwartet: readonly ErwarteteZeile[],
  text: string,
): TafelTreffer[] | null {
  const gesucht = normalisiere(text.trim());
  if (gesucht.length < AB_ZEICHEN) return null;
  const worte = gesucht.split(/\s+/);
  const passt = (...teile: (string | null)[]) => {
    const ganz = normalisiere(teile.filter(Boolean).join(' '));
    return worte.every((wort) => ganz.includes(wort));
  };
  const block = (key: string, selbst: boolean, mittel: readonly RasterZeile[]): TafelTreffer[] => {
    const namen = mittel
      .filter((z) => passt(z.bezeichnung, z.art === 'fahrzeug' ? z.zusatz : null))
      .map((z) => z.bezeichnung);
    return selbst || namen.length > 0 ? [{ key, namen }] : [];
  };
  const einheit = (zeile: RasterZeile): TafelTreffer[] => [
    ...block(zeile.key, passt(zeile.bezeichnung, zeile.funkrufname), eigene(zeile)),
    ...untereinheiten(zeile).flatMap(einheit),
  ];
  const { nichtUebernommen, karten, nichtEingeteilt } = tafel.ohne;
  return [
    ...[...nichtUebernommen, ...karten].flatMap(einheit),
    ...(nichtEingeteilt ? block(nichtEingeteilt.key, false, eigene(nichtEingeteilt)) : []),
    ...erwartet.flatMap((z) => block(z.schluessel, passt(z.titel, ...z.wer), [])),
    ...tafel.spalten.flatMap((s) => s.gruppen.flatMap((g) => g.karten.flatMap(einheit))),
  ];
}

/** Die Einheit eines Blocks der Tafel, auch einer Untereinheit; `null` für alles andere. */
export function einheitVonBlock(tafel: Tafel, key: string): number | null {
  const suche = (zeilen: readonly RasterZeile[]): number | null => {
    for (const z of zeilen) {
      if (z.key === key) return z.einheitId;
      const tiefer = suche(untereinheiten(z));
      if (tiefer !== null) return tiefer;
    }
    return null;
  };
  const { nichtUebernommen, karten } = tafel.ohne;
  return suche([
    ...nichtUebernommen,
    ...karten,
    ...tafel.spalten.flatMap((s) => s.gruppen.flatMap((g) => g.karten)),
  ]);
}

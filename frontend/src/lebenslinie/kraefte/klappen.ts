import type { RasterZeile } from '../../kraefte/meldebildRaster';
import type { FrageTreffer } from '../../kraefte/tafel/fragen';
import type { Tafel } from '../../kraefte/tafel/tafelKern';
import { blockStaende, passenText, untereinheiten } from './kraefteText';
import type { OffeneSache } from './zuerstZeilen';

/**
 * Am Handy sind die Abschnitte der Tafel Klappen. Hier steht ohne Oberfläche, was wo liegt, was am
 * Anfang offen steht und was ein Kopf auch zugeklappt sagt; den Zustand hält `useKlappen`.
 */

/** `key` der Spalte „Neu / ohne Abschnitt“ mit dem Erwarteten. */
export const OHNE_KEY = 'ohne';

interface Offenes {
  stand: OffeneSache['stand'];
  /** Blieb nach einem Zurücknehmen offen: ruhig wie am Block, und doch steht sein Abschnitt offen. */
  isVorbehalt?: boolean;
}

type OffenJeSpalte = ReadonlyMap<string, readonly Offenes[]>;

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

/** Die Zeilen je Spalte, ohne was ihnen untersteht. */
const zeilenJeSpalte = ({ ohne, spalten }: Tafel): [string, RasterZeile[]][] => [
  [
    OHNE_KEY,
    [
      ...ohne.nichtUebernommen,
      ...ohne.karten,
      ...(ohne.nichtEingeteilt ? [ohne.nichtEingeteilt] : []),
    ],
  ],
  ...spalten.map((s): [string, RasterZeile[]] => [s.key, s.gruppen.flatMap((g) => g.karten)]),
];

/** Was in jedem Abschnitt offen ist: was über der Tafel steht, und was nur an seinen Blöcken steht. */
export function offenJeSpalte(
  tafel: Tafel,
  offen: readonly OffeneSache[],
  hasVorbehalt: (einheitId: number) => boolean = () => false,
): OffenJeSpalte {
  const je = new Map<string, Offenes[]>();
  const add = (key: string, sachen: Offenes[]) => {
    if (sachen.length > 0) je.set(key, [...(je.get(key) ?? []), ...sachen]);
  };
  for (const sache of offen) {
    const key =
      sache.art === 'eintreffen' || sache.id === null
        ? OHNE_KEY
        : spalteVonEinheit(tafel, sache.id);
    if (key !== null) add(key, [sache]);
  }
  const amBlock = (zeile: RasterZeile): Offenes[] => [
    ...blockStaende(zeile).map((stand) => ({ stand })),
    ...(zeile.einheitId !== null && hasVorbehalt(zeile.einheitId)
      ? [{ stand: 'ruhig' as const, isVorbehalt: true }]
      : []),
    ...untereinheiten(zeile).flatMap(amBlock),
  ];
  for (const [key, zeilen] of zeilenJeSpalte(tafel)) add(key, zeilen.flatMap(amBlock));
  return je;
}

/** Wie viele Blöcke die Suche in jedem Abschnitt fand; einer ohne fehlt. */
export function gefundenJeSpalte(
  tafel: Tafel,
  blockKeys: Iterable<string>,
): ReadonlyMap<string, number> {
  const je = new Map<string, number>();
  for (const blockKey of blockKeys) {
    const key = spalteVonBlock(tafel, blockKey);
    je.set(key, (je.get(key) ?? 0) + 1);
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
  const faellig = keys.filter((key) =>
    je.get(key)?.some((s) => s.stand !== 'ruhig' || s.isVorbehalt),
  );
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

/** Wie viele zur gestellten Frage passen, auch 0; die Untereinheiten zählen mit. */
export function passendeZahl(
  tafel: Tafel,
  key: string,
  treffer: FrageTreffer,
  passtNichtEingeteilt: boolean,
): number {
  const count = (zeilen: readonly RasterZeile[]): number =>
    zeilen.reduce(
      (n, z) =>
        n +
        (z.einheitId !== null && treffer.einheitIds.has(z.einheitId) ? 1 : 0) +
        count(untereinheiten(z)),
      0,
    );
  const { ohne, spalten } = tafel;
  return key === OHNE_KEY
    ? count([...ohne.nichtUebernommen, ...ohne.karten]) +
        treffer.nachforderungIds.size +
        (passtNichtEingeteilt ? 1 : 0)
    : count(spalten.find((s) => s.key === key)?.gruppen.flatMap((g) => g.karten) ?? []);
}

/** „2 passen“ zur gestellten Frage, auch „0 passen“. */
export const passtText = (...args: Parameters<typeof passendeZahl>): string =>
  passenText(passendeZahl(...args));

/** Die Abschnitte, in denen etwas zur Frage passt: Am Handy klappen sie auf, die übrigen zu. */
export function passendeSpalten(
  tafel: Tafel,
  treffer: FrageTreffer,
  passtNichtEingeteilt: boolean,
) {
  return [OHNE_KEY, ...tafel.spalten.map((s) => s.key)].filter(
    (key) => passendeZahl(tafel, key, treffer, key === OHNE_KEY && passtNichtEingeteilt) > 0,
  );
}

const DRINGEND = ['handeln', 'beachten', 'ruhig'] as const;

/** „2 offen“, im Stand des Dringendsten. */
export function offenText(sachen: readonly Offenes[] | undefined) {
  if (!sachen?.length) return null;
  const art = DRINGEND.find((stand) => sachen.some((s) => s.stand === stand))!;
  return { text: `${sachen.length} offen`, art };
}

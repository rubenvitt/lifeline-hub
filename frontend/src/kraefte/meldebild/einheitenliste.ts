import type { StatusTon } from '../../components/instrument/statusFlaeche';
import { einheitZeilen, type RasterZeile } from '../meldebildRaster';
import type { Hinweis } from './hinweise';

/**
 * Listenmodell der Kräfteübersicht (LLH-2241, design.md D4, D5): Zeilen, Fahrzeug-Chips und
 * Sichten über die Rasterzeilen. Rein; die Seite reicht Quellen und Uhr herein.
 */

/** Kurzform eines Funkrufnamens für Chips und Hinweise: das letzte Wort („83-1“). */
export function funkrufKurz(name: string): string {
  const teile = name.trim().split(/\s+/);
  return teile[teile.length - 1] || name;
}

/**
 * Eine Zeile der Einheitenliste: die Einheit aus dem Raster (mit ihren Mitteln als Kindern) und
 * ihre Tiefe unter übergeordneten Einheiten. Die Liste ist flach, damit ein Klick auf die Zeile
 * den Seitenblick öffnet (im Baummodus klappt die `Datensicht` mit dem Zeilenklick auf); den
 * Einzug zeichnet die Einheitenzelle.
 */
export interface ListenZeile {
  key: string;
  tiefe: number;
  zeile: RasterZeile;
}

/** Die Zeilen der Liste: nur Einheiten, in Baumfolge, Untereinheiten mit Tiefe. */
export function listenZeilen(raster: readonly RasterZeile[], tiefe = 0): ListenZeile[] {
  return raster
    .filter((z) => z.art === 'einheit')
    .flatMap((z) => [
      { key: z.key, tiefe, zeile: z },
      ...listenZeilen(z.children ?? [], tiefe + 1),
    ]);
}

/**
 * Die Liste unter einer Suche (D4): eine Einheit steht da, wenn ihr Name oder Funkrufname die
 * Suche trifft (dann mit allen Untereinheiten) oder wenn ihr in `gesucht` ein Mittel bleibt
 * (die Rohfilter lassen nur getroffene Mittel stehen). Obereinheiten bleiben als Rahmen. Die
 * Zeilen kommen aus `voll`, dem Raster ohne Suche: eine getroffene Einheit zeigt ihre ganzen
 * Fahrzeuge und Kräfte, den Treffer hebt der Seitenblick hervor. Ohne Suche alle Zeilen.
 */
export function gesuchteListenZeilen(
  voll: readonly RasterZeile[],
  gesucht: readonly RasterZeile[],
  suche: string,
): ListenZeile[] {
  const s = suche.trim().toLocaleLowerCase('de');
  if (!s) return listenZeilen(voll);
  const mitTreffer = new Set(
    einheitZeilen(gesucht)
      .filter((z) => (z.children ?? []).some((k) => k.art !== 'einheit'))
      .map((z) => z.key),
  );
  const nameTrifft = (z: RasterZeile) =>
    z.einheitId != null &&
    [z.bezeichnung, z.funkrufname].some((t) => t?.toLocaleLowerCase('de').includes(s));
  const beschneide = (zeilen: readonly RasterZeile[]): RasterZeile[] =>
    zeilen.flatMap((z) => {
      if (z.art !== 'einheit') return [];
      if (nameTrifft(z)) return [z];
      const kinder = beschneide(z.children ?? []);
      if (!mitTreffer.has(z.key) && kinder.length === 0) return [];
      // Nur die Untereinheiten ändern sich; die Mittel der Zeile bleiben für Chips und Kräfte.
      return [
        { ...z, children: [...(z.children ?? []).filter((k) => k.art !== 'einheit'), ...kinder] },
      ];
    });
  return listenZeilen(beschneide(voll));
}

export interface FahrzeugChip {
  key: string;
  /** Kurzform für den Chip („83-1“). */
  kurz: string;
  /** Voller Funkrufname, für den zugänglichen Namen. */
  name: string;
  code: string | null;
  wort: string;
  ton: StatusTon;
}

/** Höchstens so viele Chips je Zeile; ab einem mehr steht der Rest als „+n“. */
const CHIPS_SICHTBAR = 4;

function eigeneFahrzeuge(z: RasterZeile): RasterZeile[] {
  return (z.children ?? []).filter((k) => k.art === 'fahrzeug');
}

export function fahrzeugChips(z: RasterZeile): { chips: FahrzeugChip[]; mehr: number } {
  const alle = eigeneFahrzeuge(z).map((f): FahrzeugChip => ({
    key: f.key,
    kurz: funkrufKurz(f.bezeichnung),
    name: f.bezeichnung,
    code: f.status?.code ?? null,
    wort: f.status?.wort ?? 'ohne Status',
    ton: f.status?.ton ?? 'neutral',
  }));
  if (alle.length <= CHIPS_SICHTBAR) return { chips: alle, mehr: 0 };
  return { chips: alle.slice(0, CHIPS_SICHTBAR), mehr: alle.length - CHIPS_SICHTBAR };
}

/** Die Sichten der Werkzeugzeile (D4). */
export type MeldebildSicht = 'alle' | 'aufmerksamkeit' | 'ohne-auftrag' | 'frei';

export const SICHTEN: readonly MeldebildSicht[] = [
  'alle',
  'aufmerksamkeit',
  'ohne-auftrag',
  'frei',
];

/** Frei: der Einheitenstatus ist „verfügbar“ oder eines ihrer EIGENEN Fahrzeuge ist es. */
export function istFrei(z: RasterZeile): boolean {
  const s = z.einheitStatus;
  if ((s?.status?.kategorie ?? s?.kategorie) === 'verfuegbar') return true;
  return eigeneFahrzeuge(z).some((f) => f.kategorie === 'verfuegbar');
}

export interface SichtQuellen {
  /**
   * Hinweise je Einheit (`hinweiseDerEinheit`); Einheiten ohne Hinweis fehlen. `null`, solange
   * die Meldungen nicht lesbar sind: ohne Rückmeldungen ist die Sicht unvollständig (D4).
   */
  hinweise: ReadonlyMap<number, readonly Hinweis[]> | null;
  /** Einheiten ohne offenen Auftrag; `null`, solange die Aufträge nicht lesbar sind. */
  ohneAuftrag: ReadonlySet<number> | null;
}

function echteEinheiten(zeilen: readonly RasterZeile[]): (RasterZeile & { einheitId: number })[] {
  return einheitZeilen(zeilen).filter(
    (z): z is RasterZeile & { einheitId: number } => z.einheitId != null,
  );
}

function trifft(
  z: RasterZeile & { einheitId: number },
  sicht: Exclude<MeldebildSicht, 'alle'>,
  q: SichtQuellen,
): boolean {
  switch (sicht) {
    case 'aufmerksamkeit':
      return (q.hinweise?.get(z.einheitId)?.length ?? 0) > 0;
    case 'ohne-auftrag':
      return q.ohneAuftrag?.has(z.einheitId) ?? false;
    case 'frei':
      return istFrei(z);
  }
}

/**
 * Die Einheiten einer Sicht als Treffermenge für `filtereKraefte`; `null` heißt: kein Filter
 * („Alle“ oder eine Sicht, deren Quelle nicht lesbar ist — eine leere Menge versteckte sonst
 * die ganze Lage).
 */
export function sichtTreffer(
  zeilen: readonly RasterZeile[],
  sicht: MeldebildSicht,
  q: SichtQuellen,
): Set<number> | null {
  if (sicht === 'alle') return null;
  if (sicht === 'ohne-auftrag' && q.ohneAuftrag == null) return null;
  if (sicht === 'aufmerksamkeit' && q.hinweise == null) return null;
  return new Set(
    echteEinheiten(zeilen)
      .filter((z) => trifft(z, sicht, q))
      .map((z) => z.einheitId),
  );
}

/** Einheiten je Sicht, rekursiv; „Ohne Einheit“ zählt nicht, eine unlesbare Quelle ist `null`. */
export function sichtZahlen(
  zeilen: readonly RasterZeile[],
  q: SichtQuellen,
): Record<MeldebildSicht, number | null> {
  const einheiten = echteEinheiten(zeilen);
  const zaehle = (sicht: Exclude<MeldebildSicht, 'alle'>) =>
    einheiten.filter((z) => trifft(z, sicht, q)).length;
  return {
    alle: einheiten.length,
    aufmerksamkeit: q.hinweise == null ? null : zaehle('aufmerksamkeit'),
    'ohne-auftrag': q.ohneAuftrag == null ? null : zaehle('ohne-auftrag'),
    frei: zaehle('frei'),
  };
}

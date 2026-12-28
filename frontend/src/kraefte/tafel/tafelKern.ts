import type { Key } from 'react';
import type { AbschnittLagezustand } from '../../api/types';
import type { StaerkeSumme } from '../kraeftebild';
import { OHNE_EINHEIT_SCHLUESSEL, type RasterZeile } from '../meldebildRaster';

/**
 * Die Lagetafel der Seite „Kräfte“ (LLH-2540, Entwurf
 * `docs/superpowers/specs/2026-12-08-zdjft09h-kraefte-einheiten-personal-design.md`): eine Spalte je
 * Einsatzabschnitt in der Reihenfolge der Abschnitte, Unterabschnitte als Zwischenkopf in der
 * Spalte ihres obersten Abschnitts. „Ohne Abschnitt“ steht vorn und nur, wenn sie etwas enthält.
 *
 * Eine Karte ist eine Wurzel des Rasters (`baueMeldebildRaster`): Untereinheiten im selben
 * Abschnitt stecken in ihrer Obereinheit, eine Untereinheit in einem anderen Abschnitt ist dort
 * schon Wurzel mit `abgestelltAus` (LLH-1744). Rein; die Seite reicht Raster, Abschnitte und den
 * wirksamen Abschnitt je Einheit herein.
 */

export interface TafelAbschnitt {
  id: number;
  name: string;
  sortier: number;
  ueber_abschnitt_id?: number | null;
  lagezustand?: AbschnittLagezustand | null;
}

/** Eine Gruppe in einer Spalte: der Abschnitt selbst oder ein Unterabschnitt als Zwischenkopf. */
export interface TafelGruppe {
  /** `ab-<id>`. */
  key: string;
  abschnittId: number;
  name: string;
  /** 0 für den Abschnitt der Spalte, ab 1 für Unterabschnitte. */
  tiefe: number;
  lagezustand: AbschnittLagezustand | null;
  karten: RasterZeile[];
}

export interface TafelSpalte {
  /** `sp-<id>` bzw. `sp-ohne`. */
  key: string;
  abschnittId: number | null;
  name: string;
  lagezustand: AbschnittLagezustand | null;
  gruppen: TafelGruppe[];
  /** Stärke der Spalte über ihre Karten (Untereinheiten stecken in der Obereinheit). */
  staerke: StaerkeSumme | null;
  einheiten: number;
}

/** Inhalt der Spalte „Ohne Abschnitt“; Erwartetes reicht die Seite selbst dazu. */
export interface OhneAbschnitt {
  /** Einheiten ohne wirksamen Abschnitt, schon übernommen. */
  karten: RasterZeile[];
  /** Unangemeldet eingetroffen, noch nicht übernommen (LLH-1075), gleich welcher Abschnitt. */
  nichtUebernommen: RasterZeile[];
  /** Mittel ohne Einheit („Nicht eingeteilt“); `null` ohne solche Mittel. */
  nichtEingeteilt: RasterZeile | null;
  staerke: StaerkeSumme | null;
}

export interface Tafel {
  ohne: OhneAbschnitt;
  spalten: TafelSpalte[];
}

export const OHNE_ABSCHNITT = 'Ohne Abschnitt';

export function plusStaerke(a: StaerkeSumme | null, b: StaerkeSumme | null): StaerkeSumme | null {
  if (!b) return a;
  if (!a) return { ...b };
  return {
    fuehrer: a.fuehrer + b.fuehrer,
    unterfuehrer: a.unterfuehrer + b.unterfuehrer,
    mannschaft: a.mannschaft + b.mannschaft,
    gesamt: a.gesamt + b.gesamt,
  };
}

function summe(karten: readonly RasterZeile[]): StaerkeSumme | null {
  return karten.reduce<StaerkeSumme | null>((s, k) => plusStaerke(s, k.staerke), null);
}

/** Einheiten einer Karte samt Untereinheiten. */
export function countEinheiten(z: RasterZeile): number {
  return (
    (z.einheitId != null ? 1 : 0) +
    (z.children ?? []).filter((k) => k.art === 'einheit').reduce((n, k) => n + countEinheiten(k), 0)
  );
}

/**
 * Baut die Tafel. `abschnitte` in beliebiger Folge; eine Einheit, deren Abschnitt nicht in der
 * Liste steht (gelöscht oder ohne Freigabe), steht unter „Ohne Abschnitt“. Ein Abschnitt ohne Karte
 * steht trotzdem als Spalte da: ein leerer Abschnitt ist eine Aussage.
 */
export function baueTafel(
  raster: readonly RasterZeile[],
  abschnitte: readonly TafelAbschnitt[],
  abschnittVon: (einheitId: number) => number | null,
): Tafel {
  const nachId = new Map(abschnitte.map((a) => [a.id, a]));
  const ordne = (a: TafelAbschnitt, b: TafelAbschnitt) => a.sortier - b.sortier || a.id - b.id;
  const kinderJe = new Map<number, TafelAbschnitt[]>();
  const oberste: TafelAbschnitt[] = [];
  for (const a of abschnitte) {
    const ober = a.ueber_abschnitt_id;
    if (ober != null && ober !== a.id && nachId.has(ober)) {
      kinderJe.set(ober, [...(kinderJe.get(ober) ?? []), a]);
    } else {
      oberste.push(a);
    }
  }

  const kartenJe = new Map<number, RasterZeile[]>();
  const ohne: OhneAbschnitt = {
    karten: [],
    nichtUebernommen: [],
    nichtEingeteilt: null,
    staerke: null,
  };
  for (const z of raster) {
    if (z.art !== 'einheit') continue;
    if (z.key === OHNE_EINHEIT_SCHLUESSEL || z.einheitId == null) {
      if ((z.children ?? []).length > 0) ohne.nichtEingeteilt = z;
      continue;
    }
    if (z.isNichtUebernommen) {
      ohne.nichtUebernommen.push(z);
      continue;
    }
    const ab = abschnittVon(z.einheitId);
    if (ab != null && nachId.has(ab)) kartenJe.set(ab, [...(kartenJe.get(ab) ?? []), z]);
    else ohne.karten.push(z);
  }
  ohne.staerke = plusStaerke(
    plusStaerke(summe(ohne.karten), summe(ohne.nichtUebernommen)),
    ohne.nichtEingeteilt?.staerke ?? null,
  );

  // Gruppen einer Spalte: der Abschnitt, dann seine Unterabschnitte in Tiefensuche (zyklenfest).
  const gruppenVon = (wurzel: TafelAbschnitt): TafelGruppe[] => {
    const gruppen: TafelGruppe[] = [];
    const gesehen = new Set<number>();
    const besuche = (a: TafelAbschnitt, tiefe: number) => {
      if (gesehen.has(a.id)) return;
      gesehen.add(a.id);
      gruppen.push({
        key: `ab-${a.id}`,
        abschnittId: a.id,
        name: a.name,
        tiefe,
        lagezustand: a.lagezustand ?? null,
        karten: kartenJe.get(a.id) ?? [],
      });
      for (const k of [...(kinderJe.get(a.id) ?? [])].sort(ordne)) besuche(k, tiefe + 1);
    };
    besuche(wurzel, 0);
    return gruppen;
  };

  // Ein Zyklus unter Abschnitten hätte keine oberste Stufe: was keine Spalte fand, wird eine.
  const erfasst = new Set<number>();
  const spalten: TafelSpalte[] = [];
  const spalteAus = (a: TafelAbschnitt) => {
    const gruppen = gruppenVon(a).filter((g) => !erfasst.has(g.abschnittId));
    for (const g of gruppen) erfasst.add(g.abschnittId);
    const karten = gruppen.flatMap((g) => g.karten);
    spalten.push({
      key: `sp-${a.id}`,
      abschnittId: a.id,
      name: a.name,
      lagezustand: a.lagezustand ?? null,
      gruppen,
      staerke: summe(karten),
      einheiten: karten.reduce((n, k) => n + countEinheiten(k), 0),
    });
  };
  for (const a of [...oberste].sort(ordne)) spalteAus(a);
  for (const a of [...abschnitte].sort(ordne)) if (!erfasst.has(a.id)) spalteAus(a);
  return { ohne, spalten };
}

/** Platz einer Karte auf der Tafel: `ab-<id>` (Gruppe), `ohne` oder `nu` (nicht übernommen). */
export interface TafelKarteImPlatz {
  zeile: RasterZeile;
  platz: string;
}

const PLATZ_OHNE = 'ohne';
const PLATZ_NICHT_UEBERNOMMEN = 'nu';

/** Alle Karten der Tafel in Lesefolge, je mit ihrem Platz; „Nicht eingeteilt“ ist keine Karte. */
export function tafelKarten(t: Tafel): TafelKarteImPlatz[] {
  return [
    ...t.ohne.karten.map((zeile) => ({ zeile, platz: PLATZ_OHNE })),
    ...t.ohne.nichtUebernommen.map((zeile) => ({ zeile, platz: PLATZ_NICHT_UEBERNOMMEN })),
    ...t.spalten.flatMap((s) =>
      s.gruppen.flatMap((g) => g.karten.map((zeile) => ({ zeile, platz: g.key }))),
    ),
  ];
}

/**
 * Die Tafel hinter der Zuflussschleuse (Entwurf LLH-2294, Prüfliste 12; Spec `datensicht-zufluss`):
 * gehalten werden Menge, Folge und Platz der Karten, ihr Inhalt kommt frisch. Neue Karten warten
 * (`neu`), eine Karte, deren Abschnitt wechselte, bleibt an ihrem alten Platz (`umgehaengt`).
 * Entfallenes fällt sofort weg, und eine Karte, deren alter Platz nicht mehr besteht, steht an
 * ihrem neuen. Spaltenstärken zählen die gezeigten Karten.
 */
export function halteTafel(
  frisch: Tafel,
  folge: readonly Key[],
  platzVon: ReadonlyMap<Key, string>,
): { tafel: Tafel; neu: number; umgehaengt: number } {
  const karten = tafelKarten(frisch);
  const nachKey = new Map(karten.map((k) => [k.zeile.key, k]));
  const plaetze = new Set([
    PLATZ_OHNE,
    PLATZ_NICHT_UEBERNOMMEN,
    ...frisch.spalten.flatMap((s) => s.gruppen.map((g) => g.key)),
  ]);
  const je = new Map<string, RasterZeile[]>();
  const bekannt = new Set<string>();
  let umgehaengt = 0;
  for (const key of folge) {
    if (typeof key !== 'string') continue;
    const k = nachKey.get(key);
    if (!k) continue;
    bekannt.add(key);
    const alt = platzVon.get(key);
    const platz = alt != null && plaetze.has(alt) ? alt : k.platz;
    if (platz !== k.platz) umgehaengt += 1;
    je.set(platz, [...(je.get(platz) ?? []), k.zeile]);
  }
  const neu = karten.filter((k) => !bekannt.has(k.zeile.key)).length;
  const ohneKarten = je.get(PLATZ_OHNE) ?? [];
  const nichtUebernommen = je.get(PLATZ_NICHT_UEBERNOMMEN) ?? [];
  const spalten = frisch.spalten.map((s) => {
    const gruppen = s.gruppen.map((g) => ({ ...g, karten: je.get(g.key) ?? [] }));
    const alle = gruppen.flatMap((g) => g.karten);
    return {
      ...s,
      gruppen,
      staerke: summe(alle),
      einheiten: alle.reduce((n, k) => n + countEinheiten(k), 0),
    };
  });
  const ohne: OhneAbschnitt = {
    karten: ohneKarten,
    nichtUebernommen,
    nichtEingeteilt: frisch.ohne.nichtEingeteilt,
    staerke: plusStaerke(
      plusStaerke(summe(ohneKarten), summe(nichtUebernommen)),
      frisch.ohne.nichtEingeteilt?.staerke ?? null,
    ),
  };
  return { tafel: { ohne, spalten }, neu, umgehaengt };
}

/** Ob die Spalte „Ohne Abschnitt“ etwas enthält (Erwartetes zählt die Seite dazu). */
export function ohneBelegt(o: OhneAbschnitt, erwartet: number): boolean {
  return (
    o.karten.length > 0 ||
    o.nichtUebernommen.length > 0 ||
    o.nichtEingeteilt != null ||
    erwartet > 0
  );
}

/**
 * Kurzname einer Person für die Besatzungszeile: „Beispiel L.“ aus „Lena Beispiel“ bzw.
 * „Beispiel, Lena“. Ein Name aus einem Wort bleibt, wie er ist.
 */
export function kurzname(name: string): string {
  const roh = name.trim().replace(/\s+/g, ' ');
  if (!roh) return name;
  const komma = roh.indexOf(',');
  if (komma > 0) {
    const nach = roh.slice(0, komma).trim();
    const vor = roh.slice(komma + 1).trim();
    return vor ? `${nach} ${vor.charAt(0)}.` : nach;
  }
  const teile = roh.split(' ');
  if (teile.length < 2) return roh;
  const nach = teile[teile.length - 1];
  return `${nach} ${teile[0].charAt(0)}.`;
}

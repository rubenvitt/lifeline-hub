import type { AbschnittLagezustand } from '../../api/types';
import type { StaerkeSumme } from '../kraeftebild';
import type { RasterZeile } from '../meldebildRaster';
import type { ListenZeile } from './einheitenliste';

/**
 * Die Sicht „nach Abschnitten“ (LLH-2241, design.md D8): dieselben Zeilen wie die Liste, verteilt
 * auf eine Spalte je Einsatzabschnitt. Die Zeilen kommen schon gefiltert herein (`liste` der
 * Seite), Sicht und Suche wirken also gleich. Rein; die Seite reicht Abschnitte und den
 * wirksamen Abschnitt je Einheit herein.
 */

export interface AbschnittKarte {
  key: string;
  zeile: RasterZeile;
  /** Name der Obereinheit, unter der die Einheit steht oder aus der sie abgestellt ist. */
  unter: string | null;
}

export interface AbschnittSpalte {
  /** `ab-<id>` oder `ab-ohne`. */
  key: string;
  abschnittId: number | null;
  name: string;
  lagezustand: AbschnittLagezustand | null;
  karten: AbschnittKarte[];
  /** Einheiten der Spalte; „Ohne Einheit“ zählt nicht. */
  einheiten: number;
  /** Stärke der Spalte über ihre obersten Karten (Untereinheiten stecken in der Obereinheit). */
  kraefte: StaerkeSumme | null;
  /** Eigene Fahrzeuge aller Karten der Spalte. */
  fahrzeuge: number;
}

export interface AbschnittQuelle {
  id: number;
  name: string;
  sortier: number;
  lagezustand?: AbschnittLagezustand | null;
}

export const OHNE_ABSCHNITT = 'Ohne Abschnitt';

function plus(a: StaerkeSumme | null, b: StaerkeSumme | null): StaerkeSumme | null {
  if (!b) return a;
  if (!a) return { ...b };
  return {
    fuehrer: a.fuehrer + b.fuehrer,
    unterfuehrer: a.unterfuehrer + b.unterfuehrer,
    mannschaft: a.mannschaft + b.mannschaft,
    gesamt: a.gesamt + b.gesamt,
  };
}

/**
 * Verteilt die Listenzeilen auf Abschnittsspalten in der Reihenfolge der Abschnittsliste; Einheiten
 * ohne wirksamen Abschnitt und „Ohne Einheit“ stehen in „Ohne Abschnitt“ am Ende. Eine Spalte ohne
 * Karte steht nur mit `leereZeigen` da (ungefiltert sagt ein leerer Abschnitt etwas, gefiltert
 * nicht); „Ohne Abschnitt“ nur mit Karte.
 */
export function abschnittSpalten(
  liste: readonly ListenZeile[],
  abschnitte: readonly AbschnittQuelle[],
  abschnittVon: (einheitId: number) => number | null,
  leereZeigen: boolean,
): AbschnittSpalte[] {
  const geordnet = [...abschnitte].sort((a, b) => a.sortier - b.sortier || a.id - b.id);
  const bekannt = new Set(geordnet.map((a) => a.id));
  const karten = new Map<number | null, { karte: AbschnittKarte; wurzel: boolean }[]>();

  // Obereinheit je Tiefe, in Baumfolge der Liste.
  const pfad: { key: string; name: string; spalte: number | null }[] = [];
  for (const l of liste) {
    pfad.length = l.tiefe;
    const ober = l.tiefe > 0 ? pfad[l.tiefe - 1] : undefined;
    const roh = l.zeile.einheitId != null ? abschnittVon(l.zeile.einheitId) : null;
    const spalte = roh != null && bekannt.has(roh) ? roh : null;
    const eintrag = {
      karte: { key: l.key, zeile: l.zeile, unter: ober?.name ?? l.zeile.abgestelltAus },
      wurzel: !ober || ober.spalte !== spalte,
    };
    karten.set(spalte, [...(karten.get(spalte) ?? []), eintrag]);
    pfad.push({ key: l.key, name: l.zeile.bezeichnung, spalte });
  }

  const spalteAus = (
    abschnittId: number | null,
    name: string,
    lagezustand: AbschnittLagezustand | null,
  ): AbschnittSpalte => {
    const eintraege = karten.get(abschnittId) ?? [];
    return {
      key: abschnittId == null ? 'ab-ohne' : `ab-${abschnittId}`,
      abschnittId,
      name,
      lagezustand,
      karten: eintraege.map((e) => e.karte),
      einheiten: eintraege.filter((e) => e.karte.zeile.einheitId != null).length,
      kraefte: eintraege
        .filter((e) => e.wurzel)
        .reduce<StaerkeSumme | null>((s, e) => plus(s, e.karte.zeile.staerke), null),
      fahrzeuge: eintraege.reduce(
        (n, e) => n + (e.karte.zeile.children ?? []).filter((k) => k.art === 'fahrzeug').length,
        0,
      ),
    };
  };

  const spalten = geordnet.map((a) => spalteAus(a.id, a.name, a.lagezustand ?? null));
  const ohne = spalteAus(null, OHNE_ABSCHNITT, null);
  return [...spalten.filter((s) => leereZeigen || s.karten.length > 0), ohne].filter(
    (s) => s.abschnittId != null || s.karten.length > 0,
  );
}

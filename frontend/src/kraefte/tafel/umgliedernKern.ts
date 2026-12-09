import type { Platzierung } from '../../api/einsatzPersonal';
import type { Einheit, EinsatzFahrzeug, EinsatzPersonal, Einsatzabschnitt } from '../../api/types';
import {
  buildEinheitOptions,
  filterAktive,
  groupEinheitOptions,
  type EinheitOption,
} from '../kraeftebaumKern';
import { funkrufKurz } from '../meldebild/einheitenliste';
import type { RasterZeile } from '../meldebildRaster';

/**
 * Umgliedern auf der Kräfte-Tafel (LLH-2541, Entwurf
 * `docs/superpowers/specs/2026-12-09-jcfdl3w5-kraefte-umgliedern-design.md`): ein Schritt ist das,
 * was Ziehen oder Menü auslöst und die Quittung zurücknimmt. Rein; Hook und Seite reichen die
 * Listen herein.
 */
export type Schritt =
  | { art: 'person'; epId: number; name: string; von: Platzierung; nach: Platzierung }
  | { art: 'abschnitt'; eid: number; name: string; von: number | null; nach: number | null }
  | { art: 'unterstellen'; eid: number; name: string; von: number | null; nach: number | null };

/** Namen für Quittung und Ziele; Unbekanntes fällt auf „Einheit 12“ usw. zurück. */
export interface Namen {
  einheit(id: number): string;
  /** Der Funkrufname, wie er am Fahrzeug steht. */
  fahrzeug(id: number): string;
  abschnitt(id: number): string;
}

export function namenAus(
  einheiten: readonly Pick<Einheit, 'id' | 'name'>[],
  fahrzeuge: readonly Pick<EinsatzFahrzeug, 'id' | 'funkrufname'>[],
  abschnitte: readonly Pick<Einsatzabschnitt, 'id' | 'name'>[],
): Namen {
  const e = new Map(einheiten.map((x) => [x.id, x.name]));
  const f = new Map(fahrzeuge.map((x) => [x.id, x.funkrufname]));
  const a = new Map(abschnitte.map((x) => [x.id, x.name]));
  return {
    einheit: (id) => e.get(id) ?? `Einheit ${id}`,
    fahrzeug: (id) => f.get(id) ?? `Fahrzeug ${id}`,
    abschnitt: (id) => a.get(id) ?? `Abschnitt ${id}`,
  };
}

export function gegenschritt(s: Schritt): Schritt {
  return { ...s, von: s.nach, nach: s.von } as Schritt;
}

export function istWirksam(s: Schritt): boolean {
  if (s.art === 'person') {
    return s.von.unit_id !== s.nach.unit_id || s.von.vehicle_id !== s.nach.vehicle_id;
  }
  return s.von !== s.nach;
}

/** „Tim Exempel → Betreuungsgruppe (19-1)“, „Betreuungsgruppe → Ohne Abschnitt“ … */
export function quittungText(s: Schritt, namen: Namen): string {
  return `${s.name} → ${zielText(s, namen)}`;
}

/** Wo eine Person steht: „Betreuungsgruppe (19-1)“, „Nicht eingeteilt“. */
export function platzText(p: Platzierung, namen: Namen): string {
  if (p.unit_id == null) return 'Nicht eingeteilt';
  const einheit = namen.einheit(p.unit_id);
  return p.vehicle_id == null
    ? einheit
    : `${einheit} (${funkrufKurz(namen.fahrzeug(p.vehicle_id))})`;
}

function zielText(s: Schritt, namen: Namen): string {
  switch (s.art) {
    case 'person':
      return platzText(s.nach, namen);
    case 'abschnitt':
      return s.nach == null ? 'Ohne Abschnitt' : namen.abschnitt(s.nach);
    case 'unterstellen':
      return s.nach == null ? 'Keiner Einheit unterstellt' : `unter ${namen.einheit(s.nach)}`;
  }
}

/** Ein Ziel der Wahl „In Einheit …“: die Einheit ohne Fahrzeug oder eines ihrer Fahrzeuge. */
export interface PersonZiel {
  key: string;
  einheitId: number;
  fahrzeugId: number | null;
  einheit: string;
  /** Funkrufkurz des Fahrzeugs; `null` für „ohne Fahrzeug“. */
  fahrzeug: string | null;
  /** Tiefe der Einheit im Baum (0 = Wurzel). */
  tiefe: number;
}

export interface ZielGruppe {
  /** Abschnitt bzw. „ohne Abschnitt“; `null`, wenn keine Einheit einen Abschnitt trägt. */
  titel: string | null;
  ziele: PersonZiel[];
}

/**
 * Ziele für eine Person in der Baumfolge der Kräfte (`buildEinheitOptions`, eine Baumlogik),
 * nach Abschnitt gruppiert: je aktive Einheit „ohne Fahrzeug“ und ihre aktiven Fahrzeuge. Der
 * eigene Platz fehlt; ohne Schreibrecht Fahrzeuge (`mitFahrzeugen`) gibt es keine Fahrzeugziele.
 */
export function personZiele(
  einheiten: readonly Einheit[],
  fahrzeuge: readonly EinsatzFahrzeug[],
  abschnitte: readonly Einsatzabschnitt[],
  aktuell: Platzierung,
  mitFahrzeugen = true,
): ZielGruppe[] {
  const fahrzeugeJe = new Map<number, EinsatzFahrzeug[]>();
  for (const f of filterAktive(fahrzeuge)) {
    if (f.einheit_id == null) continue;
    fahrzeugeJe.set(f.einheit_id, [...(fahrzeugeJe.get(f.einheit_id) ?? []), f]);
  }
  const abschnittName = new Map(abschnitte.map((a) => [a.id, a.name]));
  const zieleVon = (o: EinheitOption): PersonZiel[] => {
    const ziele: PersonZiel[] = [
      {
        key: `eh-${o.id}`,
        einheitId: o.id,
        fahrzeugId: null,
        einheit: o.name,
        fahrzeug: null,
        tiefe: o.tiefe,
      },
    ];
    if (mitFahrzeugen) {
      for (const f of fahrzeugeJe.get(o.id) ?? []) {
        ziele.push({
          key: `ef-${f.id}`,
          einheitId: o.id,
          fahrzeugId: f.id,
          einheit: o.name,
          fahrzeug: funkrufKurz(f.funkrufname),
          tiefe: o.tiefe,
        });
      }
    }
    return ziele.filter(
      (z) => z.einheitId !== aktuell.unit_id || z.fahrzeugId !== aktuell.vehicle_id,
    );
  };
  const optionen = buildEinheitOptions(einheiten, abschnitte);
  const gruppen = groupEinheitOptions(optionen);
  if (gruppen.length === 0) return [{ titel: null, ziele: optionen.flatMap(zieleVon) }];
  return gruppen
    .map((g) => ({
      titel:
        g.schluessel === 'ohne' ? g.titel : (abschnittName.get(Number(g.schluessel)) ?? g.titel),
      ziele: g.optionen.flatMap(zieleVon),
    }))
    .filter((g) => g.ziele.length > 0);
}

/** Wählbare Obereinheiten: aktive Einheiten ohne `eid` selbst und ohne seine Nachfahren. */
export function unterstellZiele(
  einheiten: readonly Einheit[],
  abschnitte: readonly Einsatzabschnitt[],
  eid: number,
): EinheitOption[] {
  const kinderJe = new Map<number, number[]>();
  for (const e of einheiten) {
    if (e.ueber_einheit_id == null) continue;
    kinderJe.set(e.ueber_einheit_id, [...(kinderJe.get(e.ueber_einheit_id) ?? []), e.id]);
  }
  const aus = new Set<number>();
  const sammle = (id: number) => {
    if (aus.has(id)) return;
    aus.add(id);
    for (const k of kinderJe.get(id) ?? []) sammle(k);
  };
  sammle(eid);
  return buildEinheitOptions(einheiten, abschnitte).filter((o) => !aus.has(o.id));
}

/** Die Personenliste mit dem Schritt angewandt (optimistische Anzeige). */
export function wendePersonAn(personal: readonly EinsatzPersonal[], s: Schritt): EinsatzPersonal[] {
  if (s.art !== 'person') return [...personal];
  return personal.map((p) =>
    p.id === s.epId ? { ...p, einheit_id: s.nach.unit_id, fahrzeug_id: s.nach.vehicle_id } : p,
  );
}

/** Die Einheitenliste mit dem Schritt angewandt (optimistische Anzeige). */
export function wendeEinheitAn(einheiten: readonly Einheit[], s: Schritt, namen: Namen): Einheit[] {
  if (s.art === 'person') return [...einheiten];
  return einheiten.map((e) => {
    if (e.id !== s.eid) return e;
    return s.art === 'abschnitt'
      ? {
          ...e,
          abschnitt_id: s.nach,
          abschnitt_name: s.nach == null ? null : namen.abschnitt(s.nach),
        }
      : { ...e, ueber_einheit_id: s.nach };
  });
}

const VIELE_FAHRZEUGE = 3;

/**
 * Die Folge des Auflösens für die Rückfrage: „3 Personen und 19-1 werden frei, 1 Untereinheit
 * rückt eine Ebene hoch.“ Gezählt wird, was auf der Karte der Einheit selbst steht (Personen auch
 * auf ihren Fahrzeugen), nicht in ihren Untereinheiten; die Untereinheiten zählt der Aufrufer aus
 * der Einheitenliste, weil abgestellte nicht in der Karte stecken.
 */
export function aufloesenFolge(karte: RasterZeile, untereinheiten: number): string {
  let personen = 0;
  let material = 0;
  const fahrzeuge: string[] = [];
  const zaehle = (z: RasterZeile) => {
    if (z.art === 'einheit') return;
    if (z.art === 'person') personen += 1;
    else if (z.art === 'material') material += 1;
    else if (z.art === 'fahrzeug') fahrzeuge.push(funkrufKurz(z.bezeichnung));
    (z.children ?? []).forEach(zaehle);
  };
  (karte.children ?? []).forEach(zaehle);

  const frei: string[] = [];
  if (personen > 0) frei.push(personen === 1 ? '1 Person' : `${personen} Personen`);
  if (fahrzeuge.length > VIELE_FAHRZEUGE) frei.push(`${fahrzeuge.length} Fahrzeuge`);
  else frei.push(...fahrzeuge);
  if (material > 0) frei.push(`${material} Materialposten`);

  const saetze: string[] = [];
  if (frei.length > 0) saetze.push(`${aufzaehlung(frei)} werden frei`);
  if (untereinheiten > 0) {
    saetze.push(
      untereinheiten === 1
        ? '1 Untereinheit rückt eine Ebene hoch'
        : `${untereinheiten} Untereinheiten rücken eine Ebene hoch`,
    );
  }
  if (saetze.length === 0) return 'Die Einheit ist leer.';
  const text = saetze.join(', ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

function aufzaehlung(teile: readonly string[]): string {
  if (teile.length <= 1) return teile.join('');
  return `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}`;
}

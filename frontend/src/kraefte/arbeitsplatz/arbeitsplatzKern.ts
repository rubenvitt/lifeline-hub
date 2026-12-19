import type { EinsatzPersonal, QualiSollEintrag } from '../../api/types';
import type { StaerkeSumme } from '../kraeftebild';
import type { Hinweis, HinweisArt } from '../meldebild/hinweise';
import { istPause, type RasterZeile } from '../meldebildRaster';
import { offeneAnforderungen, type Einschluesse } from '../qualiDeckung';
import { OHNE_ABSCHNITT, type Tafel } from '../tafel/tafelKern';

/**
 * Kerne des Arbeitsplatzes einer Einheit (LLH-2542, Entwurf LLH-2294, Abschnitt „Arbeitsplatz einer
 * Einheit“, `docs/superpowers/specs/2026-12-08-zdjft09h-kraefte-einheiten-personal-design.md`).
 * Rein: die Seite reicht Tafel, Hinweise, Personen und Qualifikationen herein.
 */

/** Ton eines Eintrags der Gliederung: die Rolle des schwersten Hinweises. */
export type GliederungTon = 'alarm' | 'achtung' | null;

export interface GliederungEinheit {
  art: 'einheit';
  /** Schlüssel der Rasterzeile (`eh-<id>`). */
  key: string;
  einheitId: number;
  name: string;
  /** 0 für die Karte der Tafel, ab 1 für Untereinheiten in ihr. */
  tiefe: number;
  /** Personen der Einheit samt Untereinheiten (Σ der Stärke); `null` ohne Personalliste. */
  zahl: number | null;
  ton: GliederungTon;
  /** Kurzes Wort zum Hinweis („Ausfall“, „überfällig“); `null` ohne Hinweis. */
  wort: string | null;
  /** Alle Hinweise als Satz, für `title` und Vorleser. */
  hinweise: string | null;
}

export interface GliederungUnterabschnitt {
  art: 'unterabschnitt';
  key: string;
  name: string;
}

export type GliederungEintrag = GliederungEinheit | GliederungUnterabschnitt;

export interface GliederungGruppe {
  /** `sp-<id>` bzw. `sp-ohne`, wie die Spalte der Tafel. */
  key: string;
  titel: string;
  staerke: StaerkeSumme | null;
  eintraege: GliederungEintrag[];
}

/** Das kurze Wort je Hinweisart: die Gliederung ist schmal, der ganze Satz steht im `title`. */
const KURZWORT: Record<HinweisArt, string> = {
  ausfall_fahrzeug: 'Ausfall',
  ausfall_person: 'Ausfall',
  rueckmeldung_ueberfaellig: 'Rückmeldung überfällig',
  rueckmeldung_keine: 'ohne Rückmeldung',
  dienst_zu_lang: 'Dienst zu lang',
  ruhe_zu_kurz: 'Ruhe zu kurz',
  material: 'Material',
};

/** Wort und Ton einer Einheit aus ihren Hinweisen; „neu“, solange sie nicht übernommen ist. */
export function hinweisWort(
  hinweise: readonly Hinweis[],
  nichtUebernommen = false,
): { ton: GliederungTon; wort: string | null; satz: string | null } {
  const alarm = hinweise.find((h) => h.rolle === 'alarm');
  const erster = alarm ?? hinweise[0];
  const satz = hinweise.length > 0 ? hinweise.map((h) => h.text).join(' · ') : null;
  if (erster) {
    const mehr = hinweise.length > 1 ? ` +${hinweise.length - 1}` : '';
    return { ton: alarm ? 'alarm' : 'achtung', wort: `${KURZWORT[erster.art]}${mehr}`, satz };
  }
  if (nichtUebernommen) return { ton: 'achtung', wort: 'neu', satz: 'Noch nicht übernommen' };
  return { ton: null, wort: null, satz: null };
}

function einheitEintraege(
  z: RasterZeile,
  tiefe: number,
  hinweise: ReadonlyMap<string, readonly Hinweis[]>,
  personalBekannt: boolean,
): GliederungEinheit[] {
  if (z.einheitId == null) return [];
  const h = hinweisWort(hinweise.get(z.key) ?? [], z.isNichtUebernommen);
  const selbst: GliederungEinheit = {
    art: 'einheit',
    key: z.key,
    einheitId: z.einheitId,
    name: z.bezeichnung,
    tiefe,
    zahl: personalBekannt ? (z.staerke?.gesamt ?? 0) : null,
    ton: h.ton,
    wort: h.wort,
    hinweise: h.satz,
  };
  const unter = (z.children ?? [])
    .filter((k) => k.art === 'einheit')
    .flatMap((k) => einheitEintraege(k, tiefe + 1, hinweise, personalBekannt));
  return [selbst, ...unter];
}

/**
 * Die Gliederung links in der Reihenfolge der Tafel (`baueTafel`): „Ohne Abschnitt“ vorn und nur
 * mit Einheiten, dann je Abschnitt eine Gruppe, Unterabschnitte als Zwischenkopf, Untereinheiten
 * eingerückt unter ihrer Karte. Personen ohne Einheit und Erwartetes zeigt der Arbeitsplatz
 * anderswo (Personen rechts, „Erwartet“ unter der Gliederung).
 */
export function baueGliederung(
  tafel: Tafel,
  hinweise: ReadonlyMap<string, readonly Hinweis[]>,
  personalBekannt: boolean,
): GliederungGruppe[] {
  const gruppen: GliederungGruppe[] = [];
  const ohneKarten = [...tafel.ohne.nichtUebernommen, ...tafel.ohne.karten];
  if (ohneKarten.length > 0) {
    gruppen.push({
      key: 'sp-ohne',
      titel: OHNE_ABSCHNITT,
      staerke: personalBekannt
        ? ohneKarten.reduce<StaerkeSumme | null>(
            (s, k) =>
              k.staerke
                ? {
                    fuehrer: (s?.fuehrer ?? 0) + k.staerke.fuehrer,
                    unterfuehrer: (s?.unterfuehrer ?? 0) + k.staerke.unterfuehrer,
                    mannschaft: (s?.mannschaft ?? 0) + k.staerke.mannschaft,
                    gesamt: (s?.gesamt ?? 0) + k.staerke.gesamt,
                  }
                : s,
            null,
          )
        : null,
      eintraege: ohneKarten.flatMap((k) => einheitEintraege(k, 0, hinweise, personalBekannt)),
    });
  }
  for (const sp of tafel.spalten) {
    const eintraege: GliederungEintrag[] = [];
    for (const g of sp.gruppen) {
      if (g.tiefe > 0) eintraege.push({ art: 'unterabschnitt', key: g.key, name: g.name });
      for (const k of g.karten)
        eintraege.push(...einheitEintraege(k, 0, hinweise, personalBekannt));
    }
    gruppen.push({
      key: sp.key,
      titel: sp.name,
      staerke: personalBekannt ? sp.staerke : null,
      eintraege,
    });
  }
  return gruppen;
}

/* ── Personen rechts ─────────────────────────────────────────────────────────────────────── */

/** Filter der Personenliste: Frei (Vorgabe), Alle, Pause oder eine Qualifikation (`q:<label>`). */
export type PersonenFilter = 'frei' | 'alle' | 'pause' | `q:${string}`;

export interface PoolPerson {
  id: number;
  name: string;
  /** Qualifikationen aus dem Stamm (Bezeichnungen); leer ohne Stamm oder ad hoc. */
  quali: readonly string[];
  funktion: string | null;
  /** Einheit, in der die Person steht; `null` frei. */
  einheitId: number | null;
  einheitName: string | null;
  statusLabel: string | null;
  frei: boolean;
  pause: boolean;
  ausgefallen: boolean;
}

export interface PoolChip {
  filter: PersonenFilter;
  label: string;
  zahl: number;
}

export interface PersonenPool {
  chips: PoolChip[];
  /** Freie Personen im Filter, mit Hauptknopf „→ <Einheit>“. */
  frei: PoolPerson[];
  /** Nicht freie Personen im Filter: in anderen Einheiten oder nicht verfügbar. */
  eingeteilt: PoolPerson[];
  /** Personen der geöffneten Einheit im Filter: nur ihre Zahl („+ 5 in …“). */
  hier: number;
}

export interface PoolEingabe {
  personal: readonly EinsatzPersonal[];
  einheitId: number;
  /** Name je Einheit, für „Sanitätszug · ZF“. */
  einheitName: (id: number) => string | null;
  /** Qualifikationen je Stamm-Person (`personal_id`). */
  qualiJePerson: ReadonlyMap<number, readonly string[]>;
  /** Status, die „Pause“ bedeuten (`PersonalStatus.pause`). */
  pauseStatusIds: ReadonlySet<number>;
  filter: PersonenFilter;
  suche: string;
}

/** Höchstens so viele Qualifikationen stehen als eigener Filter (die häufigsten). */
export const QUALI_CHIPS_MAX = 4;

/** Frei wie in der Fragezeile (`fragen.ts`): ohne Einheit und nicht „nicht verfügbar“. */
export function istFreiePerson(p: EinsatzPersonal): boolean {
  return p.einheit_id == null && p.status_kategorie !== 'nicht_verfuegbar';
}

function normal(s: string): string {
  return s.toLocaleLowerCase('de').normalize('NFD').replace(/\p{M}/gu, '');
}

function passtFilter(p: PoolPerson, f: PersonenFilter): boolean {
  if (f === 'alle') return true;
  if (f === 'frei') return p.frei;
  if (f === 'pause') return p.pause;
  return p.quali.includes(f.slice(2));
}

/**
 * Die Personenliste rechts: Zahlen je Filter über alle Personen (die Suche ändert sie nicht, damit
 * die Leiste beim Tippen nicht springt), dann Filter und Suche. Frei zuerst; die Personen der
 * geöffneten Einheit stehen schon in der Mitte und zählen hier nur.
 */
export function bauePersonenPool(e: PoolEingabe): PersonenPool {
  const alle: PoolPerson[] = e.personal.map((p) => ({
    id: p.id,
    name: p.name,
    quali: p.personal_id != null ? (e.qualiJePerson.get(p.personal_id) ?? []) : [],
    funktion: p.einsatzfunktion ?? p.funktion ?? null,
    einheitId: p.einheit_id ?? null,
    einheitName: p.einheit_id != null ? e.einheitName(p.einheit_id) : null,
    statusLabel: p.status_label ?? null,
    frei: istFreiePerson(p),
    pause: p.status_id != null && e.pauseStatusIds.has(p.status_id),
    ausgefallen: p.status_kategorie === 'nicht_verfuegbar' && !istPause(p),
  }));

  const haeufig = new Map<string, number>();
  for (const p of alle) for (const q of p.quali) haeufig.set(q, (haeufig.get(q) ?? 0) + 1);
  const qualiChips = [...haeufig.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
    .slice(0, QUALI_CHIPS_MAX)
    .map(([label, zahl]) => ({ filter: `q:${label}` as const, label, zahl }));
  const pausen = alle.filter((p) => p.pause).length;
  const chips: PoolChip[] = [
    { filter: 'frei', label: 'Frei', zahl: alle.filter((p) => p.frei).length },
    { filter: 'alle', label: 'Alle', zahl: alle.length },
    ...qualiChips,
    ...(e.pauseStatusIds.size > 0
      ? [{ filter: 'pause' as const, label: 'Pause', zahl: pausen }]
      : []),
  ];

  const suche = normal(e.suche.trim());
  const passt = (p: PoolPerson) =>
    passtFilter(p, e.filter) &&
    (suche === '' || [p.name, p.funktion ?? '', ...p.quali].some((t) => normal(t).includes(suche)));
  const ordne = (a: PoolPerson, b: PoolPerson) => a.name.localeCompare(b.name, 'de');
  const treffer = alle.filter(passt);
  return {
    chips,
    frei: treffer.filter((p) => p.frei).sort(ordne),
    eingeteilt: treffer
      .filter((p) => !p.frei && p.einheitId !== e.einheitId)
      .sort(
        (a, b) => (a.einheitName ?? '').localeCompare(b.einheitName ?? '', 'de') || ordne(a, b),
      ),
    hier: treffer.filter((p) => p.einheitId === e.einheitId).length,
  };
}

/* ── Qualifikation der Einheit ───────────────────────────────────────────────────────────── */

export interface QualiZahl {
  label: string;
  /** Mit Soll: die gedeckten Plätze (höchstens das Soll); ohne Soll: die Träger. */
  ist: number;
  /** Gefordert laut Soll; `null` ohne Soll für diese Qualifikation. */
  soll: number | null;
  /** Das Soll ist nicht gedeckt (Deckungsregel, `offeneAnforderungen`). */
  fehlt: boolean;
}

/**
 * Die Einheiten, deren Personen für das Qualifikationssoll einer Einheit zählen (LLH-2548): sie
 * selbst und alle unterstellten, wie die kumulierte Stärke (`ist_kumuliert`). Eine aufgelöste
 * Untereinheit zählt nicht, und mit ihr nichts darunter. Ein Kreis im Bestand bricht die Suche
 * nicht.
 */
export function qualiEinheiten(
  einheitId: number,
  einheiten: readonly {
    id: number;
    ueber_einheit_id?: number | null;
    aufgeloest_at?: string | null;
  }[],
): Set<number> {
  const kinder = new Map<number, number[]>();
  for (const e of einheiten) {
    if (e.ueber_einheit_id == null || e.aufgeloest_at) continue;
    kinder.set(e.ueber_einheit_id, [...(kinder.get(e.ueber_einheit_id) ?? []), e.id]);
  }
  const ergebnis = new Set<number>();
  const stapel = [einheitId];
  while (stapel.length > 0) {
    const id = stapel.pop()!;
    if (ergebnis.has(id)) continue;
    ergebnis.add(id);
    stapel.push(...(kinder.get(id) ?? []));
  }
  return ergebnis;
}

/**
 * Die Zeile „Qualifikation“ (Besatzung) und die Deckung in den Kopfdaten: wo die Einheit ein Soll
 * hat, je Forderung die gedeckten Plätze gegen das Soll nach der Regel aus `qualiDeckung.ts` (ein
 * Notfallsanitäter deckt einen geforderten Rettungssanitäter, jede Person höchstens einen Platz),
 * so passt die Zahl immer zum „fehlt“ (LLH-2548). Die übrigen Qualifikationen ohne Soll zählen
 * ihre Träger. Soll zuerst in seiner Folge, dann die übrigen nach Häufigkeit.
 */
export function baueQualiZeile(
  personen: readonly { quali: readonly { id: number; label: string }[] }[],
  soll: readonly QualiSollEintrag[] | null | undefined,
  katalog: Einschluesse,
): QualiZahl[] {
  const istJe = new Map<string, number>();
  for (const p of personen) {
    for (const q of p.quali) istJe.set(q.label, (istJe.get(q.label) ?? 0) + 1);
  }
  const offen = new Map(
    offeneAnforderungen(
      katalog,
      (soll ?? []).map((s) => ({ qualifikation_id: s.qualifikation_id, anzahl: s.anzahl })),
      personen.map((p) => p.quali.map((q) => q.id)),
    ).map((o) => [o.qualifikation_id, o.fehlen]),
  );
  const mitSoll: QualiZahl[] = (soll ?? []).map((s) => {
    const fehlen = offen.get(s.qualifikation_id) ?? 0;
    return { label: s.label, ist: s.anzahl - fehlen, soll: s.anzahl, fehlt: fehlen > 0 };
  });
  const gesehen = new Set(mitSoll.map((q) => q.label));
  const uebrige: QualiZahl[] = [...istJe.entries()]
    .filter(([label]) => !gesehen.has(label))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
    .map(([label, ist]) => ({ label, ist, soll: null, fehlt: false }));
  return [...mitSoll, ...uebrige];
}

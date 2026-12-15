import type { Einsatzabschnitt } from '../api/types';
import type { NetzLuecken } from './fernmeldeskizze';
import type { FunkplanLuecken } from './funkplan';
import type { KanalQuellen, Luecke, Verbindung } from './luecken';

/**
 * Ausschnitt der Pläne des Fernmeldewesens (LLH-2603, Entwurf LLH-2309, Freigabe Ruben
 * 15.12.2026): Gesamt oder ein Abschnitt. Ein Abschnitt umfasst sich, seine Unterabschnitte, alle
 * Einheiten darin, die eigene Führungsstelle, die externen Stellen (sie hängen an der
 * Führungsstelle) und alle Sprechgruppen dieser Stellen; Komponenten der Skizze nur, wenn sie eine
 * dieser Sprechgruppen tragen.
 *
 * Eine Regel für Schirm und Fassung (LLH-2604): rein, ohne Hooks, über die Netzquellen. Die
 * Kennung ist `ab-<id>` wie der Elementschlüssel der Skizze; `null` heißt Gesamt.
 *
 * Am Schirm zeigt ein Ausschnitt nur, was er umfasst: Organigramm und Funkplan blenden den Rest
 * aus, in der Skizze tritt der Rest zurück, und der Lückenzähler zählt nur im Ausschnitt
 * ({@link lueckenImAusschnitt}).
 */
export interface Ausschnitt {
  /** `ab-<id>`. */
  kennung: string;
  abschnittId: number;
  abschnitte: ReadonlySet<number>;
  einheiten: ReadonlySet<number>;
  sprechgruppen: ReadonlySet<number>;
  /** Elementschlüssel wie in `fernmeldeskizze.ts`: `fs`, `ab-`, `eh-`, `ks-`, `ko-`, `sg-`. */
  elemente: ReadonlySet<string>;
}

const KENNUNG = /^ab-(\d+)$/;

/** Die Abschnitts-ID einer Kennung `ab-<id>`, sonst `null` (Gesamt). */
export function ausschnittAbschnittId(kennung: string | null | undefined): number | null {
  const m = kennung ? KENNUNG.exec(kennung) : null;
  return m ? Number(m[1]) : null;
}

export function ausschnittKennung(abschnittId: number): string {
  return `ab-${abschnittId}`;
}

/**
 * Der Ausschnitt zu einer Kennung. `null` heißt Gesamt: ohne Kennung, wenn die Abschnitte nicht
 * geladen sind (ohne sie wäre jede Grenze geraten) oder wenn es den Abschnitt nicht mehr gibt.
 */
export function bildeAusschnitt(
  q: Pick<KanalQuellen, 'abschnitte' | 'einheiten' | 'fuehrungsstelle' | 'stellen' | 'skizze'>,
  kennung: string | null | undefined,
): Ausschnitt | null {
  const id = ausschnittAbschnittId(kennung);
  if (id == null || q.abschnitte.zustand !== 'daten') return null;
  const alle = q.abschnitte.daten;
  if (!alle.some((a) => a.id === id)) return null;

  const abschnitte = new Set<number>([id]);
  // Unterabschnitte in beliebiger Tiefe; die Schleife endet, weil die Menge nur wächst.
  for (let neu = true; neu;) {
    neu = false;
    for (const a of alle) {
      if (
        !abschnitte.has(a.id) &&
        a.ueber_abschnitt_id != null &&
        abschnitte.has(a.ueber_abschnitt_id)
      ) {
        abschnitte.add(a.id);
        neu = true;
      }
    }
  }
  const einheitenDaten =
    q.einheiten.zustand === 'daten'
      ? q.einheiten.daten.filter((e) => e.abschnitt_id != null && abschnitte.has(e.abschnitt_id))
      : [];
  const einheiten = new Set(einheitenDaten.map((e) => e.id));

  const sprechgruppen = new Set<number>();
  for (const a of alle)
    if (abschnitte.has(a.id)) for (const s of a.sprechgruppen) sprechgruppen.add(s.id);
  for (const e of einheitenDaten) for (const s of e.sprechgruppen) sprechgruppen.add(s.id);
  for (const s of q.fuehrungsstelle.daten?.sprechgruppen ?? []) sprechgruppen.add(s.id);

  const elemente = new Set<string>(['fs']);
  for (const a of abschnitte) elemente.add(`ab-${a}`);
  for (const e of einheiten) elemente.add(`eh-${e}`);
  for (const s of sprechgruppen) elemente.add(`sg-${s}`);
  if (q.stellen.zustand === 'daten') {
    for (const st of q.stellen.daten) if (st.stellenart !== 'funktion') elemente.add(`ks-${st.id}`);
  }
  for (const ko of q.skizze.daten?.komponenten ?? []) {
    if (ko.sprechgruppen.some((s) => sprechgruppen.has(s.id))) elemente.add(`ko-${ko.id}`);
  }
  return {
    kennung: ausschnittKennung(id),
    abschnittId: id,
    abschnitte,
    einheiten,
    sprechgruppen,
    elemente,
  };
}

/** Steht das Element im Ausschnitt? Ohne Ausschnitt (Gesamt) immer. */
export function imAusschnitt(ausschnitt: Ausschnitt | null, element: string): boolean {
  return ausschnitt == null || ausschnitt.elemente.has(element);
}

function nur<T>(l: Luecke<T>, trifft: (x: T) => boolean): Luecke<T> {
  return l.zustand === 'daten' ? { zustand: 'daten', treffer: l.treffer.filter(trifft) } : l;
}

/**
 * Die Lücken eines Ausschnitts, in derselben Form wie das Ganze, damit `countLuecken` sie zählt.
 * Eine Verbindung zählt bei ihrer unteren Stelle. Einsatzlokale Sprechgruppen ohne Zuordnung
 * gehören keiner Stelle und damit keinem Abschnitt; die Lücke „Leitstelle“ gehört zur
 * Führungsstelle und zählt in jedem Ausschnitt.
 */
export function lueckenImAusschnitt(
  luecken: FunkplanLuecken,
  netz: NetzLuecken,
  ausschnitt: Ausschnitt | null,
): { luecken: FunkplanLuecken; netz: NetzLuecken } {
  if (ausschnitt == null) return { luecken, netz };
  const ab = (a: Einsatzabschnitt) => ausschnitt.abschnitte.has(a.id);
  const eh = (e: { id: number }) => ausschnitt.einheiten.has(e.id);
  const unten = (v: Verbindung) =>
    v.unten.art === 'abschnitt'
      ? ausschnitt.abschnitte.has(v.unten.id)
      : ausschnitt.einheiten.has(v.unten.id);
  return {
    luecken: {
      abschnitteOhneSprechgruppe: nur(luecken.abschnitteOhneSprechgruppe, ab),
      einheitenOhneSprechgruppe: nur(luecken.einheitenOhneSprechgruppe, eh),
      einheitenOhneFunkrufname: nur(luecken.einheitenOhneFunkrufname, eh),
      einheitenOhneTelefon: nur(luecken.einheitenOhneTelefon, eh),
      verbindungenOhneGemeinsameSprechgruppe: nur(
        luecken.verbindungenOhneGemeinsameSprechgruppe,
        unten,
      ),
      lokaleSprechgruppenOhneZuordnung: nur(luecken.lokaleSprechgruppenOhneZuordnung, () => false),
    },
    netz: {
      ...netz,
      schienenMitEinemTeilnehmer: nur(netz.schienenMitEinemTeilnehmer, (s) =>
        ausschnitt.sprechgruppen.has(s.id),
      ),
    },
  };
}

export interface AusschnittOption {
  /** `null` = Gesamt. */
  wert: string | null;
  label: string;
  /** Tiefe im Baum der Abschnitte, für den Einzug in der Auswahl. */
  tiefe: number;
}

/** Die Wahl im Kopf: Gesamt, dann die Abschnitte als Baum (Folge `sortier`, dann Name). */
export function ausschnittOptionen(abschnitte: readonly Einsatzabschnitt[]): AusschnittOption[] {
  const ids = new Set(abschnitte.map((a) => a.id));
  const kinder = new Map<number | null, Einsatzabschnitt[]>();
  for (const a of abschnitte) {
    const oben =
      a.ueber_abschnitt_id != null && ids.has(a.ueber_abschnitt_id) ? a.ueber_abschnitt_id : null;
    kinder.set(oben, [...(kinder.get(oben) ?? []), a]);
  }
  const optionen: AusschnittOption[] = [{ wert: null, label: 'Gesamt', tiefe: 0 }];
  const besucht = new Set<number>();
  const geh = (oben: number | null, tiefe: number) => {
    const liste = [...(kinder.get(oben) ?? [])].sort(
      (a, b) => a.sortier - b.sortier || a.name.localeCompare(b.name, 'de'),
    );
    for (const a of liste) {
      if (besucht.has(a.id)) continue;
      besucht.add(a.id);
      const kurz = a.kurzbezeichnung?.trim();
      optionen.push({
        wert: ausschnittKennung(a.id),
        label: kurz && kurz !== a.name ? `${kurz} · ${a.name}` : a.name,
        tiefe,
      });
      geh(a.id, tiefe + 1);
    }
  };
  geh(null, 0);
  return optionen;
}

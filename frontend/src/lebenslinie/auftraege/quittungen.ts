import { ApiError, fehlerText } from '../../api/client';
import { isUngewiss } from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';

/** Wer quittieren soll: an einem Auftrag oder im Verteiler eines Befehls. */
export interface Stelle {
  id: number;
  snap_anzeige: string;
  quittiert_at?: string | null;
}

/** „Auftrag 4, Trupp 1 quittiert“, ab zweien „Auftrag 4, 3 Quittungen eingetragen“. */
export const nenntQuittiert = (
  name: string,
  stellen: readonly Pick<Stelle, 'snap_anzeige'>[],
): string =>
  stellen.length === 1
    ? `${name}, ${stellen[0].snap_anzeige} quittiert`
    : `${name}, ${stellen.length} Quittungen eingetragen`;

/** Die Taste im Fuß: trägt alle ein, die fehlen; bei einer nennt die Ablehnung, wessen. */
export const buildQuittierPunkt = (
  name: string,
  offene: readonly Stelle[],
  quittiere: (ids: readonly number[], scheitert: string) => void,
): MenuePunkt => {
  const isEiner = offene.length === 1;
  return {
    text: isEiner ? 'Quittung eintragen' : 'Alle quittieren',
    onWahl: () =>
      quittiere(
        offene.map((s) => s.id),
        `${name}${isEiner ? `, ${offene[0].snap_anzeige}` : ''} nicht quittiert`,
      ),
  };
};

/** Nicht jede Quittung ließ sich eintragen. Sagt selbst alles, ohne Satz davor. */
export class QuittungenFehlen extends ApiError {
  constructor(name: string, stellen: readonly Stelle[], fehler: ReadonlyMap<number, unknown>) {
    /** Wem je Grund die Quittung fehlt. */
    const namenJe = new Map<string, string[]>();
    for (const { id, snap_anzeige } of stellen) {
      if (!fehler.has(id)) continue;
      const grund = fehlerText(fehler.get(id));
      namenJe.set(grund, [...(namenJe.get(grund) ?? []), snap_anzeige]);
    }
    const saetze = [...namenJe].map(([grund, namen]) => `${namen.join(', ')}: ${grund}`);
    super(
      Math.max(0, ...[...fehler.values()].map((e) => (e instanceof ApiError ? e.status : 0))),
      `${name}, ${stellen.length - fehler.size} von ${stellen.length} Quittungen eingetragen. ${saetze.join('. ')}`,
    );
    this.name = 'QuittungenFehlen';
  }
}

/**
 * Trägt die Quittungen ein, eine nach der anderen. Scheitert eine, gehen die anderen trotzdem hinaus,
 * außer der Server antwortet gar nicht.
 */
export async function sendQuittungen<S extends Stelle>({
  name,
  stellen,
  send,
  fehlt,
  onGelungen,
}: {
  /** Wie das Ding heißt: „Auftrag 4“. */
  name: string;
  stellen: readonly S[];
  send: (id: number) => Promise<void>;
  /** Warum an einer Stelle keine einzutragen war, wenn der Server sie nicht mehr kennt. */
  fehlt: string;
  /** Mit allen, bei denen es gelang, auch wenn andere scheiterten. */
  onGelungen: (stellen: readonly S[]) => void;
}): Promise<void> {
  const gelungen: S[] = [];
  const fehler = new Map<number, unknown>();
  for (const stelle of stellen) {
    try {
      await send(stelle.id);
      gelungen.push(stelle);
    } catch (roh) {
      const e = roh instanceof ApiError && roh.status === 404 ? new ApiError(404, fehlt) : roh;
      if (stellen.length === 1) throw e;
      fehler.set(stelle.id, e);
      if (isUngewiss(e)) break;
    }
  }
  if (gelungen.length > 0) onGelungen(gelungen);
  const fehlen = stellen.filter((s) => !gelungen.includes(s));
  if (fehlen.length === 0) return;
  for (const { id } of fehlen)
    if (!fehler.has(id)) fehler.set(id, new ApiError(0, 'nicht mehr versucht'));
  throw new QuittungenFehlen(name, stellen, fehler);
}

/** Der Rückweg dieser Quittungen, als ein Schritt. */
export function buildQuittungWeg<T, S extends Stelle>({
  stellen,
  getStellen,
  isZuruecknehmbar,
  undo,
}: {
  stellen: readonly S[];
  getStellen: (jetzt: T) => readonly S[];
  isZuruecknehmbar: (jetzt: T, stelle: S) => boolean;
  undo: (id: number) => Promise<void>;
}) {
  // Scheitert es in der Mitte, nimmt der zweite Druck nur noch die übrigen zurück.
  const offene = new Set(stellen.map((s) => s.id));
  const alle = (jetzt: T | undefined, passt: (jetzt: T, stelle: S) => boolean) =>
    jetzt !== undefined &&
    [...offene].every((id) => {
      const stelle = getStellen(jetzt).find((s) => s.id === id);
      return stelle !== undefined && passt(jetzt, stelle);
    });
  return {
    gilt: (jetzt: T | undefined) => alle(jetzt, isZuruecknehmbar),
    davor: (jetzt: T | undefined) => alle(jetzt, (_, s) => !s.quittiert_at),
    zuruecknehmen: async () => {
      for (const id of [...offene]) {
        await undo(id);
        offene.delete(id);
      }
    },
  };
}

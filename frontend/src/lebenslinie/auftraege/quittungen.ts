import { ApiError, fehlerText } from '../../api/client';
import { isUngewiss, OhneAntwort, toOhneAntwort } from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';
import { isEbenVon, isNochGesetzt, merkeBeginn, type Gesetzt } from '../liste/gesetzt';

/** Wer quittieren soll: an einem Auftrag oder im Verteiler eines Befehls. */
export interface Stelle {
  id: number;
  snap_anzeige: string;
  quittiert_at?: string | null;
  quittiert_von_id?: number | null;
}

const toGesetzt = (s: Stelle): Gesetzt => ({
  at: s.quittiert_at,
  von: s.quittiert_von_id ?? null,
});

/** „Auftrag 4, Trupp 1 quittiert“, ab zweien „Auftrag 4, 3 Quittungen eingetragen“. */
export const nenntQuittiert = (
  name: string,
  stellen: readonly Pick<Stelle, 'snap_anzeige'>[],
): string =>
  stellen.length === 1
    ? `${name}, ${stellen[0].snap_anzeige} quittiert`
    : `${name}, ${stellen.length} Quittungen eingetragen`;

/** „quittiert: Trupp 1 1059, Trupp 2 1101“. */
const nenntFremde = (stellen: readonly Stelle[], zeit: (utc: string) => string): string =>
  `quittiert: ${stellen.map((s) => `${s.snap_anzeige} ${zeit(s.quittiert_at!)}`).join(', ')}`;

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
 * außer der Server antwortet gar nicht. Was inzwischen jemand anders eintrug, ist weder gelungen noch
 * gescheitert: Es steht mit seiner Zeit da und gehört nicht zum Rückweg.
 */
export async function sendQuittungen<S extends Stelle>({
  name,
  stellen,
  person,
  send,
  fehlt,
  zeit,
  onGelungen,
  onNurInzwischen,
}: {
  /** Wie das Ding heißt: „Auftrag 4“. */
  name: string;
  stellen: readonly S[];
  /** Wer gerade drückt. */
  person: number | undefined;
  /** Liefert alle Stellen, wie sie danach am Server stehen. */
  send: (id: number) => Promise<readonly S[]>;
  /** Warum an einer Stelle keine einzutragen war, wenn der Server sie nicht mehr kennt. */
  fehlt: string;
  zeit: (utc: string) => string;
  /** Mit allen, bei denen es gelang, auch wenn andere scheiterten; `inzwischen` nennt die der anderen. */
  onGelungen: (stellen: readonly S[], inzwischen: string | undefined) => void;
  /** Gelungen ist keine, aber wenigstens eine trug inzwischen jemand anders ein. */
  onNurInzwischen: (text: string) => void;
}): Promise<void> {
  const eigene: S[] = [];
  const fremde: S[] = [];
  const fehler = new Map<number, unknown>();
  const beginn = merkeBeginn();
  for (const { id } of stellen) {
    try {
      const danach = (await send(id)).find((s) => s.id === id);
      if (!danach) throw new ApiError(404, fehlt);
      (isEbenVon(toGesetzt(danach), person, beginn) ? eigene : fremde).push(danach);
    } catch (roh) {
      const e = roh instanceof ApiError && roh.status === 404 ? new ApiError(404, fehlt) : roh;
      if (stellen.length === 1) throw e;
      fehler.set(id, e);
      if (isUngewiss(e)) break;
    }
  }
  const fremd = fremde.length > 0 && nenntFremde(fremde, zeit);
  if (eigene.length > 0) onGelungen(eigene, fremd ? `Inzwischen ${fremd}` : undefined);
  else if (stellen.length === 1)
    onNurInzwischen(
      `${name}, ${fremde[0].snap_anzeige} inzwischen quittiert, ${zeit(fremde[0].quittiert_at!)}`,
    );
  else if (fremd) onNurInzwischen(`${name}, inzwischen ${fremd}`);
  const meine = stellen.filter((s) => !fremde.some((f) => f.id === s.id));
  const fehlen = meine.filter((s) => !eigene.some((g) => g.id === s.id));
  if (fehlen.length === 0) return;
  for (const { id } of fehlen)
    if (!fehler.has(id)) fehler.set(id, new ApiError(0, 'nicht mehr versucht'));
  throw new QuittungenFehlen(name, meine, fehler);
}

interface Ruecknahme {
  /** Wer wieder ohne Quittung dasteht. */
  zurueck: readonly string[];
  /** Wo es nicht ging, und warum. */
  nicht: readonly string[];
  /** Darauf kam keine Antwort; danach ging nichts mehr hinaus. */
  ungewiss?: string;
  nichtVersucht: readonly string[];
}
const nenntRuecknahme = ({ zurueck, nicht, ungewiss, nichtVersucht }: Ruecknahme): string =>
  (
    [
      // Womit der Satz beginnt, steht schon davor (`ruecknahmeFehler`).
      ['', ungewiss ? [ungewiss] : nicht],
      ['Nicht zurückgenommen: ', ungewiss ? nicht : []],
      ['Nicht mehr versucht: ', nichtVersucht],
      ['Zurückgenommen: ', zurueck],
    ] as const
  )
    .filter(([, namen]) => namen.length > 0)
    .map(([was, namen]) => `${was}${namen.join(', ')}`)
    .join('. ');

/** Bei einem von mehreren kam keine Antwort. */
class RuecknahmeUngewiss extends OhneAntwort {
  constructor(text: string) {
    super();
    this.message = text;
  }
}

/** Der Rückweg dieser Quittungen, als ein Schritt. `stellen`, wie sie nach dem Eintragen dastanden. */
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
  // Scheitert es bei einigen, nimmt der zweite Druck nur noch die übrigen zurück.
  const offene = new Map(stellen.map((s) => [s.id, toGesetzt(s)]));
  /** Ob diese zurückgenommen ist, sagt erst der nächste Stand. */
  let ungewisse: number | null = null;
  const alle = (jetzt: T | undefined, passt: (jetzt: T, stelle: S, gesetzt: Gesetzt) => boolean) =>
    jetzt !== undefined &&
    [...offene].every(([id, gesetzt]) => {
      const stelle = getStellen(jetzt).find((s) => s.id === id);
      return stelle !== undefined && passt(jetzt, stelle, gesetzt);
    });
  return {
    gilt: (jetzt: T | undefined) => {
      const stelle = jetzt && getStellen(jetzt).find((s) => s.id === ungewisse);
      if (ungewisse !== null && offene.size > 1 && stelle && !stelle.quittiert_at)
        offene.delete(ungewisse);
      return alle(
        jetzt,
        (ding, stelle, gesetzt) =>
          isZuruecknehmbar(ding, stelle) && isNochGesetzt(toGesetzt(stelle), gesetzt),
      );
    },
    davor: (jetzt: T | undefined) => alle(jetzt, (_, s) => !s.quittiert_at),
    zuruecknehmen: async () => {
      const versucht = stellen.filter((s) => offene.has(s.id));
      const zurueck: string[] = [];
      const nicht: string[] = [];
      ungewisse = null;
      for (const [i, { id, snap_anzeige: wer }] of versucht.entries()) {
        try {
          await undo(id);
          offene.delete(id);
          zurueck.push(wer);
        } catch (roh) {
          if (versucht.length === 1) throw roh;
          const e = toOhneAntwort(roh);
          const text = `${wer} (${fehlerText(e)})`;
          if (!(e instanceof OhneAntwort)) {
            nicht.push(text);
            continue;
          }
          ungewisse = id;
          const nichtVersucht = versucht.slice(i + 1).map((s) => s.snap_anzeige);
          throw new RuecknahmeUngewiss(
            nenntRuecknahme({ zurueck, nicht, ungewiss: text, nichtVersucht }),
          );
        }
      }
      if (nicht.length > 0)
        throw new ApiError(422, nenntRuecknahme({ zurueck, nicht, nichtVersucht: [] }));
    },
  };
}

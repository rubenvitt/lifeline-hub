/**
 * Kräfteverlauf eines Einsatzes (LLH-2297, Entwurf `/mnt/project-files/LLH-2297/entwurf.md`,
 * freigegeben 08.12.2026): Stärke über die Zeit, je Einheit ihre Perioden und die Ereignisse der
 * Einheiten als Liste. Rein; jede Festlegung in `verlaufKern.test.ts`.
 *
 * Festlegungen:
 *  - **Nur aus der Kräfte-Zeitachse.** Die Stärke rechnet aus den Perioden der Personen, die
 *    Zeilen und Ereignisse aus den Perioden der Einheiten, dieselben Listen wie „Im Einsatz“ und
 *    Einsatzbericht. Gestrichene Ereignisse hat der Server schon herausgenommen.
 *  - **Stärke zählt ab dem Beginn der Periode** (Alarmierung, sonst Eintreffen), wie die
 *    Zeitachse rechnet; „vor Ort“ ab dem Eintreffen. Eine Kraft zählt zur Zeit t, wenn ihre
 *    Periode bis t begonnen hat und nach t endet oder offen ist (`beginn ≤ t < ende`), dieselbe
 *    Grenze wie `kraftDauern`.
 *  - **Ohne Personaldaten keine Stärke** (`null`), nie 0: Zeilen und Ereignisse stehen trotzdem.
 *  - **Personen ± je Ereignis** ist der Sprung der Stärke zu diesem Zeitpunkt. Teilen sich
 *    mehrere Ereignisse den Zeitpunkt, trägt das letzte erfasste den Sprung, die anderen keinen.
 *
 * Zeitpunkte sind UTC-Wirestrings ohne Zonenkennung und werden ausdrücklich als UTC gelesen.
 */
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import type {
  EinheitPerioden,
  Einsatzperiode,
  PersonPerioden,
  ZeitachseArt,
} from '../../api/types';
import { stundenTicks, type Phase, type Zeitfenster } from '../../components/instrument/diagramm';

dayjs.extend(utc);

const STUNDE_MS = 3_600_000;

/** Phase eines Balkens: alarmiert (bis Eintreffen) oder vor Ort. */
export type VerlaufPhase = 'alarmiert' | 'vor_ort';

/** Wortlaut der Phasen in Legende und Ablesung. */
export const PHASE_WORT: Record<VerlaufPhase, string> = {
  alarmiert: 'alarmiert',
  vor_ort: 'vor Ort',
};

/** Das Ereignis als Partizip, für das Ende einer Zeile („abgelöst 13:30“). */
export const ART_PARTIZIP: Record<ZeitachseArt, string> = {
  alarmierung: 'alarmiert',
  eintreffen: 'eingetroffen',
  abloesung: 'abgelöst',
  entlassung: 'entlassen',
};

/** Stand der Stärke ab `t` bis zur nächsten Stufe. */
export interface Staerkestufe {
  t: number;
  imEinsatz: number;
  vorOrt: number;
}

/** Eine Einheit im Verlauf: ihre Phasen und wie ihre letzte Periode endete. */
export interface VerlaufZeile {
  einheitId: number;
  name: string;
  aufgeloest: boolean;
  /** Beginn der ersten Periode. */
  beginn: number;
  phasen: Phase<VerlaufPhase>[];
  /** Ende der letzten Periode; `null`, solange sie offen ist. */
  ende: { art: ZeitachseArt; t: number } | null;
  /** Perioden als Spannen `[von, bis)`, `bis` `null` = offen. */
  spannen: { von: number; bis: number | null }[];
}

/** Ein Ereignis einer Einheit in der Liste. */
export interface VerlaufEreignis {
  t: number;
  einheitId: number;
  name: string;
  aufgeloest: boolean;
  art: ZeitachseArt;
  /** Sprung der Stärke zu diesem Zeitpunkt; `null` ohne Personaldaten oder wenn ein späteres
   *  Ereignis desselben Zeitpunkts ihn trägt. */
  personen: number | null;
  /** Stärke danach; `null` ohne Personaldaten. */
  staerkeDanach: number | null;
}

export interface Kraefteverlauf {
  /** Beginn der ersten Periode (Einheit oder Person); `null` ohne jede Periode. */
  beginn: number | null;
  /** Stufen der Stärke, älteste zuerst; `null` ohne Personaldaten. */
  stufen: Staerkestufe[] | null;
  /** Je Einheit mit Perioden eine Zeile, nach Beginn, dann Name. */
  zeilen: VerlaufZeile[];
  /** Ereignisse der Einheiten, älteste zuerst. */
  ereignisse: VerlaufEreignis[];
}

export function wireMs(wire: string | null | undefined): number | null {
  if (!wire) return null;
  const t = dayjs.utc(wire);
  return t.isValid() ? t.valueOf() : null;
}

/** Der Augenblick als Wirestring (für die Zeitanzeige). */
export function msWire(t: number): string {
  return dayjs.utc(t).format('YYYY-MM-DD HH:mm:ss');
}

/** Spannen einer Periode in ms: im Einsatz ab Beginn, vor Ort ab Eintreffen. Rein. */
function spannenDerPeriode(p: Einsatzperiode): {
  von: number;
  bis: number | null;
  vorOrtAb: number | null;
} | null {
  const von = wireMs(p.beginn_at);
  if (von == null) return null;
  const bis = wireMs(p.ende_at);
  const eintreffen = p.anker === 'eintreffen' ? von : wireMs(p.eintreffen_at);
  // Ein Eintreffen nach dem Ende oder vor dem Beginn ist keine Zeit vor Ort.
  const vorOrtAb =
    eintreffen != null && eintreffen >= von && (bis == null || eintreffen < bis)
      ? eintreffen
      : null;
  return { von, bis, vorOrtAb };
}

/** Stufen der Stärke aus den Perioden der Personen. Rein. */
export function staerkeStufen(personen: readonly PersonPerioden[]): Staerkestufe[] {
  const sprung = new Map<number, { e: number; o: number }>();
  const add = (t: number, e: number, o: number) => {
    const s = sprung.get(t) ?? { e: 0, o: 0 };
    s.e += e;
    s.o += o;
    sprung.set(t, s);
  };
  for (const person of personen) {
    for (const p of person.perioden) {
      const s = spannenDerPeriode(p);
      if (!s || (s.bis != null && s.bis <= s.von)) continue;
      add(s.von, 1, 0);
      if (s.bis != null) add(s.bis, -1, 0);
      if (s.vorOrtAb != null) {
        add(s.vorOrtAb, 0, 1);
        if (s.bis != null) add(s.bis, 0, -1);
      }
    }
  }
  let e = 0;
  let o = 0;
  const stufen: Staerkestufe[] = [];
  for (const t of [...sprung.keys()].sort((a, b) => a - b)) {
    const s = sprung.get(t)!;
    if (s.e === 0 && s.o === 0) continue;
    e += s.e;
    o += s.o;
    stufen.push({ t, imEinsatz: e, vorOrt: o });
  }
  return stufen;
}

/** Stärke zur Zeit `t`: die letzte Stufe bis `t`, davor 0. Rein. */
export function staerkeAn(
  stufen: readonly Staerkestufe[],
  t: number,
): { imEinsatz: number; vorOrt: number } {
  let wert = { imEinsatz: 0, vorOrt: 0 };
  for (const s of stufen) {
    if (s.t > t) break;
    wert = s;
  }
  return { imEinsatz: wert.imEinsatz, vorOrt: wert.vorOrt };
}

/** Stärke unmittelbar vor `t` (ohne die Stufe bei `t`). Rein. */
function staerkeVor(stufen: readonly Staerkestufe[], t: number): number {
  let wert = 0;
  for (const s of stufen) {
    if (s.t >= t) break;
    wert = s.imEinsatz;
  }
  return wert;
}

/** Höchste Stärke bis `bis` und wann sie zuerst erreicht war; `null` ohne Kraft. Rein. */
export function hoechststand(
  stufen: readonly Staerkestufe[],
  bis: number,
): { wert: number; t: number } | null {
  let best: { wert: number; t: number } | null = null;
  for (const s of stufen) {
    if (s.t > bis) break;
    if (s.imEinsatz > 0 && (best == null || s.imEinsatz > best.wert))
      best = { wert: s.imEinsatz, t: s.t };
  }
  return best;
}

/** Zahl der Einheiten, die zur Zeit `t` in einer Periode stehen. Rein. */
export function einheitenAn(zeilen: readonly VerlaufZeile[], t: number): number {
  return zeilen.filter((z) => z.spannen.some((s) => s.von <= t && (s.bis == null || t < s.bis)))
    .length;
}

/**
 * Bildet den Verlauf. `einheiten` liefert Name und Auflösung; eine Einheit mit Perioden, die die
 * Liste nicht (mehr) kennt, steht als „Einheit <id>“. `personen` `null`: keine Personaldaten.
 */
export function bildeVerlauf(args: {
  einheiten: readonly { id: number; name: string; aufgeloest_at?: string | null }[];
  einheitenPerioden: readonly EinheitPerioden[];
  personen: readonly PersonPerioden[] | null;
}): Kraefteverlauf {
  const namen = new Map(args.einheiten.map((e) => [e.id, e]));
  const stufen = args.personen ? staerkeStufen(args.personen) : null;

  const zeilen: VerlaufZeile[] = [];
  const roh: (Omit<VerlaufEreignis, 'personen' | 'staerkeDanach'> & { folge: number })[] = [];
  let folge = 0;
  for (const ep of args.einheitenPerioden) {
    const e = namen.get(ep.einheit_id);
    const name = e?.name ?? `Einheit ${ep.einheit_id}`;
    const aufgeloest = !!e?.aufgeloest_at;
    const phasen: Phase<VerlaufPhase>[] = [];
    const spannen: VerlaufZeile['spannen'] = [];
    let ende: VerlaufZeile['ende'] = null;
    for (const p of ep.perioden) {
      const s = spannenDerPeriode(p);
      if (!s) continue;
      spannen.push({ von: s.von, bis: s.bis });
      const alarmBis = s.vorOrtAb ?? s.bis;
      if (s.vorOrtAb == null || s.vorOrtAb > s.von) {
        phasen.push({ von: s.von, bis: alarmBis, ton: 'alarmiert' });
      }
      if (s.vorOrtAb != null) phasen.push({ von: s.vorOrtAb, bis: s.bis, ton: 'vor_ort' });
      const basis = { einheitId: ep.einheit_id, name, aufgeloest };
      roh.push({ ...basis, t: s.von, art: p.anker, folge: folge++ });
      if (p.anker === 'alarmierung' && s.vorOrtAb != null)
        roh.push({ ...basis, t: s.vorOrtAb, art: 'eintreffen', folge: folge++ });
      if (s.bis != null) {
        const art = p.ende_art ?? 'entlassung';
        roh.push({ ...basis, t: s.bis, art, folge: folge++ });
        ende = { art, t: s.bis };
      } else {
        ende = null;
      }
    }
    if (spannen.length === 0) continue;
    zeilen.push({
      einheitId: ep.einheit_id,
      name,
      aufgeloest,
      beginn: Math.min(...spannen.map((s) => s.von)),
      phasen,
      ende,
      spannen,
    });
  }
  zeilen.sort((a, b) => a.beginn - b.beginn || a.name.localeCompare(b.name, 'de'));

  roh.sort((a, b) => a.t - b.t || a.folge - b.folge);
  const ereignisse: VerlaufEreignis[] = roh.map((e, i) => {
    const r = {
      t: e.t,
      einheitId: e.einheitId,
      name: e.name,
      aufgeloest: e.aufgeloest,
      art: e.art,
    };
    if (!stufen) return { ...r, personen: null, staerkeDanach: null };
    const letzterDesZeitpunkts = roh[i + 1]?.t !== r.t;
    return {
      ...r,
      personen: letzterDesZeitpunkts
        ? staerkeAn(stufen, r.t).imEinsatz - staerkeVor(stufen, r.t)
        : null,
      staerkeDanach: staerkeAn(stufen, r.t).imEinsatz,
    };
  });

  const anfaenge = [
    ...zeilen.map((z) => z.beginn),
    ...(stufen && stufen.length ? [stufen[0].t] : []),
  ];
  return {
    beginn: anfaenge.length ? Math.min(...anfaenge) : null,
    stufen,
    zeilen,
    ereignisse,
  };
}

/**
 * Fenster über den ganzen Einsatz: vom ersten Beginn bis `ende` (jetzt oder Abschluss),
 * mindestens eine Stunde breit; `null` ohne Beginn. Rein.
 */
export function verlaufFenster(beginn: number | null, ende: number): Zeitfenster | null {
  if (beginn == null) return null;
  const bis = Math.max(ende, beginn + 1);
  return { von: Math.min(beginn, bis - STUNDE_MS), bis };
}

/** Schritt der Stundenmarken: die kleinste Stundenzahl, bei der Marken `abstand` px halten. */
export function stundenSchritt(fenster: Zeitfenster, breite: number, abstand = 44): number {
  const proStunde = (breite * STUNDE_MS) / (fenster.bis - fenster.von);
  return [1, 2, 3, 4, 6, 12, 24].find((s) => s * proStunde >= abstand) ?? 24;
}

/**
 * Ablesestellen: Beginn des Fensters, jede volle Stunde darin, das Ende (jetzt oder Abschluss).
 * Eine volle Stunde, die auf einen Rand fällt, steht nur einmal. Rein.
 */
export function ablesestellen(fenster: Zeitfenster, konv: AnzeigeKonventionen): number[] {
  const stunden = stundenTicks(fenster, konv, 1)
    .map((s) => s.t)
    .filter((t) => t > fenster.von && t < fenster.bis);
  return [fenster.von, ...stunden, fenster.bis];
}

import type { HinweisEintrag } from './hinweise';

/**
 * Plätze des Paneels „Braucht Aufmerksamkeit“, solange die Einheitenliste darunter hält (LLH-2246,
 * `docs/superpowers/specs/2026-12-01-wnleoszo-aufmerksamkeit-haelt-mit-liste-design.md`). Die Höhe
 * des Paneels bleibt, damit die gehaltene Liste nicht unter dem Zeiger rutscht: der Inhalt eines
 * gemerkten Platzes ist frisch, Erledigtes lässt seinen Platz frei, Neues wartet und wird gezählt.
 */

/** Ab mehr als so vielen Einträgen bündelt das Paneel; der Rest steht hinter „alle n zeigen“. */
export const AUFMERKSAMKEIT_SICHTBAR = 6;

/** Ein Eintrag je Einheit, Grund und Mittel. */
export function hinweisSchluessel(h: HinweisEintrag): string {
  return `${h.einheitKey}-${h.art}-${h.mittelKey ?? ''}`;
}

/** Was das Paneel beim Halten gemerkt hat. */
export interface Halt {
  /** Die gezeigten Einträge, höchstens {@link AUFMERKSAMKEIT_SICHTBAR}, in ihrer Folge. */
  plaetze: readonly string[];
  /** Alle Einträge beim Halten, auch die gebündelten: sie sind nicht „neu“. */
  bekannt: ReadonlySet<string>;
}

export type Platz =
  { art: 'eintrag'; eintrag: HinweisEintrag } | { art: 'frei'; schluessel: string };

export function merkeHalt(eintraege: readonly HinweisEintrag[]): Halt {
  const alle = eintraege.map(hinweisSchluessel);
  return { plaetze: alle.slice(0, AUFMERKSAMKEIT_SICHTBAR), bekannt: new Set(alle) };
}

export function plaetzeImHalten(
  halt: Halt,
  frisch: readonly HinweisEintrag[],
): { plaetze: Platz[]; neu: number } {
  const jeSchluessel = new Map(frisch.map((h) => [hinweisSchluessel(h), h] as const));
  const plaetze = halt.plaetze.map((schluessel): Platz => {
    const eintrag = jeSchluessel.get(schluessel);
    return eintrag ? { art: 'eintrag', eintrag } : { art: 'frei', schluessel };
  });
  const neu = [...jeSchluessel.keys()].filter((k) => !halt.bekannt.has(k)).length;
  return { plaetze, neu };
}

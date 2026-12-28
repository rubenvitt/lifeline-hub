import type { HinweisInhalt } from './hinweisInhalt';

/**
 * Inhalte je Benachrichtigung im Arbeitsspeicher des Tabs (LLH-2686): Alarmzone, Eingangsband,
 * Alarmzeile, Blatt und Verlauf teilen sich einen Abruf (`holeHinweisInhalt` in
 * `hinweisInhalt.ts`), und was nach der Frist kommt, geht nicht verloren. So steht der Inhalt
 * offener Alarme auch ohne Netz bereit, sobald ihn einer geholt hat.
 *
 * `null` heißt: geholt, ohne Inhalt. Absender und Wortlaut sind Scrub-Werte: nie auf dem Gerät,
 * beim Abmelden geräumt (`offline/geraetRaeumung.ts`). Ohne Abhängigkeiten wie
 * `benachrichtigungGedaechtnis.ts`, damit `test/setup.ts` ihn räumen kann, ohne Module zu laden,
 * die Tests mocken.
 */
const geholt = new Map<number, HinweisInhalt | null>();
const laufend = new Map<number, Promise<HinweisInhalt | null>>();
const hoerer = new Set<() => void>();
/** Zählt das Räumen: Ein Abruf von davor merkt sich nichts mehr. */
let generation = 0;

/** Der gemerkte Inhalt: `undefined`, solange keiner geholt ist. */
export function gemerkterInhalt(id: number): HinweisInhalt | null | undefined {
  return geholt.get(id);
}

/** Meldet jeden neu gemerkten Inhalt; Rückgabe: Abmelden. */
export function abonniereInhalte(hoeren: () => void): () => void {
  hoerer.add(hoeren);
  return () => {
    hoerer.delete(hoeren);
  };
}

/**
 * Was ein Abruf, der noch läuft, später bringt, oder was schon gemerkt ist; sonst `null`. Fragt
 * selbst nie: Wer nach der Frist nachzeichnet, wartet nur auf den Abruf, der schon unterwegs ist.
 */
export function spaeterInhalt(id: number): Promise<HinweisInhalt | null> {
  return laufend.get(id) ?? Promise.resolve(geholt.get(id) ?? null);
}

/**
 * Teilt einen Abruf je Benachrichtigung: Läuft einer oder ist einer gemerkt, kommt dessen
 * Ergebnis; sonst startet `holen` und sein Ergebnis wird gemerkt, wenn `merken` es zulässt. Ein
 * Abruf von vor dem Räumen merkt sich nichts.
 */
export function geteilterAbruf(
  id: number,
  holen: () => Promise<{ inhalt: HinweisInhalt | null; merken: boolean }>,
): Promise<HinweisInhalt | null> {
  if (geholt.has(id)) return Promise.resolve(geholt.get(id) ?? null);
  const schon = laufend.get(id);
  if (schon) return schon;
  const seit = generation;
  const abruf = holen().then(({ inhalt, merken }) => {
    if (seit !== generation) return inhalt;
    if (laufend.get(id) === abruf) laufend.delete(id);
    if (merken) {
      geholt.set(id, inhalt);
      for (const h of hoerer) h();
    }
    return inhalt;
  });
  laufend.set(id, abruf);
  return abruf;
}

/** Beim Abmelden und Gerätewechsel (`offline/geraetRaeumung.ts`) und zwischen Tests. */
export function inhalteRaeumen(): void {
  generation += 1;
  const war = geholt.size > 0;
  geholt.clear();
  laufend.clear();
  if (war) for (const h of hoerer) h();
}

/** Nur für Tests: einen Inhalt merken, als hätte ihn ein Abruf gebracht. */
export function merkeInhaltFuerTests(id: number, inhalt: HinweisInhalt | null): void {
  geholt.set(id, inhalt);
  for (const h of hoerer) h();
}

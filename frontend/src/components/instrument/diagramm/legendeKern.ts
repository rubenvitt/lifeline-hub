/**
 * Kern der Legende zum Ausblenden (LLH-2365, ADR-0139). Rein; Festlegungen in
 * `legendeKern.test.ts`.
 *
 *  - Die Auswahl ist die Menge der **ausgeblendeten** Reihen; leer heißt: alles sichtbar.
 *  - Die **letzte sichtbare Reihe bleibt an**: ein Bild ohne Reihe sagt nichts.
 *  - Unbekannte Schlüssel in der Auswahl zählen nicht (eine Reihe, die es nicht mehr gibt).
 */

/** Reihen in der Folge des Aufrufers, die nicht ausgeblendet sind. */
export function sichtbareReihen<K extends string>(folge: readonly K[], aus: ReadonlySet<K>): K[] {
  return folge.filter((k) => !aus.has(k));
}

/** Darf `schluessel` ausgeblendet werden? Nicht, wenn er die letzte sichtbare Reihe ist. */
export function istAusblendbar<K extends string>(
  folge: readonly K[],
  aus: ReadonlySet<K>,
  schluessel: K,
): boolean {
  const sichtbar = sichtbareReihen(folge, aus);
  return !(sichtbar.length === 1 && sichtbar[0] === schluessel);
}

/** Neue Auswahl nach einem Klick auf `schluessel`; die letzte sichtbare Reihe bleibt an. */
export function schalteReihe<K extends string>(
  folge: readonly K[],
  aus: ReadonlySet<K>,
  schluessel: K,
): Set<K> {
  const neu = new Set([...aus].filter((k) => folge.includes(k)));
  if (neu.has(schluessel)) neu.delete(schluessel);
  else if (istAusblendbar(folge, neu, schluessel)) neu.add(schluessel);
  return neu;
}

/** Nachsatz der Aussage: „; ausgeblendet: Verletzung, Übrige“, ohne ausgeblendete Reihe leer. */
export function ausgeblendetSatz<K extends string>(
  folge: readonly K[],
  aus: ReadonlySet<K>,
  wort: (k: K) => string,
): string {
  const worte = folge.filter((k) => aus.has(k)).map(wort);
  return worte.length ? `; ausgeblendet: ${worte.join(', ')}` : '';
}

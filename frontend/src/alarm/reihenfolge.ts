/**
 * Was kam zuerst: der Ruf oder die Frage nach der Liste? Die Uhr des Geräts kann das nicht sagen,
 * sie lässt sich stellen; danach fragte der Rahmen ohne Ende nach. Gezählt wird je Laden der Seite.
 */
export interface Nummer {
  /** Kennzeichnet das Laden: Eine Liste von der Platte trägt eine Nummer aus einem früheren. */
  laden: number;
  nr: number;
}

const laden = Math.random();
let letzte = 0;

export function drawNummer(): Nummer {
  letzte += 1;
  return { laden, nr: letzte };
}

/** Kam `a` nach `b`? Über ein Laden hinweg weiß es niemand: Dann nein. */
export function isNach(a: Nummer | undefined, b: Nummer): boolean {
  return a !== undefined && a.laden === b.laden && a.nr > b.nr;
}

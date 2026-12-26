/** Eine Spalte, wie die Tafel sie misst: gefüllt ihr Mindestmaß, leer die Breite ihres Kopfes. */
interface SpaltenMass {
  breite: number;
  isLeer: boolean;
}

interface TafelPlan {
  /** Je Spalte ihre Breite; eine leere behält ihre eigene. */
  breiten: (number | undefined)[];
  /** Wo die Tafel hält: Von `von` bis `bis` steht dann jede Spalte ganz da. */
  seiten: { von: number; bis: number }[];
  /** Was auf der letzten Seite rechts frei bleibt, damit auch sie an ihrer ersten Spalte hält. */
  rest: number;
}

/**
 * Passen nicht alle Spalten in die Tafel, bekommen sie Breiten, bei denen an keinem Halt eine
 * angeschnitten ist; `rand` ist der Platz für die Tasten. `null` heißt, dass alle passen.
 */
export function planTafel({
  breite,
  luecke,
  rand,
  spalten,
}: {
  breite: number;
  luecke: number;
  rand: number;
  spalten: readonly SpaltenMass[];
}): TafelPlan | null {
  const summe = (von: number, bis: number, breiteVon: (i: number) => number) => {
    let s = -luecke;
    for (let i = von; i <= bis; i++) s += breiteVon(i) + luecke;
    return s;
  };
  const mindest = (i: number) => spalten[i].breite;
  const ende = spalten.length - 1;
  if (summe(0, ende, mindest) <= breite) return null;

  const platz = breite - rand - luecke;
  const seiten: TafelPlan['seiten'] = [];
  for (let i = 0; i <= ende; i++) {
    const seite = seiten[seiten.length - 1];
    if (seite && summe(seite.von, i, mindest) <= platz) seite.bis = i;
    else seiten.push({ von: i, bis: i });
  }

  const breiten: TafelPlan['breiten'] = spalten.map(() => undefined);
  let zuletzt = Infinity;
  for (const { von, bis } of seiten) {
    const gefuellt = spalten.slice(von, bis + 1).filter((s) => !s.isLeer).length;
    if (gefuellt === 0) continue;
    const frei = platz - summe(von, bis, (i) => (spalten[i].isLeer ? spalten[i].breite : 0));
    // Auf der letzten Seite stehen oft wenige; sie werden nicht breiter als die davor.
    const je = bis === ende ? Math.min(frei / gefuellt, zuletzt) : frei / gefuellt;
    for (let i = von; i <= bis; i++) if (!spalten[i].isLeer) breiten[i] = je;
    zuletzt = je;
  }

  const letzte = seiten[seiten.length - 1];
  const geplant = (i: number) => breiten[i] ?? spalten[i].breite;
  // Ein Hauch Spiel für Bruchteile von Pixeln.
  while (letzte.von > 0 && summe(letzte.von - 1, ende, geplant) <= platz + 0.01) letzte.von--;
  return { breiten, seiten, rest: Math.max(0, platz - summe(letzte.von, ende, geplant)) };
}

/** So viele Namen nennt die Taste; mehr machten sie höher als die Blöcke daneben. */
const NAMEN_HOECHSTENS = 3;

/** „noch 2 Abschnitte: Logistik, Personensuche“ */
export function wegText(titel: readonly string[]): string {
  const weitere = titel.length - NAMEN_HOECHSTENS;
  // „und 1 weiterer“ spart nichts, dann steht der Name da.
  const namen =
    weitere > 1
      ? `${titel.slice(0, NAMEN_HOECHSTENS).join(', ')} und ${weitere} weitere`
      : titel.join(', ');
  return `noch ${titel.length} ${titel.length === 1 ? 'Abschnitt' : 'Abschnitte'}: ${namen}`;
}

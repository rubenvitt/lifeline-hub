/** Eine Spalte, wie die Tafel sie misst: gefüllt ihr Mindestmaß, leer die Breite ihres Kopfes. */
interface SpaltenMass {
  breite: number;
  isLeer: boolean;
}

interface TafelPlan {
  /** Je Spalte ihre Breite; eine leere behält ihre eigene. */
  breiten: (number | undefined)[];
  /** Was hinter einer Spalte frei bleibt: Ein Halt nur aus leeren füllt die Tafel nicht. */
  frei: (number | undefined)[];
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
  const frei: TafelPlan['frei'] = spalten.map(() => undefined);
  let zuletzt = Infinity;
  for (const { von, bis } of seiten) {
    const gefuellt = spalten.slice(von, bis + 1).filter((s) => !s.isLeer).length;
    const uebrig = platz - summe(von, bis, (i) => (spalten[i].isLeer ? spalten[i].breite : 0));
    if (gefuellt === 0) {
      if (bis < ende) frei[bis] = uebrig;
      continue;
    }
    // Auf der letzten Seite stehen oft wenige; sie werden nicht breiter als die davor.
    const je = bis === ende ? Math.min(uebrig / gefuellt, zuletzt) : uebrig / gefuellt;
    for (let i = von; i <= bis; i++) if (!spalten[i].isLeer) breiten[i] = je;
    zuletzt = je;
  }

  const letzte = seiten[seiten.length - 1];
  const geplant = (i: number) => breiten[i] ?? spalten[i].breite;
  // Ein Hauch Spiel für Bruchteile von Pixeln. Über eine Lücke hinweg bliebe sie mitten im Bild.
  while (
    letzte.von > 0 &&
    frei[letzte.von - 1] === undefined &&
    summe(letzte.von - 1, ende, geplant) <= platz + 0.01
  )
    letzte.von--;
  return { breiten, frei, seiten, rest: Math.max(0, platz - summe(letzte.von, ende, geplant)) };
}

/** So viele Namen nennt die Taste; mehr machten sie höher als die Blöcke daneben. */
const NAMEN_HOECHSTENS = 3;

/** „noch 2 Abschnitte: Logistik, Personensuche“, in den Teilen, die je eine Zeile bekommen. */
export function verdecktText(titel: readonly string[]) {
  const mehr = titel.length - NAMEN_HOECHSTENS;
  // „und 1 weiterer“ spart nichts, dann steht der Name da.
  const namen = mehr > 1 ? titel.slice(0, NAMEN_HOECHSTENS) : titel;
  const weitere = mehr > 1 ? ` und ${mehr} weitere` : '';
  return {
    zahl: `noch ${titel.length} ${titel.length === 1 ? 'Abschnitt' : 'Abschnitte'}: `,
    zeilen: namen.map((name, i) => ({ name, danach: i < namen.length - 1 ? ', ' : '' })),
    weitere,
  };
}

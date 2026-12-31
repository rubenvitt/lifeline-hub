/** Das letzte, für das `gilt` gilt (`findLast` fehlt im Ziel ES2020). */
export function lastOf<T>(
  liste: readonly T[],
  gilt: (t: T) => boolean = () => true,
): T | undefined {
  for (let i = liste.length - 1; i >= 0; i--) if (gilt(liste[i])) return liste[i];
  return undefined;
}

export interface StromTeile<T> {
  /** Was dasteht. Ist es alles, dasselbe Feld wie `eintraege`. */
  sichtbar: readonly T[];
  /** Neu und noch nicht gezeigt. */
  wartend: readonly string[];
  /** Was die Person selbst eben eingetragen hat. */
  eigen: readonly string[];
  /** Von dem, was dastand, ist nichts mehr dabei: ein anderer Ausschnitt. */
  isFremd: boolean;
}

/**
 * Trennt, was nachgeladen, selbst eingetragen und wirklich neu ist. Nachgeladen ist, was vor allem
 * Gezeigten steht, und in einem Ausschnitt ohne das Ende (`isTief`) auch, was dahinter kommt. Neues
 * kann auch mitten hinein gehören: nach Zeit geordnet ein Nachtrag.
 */
export function teileStrom<T>(
  eintraege: readonly T[],
  keys: readonly string[],
  gezeigt: ReadonlySet<string>,
  isEigen: (eintrag: T, key: string) => boolean,
  isTief: boolean,
): StromTeile<T> {
  const erste = keys.findIndex((k) => gezeigt.has(k));
  if (erste < 0) return { sichtbar: eintraege, wartend: [], eigen: [], isFremd: gezeigt.size > 0 };
  let letzte = keys.length - 1;
  while (!gezeigt.has(keys[letzte])) letzte--;
  const eigen: string[] = [];
  const wartend: string[] = [];
  for (let i = erste + 1; i < (isTief ? letzte : keys.length); i++) {
    if (gezeigt.has(keys[i])) continue;
    (isEigen(eintraege[i], keys[i]) ? eigen : wartend).push(keys[i]);
  }
  if (wartend.length === 0) return { sichtbar: eintraege, wartend, eigen, isFremd: false };
  const wartet = new Set(wartend);
  return {
    sichtbar: eintraege.filter((_, i) => !wartet.has(keys[i])),
    wartend,
    eigen,
    isFremd: false,
  };
}

export interface StromGruppe<T> {
  key: string;
  titel: string;
  eintraege: readonly T[];
  keys: readonly string[];
}

/** Dasselbe in derselben Folge? */
export const isGleicheFolge = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a === b || (a.length === b.length && a.every((x, i) => x === b[i]));

/**
 * Aufeinanderfolgende Einträge mit demselben Kopf. Kommt er später noch einmal, ist es eine neue
 * Gruppe. Was sich gegenüber `vorher` nicht geändert hat, bleibt dasselbe Objekt: Nur so zeichnet ein
 * neuer Eintrag nicht die Tage davor neu.
 */
export function gruppiereStrom<T>(
  eintraege: readonly T[],
  keyVon: (eintrag: T) => string,
  kopfVon: (eintrag: T) => string,
  vorher: readonly StromGruppe<T>[] = [],
): StromGruppe<T>[] {
  const gruppen: { key: string; titel: string; eintraege: T[] }[] = [];
  const zaehler = new Map<string, number>();
  for (const eintrag of eintraege) {
    const titel = kopfVon(eintrag);
    let gruppe = lastOf(gruppen);
    if (gruppe?.titel !== titel) {
      const nr = zaehler.get(titel) ?? 0;
      zaehler.set(titel, nr + 1);
      gruppe = { key: `${titel}#${nr}`, titel, eintraege: [] };
      gruppen.push(gruppe);
    }
    gruppe.eintraege.push(eintrag);
  }
  const alte = new Map(vorher.map((g) => [g.key, g]));
  return gruppen.map((g) => {
    const alt = alte.get(g.key);
    return alt && isGleicheFolge(alt.eintraege, g.eintraege)
      ? alt
      : { key: g.key, titel: g.titel, eintraege: g.eintraege, keys: g.eintraege.map(keyVon) };
  });
}

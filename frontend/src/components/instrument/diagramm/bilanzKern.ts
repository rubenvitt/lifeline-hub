/**
 * Bilanz-Wasserfall des Diagramm-Baukastens (LLH-2361, ADR-0139): woraus ein Bestand entsteht.
 * Rein; Festlegungen in `bilanzKern.test.ts`, gezeichnet von `Bilanz.tsx` über
 * `saeulenGeometrie` mit Sockel.
 *
 *  - **Start** und **Ende** stehen auf der Grundlinie, jeder **Abgang** schwebt vom Stand davor
 *    bis zum Stand danach. Ein Abgang 0 bleibt eine Säule (Wort und „0“): „keiner entlassen“ soll
 *    nicht aussehen wie „nicht erhoben“.
 *  - Die Endsäule stapelt ihre **Teile** (z. B. in UHS, unterwegs) in deren Folge.
 *  - Start − Abgänge = Ende und Summe der Teile = Ende prüft {@link bilanzFehler}; gezeichnet wird,
 *    was die Fachregel liefert, ohne stille Korrektur.
 */

/**
 * Töne der Fachbilanzen (Betroffene, Kräfte): Zugang, Abgang, Bestand ohne Teile und bis zu vier
 * Teile der Endsäule in ihrer Folge. Farben: `bilanzFarbe` in `theme/statusFarben.ts`.
 */
export type BilanzTon = 'zugang' | 'abgang' | 'bestand' | 'teil0' | 'teil1' | 'teil2' | 'teil3';

export interface Bilanzteil<K extends string> {
  schluessel: K;
  wort: string;
  wert: number;
}

export interface Bilanzschritt<K extends string> {
  art: 'start' | 'ab' | 'ende';
  /** Ton der Säule (Farbe vom Aufrufer). */
  schluessel: K;
  wort: string;
  wert: number;
  /** Nur am Ende: Aufteilung des Bestands, Summe = `wert`. */
  teile?: readonly Bilanzteil<K>[];
}

export interface Bilanzsaeulen<K extends string> {
  baender: Record<K, number>[];
  sockel: number[];
  /** Alle Töne in Stapelfolge, für `saeulenGeometrie`. */
  folge: K[];
  /** Stand nach jeder Säule; daran hängen die Verbindungslinien. */
  staende: number[];
  hoechster: number;
}

export function bilanzSaeulen<K extends string>(
  schritte: readonly Bilanzschritt<K>[],
): Bilanzsaeulen<K> {
  const folge: K[] = [];
  const merke = (k: K) => {
    if (!folge.includes(k)) folge.push(k);
  };
  for (const s of schritte) {
    for (const t of s.teile ?? []) merke(t.schluessel);
    merke(s.schluessel);
  }
  const leer = () => Object.fromEntries(folge.map((k) => [k, 0])) as Record<K, number>;
  const baender: Record<K, number>[] = [];
  const sockel: number[] = [];
  const staende: number[] = [];
  let stand = 0;
  for (const s of schritte) {
    const band = leer();
    if (s.art === 'ab') {
      stand -= s.wert;
      sockel.push(Math.max(0, stand));
      band[s.schluessel] = s.wert;
    } else {
      stand = s.wert;
      sockel.push(0);
      if (s.teile?.length) for (const t of s.teile) band[t.schluessel] += t.wert;
      else band[s.schluessel] = s.wert;
    }
    baender.push(band);
    staende.push(stand);
  }
  return {
    baender,
    sockel,
    folge,
    staende,
    hoechster: Math.max(0, ...schritte.filter((s) => s.art !== 'ab').map((s) => s.wert)),
  };
}

/** Warum die Bilanz nicht aufgeht; `null`, wenn sie stimmt. */
export function bilanzFehler<K extends string>(
  schritte: readonly Bilanzschritt<K>[],
): string | null {
  if (schritte[0]?.art !== 'start') return 'Start fehlt an erster Stelle';
  const ende = schritte[schritte.length - 1];
  if (ende.art !== 'ende' || schritte.length < 2) return 'Ende fehlt an letzter Stelle';
  const rest = schritte
    .slice(1, -1)
    .reduce((n, s) => (s.art === 'ab' ? n - s.wert : n), schritte[0].wert);
  if (rest !== ende.wert) return `Start − Abgänge ergibt ${rest}, Ende ${ende.wert}`;
  if (ende.teile?.length) {
    const summe = ende.teile.reduce((n, t) => n + t.wert, 0);
    if (summe !== ende.wert) return `Teile ergeben ${summe}, Ende ${ende.wert}`;
  }
  return null;
}

/** Zahl über der Säule: Abgänge mit Minus, eine 0 ohne. */
export function bilanzWert<K extends string>(s: Bilanzschritt<K>): string {
  return s.art === 'ab' && s.wert > 0 ? `−${s.wert}` : String(s.wert);
}

/** Aussage für Vorleser: jeder Schritt mit Wort und Zahl. */
export function bilanzAussage<K extends string>(
  titel: string,
  schritte: readonly Bilanzschritt<K>[],
): string {
  const teile = schritte.map((s) =>
    s.art === 'ende' ? `ergibt ${s.wort} ${s.wert}` : `${s.wort} ${s.wert}`,
  );
  return `${titel}: ${teile.join(', ')}.`;
}

/** Ablesung einer Säule; die Endsäule zählt ihre Teile auf. */
export function bilanzAblesung<K extends string>(
  s: Bilanzschritt<K>,
): { kopf: string; wert: string; zeilen: { wort: string; wert: string; schluessel: K }[] } {
  return {
    kopf: s.wort,
    wert: bilanzWert(s),
    zeilen: (s.teile ?? []).map((t) => ({
      wort: t.wort,
      wert: String(t.wert),
      schluessel: t.schluessel,
    })),
  };
}

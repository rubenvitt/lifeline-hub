/**
 * Dienstzeit je Kraft gegen den Höchstdienst (LLH-2362, Entwurf
 * `docs/superpowers/specs/2026-12-10-z10846it-einsatzdauer-balken-design.md`): reine Regeln des
 * Balkenbilds unter „Laufend“ der Ablösung. Länge und Wort kommen aus `dienststrecke`, derselben
 * Rechnung wie `stufeEin`; hier nur Auswahl, Folge, Skala und Wortlaut.
 */
import { dauer } from '../anzeige/dauer';
import type { Einsatzperiode, SchichtplanGrenzwerte } from '../api/types';
import { dienststrecke, EINSTUFUNG_WORT, type Dienststrecke } from '../kraefte/zeitachse';

/** So viele Zeilen stehen, bevor „alle zeigen“ aufklappt. */
export const DIENSTZEIT_ZUERST = 10;

export type DienstzeitArt = 'einheiten' | 'personen';

export interface DienstzeitQuelle {
  id: number;
  name: string;
  perioden: readonly Einsatzperiode[] | undefined;
}

export interface DienstzeitZeile {
  id: number;
  name: string;
  strecke: Dienststrecke;
}

/** Wer im Dienst ist (offene Periode), längste Strecke zuerst, bei Gleichstand nach Name. */
export function dienstzeitZeilen(
  quellen: readonly DienstzeitQuelle[],
  grenzwerte: SchichtplanGrenzwerte,
  jetztMs: number,
): DienstzeitZeile[] {
  const zeilen: DienstzeitZeile[] = [];
  for (const q of quellen) {
    const strecke = dienststrecke(q.perioden, grenzwerte, jetztMs);
    if (strecke) zeilen.push({ id: q.id, name: q.name, strecke });
  }
  return zeilen.sort(
    (a, b) =>
      b.strecke.streckeMinuten - a.strecke.streckeMinuten || a.name.localeCompare(b.name, 'de'),
  );
}

/** Rechter Rand der Achse in Minuten: volle Stunde über Höchstdienst und längster Strecke. */
export function skalaBis(zeilen: readonly DienstzeitZeile[], grenzwerte: SchichtplanGrenzwerte) {
  const groesste = Math.max(
    grenzwerte.max_dienst_minuten,
    ...zeilen.map((z) => z.strecke.streckeMinuten),
  );
  return Math.max(60, Math.ceil(groesste / 60) * 60);
}

/** Stundenmarken der Achse, höchstens sechs Abschnitte. */
export function stundenMarken(bisMinuten: number): number[] {
  const stunden = bisMinuten / 60;
  const schritt = [1, 2, 4, 6, 12, 24].find((s) => stunden / s <= 6) ?? 24;
  const marken: number[] = [];
  for (let h = 0; h <= stunden; h += schritt) marken.push(h * 60);
  return marken;
}

/** x einer Dauer im Feld `0 … breite`. */
export function minutenX(minuten: number, bisMinuten: number, breite: number): number {
  return (Math.min(Math.max(0, minuten), bisMinuten) / bisMinuten) * breite;
}

/** „noch 1 h 20 min“ · „am Höchstwert“ · „1 h 10 min drüber“. */
export function restText(z: DienstzeitZeile, grenzwerte: SchichtplanGrenzwerte): string {
  const rest = grenzwerte.max_dienst_minuten - z.strecke.streckeMinuten;
  if (rest > 0) return `noch ${dauer(rest)}`;
  if (rest === 0) return 'am Höchstwert';
  return `${dauer(-rest)} drüber`;
}

const KRAFT: Record<DienstzeitArt, [string, string]> = {
  einheiten: ['Einheit', 'Einheiten'],
  personen: ['Person', 'Personen'],
};

/** Leersatz je Art. */
export function keinerImDienst(art: DienstzeitArt): string {
  return `Keine ${KRAFT[art][0]} im Dienst`;
}

/**
 * Aussage des Bilds für Vorleser: Zahl, Grenze, Einstufungen, längste Kraft. Die Wörter der
 * Einstufung wie an den Zeilen.
 */
export function dienstzeitAussage(
  zeilen: readonly DienstzeitZeile[],
  art: DienstzeitArt,
  grenzwerte: SchichtplanGrenzwerte,
): string {
  const n = zeilen.length;
  const kopf = `Dienstzeit von ${n} ${KRAFT[art][n === 1 ? 0 : 1]} gegen Höchstdienst ${dauer(grenzwerte.max_dienst_minuten)}`;
  const zaehle = (w: keyof typeof EINSTUFUNG_WORT) =>
    zeilen.filter((z) => z.strecke.wort === w).length;
  const stufen = (['zu_lang', 'ruhe_zu_kurz'] as const)
    .map((w) => [zaehle(w), EINSTUFUNG_WORT[w]] as const)
    .filter(([k]) => k > 0)
    .map(([k, wort]) => `${k} ${wort}`);
  const erste = zeilen[0];
  const laengste = erste
    ? `längste ${erste.name} mit ${dauer(erste.strecke.streckeMinuten)}`
    : null;
  const teile = [...stufen, laengste].filter((t): t is string => t != null);
  return teile.length ? `${kopf}: ${teile.join(', ')}.` : `${kopf}.`;
}

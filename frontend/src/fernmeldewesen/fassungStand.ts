import type { FernmeldeFassung } from '../api/types';
import { alsZeitpunkt } from '../anzeige/zeitEingabe';

/**
 * Welche Fassung gilt (LLH-2604, Entwurf „gilt“): je Ausschnitt die mit der höchsten Nummer, deren
 * „gültig ab“ erreicht ist. Eine spätere steht mit „ab …“, ältere sind „abgelöst“. Der ganze
 * Einsatz (Ausschnitt „Gesamt“) ist ein Ausschnitt wie jeder andere.
 *
 * Und womit „seit“ vergleicht: mit der letzten Fassung desselben Ausschnitts, sonst mit der letzten
 * Gesamtfassung, sonst ist es die erste Fassung.
 */

export type FassungStatus = 'gilt' | 'kommt' | 'abgeloest';

/** Schlüssel des Ausschnitts: `gesamt` oder die Kennung `ab-<id>`. */
export function ausschnittSchluessel(f: Pick<FernmeldeFassung, 'ausschnitt'>): string {
  return f.ausschnitt ?? 'gesamt';
}

function ab(f: FernmeldeFassung): number {
  return alsZeitpunkt(f.gueltig_ab)?.valueOf() ?? Number.POSITIVE_INFINITY;
}

/** Der Status jeder Fassung, nach Nummer; `jetztMs` nach der Serveruhr. */
export function fassungStatus(
  fassungen: readonly FernmeldeFassung[],
  jetztMs: number,
): Map<number, FassungStatus> {
  const geltend = new Map<string, FernmeldeFassung>();
  for (const f of fassungen) {
    if (ab(f) > jetztMs) continue;
    const k = ausschnittSchluessel(f);
    const bisher = geltend.get(k);
    if (!bisher || f.nummer > bisher.nummer) geltend.set(k, f);
  }
  const status = new Map<number, FassungStatus>();
  for (const f of fassungen) {
    const g = geltend.get(ausschnittSchluessel(f));
    if (ab(f) > jetztMs && (!g || f.nummer > g.nummer)) status.set(f.nummer, 'kommt');
    else if (g?.nummer === f.nummer) status.set(f.nummer, 'gilt');
    else status.set(f.nummer, 'abgeloest');
  }
  return status;
}

/** Die geltende Fassung eines Ausschnitts (`null` = Gesamt), oder keine. */
export function geltendeFassung(
  fassungen: readonly FernmeldeFassung[],
  ausschnitt: string | null,
  jetztMs: number,
): FernmeldeFassung | null {
  const status = fassungStatus(fassungen, jetztMs);
  const k = ausschnitt ?? 'gesamt';
  return (
    fassungen.find((f) => ausschnittSchluessel(f) === k && status.get(f.nummer) === 'gilt') ?? null
  );
}

function letzte(liste: readonly FernmeldeFassung[]): FernmeldeFassung | null {
  return liste.reduce<FernmeldeFassung | null>((m, f) => (!m || f.nummer > m.nummer ? f : m), null);
}

/**
 * Die Fassung, mit der „seit“ vergleicht: die letzte desselben Ausschnitts, sonst die letzte
 * Gesamtfassung, sonst keine („erste Fassung“).
 */
export function vergleichsFassung(
  fassungen: readonly FernmeldeFassung[],
  ausschnitt: string | null,
): FernmeldeFassung | null {
  const k = ausschnitt ?? 'gesamt';
  return (
    letzte(fassungen.filter((f) => ausschnittSchluessel(f) === k)) ??
    letzte(fassungen.filter((f) => f.ausschnitt == null))
  );
}

/** Die Nummer, die die nächste Ausgabe bekommt (der Server prüft sie, 409 bei Überholen). */
export function naechsteNummer(fassungen: readonly FernmeldeFassung[]): number {
  return (letzte(fassungen)?.nummer ?? 0) + 1;
}

/**
 * Die Fassung, die für eine Sicht gilt: bei „Gesamt“ die geltende Gesamtfassung, bei einem
 * Abschnitt die neuere von seiner geltenden und der geltenden Gesamtfassung (eine Gesamtfassung
 * umfasst jeden Abschnitt).
 */
export function geltendFuerSicht(
  fassungen: readonly FernmeldeFassung[],
  ausschnitt: string | null,
  jetztMs: number,
): FernmeldeFassung | null {
  const gesamt = geltendeFassung(fassungen, null, jetztMs);
  if (ausschnitt == null) return gesamt;
  const eigene = geltendeFassung(fassungen, ausschnitt, jetztMs);
  return letzte([eigene, gesamt].filter((f): f is FernmeldeFassung => f != null));
}

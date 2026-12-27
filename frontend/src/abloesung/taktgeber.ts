/**
 * Ein Taktgeber je Schicht (LLH-2418, Entwurf E1 Variante A, Freigabe Ruben 03.12.2026).
 *
 * Eine laufende Schicht nennt auf ihrer Karte genau eine Planung des nächsten Wechsels, in dieser
 * Rangfolge: ausdrücklich geplante Ablösung (ablösende Einheiten oder Besatzungswechsel) vor dem
 * Schichtplan vor Schichtlänge bzw. Wechselzeit. Die Fälligkeit rechnet weiter der Server
 * (`crates/lifeline-fachmodule/src/abloesung/repo/fristen.rs`); hier entsteht nur der Wortlaut aus dem DTO.
 *
 * „Schichtlänge“ ist das Wort der Oberfläche für den Rhythmus (`rhythmus_minuten`); eine feste
 * Wechselzeit des Schichtmodells erscheint nie als Dauer: aus „Rhythmus 4 h 26 min (Vorgabe
 * Einsatz)“ wird „Wechselzeit 1800 (Einsatz)“ (A3).
 */
import type { Dayjs } from 'dayjs';
import { dauer } from '../anzeige/dauer';
import type { AnzeigeKonventionen } from '../anzeige/format';
import { zeitKurz } from '../anzeige/zeitDarstellung';
import type { Abloesung } from '../api/types';
import { abloeserIds } from './abloeser';
import { folgtPlan } from './lautPlan';

/** Für diese Schicht ist ausdrücklich eine Ablösung geplant: ablösende Einheiten oder ein Besatzungswechsel. */
export function ausdruecklichGeplant(s: Abloesung): boolean {
  return abloeserIds(s).length > 0 || (s.besatzung_plan ?? []).length > 0;
}

/** Die Herkunft der Schichtlänge in Klammern: „eigen“, der Abschnitt oder „Einsatz“. */
export function quelleWort(s: Abloesung): string {
  if (s.rhythmus_quelle === 'einheit') return 'eigen';
  if (s.rhythmus_quelle === 'abschnitt') return s.abschnitt_name ?? 'Abschnitt';
  return 'Einsatz';
}

/**
 * Die Zeile ohne Plan und ohne ausdrückliche Planung: „Schichtlänge 8 h (eigen)“, bei einem
 * Schichtmodell mit Wechselzeiten, dem die Schicht folgt, „Wechselzeit 1800 (Einsatz)“.
 * `einsatzWechselzeiten`: das Schichtmodell des Einsatzes gibt Wechselzeiten vor.
 */
export function schichtlaengeText(
  s: Abloesung,
  einsatzWechselzeiten: boolean,
  konv: AnzeigeKonventionen,
  jetzt?: Dayjs | number,
): { wort: string; wert: string; quelle: string } {
  if (s.rhythmus_quelle === 'einsatz' && einsatzWechselzeiten) {
    return { wort: 'Wechselzeit', wert: zeitKurz(s.faellig_at, konv, jetzt), quelle: 'Einsatz' };
  }
  return { wort: 'Schichtlänge', wert: dauer(s.rhythmus_minuten), quelle: quelleWort(s) };
}

/** „Schichtlänge 8 h (eigen)“ als ein Text, für `title` und Tests. */
export function schichtlaengeZeile(
  s: Abloesung,
  einsatzWechselzeiten: boolean,
  konv: AnzeigeKonventionen,
  jetzt?: Dayjs | number,
): string {
  const t = schichtlaengeText(s, einsatzWechselzeiten, konv, jetzt);
  return `${t.wort} ${t.wert} (${t.quelle})`;
}

/**
 * A1: Ist ausdrücklich eine Ablösung geplant und sieht der Schichtplan danach trotzdem Personen
 * vor, führt die Planung; der Plan steht darunter als Abweichung, etwa „Plan sieht ab 1100
 * 2 Personen vor“. `null` sonst (kein Plan, Posten endet, niemand eingeteilt, nichts geplant).
 * Namen nennt die Zeile nicht: sie stehen nur in der Vorlage, die die Freigabe Personal verlangt.
 */
export function planAbweichungText(
  s: Abloesung,
  konv: AnzeigeKonventionen,
  jetzt?: Dayjs | number,
): string | null {
  if (!folgtPlan(s) || !ausdruecklichGeplant(s)) return null;
  const b = s.plan_folgeblock;
  if (!b || b.personen === 0) return null;
  const wer = b.personen === 1 ? '1 Person' : `${b.personen} Personen`;
  return `Plan sieht ab ${zeitKurz(b.von, konv, jetzt)} ${wer} vor`;
}

/**
 * Der Ausweg „Planung aufheben“ (A1): leert die ausdrückliche Planung, die die Schicht trägt
 * (ablösende Einheiten oder den Besatzungswechsel), damit wieder der Schichtplan führt.
 */
export function planungAufhebenBody(s: Abloesung): {
  abloeser_ids?: number[];
  besatzung_plan?: [];
} {
  return {
    ...(abloeserIds(s).length > 0 ? { abloeser_ids: [] } : {}),
    ...((s.besatzung_plan ?? []).length > 0 ? { besatzung_plan: [] as [] } : {}),
  };
}

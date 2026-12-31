import type { Erinnerung } from '../api/types';

/** Modul, das den Bezug einer automatischen Frist selbst zeigt. */
export type BezugModul = 'meldungen' | 'auftraege' | 'abloesung';

/**
 * Automatische Fristen, die ihr Bezug selbst trägt (LLH-1908, `src/AGENTS.md`, „Automatische
 * Fristen stehen am Bezug“): Bezugstyp → Modul, in dem die Frist schon steht. Gegenstück zu
 * `erinnerung::AM_BEZUG_GETRAGEN` im Server; eine neue Auto-Frist-Art zieht beide nach.
 * Der Planungshinweis der Ablösung (`abloesung_planung`) fehlt bewusst: ihn zeigt sonst nichts.
 */
export const AM_BEZUG_GETRAGEN: Readonly<Record<string, BezugModul>> = {
  meldung: 'meldungen',
  auftrag: 'auftraege',
  // Erledigungsfrist (LLH-2743) am selben Auftrag.
  auftrag_erledigung: 'auftraege',
  abloesung: 'abloesung',
  abloesung_vorwarnung: 'abloesung',
};

/**
 * Steht diese Erinnerung schon an ihrem Bezug? Nur eine automatische Frist (`auto_frist`), und
 * nur, wenn `traegt` den Bezug in seinem Modul zeigt: Modul für die Person frei und der Bezug
 * dort offen; sonst sähe sie die Frist nirgends.
 */
export function amBezugGetragen(
  e: Pick<Erinnerung, 'quelle' | 'bezug_typ' | 'bezug_id'>,
  traegt: (modul: BezugModul, bezugId: number) => boolean,
): boolean {
  if (e.quelle !== 'auto_frist' || !e.bezug_typ || e.bezug_id == null) return false;
  const modul = AM_BEZUG_GETRAGEN[e.bezug_typ];
  return modul !== undefined && traegt(modul, e.bezug_id);
}

/**
 * Zählt diese Erinnerung unter „n Erinnerungen fällig“ (LLH-2428, ADR-0161)? Offen, fällig und
 * nicht am offenen Bezug getragen, wie `repo::faellige_offene` am Server. Die eine Regel für die
 * Liste unter `?nur=faellig`.
 */
export function isFaelligUngetragen(
  e: Pick<Erinnerung, 'status' | 'ist_faellig' | 'quelle' | 'bezug_typ' | 'bezug_id'>,
  traegt: (modul: BezugModul, bezugId: number) => boolean,
): boolean {
  return e.status === 'offen' && e.ist_faellig && !amBezugGetragen(e, traegt);
}

/**
 * Wer trägt eine automatische Frist (LLH-1908, `src/AGENTS.md`, „Automatische Fristen stehen
 * am Bezug“)? Je Modul die offenen Vorgänge, die sein Abschnitt zeigt: `null` = Modul nicht frei,
 * `undefined` = Liste lädt noch (dann gilt die Frist als getragen, sonst blitzte sie kurz als
 * Erinnerung auf). Ablösungen schließen ihre Fristen beim Ende selbst; dort zählt nur das Modul.
 * Dieselbe Menge zählt der Server (`erinnerung::AM_BEZUG_GETRAGEN`).
 */
export function bezugTraeger(offen: {
  meldungen: readonly { id: number }[] | null | undefined;
  auftraege: readonly { id: number }[] | null | undefined;
  abloesung: boolean;
}): (modul: BezugModul, bezugId: number) => boolean {
  const zeigt = (liste: readonly { id: number }[] | null | undefined, id: number) =>
    liste === undefined || (liste !== null && liste.some((v) => v.id === id));
  return (modul, id) =>
    modul === 'meldungen'
      ? zeigt(offen.meldungen, id)
      : modul === 'auftraege'
        ? zeigt(offen.auftraege, id)
        : offen.abloesung;
}

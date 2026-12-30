/**
 * Anzeige-Wort je `bezug_typ` einer Erinnerung, eine Quelle für Karte, Eingänge-Block und
 * Anlegen-Dialog (LLH-2312). Unbekannte Typen zeigen den Typ selbst.
 */
const BEZUG_WORT: Record<string, string> = {
  auftrag: 'Auftrag',
  auftrag_erledigung: 'Auftrag',
  meldung: 'Meldung',
  etb: 'ETB-Eintrag',
  abloesung: 'Ablösung',
  abloesung_vorwarnung: 'Ablösung',
  abloesung_planung: 'Ablösung',
};

/**
 * „Meldung #12“; ohne laufende Nummer nur das Wort. Nennt nie die DB-`id` (LFH-1146,
 * menschenlesbare Kennung).
 */
export function bezugKennung(typ: string, lfdNr: number | null | undefined): string {
  const wort = BEZUG_WORT[typ] ?? typ;
  return lfdNr != null ? `${wort} #${lfdNr}` : wort;
}

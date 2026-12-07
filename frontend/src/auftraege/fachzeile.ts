/**
 * Fachzeile je Reiter von „Aufträge/Befehle“ (LLH-2291): wenige Fachwörter, die sagen, was das
 * Objekt ist — nicht, wie es bedient wird (`frontend/AGENTS.md`, „Texte: zeigen statt erklären“,
 * Modulbeschreibung aus Fachwörtern). Eine Quelle für die Zeile am Umschalter und den Leerzustand
 * des Reiters. Was ein Auftrag und was ein Befehl ist und wann man welches nimmt, steht im Kapitel
 * `docs/anwender/kapitel/auftraege-befehle.md`, Hintergrund.
 */
export const FACHZEILE = {
  auftraege: 'Eine Aufgabe an eine Stelle · quittiert, vollzogen, abgenommen',
  befehle: 'Schriftliche Anordnung an einen Verteiler · freigegeben, fortgeschrieben',
} as const satisfies Record<'auftraege' | 'befehle', string>;

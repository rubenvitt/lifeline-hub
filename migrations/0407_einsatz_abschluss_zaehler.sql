-- LLH-2229: Abschlusszähler am Einsatz. `einsatz::repo::abschliessen` zählt ihn mit jedem
-- wirksamen Abschluss hoch; das Wiederöffnen lässt ihn stehen (es leert `abgeschlossen_at`).
-- Die Spalte wird gespiegelt: Liefert der Führer einen höheren Zähler, als der Spiegel kennt, hat
-- dieser einen Abschluss verpasst (etwa Abschluss und Wiederöffnen ohne Netz) und beendet
-- Kopplungen, Freigaben und Links am Spiegel trotzdem (`instanz::spiegel::uebernehmen`,
-- `beende_zugaenge`; Spec `einsatz-abschluss`, „Kopplung bleibt beendet am Spiegel“).
-- Bestehende Einsätze beginnen bei 0, auch abgeschlossene: Ein Spiegel vergleicht nur, was der
-- Führer danach hochzählt.
ALTER TABLE einsatz ADD COLUMN abschluss_zaehler INTEGER NOT NULL DEFAULT 0;

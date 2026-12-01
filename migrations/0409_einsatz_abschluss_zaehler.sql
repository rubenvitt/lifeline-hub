-- LLH-2229: Abschlusszähler am Einsatz. `einsatz::repo::abschliessen` zählt ihn mit jedem
-- wirksamen Abschluss hoch; das Wiederöffnen lässt ihn stehen (es leert `abgeschlossen_at`). Die
-- Spalte wird gespiegelt: Liefert der Führer einen höheren Zähler, als der Spiegel kennt, hat
-- dieser einen Abschluss verpasst (etwa Abschluss und Wiederöffnen ohne Netz) und beendet
-- Kopplungen, Freigaben und Links am Spiegel trotzdem (`instanz::spiegel::uebernehmen`,
-- `abschluss_verpasst`; Spec `einsatz-abschluss`, „Kopplung bleibt beendet am Spiegel“).
ALTER TABLE einsatz ADD COLUMN abschluss_zaehler INTEGER NOT NULL DEFAULT 0;

-- Ob der Spiegel den Zähler des Führers schon kennt; nur an dieser Instanz, nicht gespiegelt. Ein
-- Spiegel von vor dieser Migration steht auf 0, obwohl der Führer schon weiter sein kann (etwa wenn
-- er erst nach dem Führer auf diesen Stand kommt): Er übernimmt den ersten gelieferten Zähler nur,
-- statt Zugänge ohne Abschluss zu beenden. Ein neuer Spiegel bekommt den Zähler mit dem ersten Kopf.
ALTER TABLE einsatz_spiegel ADD COLUMN abschluss_zaehler_bekannt INTEGER NOT NULL DEFAULT 1;
UPDATE einsatz_spiegel SET abschluss_zaehler_bekannt = 0;

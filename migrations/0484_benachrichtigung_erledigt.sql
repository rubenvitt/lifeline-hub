-- LLH-2661: „Gesehen“, „erledigt“ und „ruft wieder“ sind dreierlei (Spec Lebenslinie, Regeln 21 und
-- 22; Entwurf docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md).
--
-- `quittiert_at` heißt weiter: dieser Empfänger hat die Zeile gesehen. `erledigt_at` setzt der
-- Server, wenn der Anlass für alle vorbei ist. Endet eine Übernahme ohne Handlung, werden die
-- nicht erledigten Alarmzeilen ihres Bezugs wieder ungesehen, und `gerufen_at` nennt den Zeitpunkt
-- dieses letzten Wiederrufs; ohne einen ist es leer, und es gilt `erstellt_at`.
--
-- Bestandszeilen gelten als erledigt: ein nicht erledigter Alarm bleibt stehen, solange der
-- Einsatz läuft, und an ihnen hat niemand das Ende des Anlasses vermerkt. Besteht er noch, öffnet
-- die nächste Handlung an der Sache die jüngste Alarmzeile wieder.
ALTER TABLE benachrichtigung ADD COLUMN erledigt_at TEXT;
ALTER TABLE benachrichtigung ADD COLUMN gerufen_at TEXT;
UPDATE benachrichtigung SET erledigt_at = COALESCE(quittiert_at, erstellt_at);

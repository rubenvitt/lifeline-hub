-- LLH-2661: „Gesehen“ und „erledigt“ sind zweierlei (Spec Lebenslinie, Regel 22; Entwurf
-- docs/superpowers/specs/2026-12-23-lebenslinie-design-system-design.md).
--
-- `quittiert_at` heißt weiter: dieser Empfänger hat die Zeile gesehen. `erledigt_at` setzt der
-- Server, wenn der Anlass für alle vorbei ist. Endet eine Übernahme ohne Handlung, werden die
-- nicht erledigten Alarmzeilen ihres Bezugs wieder ungesehen.
--
-- Bestandszeilen bleiben leer: sie leben höchstens 24 Stunden, und der Ablauf einer Übernahme
-- prüft die Ursache selbst, bevor er wieder ruft.
ALTER TABLE benachrichtigung ADD COLUMN erledigt_at TEXT;

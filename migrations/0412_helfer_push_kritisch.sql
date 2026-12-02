-- Critical Alerts der iOS-Helfer-App (LLH-2158, Folge von LLH-2157).
--
-- `helfer_push_anmeldung.kritisch`: 1, wenn die App bei der Anmeldung meldet, dass iOS ihr
-- Critical Alerts erlaubt (Entitlement von Apple und Freigabe durch die Person). Nur dann schickt
-- der Server Aufträge mit der Relais-Stufe `kritisch` (`interruption-level: critical`); sonst
-- bleibt es bei `alarm` (zeitkritisch). Bestand und ältere Apps: 0.

ALTER TABLE helfer_push_anmeldung ADD COLUMN kritisch INTEGER NOT NULL DEFAULT 0;

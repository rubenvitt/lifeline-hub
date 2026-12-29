-- Auswertung der Übung, Trainingsmodus 10/11 (Zunder LLH-2724, Entwurf freigegeben 29.12.2026,
-- ADR-0205).
--
-- 1. `meldung.gesichtet_at` und `meldung.bearbeitung_at`: erster Wechsel weg von `neu` bzw. erster
--    Wechsel auf `in_bearbeitung` oder erste Zuweisung eines Bearbeiters. Erster Wert gewinnt wie
--    bei `erledigt_at` (LFH-113). An jeder Meldung, nicht nur in Übungen; nur Zeit, kein Konto.
--    Gesetzt von Triggern, weil der Status an vielen Stellen wechselt (Meldungen, Bestätigen, UHS,
--    BR, Tiere, Lagekarte). In der Spiegel-Übernahme schweigen sie: Der Hub nimmt die Werte des
--    ELW. Bestehende Meldungen bleiben leer (vorher unbekannt). Beim Wechsel mit Millisekunden
--    (`strftime('%f')`), sonst läge „gesichtet“ in derselben Sekunde vor dem Eingang einer Einlage.
-- 2. `uebung.uhr_verlauf`: der Verlauf der Übungsuhr als JSON-Liste, je Wechsel (Start, Anhalten,
--    Fortsetzen, Sprung, Ende) `{"at": Serverzeit, "ms": Übungszeit, "laeuft": bool}`
--    (`uebung::uhr`). Damit rechnet die Auswertung jeden Zeitpunkt in Übungszeit um. NULL heißt:
--    Die Übung lief schon vor dem Update; ihre Zeiten sind Näherungen über `gestartet_at`.
-- 3. `uebung_einlage.erfasst_*`: welche Meldung bzw. welcher ETB-Eintrag der Übenden zu einer
--    vorgelesenen Einlage gehört. Gespeichert wird nur die Entscheidung der Regie (`regie` mit
--    genau einem Verweis, `keine` = nicht erfasst); ohne sie gilt der Vorschlag, frisch gerechnet.
--    Kein CHECK, der den Verweis bei `regie` verlangt: Löscht jemand die Meldung, setzt der FK ihn
--    auf NULL, und die Einlage gilt dann als nicht erfasst.
-- 4. `uebung_einlage.reaktion_regie`: von der Regie gesetzte Reaktionen als JSON-Objekt
--    `{"<reaktion>": {"met": bool, "note": Text|null, "at": Serverzeit}}`; ohne Eintrag gilt die
--    Regel. Die Notiz ist Freitext der Regie.
--
-- Die Spalten liegen in schon gespiegelten Tabellen; deren Trigger nennen keine Spalten.
--
-- Abgesichert von db::tests::migration_0502_uebung_auswertung.
ALTER TABLE meldung ADD COLUMN gesichtet_at TEXT;
ALTER TABLE meldung ADD COLUMN bearbeitung_at TEXT;

CREATE TRIGGER meldung_status_zeit_i AFTER INSERT ON meldung
WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme)
     AND (NEW.status <> 'neu' OR NEW.bearbeiter_id IS NOT NULL)
BEGIN
    UPDATE meldung SET
        gesichtet_at = COALESCE(gesichtet_at,
            CASE WHEN NEW.status <> 'neu' THEN NEW.erstellt_at END),
        bearbeitung_at = COALESCE(bearbeitung_at,
            CASE WHEN NEW.status = 'in_bearbeitung' OR NEW.bearbeiter_id IS NOT NULL
                 THEN NEW.erstellt_at END)
    WHERE id = NEW.id;
END;

CREATE TRIGGER meldung_status_zeit_u AFTER UPDATE OF status, bearbeiter_id ON meldung
WHEN NOT EXISTS (SELECT 1 FROM spiegel_uebernahme)
     AND ((NEW.gesichtet_at IS NULL AND NEW.status <> 'neu')
          OR (NEW.bearbeitung_at IS NULL
              AND ((NEW.status = 'in_bearbeitung' AND OLD.status IS NOT 'in_bearbeitung')
                   OR (NEW.bearbeiter_id IS NOT NULL
                       AND OLD.bearbeiter_id IS NOT NEW.bearbeiter_id))))
BEGIN
    UPDATE meldung SET
        gesichtet_at = COALESCE(gesichtet_at,
            CASE WHEN NEW.status <> 'neu' THEN strftime('%Y-%m-%d %H:%M:%f', 'now') END),
        bearbeitung_at = COALESCE(bearbeitung_at,
            CASE WHEN (NEW.status = 'in_bearbeitung' AND OLD.status IS NOT 'in_bearbeitung')
                      OR (NEW.bearbeiter_id IS NOT NULL
                          AND OLD.bearbeiter_id IS NOT NEW.bearbeiter_id)
                 THEN strftime('%Y-%m-%d %H:%M:%f', 'now') END)
    WHERE id = NEW.id;
END;

ALTER TABLE uebung ADD COLUMN uhr_verlauf TEXT DEFAULT '[]'
    CHECK (uhr_verlauf IS NULL OR json_type(uhr_verlauf) = 'array');
UPDATE uebung SET uhr_verlauf = NULL WHERE gestartet_at IS NOT NULL;

ALTER TABLE uebung_einlage ADD COLUMN erfasst_meldung_id INTEGER
    REFERENCES meldung(id) ON DELETE SET NULL;
ALTER TABLE uebung_einlage ADD COLUMN erfasst_etb_id INTEGER
    REFERENCES etb_eintrag(id) ON DELETE SET NULL
    CHECK (erfasst_etb_id IS NULL OR erfasst_meldung_id IS NULL);
ALTER TABLE uebung_einlage ADD COLUMN erfasst_zuordnung TEXT
    CHECK (erfasst_zuordnung IS NULL OR erfasst_zuordnung IN ('regie', 'keine'));
ALTER TABLE uebung_einlage ADD COLUMN reaktion_regie TEXT
    CHECK (reaktion_regie IS NULL OR json_type(reaktion_regie) = 'object');

CREATE INDEX uebung_einlage_erfasst_meldung ON uebung_einlage (erfasst_meldung_id)
    WHERE erfasst_meldung_id IS NOT NULL;
CREATE INDEX uebung_einlage_erfasst_etb ON uebung_einlage (erfasst_etb_id)
    WHERE erfasst_etb_id IS NOT NULL;

-- no-transaction
-- LLH-1192 Teil 3 (Design-Doc docs/superpowers/specs/2026-12-24-sbpvrbkj-alarmuebernahme-design.md,
-- D15, ADR-0198): zugesagte Veranstaltungen eines Adapters `veranstaltungen_abruf` werden
-- Einsatzvorschläge (`quelle_art` `veranstaltung`, `zugang_id` = Adapter, `external_id` =
-- Kennung der Veranstaltung). Abgesagt oder entfernt beendet die Quelle den Vorschlag.
--
-- Neu je Vorschlag aus einer Veranstaltung: `bezeichnung` (Name), `veranstaltung_art` (Code aus
-- `veranstaltung_extern::vertrag::VeranstaltungsArt`), `veranstalter` (eine Stelle, kein Mensch),
-- `beginn_geplant_at`/`ende_geplant_at` (UTC, `zeit::FORMAT`) und `quelle_fingerabdruck` (der
-- Fingerabdruck der Veranstaltung beim letzten Abgleich; gleich = nichts zu tun). Ein solcher
-- Vorschlag hat kein Profil (`profil` NULL) und läuft nicht 12 Stunden nach der letzten Meldung
-- ab, sondern mit dem Ende der Veranstaltung (`alarmuebernahme::repo`, `abgelaufen_sql!`).
--
-- SQLite ändert einen Tabellen-CHECK nur per Neubau, und `einsatzvorschlag` ist kein Blatt:
--   alarmmeldung.vorschlag_id              (ON DELETE SET NULL, 0481)
--   benachrichtigung.einsatzvorschlag_id   (ON DELETE CASCADE, 0481)
--   einsatzvorschlag.aehnlich_id           (ON DELETE SET NULL, 0481, auf sich selbst)
-- Deshalb `-- no-transaction` und PRAGMA foreign_keys = OFF (migrations/AGENTS.md, „Tabellenumbau
-- und `-- no-transaction`“); `db::migrate` rahmt den Umbau in eine Transaktion. Die ids bleiben,
-- Meldungen, Hinweise und ähnliche Vorschläge hängen danach wieder an derselben Tabelle. Keine
-- Trigger an der Tabelle. Abgesichert von db::tests::migration_0482_*.

PRAGMA foreign_keys = OFF;

CREATE TABLE einsatzvorschlag_neu (
    id                INTEGER PRIMARY KEY,
    org_id            INTEGER NOT NULL REFERENCES organisation(id) ON DELETE CASCADE,
    -- Woher: Einwurf-Zugang, Maschinenzugang (signiert), Probealarm aus „Anbindungen“ oder
    -- Veranstaltung eines Adapters.
    quelle_art        TEXT    NOT NULL
                              CHECK (quelle_art IN ('einwurf', 'maschine', 'probe', 'veranstaltung')),
    -- Kennung des Zugangs (UUID) bzw. des Adapters; ohne REFERENCES, weil drei Tabellen in Frage
    -- kommen. Ein gelöschter Zugang lässt den Vorschlag stehen, `quelle_name` trägt den Namen weiter.
    zugang_id         TEXT    NOT NULL,
    quelle_name       TEXT    NOT NULL,
    profil            TEXT    CHECK (profil IN ('normalform', 'boswatch', 'fireboard', 'fe2')),
    external_id       TEXT,
    zustand           TEXT    NOT NULL DEFAULT 'offen'
                              CHECK (zustand IN ('offen', 'angenommen', 'verknuepft',
                                                 'verworfen', 'beendet')),
    -- `abbruch` oder `abschluss`, wenn die Quelle den Vorschlag beendet hat.
    beendet_durch     TEXT    CHECK (beendet_durch IN ('abbruch', 'abschluss')),
    is_test           INTEGER NOT NULL DEFAULT 0 CHECK (is_test IN (0, 1)),
    -- Gedeutete Felder (Normalform).
    einsatznummer     TEXT,
    stichwort         TEXT,
    meldung           TEXT,
    meldebild         TEXT,
    ort_text          TEXT,
    ort_strasse       TEXT,
    ort_hausnummer    TEXT,
    ort_plz           TEXT,
    ort_gemeinde      TEXT,
    lat               REAL,
    lon               REAL,
    alarmiert_at      TEXT,
    meldender_name    TEXT,
    meldender_telefon TEXT,
    -- JSON-Listen `[{funkrufname, issi, opta, fms, ric}]` und `[{bezeichnung, wert}]`.
    einsatzmittel     TEXT    NOT NULL DEFAULT '[]',
    zusatz            TEXT    NOT NULL DEFAULT '[]',
    -- Nur aus einer Veranstaltung (Kopf oben).
    bezeichnung          TEXT,
    veranstaltung_art    TEXT CHECK (veranstaltung_art IN
                                     ('sanitaetsdienst', 'betreuung', 'uebung', 'sonstiges')),
    veranstalter         TEXT,
    beginn_geplant_at    TEXT,
    ende_geplant_at      TEXT,
    quelle_fingerabdruck TEXT,
    -- Eine Meldung entsprach einer früheren und wurde nicht übernommen (API-Konzept,
    -- „Idempotenz und Reihenfolge“): ein Mensch entscheidet.
    hinweis_frueher   INTEGER NOT NULL DEFAULT 0 CHECK (hinweis_frueher IN (0, 1)),
    -- „Möglicherweise derselbe Alarm“: ein anderer Vorschlag ohne gemeinsame `external_id`.
    aehnlich_id       INTEGER REFERENCES einsatzvorschlag(id) ON DELETE SET NULL,
    -- Höchste übernommene `sequence` des Absenders; eine kleinere geht nur in den Verlauf.
    letzte_sequence   INTEGER,
    meldungen_anzahl  INTEGER NOT NULL DEFAULT 1,
    einsatz_id        INTEGER REFERENCES einsatz(id) ON DELETE SET NULL,
    entschieden_von   INTEGER REFERENCES benutzer(id) ON DELETE SET NULL,
    entschieden_at    TEXT,
    letzte_meldung_at TEXT    NOT NULL,
    angelegt_at       TEXT    NOT NULL,
    geschlossen_at    TEXT,
    CHECK ((zustand = 'offen') = (geschlossen_at IS NULL)),
    CHECK ((zustand = 'beendet') = (beendet_durch IS NOT NULL)),
    -- Ein Profil hat genau, was keine Veranstaltung ist; eine Veranstaltung hat Name, Zeitraum
    -- und Kennung.
    CHECK ((quelle_art = 'veranstaltung') = (profil IS NULL)),
    CHECK (quelle_art <> 'veranstaltung'
           OR (bezeichnung IS NOT NULL AND veranstaltung_art IS NOT NULL
               AND beginn_geplant_at IS NOT NULL AND ende_geplant_at IS NOT NULL
               AND external_id IS NOT NULL AND quelle_fingerabdruck IS NOT NULL)),
    CHECK (quelle_art = 'veranstaltung'
           OR (bezeichnung IS NULL AND veranstaltung_art IS NULL AND veranstalter IS NULL
               AND beginn_geplant_at IS NULL AND ende_geplant_at IS NULL
               AND quelle_fingerabdruck IS NULL))
);

INSERT INTO einsatzvorschlag_neu
    (id, org_id, quelle_art, zugang_id, quelle_name, profil, external_id, zustand, beendet_durch,
     is_test, einsatznummer, stichwort, meldung, meldebild, ort_text, ort_strasse,
     ort_hausnummer, ort_plz, ort_gemeinde, lat, lon, alarmiert_at, meldender_name,
     meldender_telefon, einsatzmittel, zusatz, hinweis_frueher, aehnlich_id, letzte_sequence,
     meldungen_anzahl, einsatz_id, entschieden_von, entschieden_at, letzte_meldung_at,
     angelegt_at, geschlossen_at)
    SELECT id, org_id, quelle_art, zugang_id, quelle_name, profil, external_id, zustand,
           beendet_durch, is_test, einsatznummer, stichwort, meldung, meldebild, ort_text,
           ort_strasse, ort_hausnummer, ort_plz, ort_gemeinde, lat, lon, alarmiert_at,
           meldender_name, meldender_telefon, einsatzmittel, zusatz, hinweis_frueher,
           aehnlich_id, letzte_sequence, meldungen_anzahl, einsatz_id, entschieden_von,
           entschieden_at, letzte_meldung_at, angelegt_at, geschlossen_at
    FROM einsatzvorschlag
    ORDER BY id;

DROP TABLE einsatzvorschlag;

ALTER TABLE einsatzvorschlag_neu RENAME TO einsatzvorschlag;

CREATE UNIQUE INDEX idx_einsatzvorschlag_kennung ON einsatzvorschlag (zugang_id, external_id)
    WHERE external_id IS NOT NULL;
CREATE INDEX idx_einsatzvorschlag_offen ON einsatzvorschlag (org_id, zustand, letzte_meldung_at);
CREATE INDEX idx_einsatzvorschlag_geschlossen ON einsatzvorschlag (geschlossen_at);
CREATE INDEX idx_einsatzvorschlag_einsatz ON einsatzvorschlag (einsatz_id);
CREATE INDEX idx_einsatzvorschlag_aehnlich ON einsatzvorschlag (aehnlich_id);
-- Löschlauf: offene Vorschläge aus Veranstaltungen fallen 7 Tage nach deren Ende.
CREATE INDEX idx_einsatzvorschlag_ende ON einsatzvorschlag (ende_geplant_at)
    WHERE ende_geplant_at IS NOT NULL;

PRAGMA foreign_keys = ON;

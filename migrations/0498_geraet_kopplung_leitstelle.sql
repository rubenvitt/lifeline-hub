-- no-transaction
-- Gespielte Leitstelle, Trainingsmodus 7/11 (Zunder LLH-2721, Entwurf
-- docs/superpowers/specs/2026-12-29-y1335dgo-uebung-leitstelle-design.md, ADR-0205).
--
-- Die gespielte Leitstelle schreibt wie UHS und Einheit unter einer internen Gerätekopplung,
-- mit der neuen Ansicht `leitstelle` (nur Stand der Nachforderung). Der CHECK auf `ansicht`
-- lässt sie bisher nicht zu, und SQLite ändert einen Tabellen-CHECK nur per Rebuild.
-- geraet_kopplung ist kein Leaf (session, geraet_kopplungscode, geraet_kopplung_ereignis,
-- helfer_push_anmeldung, helfer_alarm_empfaenger, helfer_sichtung_ausgang verweisen darauf),
-- deshalb `-- no-transaction` und PRAGMA foreign_keys = OFF (Muster 0377, migrations/AGENTS.md).
-- `db::migrate` rahmt die Migration trotzdem in eine Transaktion. Die ids bleiben 1:1, sodass
-- alle Kind-FKs nach dem RENAME weiter auflösen. Schema = Stand nach 0495 1:1, Spalten in
-- derselben Reihenfolge; nur der CHECK auf `ansicht` kennt `leitstelle`.
--
-- Dass eine Leitstellen-Kopplung immer zu einer Rolle gehört (`uebung_rolle_id`), sichert der
-- Code (`uebung::spieler::konto`, `geraet::Funktionsansicht::nur_intern`), kein CHECK: die
-- Spalte wird beim Löschen der Rolle auf NULL gesetzt, und ein CHECK bräche dieses Löschen.
-- Abgesichert von db::tests::migration_0498_geraet_kopplung_leitstelle.

PRAGMA foreign_keys = OFF;

CREATE TABLE geraet_kopplung_neu (
    id                     INTEGER PRIMARY KEY,
    einsatz_id             INTEGER NOT NULL REFERENCES einsatz(id) ON DELETE CASCADE,
    benutzer_id            INTEGER NOT NULL UNIQUE REFERENCES benutzer(id),
    ansicht                TEXT    NOT NULL CHECK (ansicht IN (
                               'uhs-tablet', 'uhs-laptop', 'lagemonitor', 'betreuungsstelle',
                               'bereitstellungsraum', 'einsatzabschnitt', 'verpflegung',
                               'einheit', 'helfer', 'leitstelle')),
    -- Stelle der stellengebundenen Ansichten, je Art eine Spalte.
    uhs_id                 INTEGER REFERENCES uhs(id),
    bezeichnung            TEXT    NOT NULL,             -- „Tablet 1“, ≤ 60 Zeichen
    erstellt_von           INTEGER NOT NULL REFERENCES benutzer(id),
    erstellt_at            TEXT    NOT NULL DEFAULT (datetime('now')),
    laeuft_ab_at           TEXT    NOT NULL,
    gekoppelt_at           TEXT,                         -- letzte Einlösung eines Codes
    letzter_zugriff_at     TEXT,                         -- höchstens minütlich fortgeschrieben
    widerrufen_at          TEXT,
    widerrufen_von         INTEGER REFERENCES benutzer(id),
    betreuungsstelle_id    INTEGER REFERENCES betreuungsstelle(id),
    bereitstellungsraum_id INTEGER REFERENCES bereitstellungsraum(id),
    abschnitt_id           INTEGER REFERENCES einsatzabschnitt(id) ON DELETE SET NULL,
    verpflegungsstelle_id  INTEGER REFERENCES verpflegungsstelle(id),
    einheit_id             INTEGER REFERENCES einsatz_einheit(id) ON DELETE SET NULL,
    -- Helfer-App: nur bei ansicht = 'helfer' gesetzt (CHECK unten).
    helfer_zustand         TEXT    CHECK (helfer_zustand IN ('unbestaetigt', 'aktiv', 'abgelehnt')),
    einladung_id           INTEGER REFERENCES helfer_einladung(id) ON DELETE SET NULL,
    anzeigename            TEXT,                         -- Name, den die Kraft eingibt
    -- Ziel neben einheit_id: ein Fahrzeug.
    fahrzeug_id            INTEGER REFERENCES einsatz_fahrzeug(id) ON DELETE SET NULL,
    -- Zugeordnete Person (nur mit Org-Schalter „Auch Personen orten“).
    person_id              INTEGER REFERENCES einsatz_personal(id) ON DELETE SET NULL,
    person_gewuenscht      INTEGER NOT NULL DEFAULT 0,   -- Kraft hat „als Person orten“ gewählt
    ortungsgeraet          INTEGER NOT NULL DEFAULT 0,   -- schreibt die Position des Ziels
    pausiert_at            TEXT,
    bestaetigt_at          TEXT,
    bestaetigt_von         INTEGER REFERENCES benutzer(id),
    -- 0389, 0414, 0415, 0417, 0453, 0466, 0473, 0495 in ihrer Reihenfolge.
    qualifikationen        TEXT,
    telefon                TEXT,
    helfer_geraet_id       INTEGER REFERENCES helfer_geraet(id) ON DELETE SET NULL,
    ortung_gewuenscht      INTEGER NOT NULL DEFAULT 1 CHECK (ortung_gewuenscht IN (0, 1)),
    vermittelt_an          INTEGER REFERENCES instanz_kopplung(id) ON DELETE SET NULL,
    instanz_kopplung_id    INTEGER REFERENCES instanz_kopplung(id) ON DELETE SET NULL,
    ferne_kennung          TEXT,
    vermittlung_meldung_bis INTEGER NOT NULL DEFAULT 0,
    vermittlung_quittiert  TEXT,
    ende_grund             TEXT
        CHECK (ende_grund IS NULL OR ende_grund IN ('lead_changed', 'incident_closed')),
    vorgewarnt_fuer_ablauf_at TEXT,
    uebung_rolle_id        INTEGER REFERENCES uebung_rolle(id) ON DELETE SET NULL,
    CHECK ((uhs_id IS NOT NULL) + (betreuungsstelle_id IS NOT NULL)
           + (bereitstellungsraum_id IS NOT NULL) + (abschnitt_id IS NOT NULL)
           + (verpflegungsstelle_id IS NOT NULL) + (einheit_id IS NOT NULL) <= 1),
    CHECK ((einheit_id IS NOT NULL) + (fahrzeug_id IS NOT NULL) <= 1),
    CHECK ((ansicht = 'helfer') = (helfer_zustand IS NOT NULL))
);

INSERT INTO geraet_kopplung_neu
    (id, einsatz_id, benutzer_id, ansicht, uhs_id, bezeichnung, erstellt_von, erstellt_at,
     laeuft_ab_at, gekoppelt_at, letzter_zugriff_at, widerrufen_at, widerrufen_von,
     betreuungsstelle_id, bereitstellungsraum_id, abschnitt_id, verpflegungsstelle_id,
     einheit_id, helfer_zustand, einladung_id, anzeigename, fahrzeug_id, person_id,
     person_gewuenscht, ortungsgeraet, pausiert_at, bestaetigt_at, bestaetigt_von,
     qualifikationen, telefon, helfer_geraet_id, ortung_gewuenscht, vermittelt_an,
     instanz_kopplung_id, ferne_kennung, vermittlung_meldung_bis, vermittlung_quittiert,
     ende_grund, vorgewarnt_fuer_ablauf_at, uebung_rolle_id)
    SELECT id, einsatz_id, benutzer_id, ansicht, uhs_id, bezeichnung, erstellt_von, erstellt_at,
           laeuft_ab_at, gekoppelt_at, letzter_zugriff_at, widerrufen_at, widerrufen_von,
           betreuungsstelle_id, bereitstellungsraum_id, abschnitt_id, verpflegungsstelle_id,
           einheit_id, helfer_zustand, einladung_id, anzeigename, fahrzeug_id, person_id,
           person_gewuenscht, ortungsgeraet, pausiert_at, bestaetigt_at, bestaetigt_von,
           qualifikationen, telefon, helfer_geraet_id, ortung_gewuenscht, vermittelt_an,
           instanz_kopplung_id, ferne_kennung, vermittlung_meldung_bis, vermittlung_quittiert,
           ende_grund, vorgewarnt_fuer_ablauf_at, uebung_rolle_id
    FROM geraet_kopplung;

DROP TABLE geraet_kopplung;

ALTER TABLE geraet_kopplung_neu RENAME TO geraet_kopplung;

CREATE INDEX idx_geraet_kopplung_einsatz ON geraet_kopplung (einsatz_id);
CREATE INDEX idx_geraet_kopplung_abschnitt ON geraet_kopplung (abschnitt_id);
CREATE INDEX idx_geraet_kopplung_einheit ON geraet_kopplung (einheit_id);
CREATE INDEX idx_geraet_kopplung_fahrzeug ON geraet_kopplung (fahrzeug_id);
CREATE INDEX idx_geraet_kopplung_person ON geraet_kopplung (person_id);
CREATE INDEX idx_geraet_kopplung_einladung ON geraet_kopplung (einladung_id);
CREATE INDEX idx_geraet_kopplung_helfer_geraet ON geraet_kopplung (helfer_geraet_id);
CREATE INDEX idx_geraet_kopplung_uebung_rolle ON geraet_kopplung (uebung_rolle_id);
CREATE UNIQUE INDEX ux_helfer_ortung_einheit ON geraet_kopplung (einheit_id)
    WHERE ansicht = 'helfer' AND ortungsgeraet = 1 AND widerrufen_at IS NULL;
CREATE UNIQUE INDEX ux_helfer_ortung_fahrzeug ON geraet_kopplung (fahrzeug_id)
    WHERE ansicht = 'helfer' AND ortungsgeraet = 1 AND widerrufen_at IS NULL;
CREATE UNIQUE INDEX ux_geraet_kopplung_ferne
    ON geraet_kopplung (instanz_kopplung_id, ferne_kennung)
    WHERE instanz_kopplung_id IS NOT NULL;
CREATE UNIQUE INDEX ux_geraet_kopplung_vermittelt
    ON geraet_kopplung (ferne_kennung)
    WHERE vermittelt_an IS NOT NULL;

PRAGMA foreign_keys = ON;

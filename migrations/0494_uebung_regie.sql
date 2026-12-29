-- Regie, Trainingsmodus 3/11 (Zunder LLH-2717, Entwurf
-- `docs/superpowers/specs/2026-12-29-keiasw77-uebung-regie-design.md`, ADR-0205).
--
-- 1. `uebung_einlage` trägt, was mit der Einlage geschah: `zustand` (offen, eingespielt,
--    übersprungen), den gewählten Ausgabeweg `ausgabe` (NULL = Vorgabe, `uebung::einlage`),
--    Zeitpunkt und Übungszeit des Erledigens, wer es tat (NULL = der Takt) und die digital
--    angelegte Meldung. „Fällig“ ist kein Zustand: offen und `zeit_ms` ≤ Übungszeit jetzt.
-- 2. `uebung.selbstlauf`: ohne Übungsleitung gehen alle Einlagen digital zur Zeit ein.
-- 3. `uebung.regie_konto_id`: das Konto, unter dem die Regie digitale Einlagen ablegt (Erfasser
--    der Meldung, Marke „gespielt“). Ein Konto ohne Rolle und Passwortweg wie ein Gerätekonto,
--    angelegt beim ersten Einspielen (`uebung::spieler::konto`).
--
-- Die Spalten liegen in schon gespiegelten Tabellen; ihre Trigger nennen keine Spalten.
--
-- Abgesichert von db::tests::migration_0494_uebung_regie.
ALTER TABLE uebung_einlage ADD COLUMN zustand TEXT NOT NULL DEFAULT 'offen'
    CHECK (zustand IN ('offen', 'eingespielt', 'uebersprungen'));
ALTER TABLE uebung_einlage ADD COLUMN ausgabe TEXT
    CHECK (ausgabe IS NULL OR ausgabe IN ('digital', 'sprechzettel'));
ALTER TABLE uebung_einlage ADD COLUMN erledigt_at TEXT
    CHECK ((zustand = 'offen') = (erledigt_at IS NULL));
ALTER TABLE uebung_einlage ADD COLUMN erledigt_uebungszeit_ms INTEGER
    CHECK ((zustand = 'offen') = (erledigt_uebungszeit_ms IS NULL) AND
           (erledigt_uebungszeit_ms IS NULL OR erledigt_uebungszeit_ms >= 0));
ALTER TABLE uebung_einlage ADD COLUMN erledigt_von INTEGER REFERENCES benutzer(id);
ALTER TABLE uebung_einlage ADD COLUMN meldung_id INTEGER REFERENCES meldung(id) ON DELETE SET NULL
    CHECK (meldung_id IS NULL OR zustand = 'eingespielt');

CREATE INDEX uebung_einlage_meldung ON uebung_einlage (meldung_id) WHERE meldung_id IS NOT NULL;
CREATE INDEX uebung_einlage_erledigt_von ON uebung_einlage (erledigt_von) WHERE erledigt_von IS NOT NULL;

ALTER TABLE uebung ADD COLUMN selbstlauf INTEGER NOT NULL DEFAULT 0 CHECK (selbstlauf IN (0, 1));
ALTER TABLE uebung ADD COLUMN regie_konto_id INTEGER REFERENCES benutzer(id);

CREATE INDEX uebung_regie_konto ON uebung (regie_konto_id) WHERE regie_konto_id IS NOT NULL;
-- Der Takt sucht laufende Übungen (`uebung::takt`).
CREATE INDEX uebung_laeuft ON uebung (id) WHERE zustand = 'laeuft';

# Letzte Übergabe an der Versand-Anbindung — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Die Ansicht einer Versand-Anbindung zeigt Zeitpunkt und Ergebnis des letzten
Zustellversuchs aus dem Ausgang (LLH-2160).

**Architecture:** Neue Spalte `ausgang.letzter_versuch_at`, gesetzt beim Beanspruchen eines
Versuchs; eine Abfrage je Org und Kanal; Feld `letzte_uebergabe` an `AdapterAnzeige`; ein
Datenfeld in `AdapterAnsicht.tsx`.

**Tech Stack:** Rust (axum, sqlx/SQLite), React/TypeScript (vitest).

**Spec:** `docs/superpowers/specs/2026-12-10-w9bbx2zw-versand-anbindung-letzte-uebergabe-design.md`

## Global Constraints

- Nie Adresse, Stelle, Betreff oder Inhalt eines Versands lesen oder ausliefern.
- Neuer Typ `AdapterUebergabe` mit englischen Wire-Feldern `at`, `channel`, `state`, `error`;
  das neue Feld am bestehenden Typ heißt deutsch `letzte_uebergabe`.
- Nur `zweck = versand`; Abruf-Arten (auch Threema) bekommen das Feld nicht.
- Migration angehängt mit der nächsten freien Nummer (`scripts/check-migrationen.sh`).
- Nach DTO-Änderung `scripts/check-typ-codegen.sh`, beide generierten Dateien mitcommitten.

## Review Focus

- Versand einer anderen Org mit demselben Kanal → erscheint nie (Test in Task 2).
- Versand, der gerade zugestellt wird (`versuch_begonnen_at` gesetzt) → zählt nicht (Task 1).
- Versand ohne Versuch (`versuche = 0`, etwa an der Vorprüfung gescheitert) → zählt nicht (Task 1).
- „Erneut senden“ setzt `versuche = 0`; die Zeile zählt erst wieder nach dem nächsten Versuch (Task 1).
- Unbekannter Fehlercode (neuerer Server) → Code bleibt sichtbar, `ausgangFehlerText` tut das schon.

---

### Task 1: Spalte und Abfrage im Ausgang

**Files:**
- Create: `migrations/0453_ausgang_letzter_versuch.sql` (Nummer nach `check-migrationen.sh`)
- Modify: `src/ausgang/repo.rs` (`mark_begonnen`, neue Funktion)
- Test: `src/ausgang/tests.rs`

**Interfaces:**
- Produces: `pub struct LetzteUebergabe { pub at: String, pub zustand: VersandZustand, pub fehler: Option<AusgangFehler> }`
  und `pub async fn load_letzte_uebergabe(conn: &mut SqliteConnection, org_id: i64, kanal: KanalArt) -> Result<Option<LetzteUebergabe>, AppError>` in `ausgang::repo`.

- [ ] Test `letzte_uebergabe_nimmt_den_juengsten_abgeschlossenen_versuch`: ohne Versuch `None`;
  Versand A beansprucht bei t0 und übergeben, Versand B beansprucht bei t0+1 min und
  `Fehlgeschlagen { Abgelehnt }` → B mit `zustand = fehlgeschlagen`, `fehler = Some(abgelehnt)`,
  `at` = Marke von t0+1 min; Versand C beansprucht bei t0+2 min ohne Ergebnis → weiter B;
  anderer Kanal (`Fax`) → `None`; andere Org → `None`.
- [ ] Test laufen lassen, schlägt fehl (Funktion fehlt).
- [ ] Migration: `ALTER TABLE ausgang ADD COLUMN letzter_versuch_at TEXT;`
  `UPDATE ausgang SET letzter_versuch_at = uebergeben_at WHERE uebergeben_at IS NOT NULL;`
  `CREATE INDEX idx_ausgang_letzter_versuch ON ausgang(org_id, kanal, letzter_versuch_at);`
  Kopfkommentar mit Herkunft und Bedeutung.
- [ ] `mark_begonnen` setzt `letzter_versuch_at = ?` mit derselben Marke; Abfrage
  `WHERE org_id = ? AND kanal = ? AND letzter_versuch_at IS NOT NULL AND versuche > 0 AND
  versuch_begonnen_at IS NULL ORDER BY letzter_versuch_at DESC LIMIT 1`.
- [ ] `cargo test --lib ausgang::` grün; Commit.

### Task 2: Feld an der Anbindung

**Files:**
- Modify: `src/routes/adapter.rs` (`AdapterUebergabe`, `AdapterAnzeige`, `anzeige`), ggf. `src/api_doc.rs`
- Modify: generierte Dateien (`openapi.json`, `frontend/src/api/types.generated.ts`)
- Test: `tests/adapter_admin.rs`

**Interfaces:**
- Consumes: `ausgang::repo::load_letzte_uebergabe`, `KanalArt` zu Art über die Arten (`smtp` → `Email`, `sipgate_fax` → `Fax`, `matrix` → `Matrix`; Umkehrung von `KanalArt::adapter_art`).
- Produces: Wire `letzte_uebergabe?: { at, channel, state, error? }` an `AdapterAnzeige`.

- [ ] Test: SMTP-Anbindung ohne Versand → `letzte_uebergabe` fehlt; mit übergebenem Versand →
  `{at, channel: "email", state: "uebergeben"}` ohne Adresse/Betreff im JSON; Versand einer
  zweiten Org → fehlt; Abruf-Anbindung → fehlt.
- [ ] Test rot.
- [ ] Umsetzen: Kanal aus Art-Code per `KanalArt::ALLE.iter().find(|k| k.adapter_art() == Some(code))`,
  nur bei `art.zweck() == AdapterZweck::Versand`.
- [ ] Test grün, `scripts/check-typ-codegen.sh`; Commit.

### Task 3: Datenfeld „Letzte Übergabe“

**Files:**
- Modify: `frontend/src/pages/einstellungen/adapterAnzeige.ts`, `AdapterAnsicht.tsx`
- Test: `adapterAnzeige.test.ts`, `AdapterAnsicht.test.tsx`

**Interfaces:**
- Produces: `letzteUebergabeAnzeige(u: AdapterUebergabe | undefined): { wort: string; ton: 'normal' | 'achtung' } | null`.

- [ ] Tests: `uebergeben` → „übergeben“/normal; `zugestellt` → „zugestellt“/normal;
  `wartet`+`voruebergehend` (email) → „wird wiederholt: Mailserver vorübergehend nicht erreichbar“/achtung;
  `fehlgeschlagen`+`abgelehnt` (fax) → „fehlgeschlagen: “ + Faxtext/achtung; `undefined` → `null`.
  Ansicht: Versand-Art zeigt „Letzte Übergabe“ mit „noch keine“; Abruf-Art zeigt kein „Letzte Übergabe“.
- [ ] Tests rot, umsetzen, grün (`mise exec -- pnpm -C frontend vitest run src/pages/einstellungen`); Commit.

### Abschluss

- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün.
- [ ] Bilder der Änderung (Skill `verify` oder Wegwerf-Spec), PR gegen `alpha`.

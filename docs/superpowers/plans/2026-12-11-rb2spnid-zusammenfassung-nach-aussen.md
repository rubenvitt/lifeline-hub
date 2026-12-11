# Zusammenfassung geht nach außen — Umsetzungsplan (LLH-2334)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Checkboxen (`- [ ]`).

**Goal:** Wer einen Lagevortrag zur Information schreibt und freigibt, sieht, dass die
Zusammenfassung an N Lagebild-Links und M externe Monitore geht, und wird vor Namen aus dem
Einsatz gewarnt.

**Architecture:** Ein Lese-Endpunkt `POST /api/incidents/{id}/situation-reports/outbound-check`
zählt die Empfänger und prüft den mitgeschickten Text gegen Namen des Einsatzes; Logik in
`src/lagebericht/aussen.rs`. Das Frontend liest ihn über eine Query, zeigt die Zeile am Abschnitt
„Zusammenfassung“ (Slot `aktion` von `DokumentEntwurf`) und in `FreigabeDialog` (neue Prop
`hinweis`); ein Namenstreffer geht über `ungewoehnlich`.

**Tech Stack:** Rust/axum/sqlx, React/antd/TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-rb2spnid-zusammenfassung-nach-aussen-design.md`

## Global Constraints

- Nur Vorlage `lagebericht` (Lagevortrag zur Information); andere Vorlagen unverändert.
- Wire englisch: Request `{ text }`, Response `{ links, monitors, names }`.
- Recht: `EinsatzLesezugriff<Lageberichte>` wie `language_model`.
- Namen: nur Wörter ≥ 3 Buchstaben, ganzes Wort, Groß/klein egal; zurück nur die Schreibweise
  aus dem Text; kein Zugriffsprotokoll.
- Typ-Codegen nach DTO-Änderung (`scripts/check-typ-codegen.sh`, beide Dateien mitcommitten).

## Review Focus

- Name als Teil eines Worts („Müllerstraße“ bei Name „Müller“) → kein Treffer (ganzes Wort).
- Umlaute und Groß/klein („MÜLLER“, „müller“) → Treffer.
- Abgelaufener oder widerrufener Link, Zugang im Zustand `wartet`/`widerrufen`, ohne `lage:read`
  → zählt nicht.
- Stornierte Person → kein Treffer.
- Leerer Text → keine Namen, nur Zahlen.

---

### Task 1: Backend — Zählen und Namensprüfung

**Files:**
- Create: `src/lagebericht/aussen.rs` (in `src/lagebericht/mod.rs` als `pub mod aussen;`)
- Modify: `src/routes/lagebericht.rs`, `src/app.rs` (Route vor `/{lid}`), `src/api_doc.rs`,
  `src/public_api/lage.rs` (`is_lage_vollstaendig` → `pub(crate)`)
- Test: Unit-Tests in `aussen.rs`; `tests/lagebericht.rs` (Endpunkt)

**Interfaces — Produces:**
- `pub fn namen_im_text(text: &str, namen: &[String]) -> Vec<String>` (rein; Treffer in Reihenfolge
  des Texts, ohne Dopplung)
- `pub async fn pruefe(pool, einsatz_id, text) -> Result<OutboundCheck, AppError>`
- `OutboundCheck { links: i64, monitors: i64, names: Vec<String> }` (Serialize, ToSchema),
  `OutboundCheckRequest { text: String }` (deny_unknown_fields, `#[serde(default)]` an `text`)

- [ ] Unit-Test `namen_im_text`: „Herr Müller ist versorgt“ + [„Müller“] → [„Müller“];
  „Müllerstraße gesperrt“ → []; „MÜLLER“ → [„MÜLLER“]; Name „Li“ → []; leerer Text → [].
- [ ] Integrationstest: Einsatz mit Link `lagebild`, Link `oeffentlich`, widerrufenem Link,
  aktivem Zugang mit `lage:read` + Freigabe, Zugang `wartet` + Freigabe → `links 1, monitors 1`;
  Person „Erika Mustermann“ + storniert „Hans Storno“; Personal „Max Beispiel“; Text nennt
  Mustermann, Beispiel, Storno → `names ["Mustermann","Beispiel"]`.
- [ ] Implementieren, Tests grün, Typ-Codegen, Commit.

### Task 2: Frontend — Hinweis am Feld und in der Rückfrage

**Files:**
- Modify: `frontend/src/api/lageberichte.ts` (`pruefeAussen(einsatzId, text)`),
  `frontend/src/api/queryKeys.ts` (`lageberichtAussen`, nicht live),
  `frontend/src/entwurf/FreigabeDialog.tsx` (Prop `hinweis?: string`),
  `frontend/src/pages/LageberichtDetailPage.tsx`
- Create: `frontend/src/lageberichte/aussenText.ts` (`aussenSatz(c)`, `namenGrund(names)`)
- Test: `frontend/src/lageberichte/aussenText.test.ts`, `LageberichtDetailPage.test.tsx`

Texte (fest):
- `aussenSatz({links:2,monitors:1})` → „Geht mit der Freigabe nach außen: an 2 Lagebild-Links und 1 externen Monitor. Keine Namen.“
  (Singular „1 Lagebild-Link“, Plural „externe Monitore“; nur eine Art > 0: nur diese nennen)
- beide 0 → „Geht mit der Freigabe an Lagebild-Links und externe Monitore, sobald welche ausgegeben sind. Keine Namen.“
- `namenGrund(["Müller"])` → „Die Zusammenfassung enthält einen Namen aus dem Einsatz: Müller.“;
  mehrere → „… enthält Namen aus dem Einsatz: Müller, Schmidt.“; [] → null

- [ ] Tests für `aussenText` und Seite (Hinweis am Abschnitt, Satz und „Trotzdem freigeben“ in
  der Rückfrage, Vorlage `lagevortrag_entscheidung` ohne Zeile).
- [ ] Implementieren, `pnpm test` der Dateien grün, Lint/Prettier, Commit.

### Task 3: Doku

- [ ] `docs/anwender/kapitel/lageberichte.md` („Freigabe und Fassungen“) und
  `lagebild-extern.md` (Satz zur Zusammenfassung) nachziehen; Quellen-Listen ergänzen, Bild der
  Rückfrage, wenn das Kapitel ein Bild dafür hat.
- [ ] `./scripts/check-all.sh --geaendert --ohne-e2e` grün, Commit.
